/**
 * VideoScene — plays a Sora 2 output video full-bleed.
 *
 * Pure DOM: creates a <video> element in a full-screen overlay with a
 * tap-to-skip button. Resolves its returned promise when the video ends,
 * when the user taps skip, or when the file 404s (so the game still runs
 * before any Sora 2 output has been generated).
 *
 * Captions (if any) are appended to the overlay via `setCaption()` — the
 * story beats that follow a video are handled by StoryScene.
 */

export interface VideoPlayOptions {
    /** Optional caption overlaid near the bottom during playback. */
    caption?: string;
    /** Auto-skip if the file fails / after this many ms when offline. */
    missingFallbackMs?: number;
    /** Autoplay muted — some browsers require this to start playback. */
    startMuted?: boolean;
}

export class VideoScene {
    el: HTMLDivElement;
    private videoEl: HTMLVideoElement | null = null;
    private captionEl: HTMLDivElement;
    private skipBtn: HTMLButtonElement;
    private missingEl: HTMLDivElement;
    private resolveCurrent: (() => void) | null = null;

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'screen video-screen';

        this.skipBtn = document.createElement('button');
        this.skipBtn.type = 'button';
        this.skipBtn.className = 'video-skip';
        this.skipBtn.textContent = '跳过 ›';
        this.skipBtn.addEventListener('click', () => this.finish());
        this.el.appendChild(this.skipBtn);

        this.captionEl = document.createElement('div');
        this.captionEl.className = 'video-caption';
        this.captionEl.style.display = 'none';
        this.el.appendChild(this.captionEl);

        this.missingEl = document.createElement('div');
        this.missingEl.className = 'video-missing';
        this.missingEl.style.display = 'none';
        this.missingEl.textContent = '视频素材尚未生成 · 正在跳过';
        this.el.appendChild(this.missingEl);
    }

    mount(parent: HTMLElement) { parent.appendChild(this.el); }
    show() { this.el.classList.add('is-active'); }
    hide() { this.el.classList.remove('is-active'); }

    setCaption(text: string | null) {
        if (!text) {
            this.captionEl.style.display = 'none';
            this.captionEl.textContent = '';
            return;
        }
        this.captionEl.style.display = '';
        this.captionEl.textContent = text;
    }

    /**
     * Plays /videos/{file}. Resolves when the clip ends, user skips, or
     * the file is missing. Safe to call repeatedly.
     */
    play(file: string, options: VideoPlayOptions = {}): Promise<void> {
        // Clean up any prior playback
        this.cleanupVideo();

        this.show();
        this.missingEl.style.display = 'none';
        this.setCaption(options.caption ?? null);

        const video = document.createElement('video');
        video.className = 'video-el';
        video.src = `/videos/${file}`;
        video.autoplay = true;
        video.playsInline = true;
        video.muted = options.startMuted ?? false;
        video.controls = false;
        video.preload = 'auto';
        this.videoEl = video;
        // Insert under caption/skip so they overlay the video
        this.el.insertBefore(video, this.skipBtn);

        return new Promise<void>((resolve) => {
            this.resolveCurrent = resolve;

            const onEnded = () => this.finish();
            const onError = () => {
                // File missing or decode failure — fall through to continue game
                this.missingEl.style.display = '';
                window.setTimeout(() => this.finish(), options.missingFallbackMs ?? 600);
            };

            video.addEventListener('ended', onEnded, { once: true });
            video.addEventListener('error', onError, { once: true });

            // Some browsers throw on blocked autoplay with sound; retry muted.
            const playAttempt = video.play();
            if (playAttempt && typeof playAttempt.catch === 'function') {
                playAttempt.catch(() => {
                    if (!video.muted) {
                        video.muted = true;
                        video.play().catch(() => onError());
                    }
                });
            }
        });
    }

    /** Programmatic skip. */
    finish() {
        const resolve = this.resolveCurrent;
        this.resolveCurrent = null;
        this.cleanupVideo();
        this.hide();
        if (resolve) resolve();
    }

    private cleanupVideo() {
        if (this.videoEl) {
            try { this.videoEl.pause(); } catch { /* ignore */ }
            this.videoEl.removeAttribute('src');
            this.videoEl.load();
            this.videoEl.remove();
            this.videoEl = null;
        }
    }

    destroy() {
        this.cleanupVideo();
        this.el.remove();
    }
}
