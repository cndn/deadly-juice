/**
 * 致命果汁 · Deadly Juice — story beats (flat list across all 4 acts).
 *
 * Structure per act: video → dialog(s) → board (goal item). Act 4 is pure
 * epilogue — no board, just the "未完待续" card.
 *
 * All Chinese dialog is zh-Hans. Speaker/mood combinations MUST match the
 * CONTRACT.md §Character moods table — sprites are generated from exactly
 * those pairs.
 */

import type { ActId, StoryBeat } from '../state/types';

export const BEATS: StoryBeat[] = [
    // ═══════════════════════════════════════════════════════════════════════
    // Act 1 — 领口的可疑红印
    // ═══════════════════════════════════════════════════════════════════════
    // [0] Sora video
    { kind: 'video', actId: 'act1', videoFile: 'act1.mp4' },
    // [1] apple confronts banana in the kitchen
    {
        kind: 'dialog',
        actId: 'act1',
        speakerId: 'apple',
        mood: 'worried',
        text: '老公，你身上怎么有红色的果汁？你不是说去隔壁蔬菜区开会了吗？',
        background: 'bg-kitchen',
    },
    // [2] banana deflects
    {
        kind: 'dialog',
        actId: 'act1',
        speakerId: 'banana',
        mood: 'guilty',
        text: '哦……那个啊，回来的路上西红柿老哥摔了一跤，我扶他的时候蹭到的。老婆你别多想，我先去洗澡了。',
        background: 'bg-kitchen',
    },
    // [3] lemon calls bullshit
    {
        kind: 'dialog',
        actId: 'act1',
        speakerId: 'lemon',
        mood: 'sassy',
        text: '西红柿的汁水可是带籽的，这印记这么丝滑，分明是高级唇釉！查查这到底是什么成分！',
        background: 'bg-kitchen',
    },
    // [4] → board: build microscope (lens tier 4)
    { kind: 'board', actId: 'act1' },

    // ═══════════════════════════════════════════════════════════════════════
    // Act 2 — 垃圾桶里的秘密
    // ═══════════════════════════════════════════════════════════════════════
    // [5]
    { kind: 'video', actId: 'act2', videoFile: 'act2.mp4' },
    // [6] apple realizes it's the intern
    {
        kind: 'dialog',
        actId: 'act2',
        speakerId: 'apple',
        mood: 'worried',
        text: '是他新招的那个实习生，樱桃……他们居然背着我……',
        background: 'bg-living-room',
    },
    // [7] lemon rallies apple — go dig the trash
    {
        kind: 'dialog',
        actId: 'act2',
        speakerId: 'lemon',
        mood: 'smirk',
        text: '哭有什么用？拿住把柄才能让他净身出户！他刚才回来的时候，偷偷往厨房的垃圾桶里扔了一张纸条。去把它翻出来！',
        background: 'bg-trash',
    },
    // [8] → board: build hydraulic shears (tool tier 5)
    { kind: 'board', actId: 'act2' },

    // ═══════════════════════════════════════════════════════════════════════
    // Act 3 — 捉奸在"盘"
    // ═══════════════════════════════════════════════════════════════════════
    // [9]
    { kind: 'video', actId: 'act3', videoFile: 'act3.mp4' },
    // [10] cherry taunts apple
    {
        kind: 'dialog',
        actId: 'act3',
        speakerId: 'cherry',
        mood: 'flirty',
        text: '哎呀！蕉哥，这就是你那个皮都皱了的黄脸婆吗？好可怕哦~',
        background: 'bg-vip',
    },
    // [11] banana finally drops the mask
    {
        kind: 'dialog',
        actId: 'act3',
        speakerId: 'banana',
        mood: 'angry',
        text: '既然你都看到了，我也不装了。你现在一点水分都没有，哪有樱桃新鲜？我们离婚吧！',
        background: 'bg-vip',
    },
    // [12] apple awakens
    {
        kind: 'dialog',
        actId: 'act3',
        speakerId: 'apple',
        mood: 'awakened',
        text: '离婚可以，但不是你甩我，而是我把你榨成渣！',
        background: 'bg-vip',
    },
    // [13] → board: build electric blender (motor + whirlwind_blade → electric_blender)
    { kind: 'board', actId: 'act3' },

    // ═══════════════════════════════════════════════════════════════════════
    // Act 4 — 女王的诞生 (outro, no board)
    // ═══════════════════════════════════════════════════════════════════════
    // [14]
    { kind: 'video', actId: 'act4', videoFile: 'act4.mp4' },
    // [15] lemon toasts the new queen
    {
        kind: 'dialog',
        actId: 'act4',
        speakerId: 'lemon',
        mood: 'sassy',
        text: '干得漂亮，亲爱的。',
        background: 'bg-juice-bar',
    },
    // [16] apple, now queen
    {
        kind: 'dialog',
        actId: 'act4',
        speakerId: 'apple',
        mood: 'queen',
        text: '烂掉的水果就该待在垃圾桶里。而我，要去发酵成最顶级的苹果酒。',
        background: 'bg-juice-bar',
    },
    // [17] epilogue card — no speaker (narrator)
    {
        kind: 'dialog',
        actId: 'act4',
        text: '未完待续 — 下一章：经营苹果酒庄',
        background: 'bg-juice-bar',
    },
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
