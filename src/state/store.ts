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
 *
 * ── Persistence ────────────────────────────────────────────────────────────
 * The store auto-saves a *narrow* subset of state to `localStorage[STORAGE_KEY]`
 * on every emit, debounced to one write per `WRITE_DEBOUNCE_MS`. The
 * subset (see `PersistedV1`) intentionally excludes:
 *   - `screen`     — always boots to 'title' (resume flow handled elsewhere)
 *   - `inventory`  — per-act / per-board scratch state, re-seeded on entry
 *   - `maxEnergy`  — config, not user data
 * On boot the constructor hydrates from localStorage with try/catch — a
 * malformed blob logs and starts fresh, never crashes. Unknown extra
 * fields are tolerated so the schema can grow without breaking old saves.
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

const MAX_ENERGY = 30;
const STORAGE_KEY = 'dj:v1';
const WRITE_DEBOUNCE_MS = 200;

type Listener = (state: GameState) => void;

/**
 * Persisted shape (v1). Narrow subset of GameState — intentionally omits
 * transient fields. Schema is forward-compatible: unknown extra fields on
 * the loaded blob are ignored, missing fields fall back to defaults.
 */
interface PersistedV1 {
    currentAct: ActId;
    currentBeatIndex: number;
    completedActs: ActId[];
    coins: number;
    gems: number;
    energy: number;
}

// ── Store ─────────────────────────────────────────────────────────────────

class GameStore {
    private state: GameState = {
        screen: 'title',
        currentAct: 'act1',
        currentBeatIndex: 0,
        inventory: [],
        completedActs: [],
        coins: 0,
        gems: 0,
        energy: MAX_ENERGY,
        maxEnergy: MAX_ENERGY,
    };

    private listeners: Set<Listener> = new Set();
    private writeTimer: ReturnType<typeof setTimeout> | null = null;

    constructor() {
        this.hydrateFromStorage();
        // Self-subscribe so every state change schedules a debounced write.
        // The persistence listener is added *after* hydration so the act of
        // hydrating doesn't trigger an immediate write-back.
        this.listeners.add(() => this.scheduleWrite());
    }

    /** Public read-only view of the energy cap. */
    get maxEnergy(): number {
        return this.state.maxEnergy;
    }

    /**
     * Wipe persisted save and return state to boot defaults. Used by the
     * outro "Restart" button — without this, a reload would hydrate back
     * into `currentBeatIndex: BEATS.length` and the outro screen would
     * render again immediately, stranding the player in a restart loop.
     *
     * Clears `dj:v1` from localStorage synchronously (cancels any pending
     * debounced write), resets state to defaults, and emits once so
     * subscribers can re-render.
     */
    resetAll(): void {
        if (this.writeTimer) {
            clearTimeout(this.writeTimer);
            this.writeTimer = null;
        }
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch {
            // Private-mode / quota / no-storage environments: fall through.
            // The in-memory reset below is still effective.
        }
        this.state = {
            screen: 'title',
            currentAct: 'act1',
            currentBeatIndex: 0,
            inventory: [],
            completedActs: [],
            coins: 0,
            gems: 0,
            energy: MAX_ENERGY,
            maxEnergy: MAX_ENERGY,
        };
        this.emit();
    }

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
     * Move a merge item to a target cell (no merge, just reposition).
     * No-op if the id is unknown, if the cell is the item's current
     * position, or if the target cell is occupied by another item (the
     * drop handler should have routed that case to `swapItems` or
     * `mergeItems` instead).
     */
    moveItem(id: string, x: number, y: number): boolean {
        const idx = this.findMergeItemIndex(id);
        if (idx < 0) return false;
        const rec = this.state.inventory[idx] as { kind: 'merge'; item: MergeItem };
        if (rec.item.x === x && rec.item.y === y) return false;
        const occupied = this.state.inventory.some(
            (b) => b.kind === 'merge' && b.item.id !== id && b.item.x === x && b.item.y === y,
        );
        if (occupied) return false;
        this.state.inventory[idx] = {
            kind: 'merge',
            item: { ...rec.item, x, y },
        };
        this.emit();
        return true;
    }

    /**
     * Swap two merge items' cell positions. Used by the drop handler
     * when the player drags one item onto another that they can't
     * merge with (different chain, same chain at max tier, etc.).
     */
    swapItems(aId: string, bId: string): boolean {
        if (aId === bId) return false;
        const aIdx = this.findMergeItemIndex(aId);
        const bIdx = this.findMergeItemIndex(bId);
        if (aIdx < 0 || bIdx < 0) return false;
        const a = (this.state.inventory[aIdx] as { kind: 'merge'; item: MergeItem }).item;
        const b = (this.state.inventory[bIdx] as { kind: 'merge'; item: MergeItem }).item;
        this.state.inventory[aIdx] = { kind: 'merge', item: { ...a, x: b.x, y: b.y } };
        this.state.inventory[bIdx] = { kind: 'merge', item: { ...b, x: a.x, y: a.y } };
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

    // ── Currencies ────────────────────────────────────────────────────────

    /** Bump coins (no-op for non-positive amounts). */
    addCoins(amount: number): void {
        if (amount <= 0) return;
        this.state.coins += amount;
        this.emit();
    }

    /** Spend coins. Returns false if insufficient (state untouched). */
    spendCoins(amount: number): boolean {
        if (amount < 0) return false;
        if (this.state.coins < amount) return false;
        this.state.coins -= amount;
        this.emit();
        return true;
    }

    /** Bump gems (no-op for non-positive amounts). */
    addGems(amount: number): void {
        if (amount <= 0) return;
        this.state.gems += amount;
        this.emit();
    }

    // ── Energy ────────────────────────────────────────────────────────────

    /** Spend energy (returns false if insufficient — state untouched). */
    spendEnergy(amount: number): boolean {
        if (amount < 0) return false;
        if (this.state.energy < amount) return false;
        this.state.energy -= amount;
        this.emit();
        return true;
    }

    /**
     * Restore energy up to `maxEnergy`. Used by:
     *   - merge refunds (a successful merge gives back the spent unit)
     *   - daily login grant
     *   - rewarded ads
     * Caps at `maxEnergy` — never overflows.
     */
    refundEnergy(amount: number): void {
        if (amount <= 0) return;
        const next = Math.min(this.state.maxEnergy, this.state.energy + amount);
        if (next === this.state.energy) return;
        this.state.energy = next;
        this.emit();
    }

    // ── Persistence ───────────────────────────────────────────────────────

    /**
     * Read `dj:v1` from localStorage and merge the persisted subset into
     * `this.state`. Tolerates: missing key, parse errors, unknown extra
     * fields, missing expected fields. Logs and continues on failure —
     * never throws. Runs once from constructor *before* the persistence
     * listener is registered, so hydration itself does not trigger a write.
     */
    private hydrateFromStorage(): void {
        if (typeof localStorage === 'undefined') return;
        let raw: string | null;
        try {
            raw = localStorage.getItem(STORAGE_KEY);
        } catch (err) {
            // Private mode / quota / disabled — skip persistence entirely.
            console.warn('[store] localStorage read failed; starting fresh', err);
            return;
        }
        if (!raw) return;

        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch (err) {
            console.warn('[store] save blob unparseable; starting fresh', err);
            return;
        }
        if (!parsed || typeof parsed !== 'object') return;

        // Field-by-field validation. Anything that fails its check is
        // silently dropped (fall back to default). Unknown fields ignored.
        const p = parsed as Record<string, unknown>;

        if (isActId(p.currentAct)) {
            this.state.currentAct = p.currentAct;
        }
        if (typeof p.currentBeatIndex === 'number' && Number.isFinite(p.currentBeatIndex)) {
            // Clamp to valid range so a stale save can't OOB the BEATS array.
            const idx = Math.max(0, Math.min(BEATS.length, Math.floor(p.currentBeatIndex)));
            this.state.currentBeatIndex = idx;
        }
        if (Array.isArray(p.completedActs)) {
            this.state.completedActs = p.completedActs.filter(isActId);
        }
        if (typeof p.coins === 'number' && Number.isFinite(p.coins)) {
            this.state.coins = Math.max(0, Math.floor(p.coins));
        }
        if (typeof p.gems === 'number' && Number.isFinite(p.gems)) {
            this.state.gems = Math.max(0, Math.floor(p.gems));
        }
        if (typeof p.energy === 'number' && Number.isFinite(p.energy)) {
            this.state.energy = Math.max(
                0,
                Math.min(this.state.maxEnergy, Math.floor(p.energy)),
            );
        }
    }

    /** Debounced write — coalesces bursts of emits (e.g. during a merge cascade). */
    private scheduleWrite(): void {
        if (typeof localStorage === 'undefined') return;
        if (this.writeTimer !== null) return;
        this.writeTimer = setTimeout(() => {
            this.writeTimer = null;
            this.writeNow();
        }, WRITE_DEBOUNCE_MS);
    }

    private writeNow(): void {
        const blob: PersistedV1 = {
            currentAct: this.state.currentAct,
            currentBeatIndex: this.state.currentBeatIndex,
            completedActs: [...this.state.completedActs],
            coins: this.state.coins,
            gems: this.state.gems,
            energy: this.state.energy,
        };
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(blob));
        } catch (err) {
            // Quota exceeded / private mode — log once per failure, don't throw.
            console.warn('[store] localStorage write failed', err);
        }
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

// ── Type guards ────────────────────────────────────────────────────────────

const ACT_IDS: readonly ActId[] = ['act1', 'act2', 'act3', 'act4'] as const;

function isActId(value: unknown): value is ActId {
    return typeof value === 'string' && (ACT_IDS as readonly string[]).includes(value);
}

// ── Singleton ─────────────────────────────────────────────────────────────

export const store = new GameStore();
