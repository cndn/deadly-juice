/**
 * 致命果汁 · Deadly Juice — per-act orders.
 *
 * One order per narrative act (act4 is pure epilogue, no board).
 * Act 3's goal (electric_blender) is special: it's built via the cross-chain
 * FINAL_COMBINE — we still represent the target as the top tier of
 * blender_power (motor) for uniformity. The board scene watches for the
 * final-combine output separately.
 */

import type { ActId, Order } from '../state/types';

export const ORDERS: Order[] = [
    {
        id: 'order_act1_microscope',
        actId: 'act1',
        label: 'Build a microscope',
        targetChainId: 'lens',
        targetTier: 4,
        description: "Lemon says the stain isn't tomato juice. Build a microscope and look closer.",
        // Act rewards scale per difficulty. Act 1 is the tutorial board
        // (4-tier chain, single origin) — modest payout. Acts 2 and 3
        // ramp up. Gems are a rare bonus on the final act.
        coinReward: 200,
    },
    {
        id: 'order_act2_hydraulic_shears',
        actId: 'act2',
        label: 'Forge hydraulic shears',
        targetChainId: 'tool',
        targetTier: 5,
        description: 'The padlocked trash hides a receipt. Rusty nail → wire → screwdriver → wrench → shears. Cut the lock.',
        coinReward: 350,
    },
    {
        id: 'order_act3_electric_blender',
        actId: 'act3',
        label: 'Assemble the blender',
        // NOTE: electric_blender is a goal object produced by FINAL_COMBINE,
        // not itself a chain item. For uniform Order typing we point at
        // motor (blender_power tier 4) — the board scene inspects
        // FINAL_COMBINE to detect the actual goal once both top-tier items
        // (motor + whirlwind_blade) exist.
        targetChainId: 'blender_power',
        targetTier: 4,
        description: 'Rage → spark → battery → generator → motor. Kitchen hardware → dull blade → sharp blade → whirlwind blade. Motor + whirlwind = blender.',
        coinReward: 600,
        gemReward: 3,
    },
];

/** Lookup the order for a given act. Returns null for act4 (no board). */
export function getOrderForAct(actId: ActId): Order | null {
    return ORDERS.find((o) => o.actId === actId) ?? null;
}
