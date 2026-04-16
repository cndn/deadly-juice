/**
 * 致命果汁 · Deadly Juice — Seedance 2.0 shot manifest.
 *
 * Every story beat is a single ~3–6 s Seedance 2.0 reel (vertical 9:16,
 * 1080×1920). The narrative now plays as a viral fruit short-drama: one
 * camera setup, one verb, one shot. Subtitles are overlaid by the player
 * (never burned into the render).
 *
 * Prompt discipline (enforced across every shot):
 *   - Split frameType (CLOSE_UP / MEDIUM / WIDE) from cameraMove
 *     (STATIC_HOLD / SLOW_PUSH / SLOW_PULL / SLOW_PAN / TILT_UP /
 *     TILT_DOWN / DOLLY_IN / WHIP_PAN).
 *   - Gentle motion bias — at most ONE aggressive move across the whole
 *     reel set (WHIP_PAN on s12_transformation — the awakening beat).
 *   - ONE verb per shot. Secondary facial micro-moments live in
 *     `actingBeat`, never stacked into `action`.
 *   - 3–6 s sweet spot, hard cap 8 s.
 *   - Quality suffix appended verbatim: "4K, ultra HD, sharp clarity,
 *     stable picture, no flickering."
 *   - No subjective language ("cinematic", "moody", "gorgeous"). Every
 *     prompt reads like director instructions to a DP, not a description.
 *   - Every shot cites 1–2 ASSET_MANIFEST character ids from
 *     src/assets/manifest.plan.ts so the template's asset pipeline can
 *     audit coverage.
 *
 * Back-compat: `VIDEO_PROMPTS` is derived from `SHOTS` so the existing
 * `generate-videos.mjs` runner keeps working — it now generates ~20 short
 * reels instead of 4 long ones. `generate-videos.mjs` reads the
 * {actId, file, durationSec, prompt, negativePrompt, title} fields.
 */

import type { ActId } from '../state/types';

// Re-export ActId at the top so older imports (`from './videos'`) keep
// resolving. The single source of truth is still state/types.ts.
export type { ActId };

// ── Director vocabulary ────────────────────────────────────────────────────

export type FrameType = 'CLOSE_UP' | 'MEDIUM' | 'WIDE';

export type CameraMove =
    | 'STATIC_HOLD'
    | 'SLOW_PUSH'
    | 'SLOW_PULL'
    | 'SLOW_PAN'
    | 'TILT_UP'
    | 'TILT_DOWN'
    | 'DOLLY_IN'
    | 'WHIP_PAN';

/** Seedance vocabulary treats WHIP_PAN as the single "aggressive" move. */
const AGGRESSIVE_MOVES: ReadonlySet<CameraMove> = new Set(['WHIP_PAN']);

export function isAggressiveMove(m: CameraMove): boolean {
    return AGGRESSIVE_MOVES.has(m);
}

// ── Shot manifest ──────────────────────────────────────────────────────────

export interface ShotPrompt {
    /** Unique within the manifest, e.g. 's1_arrival'. Used as the mp4 stem. */
    shotId: string;
    actId: ActId;
    /** mp4 filename, always `${shotId}.mp4`. */
    file: string;
    /** 3–8 s; sweet spot 3–6. */
    durationSec: number;
    frameType: FrameType;
    cameraMove: CameraMove;
    /** ASSET_MANIFEST character ids (1–2 entries). */
    subjects: string[];
    /** ONE verb. Director instruction. No subjective adjectives. */
    action: string;
    /** Scene id from CONTRACT.md §Scenes, e.g. 'bg-kitchen'. */
    setting: string;
    /** Optional facial micro-moment, distinct from the primary action. */
    actingBeat?: string;
    /** zh-Hans caption, displayed as an overlay by the player (never burned in). */
    subtitle?: string;
    /** Full composed Seedance prompt (English) including quality suffix. */
    composedPrompt: string;
}

// ── Style anchors (baked into every composed prompt) ──────────────────────

const STYLE_ANCHORS =
    'Pixar-quality 3D, anthropomorphic fruit characters, vibrant saturated color, no on-screen text';

const QUALITY_SUFFIX =
    '4K, ultra HD, sharp clarity, stable picture, no flickering.';

// ── Prompt composer ────────────────────────────────────────────────────────

/**
 * Human-readable descriptions for the six scenes — give the Seedance model
 * staging context without leaking subjective adjectives. Kept terse.
 */
const SETTING_DESCRIPTIONS: Record<string, string> = {
    'bg-kitchen':
        'dim tupperware kitchen at night, cold fridge light, laminate counter',
    'bg-living-room':
        'modest living room at night, warm floor lamp, low coffee table',
    'bg-trash':
        'grimy kitchen trash bin, heavy padlock, harsh overhead light',
    'bg-vip':
        'VIP fruit-bowl karaoke room, neon pink and gold, yogurt-bath pool',
    'bg-blender':
        'chrome blender pitcher interior, spinning blades, radial motion blur',
    'bg-juice-bar':
        'rooftop fruit-wine soiree at dusk, warm string lights, distant orchard',
};

interface ComposeArgs {
    frameType: FrameType;
    cameraMove: CameraMove;
    subjects: readonly string[];
    action: string;
    setting: string;
    actingBeat?: string;
}

/**
 * Emit the composed Seedance 2.0 prompt string. Pattern:
 *
 *   {frame}, {move} — {subjects}. {action}.[ Acting beat: {beat}.] Setting:
 *   {setting}. {style anchors}. {quality suffix}
 *
 * The action is always terminated with a period. Acting beats, when
 * present, are sentence-framed with their own period. Setting uses the
 * short scene description from SETTING_DESCRIPTIONS (falls back to the raw
 * id if missing, which keeps composition lossless even if a new scene id
 * lands here before the lookup table is updated).
 */
export function composeSeedancePrompt(fields: ComposeArgs): string {
    const { frameType, cameraMove, subjects, action, setting, actingBeat } = fields;

    const subjectsStr = subjects.join(', ');
    const actionStr = action.replace(/[.\s]+$/, '') + '.';
    const beatStr = actingBeat
        ? ` Acting beat: ${actingBeat.replace(/[.\s]+$/, '')}.`
        : '';
    const settingStr = SETTING_DESCRIPTIONS[setting] ?? setting;

    return `${frameType}, ${cameraMove} — ${subjectsStr}. ${actionStr}${beatStr} Setting: ${settingStr}. ${STYLE_ANCHORS}. ${QUALITY_SUFFIX}`;
}

// ── Shot data (pre-compose) ────────────────────────────────────────────────

type ShotSeed = Omit<ShotPrompt, 'file' | 'composedPrompt'>;

const SHOT_SEEDS: ShotSeed[] = [
    // ═══════════════ Act 1 — 领口的可疑红印 ═══════════════
    {
        shotId: 's1_arrival',
        actId: 'act1',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'STATIC_HOLD',
        subjects: ['banana-guilty', 'apple-dull'],
        action:
            'Banana trudges through the doorway and slides a peel-suit jacket off his shoulder; moonlight glints on a red stain high on the yellow collar',
        setting: 'bg-kitchen',
    },
    {
        shotId: 's2_apple_confronts',
        actId: 'act1',
        durationSec: 4,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['apple-worried'],
        action: "Apple's eyes widen as they lock on the red stain just out of frame",
        actingBeat: 'lips tremble once',
        setting: 'bg-kitchen',
        subtitle: '老公，你身上怎么有红色的果汁？',
    },
    {
        shotId: 's3_banana_lie',
        actId: 'act1',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['banana-guilty'],
        action: "Banana's eyes dart left then right while one peel-hand fidgets at his collar",
        actingBeat: 'he swallows nervously',
        setting: 'bg-kitchen',
        subtitle: '哦……那个啊，西红柿老哥摔了一跤……',
    },
    {
        shotId: 's4_banana_flee',
        actId: 'act1',
        durationSec: 3,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PULL',
        subjects: ['banana-guilty'],
        action: 'Banana retreats backwards into the bathroom as the sliding door seals shut in front of him',
        setting: 'bg-kitchen',
    },
    {
        shotId: 's5_lemon_verdict',
        actId: 'act1',
        durationSec: 5,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PUSH',
        subjects: ['lemon-sassy', 'apple-worried'],
        action: "Lemon rolls up beside Apple, lifts a magnifier to the stain, and taps it once with a wedge-hand",
        actingBeat: 'a thin smirk curls at the corner of Lemon\u2019s mouth',
        setting: 'bg-kitchen',
        subtitle: '这印记这么丝滑，分明是高级唇釉！',
    },

    // ═══════════════ Act 2 — 垃圾桶里的秘密 ═══════════════
    {
        shotId: 's6_microscope_reveal',
        actId: 'act2',
        durationSec: 4,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['apple-worried'],
        action: 'Inside a round magnifier lens, tiny cherry stem fibers resolve out of the red goo as the focus racks in',
        setting: 'bg-living-room',
    },
    {
        shotId: 's7_apple_tears',
        actId: 'act2',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-dull'],
        action: "Apple holds her breath as her waxy cheek dulls further under the lamp",
        actingBeat: 'a single tear rolls down and catches the light',
        setting: 'bg-living-room',
        subtitle: '是他新招的那个实习生……',
    },
    {
        shotId: 's8_lemon_plan',
        actId: 'act2',
        durationSec: 5,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PAN',
        subjects: ['lemon-smirk', 'apple-worried'],
        action: 'Lemon paces left-to-right past Apple and gestures across the room toward the padlocked trash bin',
        setting: 'bg-trash',
        subtitle: '拿住把柄才能让他净身出户。',
    },
    {
        shotId: 's9_apple_sprint',
        actId: 'act2',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'DOLLY_IN',
        subjects: ['apple-worried'],
        action: 'Apple rolls forward across the tile toward the trash bin as the camera pushes in on the glinting padlock mechanism',
        setting: 'bg-trash',
    },

    // ═══════════════ Act 3 — 捉奸在"盘" ═══════════════
    {
        shotId: 's10_lock_cut',
        actId: 'act3',
        durationSec: 3,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-worried'],
        action: 'Hydraulic shears clamp onto the padlock shackle and the metal snaps clean through',
        setting: 'bg-trash',
    },
    {
        shotId: 's11_receipt',
        actId: 'act3',
        durationSec: 4,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['apple-worried'],
        action: 'A leaf-hand holds up a crumpled receipt reading "高级果盘 VIP · 酸奶浴包厢" with tonight\u2019s date as the camera pushes in on the logo',
        actingBeat: 'the leaf-hand trembles once',
        setting: 'bg-trash',
    },
    {
        shotId: 's12_transformation',
        actId: 'act3',
        durationSec: 5,
        frameType: 'MEDIUM',
        cameraMove: 'WHIP_PAN',
        subjects: ['apple-dull', 'apple-awakened'],
        action: "Apple's dull red skin erupts into glowing hyper-saturated crimson as leaves flare and her eyes snap to LED-red",
        setting: 'bg-vip',
    },
    {
        shotId: 's13_door_kick',
        actId: 'act3',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'DOLLY_IN',
        subjects: ['apple-awakened', 'banana-smug'],
        action: 'Apple kicks the lacquered VIP door inward, revealing Banana half-peeled in a yogurt pool flanked by twin Cherries',
        setting: 'bg-vip',
    },
    {
        shotId: 's14_cherry_taunt',
        actId: 'act3',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['cherry-flirty'],
        action: 'The twin Cherries tilt toward camera and smirk in unison while their shared stem twitches',
        setting: 'bg-vip',
        subtitle: '哎呀！蕉哥，这就是你那个皮都皱了的黄脸婆吗？',
    },
    {
        shotId: 's15_banana_snap',
        actId: 'act3',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['banana-angry'],
        action: 'Banana rises to his full height as the peel slides a notch further down his chest',
        actingBeat: 'his face twists between shame and aggression',
        setting: 'bg-vip',
        subtitle: '我们离婚吧！',
    },
    {
        shotId: 's16_apple_vow',
        actId: 'act3',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-awakened'],
        action: 'Apple levels her glowing crimson face at camera and lets a slow cold smile spread',
        actingBeat: 'a single eyebrow lifts a quarter-inch',
        setting: 'bg-vip',
        subtitle: '离婚可以，但是我把你榨成渣。',
    },

    // ═══════════════ Act 4 — 女王的诞生 ═══════════════
    {
        shotId: 's17_blender_roar',
        actId: 'act4',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'STATIC_HOLD',
        subjects: ['banana-humiliated', 'cherry-scared'],
        action: 'A colossal blender descends over the countertop and its blades spin the yogurt pool up into a vortex as Banana and the Cherries scramble away',
        setting: 'bg-blender',
    },
    {
        shotId: 's18_lemon_hands_sunglasses',
        actId: 'act4',
        durationSec: 4,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PUSH',
        subjects: ['lemon-smirk', 'apple-queen'],
        action: 'Lemon extends a pair of aviator sunglasses and Apple\u2019s leaf-hand accepts them',
        setting: 'bg-juice-bar',
        subtitle: '干得漂亮，亲爱的。',
    },
    {
        shotId: 's19_queen_walk',
        actId: 'act4',
        durationSec: 6,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PULL',
        subjects: ['apple-queen'],
        action: 'Apple slides the aviator sunglasses onto her face and walks away from the smoking blender toward the golden cider-estate skyline',
        actingBeat: 'a single glint tracks across the lenses',
        setting: 'bg-juice-bar',
        subtitle: '烂掉的水果就该待在垃圾桶里。而我，要去发酵成最顶级的苹果酒。',
    },
    {
        shotId: 's20_teaser',
        actId: 'act4',
        durationSec: 3,
        frameType: 'WIDE',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-queen'],
        action: 'The game logo fades into the sky above the distant cider-estate silhouette',
        setting: 'bg-juice-bar',
        subtitle: '未完待续 · 下一章：苹果酒庄',
    },
];

// ── Final composed manifest ────────────────────────────────────────────────

export const SHOTS: ShotPrompt[] = SHOT_SEEDS.map((seed) => ({
    ...seed,
    file: `${seed.shotId}.mp4`,
    composedPrompt: composeSeedancePrompt({
        frameType: seed.frameType,
        cameraMove: seed.cameraMove,
        subjects: seed.subjects,
        action: seed.action,
        setting: seed.setting,
        actingBeat: seed.actingBeat,
    }),
}));

// ── Back-compat adapter for generate-videos.mjs ────────────────────────────
//
// The standalone runner (`generate-videos.mjs`) does a light strip-and-eval
// on this file and reads a `VIDEO_PROMPTS` array with shape
// `{actId, file, title, durationSec, prompt, negativePrompt?}`. Keep that
// contract alive by deriving it from SHOTS — one source of truth, zero
// duplication. The runner will now produce ~20 short reels instead of 4.

export interface VideoPrompt {
    actId: ActId;
    file: string;
    title: string;
    durationSec: number;
    /** Full Seedance-composed English prompt (fed to the API). */
    prompt: string;
    negativePrompt?: string;
}

const NEG = 'no subtitles, no captions, watermarks, logos, text, UI, or split screen.';

export const VIDEO_PROMPTS: VideoPrompt[] = SHOTS.map((s) => ({
    actId: s.actId,
    file: s.file,
    title: s.shotId,
    durationSec: s.durationSec,
    prompt: s.composedPrompt,
    negativePrompt: NEG,
}));

// ── Lookup helpers ─────────────────────────────────────────────────────────

export function getShot(shotId: string): ShotPrompt | undefined {
    return SHOTS.find((s) => s.shotId === shotId);
}

export function shotsForAct(actId: ActId): ShotPrompt[] {
    return SHOTS.filter((s) => s.actId === actId);
}
