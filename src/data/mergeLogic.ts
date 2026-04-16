/**
 * 致命果汁 · Deadly Juice — pure merge-2 rules.
 *
 * Zero side effects, zero imports from PixiJS/DOM — just pure functions over
 * MergeItem / GoalItem values. Store.ts wires these to the runtime.
 */

import type { ChainId, MergeItem, GoalItem } from '../state/types';
import { CHAINS, FINAL_COMBINE, getMaxTier } from './mergeChains';

// ── Id generator ──────────────────────────────────────────────────────────
// Monotonic within a process. Deterministic enough for board state; if the
// game is ever saved/restored we bump off the max-id at load.

let _uid = 0;
function nextId(prefix: string): string {
    _uid += 1;
    return `${prefix}_${Date.now().toString(36)}_${_uid}`;
}

// ── Same-chain merge ──────────────────────────────────────────────────────

/** Two items can merge if: same chain, same tier, not already at goal tier. */
export function canMerge(a: MergeItem, b: MergeItem): boolean {
    if (a.id === b.id) return false;
    if (a.chainId !== b.chainId) return false;
    if (a.tier !== b.tier) return false;
    if (a.tier >= getMaxTier(a.chainId)) return false;
    return true;
}

/**
 * Produce the merged item (one tier up). Caller removes a and b and places the
 * returned item at a's coordinates. Returns null if the inputs do not merge.
 */
export function merge(a: MergeItem, b: MergeItem): MergeItem | null {
    if (!canMerge(a, b)) return null;
    return {
        id: nextId('item'),
        chainId: a.chainId,
        tier: a.tier + 1,
        x: a.x,
        y: a.y,
    };
}

// ── Cross-chain final combine (motor + whirlwind_blade) ───────────────────

/** True iff one of the inputs is motor (power t4) and the other is whirlwind_blade (blade t3). */
export function canFinalCombine(a: MergeItem, b: MergeItem): boolean {
    const { inputA, inputB } = FINAL_COMBINE;
    const matches = (m: MergeItem, spec: { chainId: ChainId; tier: number }): boolean =>
        m.chainId === spec.chainId && m.tier === spec.tier;
    return (
        (matches(a, inputA) && matches(b, inputB)) ||
        (matches(a, inputB) && matches(b, inputA))
    );
}

/** Produce the electric_blender goal item. Returns null if inputs do not qualify. */
export function finalCombine(a: MergeItem, b: MergeItem): GoalItem | null {
    if (!canFinalCombine(a, b)) return null;
    return {
        id: FINAL_COMBINE.output.itemId,
        label: FINAL_COMBINE.output.label,
    };
}

// ── Origin spawning ───────────────────────────────────────────────────────

/** Origin box ids — one per chain. Canonical names are `<chainId>_origin`. */
export type OriginId =
    | 'lens_origin'
    | 'tool_origin'
    | 'power_origin'
    | 'blade_origin';

const ORIGIN_TO_CHAIN: Record<OriginId, ChainId> = {
    lens_origin: 'lens',
    tool_origin: 'tool',
    power_origin: 'blender_power',
    blade_origin: 'blender_blade',
};

/** All valid origin ids (for exhaustive iteration). */
export const ORIGIN_IDS: readonly OriginId[] = Object.keys(ORIGIN_TO_CHAIN) as OriginId[];

/** Type guard for untrusted input. */
export function isOriginId(value: string): value is OriginId {
    return value in ORIGIN_TO_CHAIN;
}

/**
 * Spawn a fresh tier-1 item from an origin box click. Position is a placeholder
 * (0,0) — store.ts is responsible for placing it on an empty cell.
 */
export function spawnFromOrigin(originId: OriginId): MergeItem {
    const chainId = ORIGIN_TO_CHAIN[originId];
    const tier1 = CHAINS[chainId].tiers[0];
    return {
        id: nextId('item'),
        chainId,
        tier: tier1.tier,
        x: 0,
        y: 0,
    };
}
