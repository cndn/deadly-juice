/**
 * Sound — zero-asset WebAudio engine for 致命果汁 / Deadly Juice.
 *
 * Pure synthesized SFX using OscillatorNode + GainNode envelopes.
 * No fetch, no decodeAudioData, no MP3 files required.
 *
 * Mute state persists to `localStorage['dj:muted']` and is hydrated
 * on construction. While muted every play* method short-circuits to
 * a no-op and never starts the AudioContext.
 *
 * The AudioContext is lazily created on the first non-muted call,
 * but `init()` should be invoked from a user-gesture handler (e.g.
 * the title screen's start button) so the context is unlocked on
 * iOS Safari.
 *
 * Usage:
 *   import { sound } from './engine/audio/Sound';
 *   sound.init();              // call once from a user gesture
 *   sound.playMerge(2);        // ascending chime, tier 2
 *   sound.setMuted(true);      // persist + silence
 */

const MUTED_STORAGE_KEY = 'dj:muted';

export class Sound {
    private ctx: AudioContext | null = null;
    private master: GainNode | null = null;
    private muted: boolean;

    constructor() {
        this.muted = this.readMutedFromStorage();
    }

    // ─── Public API ──────────────────────────────────────────────────

    /**
     * Resume the AudioContext on a user gesture. Safe to call repeatedly.
     * No-op when muted (we never spin up the context unnecessarily).
     */
    init(): void {
        if (this.muted) return;
        const ctx = this.ensureCtx();
        if (ctx.state === 'suspended') {
            // Fire-and-forget: resume returns a promise but iOS only requires
            // it to be invoked from a gesture, not awaited.
            void ctx.resume();
        }
    }

    /** Short square-wave click 80→140 Hz over 60 ms. Origin-button + empty-cell feedback. */
    playTap(): void {
        if (this.muted) return;
        const ctx = this.ensureCtx();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'square';
        osc.frequency.setValueAtTime(80, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.18, now + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

        osc.connect(gain).connect(this.getMaster());
        osc.start(now);
        osc.stop(now + 0.08);
    }

    /**
     * Ascending chime — base 440 Hz, +100 cents per tier above 2.
     * Tier 2 → 440 Hz, tier 3 → ~466 Hz, tier 4 → ~494 Hz, etc.
     * Triangle wave with a 120 ms ADSR envelope, plus a 2× harmonic
     * for a richer bell tone.
     */
    playMerge(tier: number): void {
        if (this.muted) return;
        const ctx = this.ensureCtx();
        const now = ctx.currentTime;

        // 100 cents per tier above 2.  Math.pow(2, semitones/12) -> ratio.
        const semitonesAbove440 = Math.max(0, tier - 2);
        const fundamental = 440 * Math.pow(2, semitonesAbove440 / 12);

        this.spawnBell(fundamental, now, 0.18);
        this.spawnBell(fundamental * 2, now, 0.09);
    }

    /** Two-tone "blip" 880 → 1320 Hz over 80 ms. Reward flyoff. */
    playCoin(): void {
        if (this.muted) return;
        const ctx = this.ensureCtx();
        const now = ctx.currentTime;

        // Tone 1 — 880 Hz, first 40 ms
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(880, now);
        gain1.gain.setValueAtTime(0.0001, now);
        gain1.gain.exponentialRampToValueAtTime(0.22, now + 0.005);
        gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        osc1.connect(gain1).connect(this.getMaster());
        osc1.start(now);
        osc1.stop(now + 0.05);

        // Tone 2 — 1320 Hz, kicks in at 40 ms
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        const t2 = now + 0.04;
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(1320, t2);
        gain2.gain.setValueAtTime(0.0001, t2);
        gain2.gain.exponentialRampToValueAtTime(0.22, t2 + 0.005);
        gain2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.045);
        osc2.connect(gain2).connect(this.getMaster());
        osc2.start(t2);
        osc2.stop(t2 + 0.05);
    }

    /** Buzzy 110 Hz square, 180 ms. Invalid drops / out of energy. */
    playError(): void {
        if (this.muted) return;
        const ctx = this.ensureCtx();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'square';
        osc.frequency.setValueAtTime(110, now);
        // Slight downward wobble for a "nope" feel.
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.18);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.22, now + 0.01);
        gain.gain.setValueAtTime(0.22, now + 0.14);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

        osc.connect(gain).connect(this.getMaster());
        osc.start(now);
        osc.stop(now + 0.2);
    }

    /** Persist + apply mute state. */
    setMuted(m: boolean): void {
        this.muted = m;
        try {
            localStorage.setItem(MUTED_STORAGE_KEY, m ? '1' : '0');
        } catch {
            // localStorage may be unavailable (private mode, sandboxed iframe);
            // muting still applies for this session.
        }
        if (this.master) {
            // Snap to silence when muted; restore unity gain on unmute.
            this.master.gain.value = m ? 0 : 1;
        }
    }

    getMuted(): boolean {
        return this.muted;
    }

    /**
     * Placeholder for routing voice audio out of the cutscene <video>
     * element through WebAudio so it can have an independent volume
     * channel from the SFX bus.  Will use createMediaElementSource +
     * a dedicated voice GainNode.  No-op for now.
     */
    playVoiceFromVideo(_videoEl: HTMLVideoElement): void {
        // TODO: tap MediaElementAudioSourceNode off videoEl, route through
        // a dedicated voice GainNode for independent volume control.
    }

    // ─── Internals ───────────────────────────────────────────────────

    private ensureCtx(): AudioContext {
        if (!this.ctx) {
            // Some browsers (Safari < 14) only expose webkitAudioContext.
            type AudioContextCtor = typeof AudioContext;
            type WindowWithWebkit = Window & {
                webkitAudioContext?: AudioContextCtor;
            };
            const w = window as WindowWithWebkit;
            const Ctor: AudioContextCtor = window.AudioContext ?? w.webkitAudioContext!;
            this.ctx = new Ctor();
            const master = this.ctx.createGain();
            master.gain.value = this.muted ? 0 : 1;
            master.connect(this.ctx.destination);
            this.master = master;
        }
        return this.ctx;
    }

    private getMaster(): GainNode {
        // ensureCtx() always sets master alongside ctx.
        if (!this.master) this.ensureCtx();
        return this.master!;
    }

    /** Triangle-wave bell with 120 ms ADSR envelope. */
    private spawnBell(freq: number, startAt: number, peakGain: number): void {
        const ctx = this.ensureCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, startAt);

        // ADSR: 8 ms attack, 30 ms decay to 60% sustain, hold to 90 ms, 30 ms release
        const attack = startAt + 0.008;
        const decay = startAt + 0.038;
        const sustainEnd = startAt + 0.09;
        const release = startAt + 0.12;
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(peakGain, attack);
        gain.gain.exponentialRampToValueAtTime(peakGain * 0.6, decay);
        gain.gain.setValueAtTime(peakGain * 0.6, sustainEnd);
        gain.gain.exponentialRampToValueAtTime(0.0001, release);

        osc.connect(gain).connect(this.getMaster());
        osc.start(startAt);
        osc.stop(release + 0.01);
    }

    private readMutedFromStorage(): boolean {
        try {
            return localStorage.getItem(MUTED_STORAGE_KEY) === '1';
        } catch {
            return false;
        }
    }
}

export const sound: Sound = new Sound();
