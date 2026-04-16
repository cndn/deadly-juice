/**
 * Toast — transient bottom notification (DOM-based).
 * Attaches its layer under the phone frame; multiple toasts stack.
 */

export type ToastType = 'info' | 'success' | 'danger';

export class Toast {
    el: HTMLDivElement;
    private timers = new Set<number>();

    constructor() {
        this.el = document.createElement('div');
        this.el.className = 'toast-layer';
    }

    mount(parent: HTMLElement) {
        parent.appendChild(this.el);
    }

    show(text: string, type: ToastType = 'info', durationMs = 2200) {
        const toast = document.createElement('div');
        toast.className = `toast is-${type}`;
        toast.textContent = text;
        this.el.appendChild(toast);

        const leaveAt = window.setTimeout(() => {
            toast.classList.add('is-leaving');
            const removeAt = window.setTimeout(() => {
                toast.remove();
                this.timers.delete(removeAt);
            }, 260);
            this.timers.add(removeAt);
            this.timers.delete(leaveAt);
        }, durationMs);
        this.timers.add(leaveAt);
    }

    destroy() {
        for (const t of this.timers) clearTimeout(t);
        this.timers.clear();
        this.el.remove();
    }
}
