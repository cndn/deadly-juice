/**
 * VideoScene — plays a Sora 2 output video full-bleed with seamless
 * cross-fade between consecutive shots.
 *
 * Two persistent <video> buffers (`videoA`, `videoB`) live in the DOM at all
 * times. One is "foreground" (CSS class `.video-fg`, opacity 1, visible),
 * the other is "background" (`.video-bg`, opacity 0, preloaded buffer).
 * Calling `preload(nextFile)` sets the background buffer's src so the next
 * shot is decoded while the current one finishes playing. The subsequent
 * `play(nextFile)` then promotes the background → foreground with a 180 ms
 * opacity cross-fade — no black gap, no decode stall. If the file wasn't
 * preloaded, `play()` falls back to loading into the foreground buffer
 * (which still beats the old "create new <video>" behaviour and keeps the
 * happy path working).
 *
 * Captions render an optional speaker prefix above the zh-Hans line; the
 * speaker is supplied by the caller (`main.ts` resolves it from the SHOTS
 * manifest) — VideoScene never imports content data.
 *
 * The scene resolves its returned promise when the video ends, when the
 * user taps skip, or when the file 404s (so the game still runs before any
 * Sora 2 output has been generated).
 */

export interface VideoPlayOptions {
    /** Optional zh-Hans caption overlaid near the bottom during playback. */
    caption?: string;
    /**
     * Optional speaker name shown as a small prefix above the caption.
     * Resolved by the caller from the SHOTS manifest — VideoScene treats it
     * as opaque text and renders nothing if absent.
     */
    speaker?: string;
    /** Auto-skip if the file fails / after this many ms when offline. */
    missingFallbackMs?: number;
    /** Autoplay muted — some browsers require this to start playback. */
    startMuted?: boolean;
}

/** Cross-fade duration kept in lockstep with inline style transitions. */
const CROSSFADE_MS = 180;

export class VideoScene {
    el: HTMLDivElement;
    /** Two persistent <video> buffers — one foreground, one background. */
    private videoA: HTMLVideoElement;
    private videoB: HTMLVideoElement;
    /** Whichever of A/B is currently visible (opacity 1). */
    private fgVideo: HTMLVideoElement;
    /** Whichever of A/B is the preloaded buffer (opacity 0). */
    private bgVideo: HTMLVideoElement;
    /** File currently loaded into the background buffer (null if none). */
    private bgFile: string | null = null;
    /** File currently playing in the foreground buffer. */
    private fgFile: string | null = null;

    private captionWrap: HTMLDivElement;
    private speakerEl: HTMLDivElement;
    private captionEl: HTMLDivElement;
    private skipBtn: HTMLButtonElement;
    private missingEl: HTMLDivElement;

    /** Resolver for the in-flight play() promise — cleared on settle. */
    private resolveCurrent: (() => void) | null = null;
    /** Listeners attached to the current foreground video so we can detach. */
    private currentListeners: { ended: () => void; error: () => void } | null =
        null;

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'screen video-screen';

        // Both buffers live in the DOM permanently — no churn between shots.
        this.videoA = this.makeBufferEl();
        this.videoB = this.makeBufferEl();
        this.el.appendChild(this.videoA);
        this.el.appendChild(this.videoB);

        // A starts as foreground, B as preloaded background.
        this.fgVideo = this.videoA;
        this.bgVideo = this.videoB;
        this.applyBufferRoles();

        this.skipBtn = document.createElement('button');
        this.skipBtn.type = 'button';
        this.skipBtn.className = 'video-skip';
        this.skipBtn.textContent = '跳过 ›';
        this.skipBtn.addEventListener('click', () => this.finish());
        this.el.appendChild(this.skipBtn);

        // Caption sits in its own wrapper so the speaker prefix and the
        // zh-Hans line are stacked; the wrapper keeps `.video-caption`'s
        // bottom-anchored position from style.css.
        this.captionWrap = document.createElement('div');
        this.captionWrap.className = 'video-caption';
        // Stack speaker pill above the zh-Hans line. style.css already
        // positions `.video-caption` bottom-anchored full-width — we just
        // override the display direction and inline-toggle visibility.
        this.captionWrap.style.flexDirection = 'column';
        this.captionWrap.style.alignItems = 'center';
        this.captionWrap.style.display = 'none';

        this.speakerEl = document.createElement('div');
        this.speakerEl.className = 'video-speaker';
        // Inline-only styling — we cannot edit style.css from this slice.
        this.speakerEl.style.fontSize = '11px';
        this.speakerEl.style.fontWeight = '700';
        this.speakerEl.style.letterSpacing = '0.18em';
        this.speakerEl.style.textTransform = 'uppercase';
        this.speakerEl.style.opacity = '0.85';
        this.speakerEl.style.marginBottom = '6px';
        this.speakerEl.style.color = '#fff';
        this.speakerEl.style.textShadow = '0 2px 6px rgba(0,0,0,0.7)';
        this.speakerEl.style.display = 'none';
        this.captionWrap.appendChild(this.speakerEl);

        this.captionEl = document.createElement('div');
        this.captionEl.className = 'video-caption-text';
        this.captionWrap.appendChild(this.captionEl);

        this.el.appendChild(this.captionWrap);

        this.missingEl = document.createElement('div');
        this.missingEl.className = 'video-missing';
        this.missingEl.style.display = 'none';
        this.missingEl.textContent = '视频素材尚未生成 · 正在跳过';
        this.el.appendChild(this.missingEl);
    }

    mount(parent: HTMLElement) { parent.appendChild(this.el); }
    show() { this.el.classList.add('is-active'); }
    hide() { this.el.classList.remove('is-active'); }

    /**
     * Set the caption overlay. Pass `null` to clear. Optional `speaker` is
     * rendered as a smaller pill above the zh-Hans line. The speaker is
     * resolved by the caller from `src/data/videos.ts §SHOTS` — VideoScene
     * does not depend on content data.
     */
    setCaption(text: string | null, speaker: string | null = null) {
        if (!text) {
            this.captionWrap.style.display = 'none';
            this.captionEl.textContent = '';
            this.speakerEl.textContent = '';
            this.speakerEl.style.display = 'none';
            return;
        }
        this.captionWrap.style.display = 'flex';
        this.captionEl.textContent = text;
        if (speaker) {
            this.speakerEl.textContent = speaker;
            this.speakerEl.style.display = '';
        } else {
            this.speakerEl.textContent = '';
            this.speakerEl.style.display = 'none';
        }
    }

    /**
     * Decode `file` into the background buffer so the next `play(file)` is
     * frame-ready. Cheap to call repeatedly with the same file (no-op).
     * Safe to call before any play() has happened.
     */
    preload(file: string) {
        if (this.bgFile === file) return;
        this.bgFile = file;
        const url = `/videos/${file}`;
        // Setting src + load() kicks off decode without playing.
        this.bgVideo.src = url;
        this.bgVideo.load();
    }

    /**
     * Play `/videos/{file}`. If the file is already preloaded into the
     * background buffer, swap with a 180 ms opacity cross-fade — no black
     * gap. Otherwise load into the foreground buffer (no cross-fade, but
     * still seamless because the buffer is reused). Resolves when the clip
     * ends, the user skips, or the file is missing.
     */
    play(file: string, options: VideoPlayOptions = {}): Promise<void> {
        // Settle any in-flight promise from a prior play(); listeners on
        // the prior fg video are detached so they don't fire mid-swap.
        this.detachCurrentListeners();
        this.resolveCurrent = null;

        this.show();
        this.missingEl.style.display = 'none';
        this.setCaption(options.caption ?? null, options.speaker ?? null);

        const useCrossfade = this.bgFile === file && this.fgFile !== null;

        if (useCrossfade) {
            this.swapBuffers();
        } else {
            // Fallback: load into foreground. Pause anything previously
            // playing and reset src to the new file.
            try { this.fgVideo.pause(); } catch { /* ignore */ }
            this.fgVideo.src = `/videos/${file}`;
            this.fgVideo.load();
        }

        const startMuted = options.startMuted ?? false;
        this.fgVideo.muted = startMuted;
        this.fgFile = file;

        return new Promise<void>((resolve) => {
            this.resolveCurrent = resolve;

            const onEnded = () => this.finish();
            const onError = () => {
                this.missingEl.style.display = '';
                window.setTimeout(
                    () => this.finish(),
                    options.missingFallbackMs ?? 600,
                );
            };
            this.fgVideo.addEventListener('ended', onEnded, { once: true });
            this.fgVideo.addEventListener('error', onError, { once: true });
            this.currentListeners = { ended: onEnded, error: onError };

            // Some browsers throw on blocked autoplay with sound; retry muted.
            const playAttempt = this.fgVideo.play();
            if (playAttempt && typeof playAttempt.catch === 'function') {
                playAttempt.catch(() => {
                    if (!this.fgVideo.muted) {
                        this.fgVideo.muted = true;
                        this.fgVideo.play().catch(() => onError());
                    }
                });
            }
        });
    }

    /** Programmatic skip — settles the play() promise, clears the buffer. */
    finish() {
        const resolve = this.resolveCurrent;
        this.resolveCurrent = null;
        this.detachCurrentListeners();
        try { this.fgVideo.pause(); } catch { /* ignore */ }
        // Don't blow away the buffer src — the next preload/play will replace
        // it cheaply, and leaving it lets the user briefly see the last frame
        // until the next shot fades in. We DO clear fgFile so that a stale
        // cross-fade can't be triggered.
        this.fgFile = null;
        this.hide();
        if (resolve) resolve();
    }

    destroy() {
        this.detachCurrentListeners();
        try { this.videoA.pause(); } catch { /* ignore */ }
        try { this.videoB.pause(); } catch { /* ignore */ }
        this.videoA.removeAttribute('src');
        this.videoB.removeAttribute('src');
        this.videoA.load();
        this.videoB.load();
        this.el.remove();
    }

    // ── internals ─────────────────────────────────────────────────────────

    private makeBufferEl(): HTMLVideoElement {
        const v = document.createElement('video');
        v.className = 'video-el';
        v.autoplay = false;
        v.playsInline = true;
        v.muted = false;
        v.controls = false;
        v.preload = 'auto';
        // Inline styles guarantee cross-fade behaviour without depending on
        // style.css edits — this slice cannot touch the stylesheet.
        v.style.position = 'absolute';
        v.style.inset = '0';
        v.style.width = '100%';
        v.style.height = '100%';
        v.style.objectFit = 'cover';
        v.style.background = '#000';
        v.style.transition = `opacity ${CROSSFADE_MS}ms linear`;
        return v;
    }

    /** Apply opacity + class to reflect current fg/bg roles. */
    private applyBufferRoles() {
        this.fgVideo.classList.add('video-fg');
        this.fgVideo.classList.remove('video-bg');
        this.fgVideo.style.opacity = '1';
        this.fgVideo.style.zIndex = '1';

        this.bgVideo.classList.add('video-bg');
        this.bgVideo.classList.remove('video-fg');
        this.bgVideo.style.opacity = '0';
        this.bgVideo.style.zIndex = '0';
    }

    /**
     * Promote bg → fg with a cross-fade. Old fg becomes the new (empty) bg
     * after the transition; bgFile clears so the next preload populates it.
     */
    private swapBuffers() {
        const oldFg = this.fgVideo;
        const newFg = this.bgVideo;

        // The new fg is the formerly preloaded buffer — start playing now;
        // it's already decoded.
        this.fgVideo = newFg;
        this.bgVideo = oldFg;
        this.applyBufferRoles();

        // After the fade settles, pause and clear the old fg so it doesn't
        // keep decoding offscreen. Don't blow it away during the fade or the
        // user sees a flash.
        const settleAt = CROSSFADE_MS + 50;
        window.setTimeout(() => {
            try { oldFg.pause(); } catch { /* ignore */ }
            // Clearing src would force a reload on the next preload(); leave
            // it intact and let preload() decide whether to overwrite.
        }, settleAt);

        // bgFile is consumed — clear so the next preload() repopulates the
        // (now-background) buffer.
        this.bgFile = null;
    }

    private detachCurrentListeners() {
        if (!this.currentListeners) return;
        // We don't know which video the listener was attached to (could be
        // either buffer mid-swap), so detach from both — listeners are once-
        // only and `removeEventListener` is a no-op if absent.
        this.videoA.removeEventListener('ended', this.currentListeners.ended);
        this.videoA.removeEventListener('error', this.currentListeners.error);
        this.videoB.removeEventListener('ended', this.currentListeners.ended);
        this.videoB.removeEventListener('error', this.currentListeners.error);
        this.currentListeners = null;
    }
}
