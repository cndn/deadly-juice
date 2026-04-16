/**
 * 致命果汁 · Deadly Juice — story beats (flat list across all 4 acts).
 *
 * As of the viral short-drama rewrite, every narrative beat is a single
 * Seedance 2.0 video shot (3–6 s). What used to be a dialog beat is now a
 * `kind: 'video'` beat whose `text` field carries the zh-Hans subtitle,
 * rendered as an overlay by the player (never burned into the video).
 *
 * The old 4 act-level videos (`act1.mp4`…`act4.mp4`) are gone — replaced
 * by the ~20-entry per-shot set declared in `src/data/videos.ts`. Each
 * shot's `shotId` is the stem of its mp4 filename (`s1_arrival.mp4` etc.).
 *
 * Structure per act: video shots … → `board` beat (goal item). Act 4 is
 * a pure epilogue — no board, just the closing reels.
 *
 * `kind: 'dialog'` is retained on `StoryBeat` for backwards compatibility
 * but no beat uses it any more. The renderer keeps its dialog branch so
 * older save states / QA tools don't break.
 */

import type { ActId, StoryBeat } from '../state/types';
import { SHOTS } from './videos';

// Index-by-shotId so the beats list stays declarative and can't drift out
// of sync with the Seedance manifest. If a shotId is mistyped the lookup
// throws at module load — failure is loud.
const SHOT_BY_ID = new Map(SHOTS.map((s) => [s.shotId, s]));

function shot(shotId: string, overrides: Partial<StoryBeat> = {}): StoryBeat {
    const s = SHOT_BY_ID.get(shotId);
    if (!s) throw new Error(`story.ts: unknown shotId '${shotId}'`);
    return {
        kind: 'video',
        actId: s.actId,
        videoFile: s.file,
        // Use the Seedance subtitle (zh-Hans) as the caption text. Player
        // overlays it above the video frame.
        ...(s.subtitle !== undefined ? { text: s.subtitle } : {}),
        ...(s.setting ? { background: s.setting } : {}),
        ...overrides,
    };
}

export const BEATS: StoryBeat[] = [
    // ═══════════════════════════════════════════════════════════════════════
    // Act 1 — 领口的可疑红印
    // ═══════════════════════════════════════════════════════════════════════
    shot('s1_arrival'),
    shot('s2_apple_confronts'),
    shot('s3_banana_lie'),
    shot('s4_banana_flee'),
    shot('s5_lemon_verdict'),
    // → board: build microscope (lens tier 4)
    { kind: 'board', actId: 'act1' },

    // ═══════════════════════════════════════════════════════════════════════
    // Act 2 — 垃圾桶里的秘密
    // ═══════════════════════════════════════════════════════════════════════
    shot('s6_microscope_reveal'),
    shot('s7_apple_tears'),
    shot('s8_lemon_plan'),
    shot('s9_apple_sprint'),
    // → board: build hydraulic shears (tool tier 5)
    { kind: 'board', actId: 'act2' },

    // ═══════════════════════════════════════════════════════════════════════
    // Act 3 — 捉奸在"盘"
    // ═══════════════════════════════════════════════════════════════════════
    shot('s10_lock_cut'),
    shot('s11_receipt'),
    shot('s12_transformation'),
    shot('s13_door_kick'),
    shot('s14_cherry_taunt'),
    shot('s15_banana_snap'),
    shot('s16_apple_vow'),
    // → board: build electric blender (motor + whirlwind_blade → electric_blender)
    { kind: 'board', actId: 'act3' },

    // ═══════════════════════════════════════════════════════════════════════
    // Act 4 — 女王的诞生 (outro, no board)
    // ═══════════════════════════════════════════════════════════════════════
    shot('s17_blender_roar'),
    shot('s18_lemon_hands_sunglasses'),
    shot('s19_queen_walk'),
    shot('s20_teaser'),
];

// ── Act index ─────────────────────────────────────────────────────────────
// Built from BEATS so the two sources can never drift.

export interface ActInfo {
    title: string;
    beatIndices: number[];
}

const ACT_TITLES: Record<ActId, string> = {
    act1: '领口的可疑红印',
    act2: '垃圾桶里的秘密',
    act3: '捉奸在"盘"',
    act4: '女王的诞生',
};

function buildActs(): Record<ActId, ActInfo> {
    const indices: Record<ActId, number[]> = { act1: [], act2: [], act3: [], act4: [] };
    BEATS.forEach((beat, i) => {
        indices[beat.actId].push(i);
    });
    return {
        act1: { title: ACT_TITLES.act1, beatIndices: indices.act1 },
        act2: { title: ACT_TITLES.act2, beatIndices: indices.act2 },
        act3: { title: ACT_TITLES.act3, beatIndices: indices.act3 },
        act4: { title: ACT_TITLES.act4, beatIndices: indices.act4 },
    };
}

export const ACTS: Record<ActId, ActInfo> = buildActs();

/** First beat index of an act. */
export function firstBeatOfAct(actId: ActId): number {
    return ACTS[actId].beatIndices[0];
}

/** The act that a beat belongs to. */
export function actOfBeat(index: number): ActId {
    const beat = BEATS[index];
    if (!beat) throw new Error(`actOfBeat: index ${index} out of range (${BEATS.length} beats)`);
    return beat.actId;
}
