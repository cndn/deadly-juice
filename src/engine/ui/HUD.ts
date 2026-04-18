/**
 * HUD — top-of-screen currency + energy bar (DOM-based).
 *
 * Reactive: subscribes to the GameStore on `mount()` and re-renders
 * whenever state emits. Unsubscribes on `unmount()` so a board scene
 * teardown doesn't leak listeners.
 *
 * Renders three pills:
 *   - 🪙 coins
 *   - 💎 gems
 *   - ⚡ energy / maxEnergy
 *
 * Animations:
 *   `animateCoinGain(amount, fromRect)` — temporarily renders a `+N` sprite
 *   that flies from `fromRect` (the spawning point) to the coin pill, then
 *   fades. 600 ms, transform-translate + opacity.
 *
 * The HUD does NOT spend or grant currency itself — it is a pure display
 * over `store.getState()`. Agent C's store owns all state mutations.
 */

import { store } from '../../state/store';
import type { GameState } from '../../state/types';

export class HUD {
    el: HTMLDivElement;

    private coinPill: HTMLDivElement;
    private gemPill: HTMLDivElement;
    private energyPill: HTMLDivElement;

    private coinValueEl: HTMLSpanElement;
    private gemValueEl: HTMLSpanElement;
    private energyValueEl: HTMLSpanElement;

    /** Bound listener — reused so unsubscribe can find it. */
    private storeListener: ((state: GameState) => void) | null = null;

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'hud';

        this.coinPill = HUD.makePill('🪙', 'is-coin');
        this.coinValueEl = this.coinPill.querySelector('.hud-pill-value') as HTMLSpanElement;

        this.gemPill = HUD.makePill('💎', 'is-gem');
        this.gemValueEl = this.gemPill.querySelector('.hud-pill-value') as HTMLSpanElement;

        this.energyPill = HUD.makePill('⚡', 'is-energy');
        this.energyValueEl = this.energyPill.querySelector('.hud-pill-value') as HTMLSpanElement;

        this.el.appendChild(this.coinPill);
        this.el.appendChild(this.gemPill);
        this.el.appendChild(this.energyPill);
    }

    /**
     * Insert the HUD into `parent` and start subscribing to the store.
     * Idempotent — calling twice is a no-op.
     */
    mount(parent: HTMLElement): void {
        if (this.el.parentElement === parent) {
            this.refresh(store.getState());
            return;
        }
        parent.appendChild(this.el);
        this.refresh(store.getState());
        if (!this.storeListener) {
            this.storeListener = (state) => this.refresh(state);
            store.subscribe(this.storeListener);
        }
    }

    /**
     * Remove the HUD from the DOM and stop listening to the store.
     * Safe to call multiple times.
     */
    unmount(): void {
        if (this.storeListener) {
            store.unsubscribe(this.storeListener);
            this.storeListener = null;
        }
        this.el.remove();
    }

    /**
     * Fly a `+amount` coin sprite from `fromRect` (a viewport-rect of the
     * source — usually a merge cell) to the coin pill, then fade.
     *
     * Pure cosmetic — does NOT mutate state. The caller (e.g. main.ts on
     * order completion) is responsible for `store.addCoins()`.
     */
    animateCoinGain(amount: number, fromRect: DOMRect): void {
        if (amount <= 0) return;
        const targetRect = this.coinPill.getBoundingClientRect();

        const sprite = document.createElement('div');
        sprite.className = 'hud-coin-flyoff';
        sprite.textContent = `+${amount} 🪙`;
        sprite.style.left = `${fromRect.left + fromRect.width / 2}px`;
        sprite.style.top = `${fromRect.top + fromRect.height / 2}px`;
        document.body.appendChild(sprite);

        const dx = (targetRect.left + targetRect.width / 2) - (fromRect.left + fromRect.width / 2);
        const dy = (targetRect.top + targetRect.height / 2) - (fromRect.top + fromRect.height / 2);

        const anim = sprite.animate(
            [
                { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
                { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% + ${dy * 0.6 - 30}px)) scale(1.15)`, opacity: 1, offset: 0.6 },
                { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.6)`, opacity: 0 },
            ],
            { duration: 600, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
        );
        anim.onfinish = () => {
            sprite.remove();
            // Tiny pop on the coin pill itself so it feels like it landed.
            this.coinPill.classList.remove('is-bumped');
            void this.coinPill.offsetWidth;
            this.coinPill.classList.add('is-bumped');
        };
    }

    private refresh(state: GameState): void {
        this.coinValueEl.textContent = HUD.formatNumber(state.coins);
        this.gemValueEl.textContent = HUD.formatNumber(state.gems);
        this.energyValueEl.textContent = `${state.energy}/${state.maxEnergy}`;
    }

    // ─── Static helpers ──────────────────────────────────────────────────

    private static makePill(icon: string, modifier: string): HTMLDivElement {
        const pill = document.createElement('div');
        pill.className = `hud-pill ${modifier}`;

        const iconEl = document.createElement('span');
        iconEl.className = 'hud-pill-icon';
        iconEl.setAttribute('aria-hidden', 'true');
        iconEl.textContent = icon;

        const valueEl = document.createElement('span');
        valueEl.className = 'hud-pill-value';
        valueEl.textContent = '0';

        pill.appendChild(iconEl);
        pill.appendChild(valueEl);
        return pill;
    }

    private static formatNumber(n: number): string {
        if (n < 1000) return String(n);
        if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
        return `${Math.floor(n / 1000)}k`;
    }
}
