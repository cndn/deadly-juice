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
    /**
     * DEPRECATED — the game has pivoted to English-only with burned-in
     * subtitles on every shot. The DOM caption overlay is no longer
     * rendered; this field is accepted for back-compat but ignored.
     */
    caption?: string;
    /** DEPRECATED — see `caption`. Ignored. */
    speaker?: string;
    /** Auto-skip if the file fails / after this many ms when offline. */
    missingFallbackMs?: number;
    /** Autoplay muted — some browsers require this to start playback. */
    startMuted?: boolean;
}

import { videoUrl, getStudioShot, isStudioMode } from '../../template-override';

/** Cross-fade duration kept in lockstep with inline style transitions. */
const CROSSFADE_MS = 180;

/** `s1_arrival.mp4` → `s1_arrival`. Leaves already-trimmed ids untouched. */
function shotIdFromFile(file: string): string {
    return file.replace(/\.mp4$/i, '');
}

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

    private skipBtn: HTMLButtonElement;
    private missingEl: HTMLDivElement;
    /**
     * Bottom-third overlay that mirrors the Sora 2 shot's burned-in
     * English subtitle. Sora 2 Fast drops the subtitle text out of ~20-30%
     * of generated frames — the DOM overlay guarantees it's always legible
     * regardless of what the video frame actually rendered.
     */
    private overlayEl: HTMLDivElement;
    private speakerEl: HTMLDivElement;
    private spokenEl: HTMLDivElement;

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
        this.skipBtn.textContent = 'Skip ›';
        this.skipBtn.addEventListener('click', () => this.finish());
        this.el.appendChild(this.skipBtn);

        this.missingEl = document.createElement('div');
        this.missingEl.className = 'video-missing';
        this.missingEl.style.display = 'none';
        this.missingEl.textContent = 'Video not ready — skipping';
        this.el.appendChild(this.missingEl);

        // TikTok-style overlay (studio-mode only).
        this.overlayEl = document.createElement('div');
        this.overlayEl.className = 'video-overlay';
        Object.assign(this.overlayEl.style, {
            position: 'absolute',
            left: '0',
            right: '0',
            bottom: '22%',
            zIndex: '3',
            padding: '0 16px',
            display: 'none',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '6px',
            pointerEvents: 'none',
            textAlign: 'center',
        } satisfies Partial<CSSStyleDeclaration>);
        this.el.appendChild(this.overlayEl);

        this.speakerEl = document.createElement('div');
        Object.assign(this.speakerEl.style, {
            color: '#f5c35a',
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: '11px',
            fontWeight: '700',
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            textShadow: '0 1px 3px rgba(0,0,0,0.95)',
            display: 'none',
        } satisfies Partial<CSSStyleDeclaration>);
        this.overlayEl.appendChild(this.speakerEl);

        const bigEl = document.createElement('div');
        bigEl.className = 'video-overlay-main';
        Object.assign(bigEl.style, {
            fontFamily: 'Impact, "Arial Black", system-ui, sans-serif',
            fontWeight: '900',
            fontSize: 'clamp(24px, 6.5vw, 38px)',
            lineHeight: '1.05',
            letterSpacing: '0.015em',
            color: '#fff',
            textShadow:
                '0 2px 0 #000, 0 -2px 0 #000, 2px 0 0 #000, -2px 0 0 #000, 0 4px 12px rgba(0,0,0,0.95)',
            padding: '8px 14px',
            maxWidth: '92%',
        } satisfies Partial<CSSStyleDeclaration>);
        this.overlayEl.appendChild(bigEl);

        this.spokenEl = document.createElement('div');
        Object.assign(this.spokenEl.style, {
            color: 'rgba(255,255,255,0.95)',
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: '14px',
            fontStyle: 'italic',
            lineHeight: '1.35',
            textShadow: '0 1px 3px rgba(0,0,0,0.95)',
            maxWidth: '90%',
            display: 'none',
        } satisfies Partial<CSSStyleDeclaration>);
        this.overlayEl.appendChild(this.spokenEl);
    }

    /** Paint the studio-mode overlay for a given shotId. Hides when in non-studio. */
    private applyOverlayFor(shotId: string): void {
        if (!isStudioMode()) {
            this.overlayEl.style.display = 'none';
            return;
        }
        const shot = getStudioShot(shotId);
        if (!shot) {
            this.overlayEl.style.display = 'none';
            return;
        }
        const bigEl = this.overlayEl.querySelector<HTMLDivElement>(
            '.video-overlay-main',
        );
        if (bigEl) bigEl.textContent = shot.englishOverlay;

        if (shot.speakerName) {
            this.speakerEl.style.display = '';
            this.speakerEl.textContent = shot.speakerName;
        } else {
            this.speakerEl.style.display = 'none';
        }
        if (shot.spokenLine) {
            this.spokenEl.style.display = '';
            this.spokenEl.textContent = `"${shot.spokenLine}"`;
        } else {
            this.spokenEl.style.display = 'none';
        }
        this.overlayEl.style.display = 'flex';
    }

    mount(parent: HTMLElement) { parent.appendChild(this.el); }
    show() { this.el.classList.add('is-active'); }
    hide() { this.el.classList.remove('is-active'); }

    /**
     * Decode `file` into the background buffer so the next `play(file)` is
     * frame-ready. Cheap to call repeatedly with the same file (no-op).
     * Safe to call before any play() has happened.
     */
    preload(file: string) {
        if (this.bgFile === file) return;
        this.bgFile = file;
        const url = videoUrl(shotIdFromFile(file), file);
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
        // Caption/speaker fields in options are deprecated — burned-in
        // English subtitles live in the video frame now.
        void options;

        const useCrossfade = this.bgFile === file && this.fgFile !== null;

        if (useCrossfade) {
            this.swapBuffers();
        } else {
            // Fallback: load into foreground. Pause anything previously
            // playing and reset src to the new file.
            try { this.fgVideo.pause(); } catch { /* ignore */ }
            this.fgVideo.src = videoUrl(shotIdFromFile(file), file);
            this.fgVideo.load();
        }

        const startMuted = options.startMuted ?? false;
        this.fgVideo.muted = startMuted;
        this.fgFile = file;

        // Paint the stylish bottom-third subtitle/overlay layer from the
        // template's shot metadata. Non-studio runs get display:none so the
        // original burned-in Sora 2 frames stay the sole copy source.
        this.applyOverlayFor(shotIdFromFile(file));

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
