/**
 * ShotCardScene — studio-only replacement for VideoScene.
 *
 * The game-studio shallow remix regenerates character + background art but
 * does NOT regenerate the 20 Sora 2 videos (too slow, too expensive). If we
 * still play the original fruit-drama mp4s inside a user's "Mars tribunal"
 * or "Manhattan office" remix, the narrative reads as fruit comedy — wrong.
 *
 * This scene renders a static story card per shot instead:
 *   - Full-bleed remixed background (via backgroundUrl(shot.setting)).
 *   - Remixed character portrait(s) from shot.subjects (1–2 stacked).
 *   - Optional action + actingBeat flavor text.
 *   - Bold burned-in-style overlay of englishOverlay.
 *   - Optional speaker line below.
 *   - Auto-advance after `durationSec` seconds; skip button mirrors
 *     VideoScene's behavior so player control is identical.
 */

import {
    backgroundUrl,
    characterUrl,
    type StudioShot,
} from '../../template-override';

const DEFAULT_DURATION_MS = 4000;
const MIN_DURATION_MS = 2500;

export class ShotCardScene {
    el: HTMLDivElement;
    private cardEl: HTMLDivElement;
    private skipBtn: HTMLButtonElement;
    private resolveCurrent: (() => void) | null = null;
    private timer: number | null = null;

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'screen video-screen shot-card-screen';

        this.cardEl = document.createElement('div');
        this.cardEl.className = 'shot-card';
        // Inline styles so this scene works without a stylesheet edit.
        Object.assign(this.cardEl.style, {
            position: 'absolute',
            inset: '0',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            padding: '40px 24px',
            boxSizing: 'border-box',
            background: '#000',
            overflow: 'hidden',
        } satisfies Partial<CSSStyleDeclaration>);
        this.el.appendChild(this.cardEl);

        this.skipBtn = document.createElement('button');
        this.skipBtn.type = 'button';
        this.skipBtn.className = 'video-skip';
        this.skipBtn.textContent = 'Skip ›';
        this.skipBtn.addEventListener('click', () => this.finish());
        this.el.appendChild(this.skipBtn);
    }

    mount(parent: HTMLElement) { parent.appendChild(this.el); }
    show() { this.el.classList.add('is-active'); }
    hide() { this.el.classList.remove('is-active'); }

    /** Drop-in alias for VideoScene.preload — no-op for static cards. */
    preload(_file: string): void { void _file; }

    /**
     * Render the shot card. Resolves after `shot.durationSec * 1000` ms
     * (or immediately when the user taps Skip). Mirrors VideoScene.play()
     * so main.ts can swap one for the other without branching in the
     * per-beat loop.
     */
    play(shot: StudioShot): Promise<void> {
        this.clearTimer();
        this.resolveCurrent = null;
        this.cardEl.innerHTML = '';

        const bgUrl = backgroundUrl(shot.setting);
        const bg = document.createElement('div');
        Object.assign(bg.style, {
            position: 'absolute',
            inset: '0',
            backgroundImage: `url(${JSON.stringify(bgUrl)})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: 'brightness(0.45) saturate(1.1)',
        } satisfies Partial<CSSStyleDeclaration>);
        this.cardEl.appendChild(bg);

        // Vignette for readability of burned-in text.
        const vignette = document.createElement('div');
        Object.assign(vignette.style, {
            position: 'absolute',
            inset: '0',
            background:
                'radial-gradient(ellipse at center, transparent 30%, rgba(0,0,0,0.7) 100%)',
            pointerEvents: 'none',
        } satisfies Partial<CSSStyleDeclaration>);
        this.cardEl.appendChild(vignette);

        // Up to 2 character portraits, side-by-side, upper half.
        const portraitRow = document.createElement('div');
        Object.assign(portraitRow.style, {
            position: 'relative',
            display: 'flex',
            gap: '18px',
            justifyContent: 'center',
            alignItems: 'flex-end',
            marginTop: '32px',
            marginBottom: '24px',
            minHeight: '40%',
            width: '100%',
            zIndex: '1',
        } satisfies Partial<CSSStyleDeclaration>);
        const subjectCount = Math.min(shot.subjects.length, 2);
        for (let i = 0; i < subjectCount; i++) {
            const cid = shot.subjects[i]!;
            const img = document.createElement('img');
            img.src = characterUrl(cid);
            img.alt = cid;
            img.loading = 'eager';
            Object.assign(img.style, {
                maxHeight: '260px',
                maxWidth: '45%',
                objectFit: 'contain',
                filter: 'drop-shadow(0 8px 16px rgba(0,0,0,0.6))',
            } satisfies Partial<CSSStyleDeclaration>);
            portraitRow.appendChild(img);
        }
        this.cardEl.appendChild(portraitRow);

        // Action / actingBeat flavor line (small italic, above overlay).
        if (shot.action) {
            const action = document.createElement('div');
            action.textContent = shot.action;
            Object.assign(action.style, {
                position: 'relative',
                color: 'rgba(255,255,255,0.78)',
                fontSize: '13px',
                fontStyle: 'italic',
                textAlign: 'center',
                maxWidth: '88%',
                marginBottom: '14px',
                lineHeight: '1.5',
                textShadow: '0 1px 3px rgba(0,0,0,0.9)',
                zIndex: '1',
            } satisfies Partial<CSSStyleDeclaration>);
            this.cardEl.appendChild(action);
        }

        // Burned-in-style overlay text — bold, white, centered.
        const overlay = document.createElement('div');
        overlay.textContent = shot.englishOverlay;
        Object.assign(overlay.style, {
            position: 'relative',
            fontFamily: 'Impact, "Arial Black", system-ui, sans-serif',
            fontWeight: '900',
            fontSize: 'clamp(22px, 6vw, 34px)',
            letterSpacing: '0.02em',
            color: '#fff',
            textAlign: 'center',
            maxWidth: '92%',
            lineHeight: '1.1',
            textShadow:
                '0 2px 0 #000, 0 -2px 0 #000, 2px 0 0 #000, -2px 0 0 #000, 0 4px 12px rgba(0,0,0,0.9)',
            zIndex: '1',
            padding: '8px 12px',
        } satisfies Partial<CSSStyleDeclaration>);
        this.cardEl.appendChild(overlay);

        // Optional speaker + spoken-line block below.
        if (shot.spokenLine) {
            const speech = document.createElement('div');
            speech.style.position = 'relative';
            speech.style.marginTop = '18px';
            speech.style.maxWidth = '90%';
            speech.style.textAlign = 'center';
            speech.style.zIndex = '1';
            if (shot.speakerName) {
                const who = document.createElement('div');
                who.textContent = shot.speakerName;
                Object.assign(who.style, {
                    color: '#f5c35a',
                    fontSize: '11px',
                    fontWeight: '700',
                    letterSpacing: '0.18em',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                    textShadow: '0 1px 2px rgba(0,0,0,0.9)',
                } satisfies Partial<CSSStyleDeclaration>);
                speech.appendChild(who);
            }
            const line = document.createElement('div');
            line.textContent = `"${shot.spokenLine}"`;
            Object.assign(line.style, {
                color: 'rgba(255,255,255,0.92)',
                fontSize: '15px',
                fontStyle: 'italic',
                lineHeight: '1.4',
                textShadow: '0 1px 3px rgba(0,0,0,0.9)',
            } satisfies Partial<CSSStyleDeclaration>);
            speech.appendChild(line);
            this.cardEl.appendChild(speech);
        }

        this.show();

        return new Promise<void>((resolve) => {
            this.resolveCurrent = resolve;
            const ms = Math.max(
                MIN_DURATION_MS,
                shot.durationSec > 0 ? shot.durationSec * 1000 : DEFAULT_DURATION_MS,
            );
            this.timer = window.setTimeout(() => this.finish(), ms);
        });
    }

    finish(): void {
        this.clearTimer();
        const resolve = this.resolveCurrent;
        this.resolveCurrent = null;
        this.hide();
        if (resolve) resolve();
    }

    destroy(): void {
        this.clearTimer();
        this.el.remove();
    }

    private clearTimer(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }
}
