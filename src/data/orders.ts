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
        label: '合成一台显微镜',
        targetChainId: 'lens',
        targetTier: 4,
        description: '柠檬说这印记的质感不像西红柿汁——得造一台显微镜，把领口那滴红色果汁看个透彻。',
        // Act rewards scale per difficulty. Act 1 is the tutorial board
        // (4-tier chain, single origin) — modest payout. Acts 2 and 3
        // ramp up. Gems are a rare bonus on the final act.
        coinReward: 200,
    },
    {
        id: 'order_act2_hydraulic_shears',
        actId: 'act2',
        label: '打造一把液压剪',
        targetChainId: 'tool',
        targetTier: 5,
        description: '香蕉扔进厨房垃圾桶的那张纸条被锁在保险罐里——锈钉、铁丝、螺丝刀、扳手……一路升级到液压剪，剪开它。',
        coinReward: 350,
    },
    {
        id: 'order_act3_electric_blender',
        actId: 'act3',
        label: '拼装一台电动榨汁机',
        // NOTE: electric_blender is a goal object produced by FINAL_COMBINE,
        // not itself a chain item. For uniform Order typing we point at
        // motor (blender_power tier 4) — the board scene inspects
        // FINAL_COMBINE to detect the actual goal once both top-tier items
        // (motor + whirlwind_blade) exist.
        targetChainId: 'blender_power',
        targetTier: 4,
        description: '苹果被逼到极限——把复仇怒火点成火花、一路升成马达，再把厨房五金磨成旋风刃。马达 + 旋风刃 = 电动榨汁机。',
        coinReward: 600,
        gemReward: 3,
    },
];

/** Lookup the order for a given act. Returns null for act4 (no board). */
export function getOrderForAct(actId: ActId): Order | null {
    return ORDERS.find((o) => o.actId === actId) ?? null;
}
