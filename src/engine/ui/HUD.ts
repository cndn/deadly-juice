/**
 * HUD — top-of-screen energy bolt + act-progress bar (DOM-based).
 *
 * Renders as a pill over scenes. Pass acts/currentActId at mount,
 * update energy via setEnergy(n, max), update progress via setActProgress(i, total).
 */

export interface HudOptions {
    energy?: number;
    maxEnergy?: number;
    /** 0-based index of current act */
    actIndex?: number;
    /** total acts for progress bar */
    actTotal?: number;
}

export class HUD {
    el: HTMLDivElement;
    private energyEl: HTMLSpanElement;
    private progressFillEl: HTMLDivElement;
    private options: Required<HudOptions>;

    constructor(options: HudOptions = {}) {
        this.options = {
            energy: options.energy ?? 0,
            maxEnergy: options.maxEnergy ?? 0,
            actIndex: options.actIndex ?? 0,
            actTotal: options.actTotal ?? 1,
        };

        this.el = document.createElement('div');
        this.el.className = 'hud';

        const energyWrap = document.createElement('div');
        energyWrap.className = 'hud-energy';
        energyWrap.innerHTML = '<span aria-hidden="true">⚡</span>';
        this.energyEl = document.createElement('span');
        energyWrap.appendChild(this.energyEl);
        this.el.appendChild(energyWrap);

        const progress = document.createElement('div');
        progress.className = 'hud-progress';
        this.progressFillEl = document.createElement('div');
        this.progressFillEl.className = 'hud-progress-fill';
        progress.appendChild(this.progressFillEl);
        this.el.appendChild(progress);

        this.refresh();
    }

    setEnergy(value: number, max?: number) {
        this.options.energy = value;
        if (typeof max === 'number') this.options.maxEnergy = max;
        this.refresh();
    }

    setActProgress(actIndex: number, actTotal: number) {
        this.options.actIndex = actIndex;
        this.options.actTotal = Math.max(1, actTotal);
        this.refresh();
    }

    refresh() {
        const { energy, actIndex, actTotal } = this.options;
        this.energyEl.textContent = String(energy);
        const pct = Math.min(1, Math.max(0, (actIndex + 1) / actTotal));
        this.progressFillEl.style.width = `${pct * 100}%`;
    }

    destroy() { this.el.remove(); }
}
