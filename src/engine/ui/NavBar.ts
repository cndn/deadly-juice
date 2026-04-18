/**
 * NavBar — top-right skip/back button (DOM-based).
 *
 * Small, positioned over whatever scene is active. Exposes:
 *   new NavBar({ onBack, onSkip }).mount(parent)
 * Individual handlers can be null to hide that button.
 */

export interface NavBarOptions {
    onBack?: (() => void) | null;
    onSkip?: (() => void) | null;
    /** Label for back — defaults to "Back". */
    backLabel?: string;
    /** Label for skip — defaults to "Skip". */
    skipLabel?: string;
}

export class NavBar {
    el: HTMLDivElement;
    private backBtn: HTMLButtonElement | null = null;
    private skipBtn: HTMLButtonElement | null = null;

    constructor(options: NavBarOptions) {
        this.el = document.createElement('div');
        this.el.style.display = 'flex';
        this.el.style.gap = '6px';
        this.el.style.marginLeft = 'auto';

        if (options.onBack) {
            this.backBtn = document.createElement('button');
            this.backBtn.type = 'button';
            this.backBtn.className = 'navbar-btn';
            this.backBtn.textContent = options.backLabel ?? 'Back';
            this.backBtn.addEventListener('click', options.onBack);
            this.el.appendChild(this.backBtn);
        }

        if (options.onSkip) {
            this.skipBtn = document.createElement('button');
            this.skipBtn.type = 'button';
            this.skipBtn.className = 'navbar-btn';
            this.skipBtn.textContent = options.skipLabel ?? 'Skip';
            this.skipBtn.addEventListener('click', options.onSkip);
            this.el.appendChild(this.skipBtn);
        }
    }

    destroy() { this.el.remove(); }
}
