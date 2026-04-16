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
}

export interface StoryBeat {
    kind: 'video' | 'dialog' | 'board';
    actId: ActId;
    /** For kind='video': the mp4 filename, e.g. 'act1.mp4'. */
    videoFile?: string;
    /** For kind='dialog': speaker character id (null = narrator/epilogue). */
    speakerId?: CharacterId;
    /** For kind='dialog': sprite mood variant (see CONTRACT.md moods). */
    mood?: string;
    /** For kind='dialog': zh-Hans line. */
    text?: string;
    /** For kind='dialog': background scene id (e.g. 'bg-kitchen'). */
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
    /** Which top-level screen is active. */
    screen: Screen;
    /** Which act is currently playing. */
    currentAct: ActId;
    /** Index into BEATS (flat list across all acts). */
    currentBeatIndex: number;
    /** Current act's board inventory (merge items + any goal items built). */
    inventory: BoardItem[];
    /** Act IDs that have been fully completed (goal item built). */
    completedActs: ActId[];
    /** Player energy — each spawn/merge action costs 1. */
    energy: number;
    /** Energy cap. */
    maxEnergy: number;
}
