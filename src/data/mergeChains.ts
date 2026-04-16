/**
 * 致命果汁 · Deadly Juice — merge chain definitions.
 *
 * Four chains per CONTRACT.md:
 *   - lens            (Act 1 goal: microscope, tier 4)
 *   - tool            (Act 2 goal: hydraulic_shears, tier 5)
 *   - blender_power   (Act 3 sub-chain A: spark → motor)
 *   - blender_blade   (Act 3 sub-chain B: dull_blade → whirlwind_blade)
 *
 * Plus the Act 3 final combine:
 *   motor (blender_power t4) + whirlwind_blade (blender_blade t3) → electric_blender
 *
 * `electric_blender` is a GoalItem, not a chain tier — it cannot be merged further.
 */

import type { ChainId } from '../state/types';

export interface ChainTier {
    tier: number;
    /** Stable item id (e.g. 'glass_shard'). Unique within a chain. */
    itemId: string;
    /** zh-Hans display label. */
    label: string;
}

export interface ChainDef {
    id: ChainId;
    /** zh-Hans chain title. */
    label: string;
    /** zh-Hans origin-box label (the clickable spawner in the UI). */
    originLabel: string;
    /** The item id that the origin click produces (always tier 1 of this chain). */
    originItemId: string;
    tiers: ChainTier[];
}

export const CHAINS: Record<ChainId, ChainDef> = {
    // ── Act 1: lens chain — goal = microscope ──────────────────────────────
    lens: {
        id: 'lens',
        label: '显微镜链',
        originLabel: '杂物箱',
        originItemId: 'glass_shard',
        tiers: [
            { tier: 1, itemId: 'glass_shard', label: '玻璃碎片' },
            { tier: 2, itemId: 'convex_lens', label: '凸透镜' },
            { tier: 3, itemId: 'reading_glasses', label: '老花镜' },
            { tier: 4, itemId: 'microscope', label: '显微镜' },
        ],
    },

    // ── Act 2: tool chain — goal = hydraulic shears ────────────────────────
    tool: {
        id: 'tool',
        label: '工具链',
        originLabel: '工具箱',
        originItemId: 'rusty_nail',
        tiers: [
            { tier: 1, itemId: 'rusty_nail', label: '锈钉' },
            { tier: 2, itemId: 'wire', label: '铁丝' },
            { tier: 3, itemId: 'screwdriver', label: '螺丝刀' },
            { tier: 4, itemId: 'wrench', label: '扳手' },
            { tier: 5, itemId: 'hydraulic_shears', label: '液压剪' },
        ],
    },

    // ── Act 3 sub-chain A: power (rage) ───────────────────────────────────
    blender_power: {
        id: 'blender_power',
        label: '动力链 · 复仇怒火',
        originLabel: '复仇怒火',
        originItemId: 'spark',
        tiers: [
            { tier: 1, itemId: 'spark', label: '火花' },
            { tier: 2, itemId: 'battery', label: '电池' },
            { tier: 3, itemId: 'generator', label: '发电机' },
            { tier: 4, itemId: 'motor', label: '马达' },
        ],
    },

    // ── Act 3 sub-chain B: blade (kitchen hardware) ───────────────────────
    blender_blade: {
        id: 'blender_blade',
        label: '刀刃链 · 厨房五金',
        originLabel: '厨房五金',
        originItemId: 'dull_blade',
        tiers: [
            { tier: 1, itemId: 'dull_blade', label: '钝刀片' },
            { tier: 2, itemId: 'sharp_blade', label: '利刃' },
            { tier: 3, itemId: 'whirlwind_blade', label: '旋风刃' },
        ],
    },
};

// ── Final cross-chain combine (Act 3 goal) ─────────────────────────────────

export interface FinalCombineDef {
    /** Chain A input: top tier of blender_power. */
    inputA: { chainId: ChainId; tier: number; itemId: string };
    /** Chain B input: top tier of blender_blade. */
    inputB: { chainId: ChainId; tier: number; itemId: string };
    /** Resulting goal item (not a chain tier). */
    output: { itemId: string; label: string };
}

export const FINAL_COMBINE: FinalCombineDef = {
    inputA: { chainId: 'blender_power', tier: 4, itemId: 'motor' },
    inputB: { chainId: 'blender_blade', tier: 3, itemId: 'whirlwind_blade' },
    output: { itemId: 'electric_blender', label: '电动榨汁机' },
};

// ── Helpers ────────────────────────────────────────────────────────────────

export interface TierInfo {
    itemId: string;
    label: string;
    /** CDN/public path for the sprite. See CONTRACT.md §Asset paths. */
    spritePath: string;
}

export function getTierInfo(chainId: ChainId, tier: number): TierInfo | null {
    const chain = CHAINS[chainId];
    if (!chain) return null;
    const tierDef = chain.tiers.find((t) => t.tier === tier);
    if (!tierDef) return null;
    return {
        itemId: tierDef.itemId,
        label: tierDef.label,
        spritePath: `/assets/item/${chainId}-${tierDef.itemId}.png`,
    };
}

/** Max tier for a chain (the goal tier). */
export function getMaxTier(chainId: ChainId): number {
    const chain = CHAINS[chainId];
    return chain.tiers[chain.tiers.length - 1].tier;
}

/** All chain ids. */
export const CHAIN_IDS: readonly ChainId[] = Object.keys(CHAINS) as ChainId[];
