/**
 * StoryScene — DOM-based visual-novel scene.
 *
 * Renders one `StoryBeat` (dialog or background change). Videos and board
 * beats are NOT handled here — the top-level controller in main.ts inspects
 * beat.kind and delegates to VideoScene or BoardScene. This scene only
 * draws the static dialog frame (background + speaker sprite + bubble).
 *
 * Sprite/BG contract (per CONTRACT.md §Asset paths):
 *   /assets/character/{id}-{mood}.png
 *   /assets/background/{bg}.png
 *
 * Fallbacks: any missing image collapses to a themed emoji/gradient — the
 * game is fully playable before Nano Banana 2 output is produced.
 */

import type { CharacterId, StoryBeat } from '../../state/types';

const CHARACTER_EMOJI: Record<CharacterId, string> = {
    apple: '🍎',
    banana: '🍌',
    cherry: '🍒',
    lemon: '🍋',
};

const CHARACTER_NAME: Record<CharacterId, string> = {
    apple: 'Apple',
    banana: 'Banana',
    cherry: 'Cherry',
    lemon: 'Lemon',
};

export class StoryScene {
    el: HTMLDivElement;
    private bgEl: HTMLDivElement;
    private orderSlot: HTMLDivElement;
    private topbar: HTMLDivElement;
    private characterEl: HTMLDivElement;
    private dialogWrap: HTMLDivElement;
    private bubbleEl: HTMLDivElement;
    private speakerEl: HTMLDivElement;
    private textEl: HTMLDivElement;
    private tapHintEl: HTMLDivElement;

    /** Current beat. Consumer calls renderBeat() on change. */
    private currentBeat: StoryBeat | null = null;

    /** Invoked when the user taps to advance (only when beat is a dialog). */
    private onAdvance: (() => void) | null = null;

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'screen story-screen';

        this.bgEl = document.createElement('div');
        this.bgEl.className = 'story-bg story-bg-fallback';
        this.el.appendChild(this.bgEl);

        // Top bar (order card + nav buttons)
        this.topbar = document.createElement('div');
        this.topbar.className = 'story-topbar';
        this.el.appendChild(this.topbar);

        this.orderSlot = document.createElement('div');
        this.orderSlot.style.flex = '1';
        this.topbar.appendChild(this.orderSlot);

        // Standing character
        this.characterEl = document.createElement('div');
        this.characterEl.className = 'story-character';
        this.el.appendChild(this.characterEl);

        // Dialog bubble
        this.dialogWrap = document.createElement('div');
        this.dialogWrap.className = 'story-dialog';
        this.el.appendChild(this.dialogWrap);

        this.bubbleEl = document.createElement('div');
        this.bubbleEl.className = 'dialog-bubble';
        this.dialogWrap.appendChild(this.bubbleEl);

        this.speakerEl = document.createElement('div');
        this.speakerEl.className = 'dialog-speaker';
        this.bubbleEl.appendChild(this.speakerEl);

        this.textEl = document.createElement('div');
        this.textEl.className = 'dialog-text';
        this.bubbleEl.appendChild(this.textEl);

        this.tapHintEl = document.createElement('div');
        this.tapHintEl.className = 'tap-hint';
        this.tapHintEl.textContent = 'Tap to continue ›';
        this.bubbleEl.appendChild(this.tapHintEl);

        // Tap anywhere on the story to advance (except on topbar buttons)
        this.el.addEventListener('click', (e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('.navbar-btn') || target?.closest('.order-card')) return;
            if (!this.currentBeat || this.currentBeat.kind !== 'dialog') return;
            this.onAdvance?.();
        });
    }

    mount(parent: HTMLElement) { parent.appendChild(this.el); }
    show() { this.el.classList.add('is-active'); }
    hide() { this.el.classList.remove('is-active'); }

    /** Inject the top-right nav (skip etc.) element returned by NavBar/etc. */
    setTopbarExtras(...nodes: HTMLElement[]) {
        // Keep the order slot; replace anything after it
        for (const n of Array.from(this.topbar.children)) {
            if (n !== this.orderSlot) n.remove();
        }
        for (const n of nodes) this.topbar.appendChild(n);
    }

    /** Put an order card (created by main.ts) in the top slot. */
    setOrderCard(node: HTMLElement | null) {
        this.orderSlot.replaceChildren();
        if (node) this.orderSlot.appendChild(node);
    }

    setOnAdvance(fn: (() => void) | null) { this.onAdvance = fn; }

    /**
     * Render a dialog beat. Background and speaker sprite update with
     * graceful fallbacks when the asset files are missing.
     */
    renderBeat(beat: StoryBeat) {
        this.currentBeat = beat;

        // Background
        if (beat.background) {
            this.setBackground(beat.background);
        }

        // Dialog bubble
        if (beat.kind !== 'dialog') {
            // Hide dialog for non-dialog beats (video/board handled outside)
            this.dialogWrap.style.display = 'none';
            this.characterEl.replaceChildren();
            return;
        }
        this.dialogWrap.style.display = '';

        const speaker = beat.speakerId;
        const mood = beat.mood ?? 'neutral';

        // Speaker bubble header
        this.speakerEl.className = 'dialog-speaker';
        this.bubbleEl.classList.remove('narrator');
        if (speaker) {
            this.speakerEl.classList.add(`is-${speaker}`);
            this.speakerEl.textContent = `${CHARACTER_EMOJI[speaker]} ${CHARACTER_NAME[speaker]}`;
            this.speakerEl.style.display = '';
        } else {
            this.bubbleEl.classList.add('narrator');
            this.speakerEl.style.display = 'none';
        }

        this.textEl.textContent = beat.text ?? '';

        // Standing sprite (tap not needed on sprite itself)
        this.renderCharacter(speaker, mood);
    }

    private setBackground(bgId: string) {
        // Strip optional leading "bg-" — template allows either.
        const id = bgId.startsWith('bg-') ? bgId : `bg-${bgId}`;
        const url = `/assets/background/${id}.png`;

        // Probe with an image to detect 404 so we can keep the noir fallback
        const probe = new Image();
        probe.onload = () => {
            this.bgEl.classList.remove('story-bg-fallback');
            this.bgEl.style.backgroundImage = `url("${url}")`;
        };
        probe.onerror = () => {
            this.bgEl.classList.add('story-bg-fallback');
            this.bgEl.style.backgroundImage = '';
        };
        probe.src = url;
    }

    private renderCharacter(speaker: CharacterId | undefined, mood: string) {
        this.characterEl.replaceChildren();
        if (!speaker) return;

        // Right-align non-protagonist to imply confrontation staging
        const isRight = speaker !== 'apple';
        this.characterEl.classList.toggle('is-right', isRight);

        const img = document.createElement('img');
        const url = `/assets/character/${speaker}-${mood}.png`;
        let fellBack = false;
        const fallback = () => {
            if (fellBack) return;
            fellBack = true;
            this.characterEl.replaceChildren();
            const emojiBox = document.createElement('div');
            emojiBox.className = 'story-character-fallback';
            emojiBox.textContent = CHARACTER_EMOJI[speaker];
            emojiBox.setAttribute('aria-label', CHARACTER_NAME[speaker]);
            this.characterEl.appendChild(emojiBox);
        };
        img.onerror = fallback;
        img.alt = CHARACTER_NAME[speaker];
        img.src = url;
        this.characterEl.appendChild(img);
    }

    destroy() { this.el.remove(); }
}
