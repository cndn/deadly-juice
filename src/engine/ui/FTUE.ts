/**
 * FTUE — first-time user experience overlay.
 *
 * Displays a translucent dim layer over the screen and a pulsing
 * pointing-hand emoji that animates between two cells, demonstrating
 * the merge gesture. Dismisses on any pointerdown anywhere on the
 * screen and persists the dismissal to localStorage so it never
 * shows again.
 *
 * Public surface:
 *   - `FTUE.hasBeenSeen()` — static check before instantiating.
 *   - `new FTUE()` — constructs the overlay (not yet mounted).
 *   - `showDragHint(fromCell, toCell)` — mounts overlay, plays loop.
 *   - `dismiss()` — explicit teardown (also fired on global pointerdown).
 *
 * Lifecycle owner: BoardScene calls `FTUE.hasBeenSeen()` before its
 * first board entry; if not seen, instantiates + showDragHint after
 * spawning two tier-1 items into (0,0) and (0,1).
 */

const STORAGE_KEY = 'dj:ftue-v1-seen';

export class FTUE {
    el: HTMLDivElement;

    private hand: HTMLDivElement;
    private hint: HTMLDivElement;
    private dismissed = false;
    private rafHandle: number | null = null;

    /** Bound listener — kept so we can remove it on dismissal. */
    private onGlobalPointerDown: ((e: PointerEvent) => void) | null = null;

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'ftue-overlay';
        this.el.setAttribute('aria-hidden', 'true');

        this.hand = document.createElement('div');
        this.hand.className = 'ftue-hand';
        this.hand.textContent = '👆';

        this.hint = document.createElement('div');
        this.hint.className = 'ftue-hint';
        this.hint.textContent = 'Drag two to merge';

        this.el.appendChild(this.hand);
        this.el.appendChild(this.hint);
    }

    /**
     * True when the player has dismissed the FTUE on a previous session.
     * Wrapped in try/catch because localStorage may throw in private mode.
     */
    static hasBeenSeen(): boolean {
        try {
            return localStorage.getItem(STORAGE_KEY) === '1';
        } catch {
            return false;
        }
    }

    /**
     * Mount the overlay onto `parent` and animate the hand from the centre
     * of `fromCell` to the centre of `toCell`, looping until dismissed.
     *
     * The first global pointerdown after mount dismisses the overlay and
     * persists `dj:ftue-v1-seen=1` so it never shows again.
     */
    showDragHint(parent: HTMLElement, fromCell: HTMLElement, toCell: HTMLElement): void {
        parent.appendChild(this.el);

        // Schedule the animation to the next frame so the cells have laid
        // out (e.g. if the spawn-drop animation hasn't yet placed them).
        this.rafHandle = requestAnimationFrame(() => {
            this.rafHandle = null;
            this.runAnimation(parent, fromCell, toCell);
        });

        // Listen on the capture phase so the dismissal happens before any
        // game-internal pointerdown handlers (drag-start, origin-tap, etc.)
        // fire. The first interaction both dismisses the FTUE and starts
        // the player's actual gesture — desirable: zero learning friction.
        this.onGlobalPointerDown = () => {
            this.dismiss();
        };
        // Use capture so we win the race against drag handlers, and pass
        // `once` so the listener auto-removes after firing.
        window.addEventListener('pointerdown', this.onGlobalPointerDown, {
            capture: true,
            once: true,
            passive: true,
        });
    }

    /**
     * Tear down the overlay, mark it seen in localStorage, and stop the
     * animation loop. Idempotent.
     */
    dismiss(): void {
        if (this.dismissed) return;
        this.dismissed = true;

        if (this.rafHandle !== null) {
            cancelAnimationFrame(this.rafHandle);
            this.rafHandle = null;
        }
        if (this.onGlobalPointerDown) {
            window.removeEventListener('pointerdown', this.onGlobalPointerDown, { capture: true });
            this.onGlobalPointerDown = null;
        }

        // Animate the overlay out so dismissal feels confirmed.
        const fade = this.el.animate(
            [{ opacity: 1 }, { opacity: 0 }],
            { duration: 220, easing: 'ease-out', fill: 'forwards' },
        );
        fade.onfinish = () => {
            this.el.remove();
        };

        try {
            localStorage.setItem(STORAGE_KEY, '1');
        } catch {
            // Private mode / quota — accept the loss; in-memory dismissal is enough.
        }
    }

    // ─── Internals ───────────────────────────────────────────────────

    private runAnimation(parent: HTMLElement, fromCell: HTMLElement, toCell: HTMLElement): void {
        if (this.dismissed) return;

        const parentRect = parent.getBoundingClientRect();
        const fromRect = fromCell.getBoundingClientRect();
        const toRect = toCell.getBoundingClientRect();

        // Hand sits BELOW + slightly right of the finger-tap target so
        // the fingertip pixel lines up with the cell centre.
        const fromX = fromRect.left + fromRect.width / 2 - parentRect.left;
        const fromY = fromRect.top + fromRect.height / 2 - parentRect.top + 8;
        const toX = toRect.left + toRect.width / 2 - parentRect.left;
        const toY = toRect.top + toRect.height / 2 - parentRect.top + 8;

        // Loop: settle on `from` (300 ms), drag to `to` (900 ms), pause (300 ms).
        const keyframes: Keyframe[] = [
            { transform: `translate(${fromX}px, ${fromY}px) scale(1)`, opacity: 1, offset: 0 },
            { transform: `translate(${fromX}px, ${fromY}px) scale(1.15)`, opacity: 1, offset: 0.18 },
            { transform: `translate(${toX}px, ${toY}px) scale(1.05)`, opacity: 1, offset: 0.78 },
            { transform: `translate(${toX}px, ${toY}px) scale(0.85)`, opacity: 0.7, offset: 0.92 },
            { transform: `translate(${fromX}px, ${fromY}px) scale(1)`, opacity: 1, offset: 1 },
        ];

        this.hand.animate(keyframes, {
            duration: 1800,
            easing: 'ease-in-out',
            iterations: Infinity,
        });
    }
}
