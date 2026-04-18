/**
 * 致命果汁 · Deadly Juice — game state store.
 *
 * Vanilla-TS event-emitter store. No framework, no PixiJS, no DOM — just
 * pure state + reducers over the types defined in ./types. UI layers
 * subscribe via `store.subscribe(fn)` and call actions to advance state.
 *
 * Invalid actions (merging two incompatible items, removing an unknown id,
 * etc.) return `false` rather than throwing — the UI can silently ignore
 * them or play a "nope" sfx.
 */

import type {
    ActId,
    BoardItem,
    GameState,
    MergeItem,
    Screen,
} from './types';
import { BEATS, firstBeatOfAct } from '../data/story';
import {
    canFinalCombine,
    canMerge,
    finalCombine,
    merge as mergeItems,
} from '../data/mergeLogic';

// ── Config ────────────────────────────────────────────────────────────────

const MAX_ENERGY = 100;

type Listener = (state: GameState) => void;

// ── Store ─────────────────────────────────────────────────────────────────

class GameStore {
    private state: GameState = {
        screen: 'title',
        currentAct: 'act1',
        currentBeatIndex: 0,
        inventory: [],
        completedActs: [],
        energy: MAX_ENERGY,
        maxEnergy: MAX_ENERGY,
    };

    private listeners: Set<Listener> = new Set();

    // ── Read ──────────────────────────────────────────────────────────────

    getState(): GameState {
        // Structured clone to prevent external mutation. Plain JSON round-trip
        // is enough because GameState is a plain-data tree.
        return JSON.parse(JSON.stringify(this.state)) as GameState;
    }

    subscribe(fn: Listener): void {
        this.listeners.add(fn);
    }

    unsubscribe(fn: Listener): void {
        this.listeners.delete(fn);
    }

    private emit(): void {
        const snapshot = this.getState();
        for (const fn of this.listeners) fn(snapshot);
    }

    // ── Screen / narrative ────────────────────────────────────────────────

    setScreen(screen: Screen): void {
        if (this.state.screen === screen) return;
        this.state.screen = screen;
        this.emit();
    }

    /**
     * Advance to the next story beat. Returns false at end of BEATS, but
     * still moves the index past the last beat and emits once — otherwise
     * the outro renderer (which triggers on `!BEATS[currentBeatIndex]`)
     * never runs, leaving the last video as the terminal screen.
     */
    advanceBeat(): boolean {
        const current = this.state.currentBeatIndex;
        const next = current + 1;
        if (next >= BEATS.length) {
            // Past the last beat. Make the transition observable exactly once.
            if (current < BEATS.length) {
                this.state.currentBeatIndex = BEATS.length;
                this.emit();
            }
            return false;
        }
        this.state.currentBeatIndex = next;
        const beat = BEATS[next];
        this.state.currentAct = beat.actId;
        this.emit();
        return true;
    }

    /** Jump to the first beat of an act (used after a board is finished). */
    jumpToAct(actId: ActId): void {
        this.state.currentAct = actId;
        this.state.currentBeatIndex = firstBeatOfAct(actId);
        this.emit();
    }

    /** Enter merge-board mode for a given act. Clears per-act inventory. */
    startBoard(actId: ActId): void {
        this.state.currentAct = actId;
        this.state.screen = 'board';
        this.state.inventory = [];
        this.emit();
    }

    /**
     * Mark an act complete and transition back to story mode. Idempotent —
     * calling twice for the same act is a no-op.
     */
    finishAct(actId: ActId): void {
        if (!this.state.completedActs.includes(actId)) {
            this.state.completedActs.push(actId);
        }
        this.state.screen = 'story';
        // Advance past the board beat so the UI renders the next act's video.
        const beat = BEATS[this.state.currentBeatIndex];
        if (beat && beat.kind === 'board') this.advanceBeat();
        this.emit();
    }

    // ── Inventory (per-act board items) ───────────────────────────────────

    /** Add a merge item OR a goal item to the board. */
    addItem(item: BoardItem): boolean {
        // Defensive: refuse a duplicate id on a merge item.
        if (item.kind === 'merge') {
            const dupe = this.state.inventory.some(
                (b) => b.kind === 'merge' && b.item.id === item.item.id,
            );
            if (dupe) return false;
        }
        this.state.inventory.push(item);
        this.emit();
        return true;
    }

    /** Remove a merge item by its instance id. Returns false if not present. */
    removeItem(id: string): boolean {
        const before = this.state.inventory.length;
        this.state.inventory = this.state.inventory.filter(
            (b) => !(b.kind === 'merge' && b.item.id === id),
        );
        if (this.state.inventory.length === before) return false;
        this.emit();
        return true;
    }

    /**
     * Attempt to merge two board items.
     *
     * Handles both cases:
     *   - same-chain merge (e.g. glass_shard + glass_shard → convex_lens)
     *   - final cross-chain combine (motor + whirlwind_blade → electric_blender)
     *
     * Returns true on success, false if the pair does not form a legal merge
     * or either id is not in the current inventory.
     */
    mergeItems(aId: string, bId: string): boolean {
        if (aId === bId) return false;
        const aIdx = this.findMergeItemIndex(aId);
        const bIdx = this.findMergeItemIndex(bId);
        if (aIdx < 0 || bIdx < 0) return false;

        const a = (this.state.inventory[aIdx] as { kind: 'merge'; item: MergeItem }).item;
        const b = (this.state.inventory[bIdx] as { kind: 'merge'; item: MergeItem }).item;

        // Prefer same-chain merge; fall back to cross-chain final combine.
        if (canMerge(a, b)) {
            const merged = mergeItems(a, b);
            if (!merged) return false;
            this.replacePair(aIdx, bIdx, { kind: 'merge', item: merged });
            this.emit();
            return true;
        }

        if (canFinalCombine(a, b)) {
            const goal = finalCombine(a, b);
            if (!goal) return false;
            this.replacePair(aIdx, bIdx, {
                kind: 'goal',
                item: goal,
                x: a.x,
                y: a.y,
            });
            this.emit();
            return true;
        }

        return false;
    }

    // ── Energy ────────────────────────────────────────────────────────────

    /** Spend energy (returns false if insufficient). */
    spendEnergy(amount: number): boolean {
        if (amount < 0) return false;
        if (this.state.energy < amount) return false;
        this.state.energy -= amount;
        this.emit();
        return true;
    }

    /** Restore energy up to maxEnergy. */
    refillEnergy(amount: number): void {
        if (amount <= 0) return;
        this.state.energy = Math.min(this.state.maxEnergy, this.state.energy + amount);
        this.emit();
    }

    // ── Internal helpers ──────────────────────────────────────────────────

    private findMergeItemIndex(id: string): number {
        return this.state.inventory.findIndex(
            (b) => b.kind === 'merge' && b.item.id === id,
        );
    }

    private replacePair(aIdx: number, bIdx: number, replacement: BoardItem): void {
        // Remove both original items (high index first so the low index stays valid),
        // then append the replacement.
        const [lo, hi] = aIdx < bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
        this.state.inventory.splice(hi, 1);
        this.state.inventory.splice(lo, 1);
        this.state.inventory.push(replacement);
    }
}

// ── Singleton ─────────────────────────────────────────────────────────────

export const store = new GameStore();
