/**
 * 致命果汁 · Deadly Juice — shared types.
 *
 * Single source of truth for all game types. No framework dependency.
 * Contract-defined types (CharacterId, ActId, ChainId, MergeItem, Order,
 * StoryBeat) match CONTRACT.md verbatim. The remaining types are runtime
 * state — owned by store.ts.
 */

// ── Contract types (MUST match CONTRACT.md) ────────────────────────────────

export type CharacterId = 'apple' | 'banana' | 'cherry' | 'lemon';

export type ActId = 'act1' | 'act2' | 'act3' | 'act4';

export type ChainId = 'lens' | 'tool' | 'blender_power' | 'blender_blade';

export interface MergeItem {
    /** Unique instance id (runtime-generated, not the chain item id). */
    id: string;
    chainId: ChainId;
    tier: number;
    /** Grid column (0-indexed). */
    x: number;
    /** Grid row (0-indexed). */
    y: number;
}

export interface Order {
    id: string;
    actId: ActId;
    /** zh-Hans display name. */
    label: string;
    targetChainId: ChainId;
    targetTier: number;
    /** zh-Hans in-narrative description. */
    description: string;
    /**
     * Coins awarded on order completion. Optional — omit / 0 means no payout.
     * Wired through by the board scene calling `store.addCoins(order.coinReward)`
     * once the goal item appears in inventory.
     */
    coinReward?: number;
    /** Gems awarded on order completion (optional). */
    gemReward?: number;
}

export interface StoryBeat {
    /**
     * `'video'` — a Seedance 2.0 shot (current format, see
     *   `src/data/videos.ts §SHOTS`).
     * `'dialog'` — legacy static dialog card. Retained for backwards
     *   compat with save states / QA tools; no beat in BEATS uses this
     *   after the viral short-drama rewrite.
     * `'board'` — merge-board handoff.
     */
    kind: 'video' | 'dialog' | 'board';
    actId: ActId;
    /**
     * For kind='video': the mp4 filename, e.g. `s1_arrival.mp4`. One file
     * per shot after the per-shot rewrite (see `src/data/videos.ts`).
     */
    videoFile?: string;
    /** For kind='dialog' (legacy): speaker character id (null = narrator). */
    speakerId?: CharacterId;
    /** For kind='dialog' (legacy): sprite mood variant (see CONTRACT.md moods). */
    mood?: string;
    /**
     * zh-Hans caption.
     *   - kind='video': subtitle overlay rendered above the video frame
     *     by the player (never burned in).
     *   - kind='dialog' (legacy): the dialog line itself.
     */
    text?: string;
    /**
     * Background scene id (e.g. `'bg-kitchen'`). Used by the dialog
     * renderer for the static backdrop, and as an optional hint for
     * video-beat overlays / fallback frames.
     */
    background?: string;
}

// ── Extension types (owned by this package) ────────────────────────────────

/** A "goal object" created from cross-chain combine — not itself a chain item. */
export interface GoalItem {
    /** Goal-item id, e.g. 'electric_blender'. Not a chainId. */
    id: string;
    /** zh-Hans display label. */
    label: string;
}

/** Merge board item OR a final goal object (the latter is un-mergeable). */
export type BoardItem =
    | { kind: 'merge'; item: MergeItem }
    | { kind: 'goal'; item: GoalItem; x: number; y: number };

/** Top-level screen router state. */
export type Screen = 'title' | 'story' | 'board' | 'outro';

/** Running game state. */
export interface GameState {
    /** Which top-level screen is active. NOT persisted — always boots to title. */
    screen: Screen;
    /** Which act is currently playing. */
    currentAct: ActId;
    /** Index into BEATS (flat list across all acts). */
    currentBeatIndex: number;
    /**
     * Current act's board inventory (merge items + any goal items built).
     * NOT persisted — per-act, transient. Re-seeded on each `startBoard`.
     */
    inventory: BoardItem[];
    /** Act IDs that have been fully completed (goal item built). */
    completedActs: ActId[];
    /** Soft currency — earned from order completion / merges. */
    coins: number;
    /** Hard currency — earned from chapter completions / IAP / ad rewards. */
    gems: number;
    /** Player energy — each spawn/merge action costs 1. */
    energy: number;
    /** Energy cap. */
    maxEnergy: number;
}
