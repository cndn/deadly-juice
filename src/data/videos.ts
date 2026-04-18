/**
 * 致命果汁 · Deadly Juice — Sora 2 shot manifest.
 *
 * Every story beat is a single ~3–6 s Sora 2 reel (vertical 9:16, 1080×1920).
 * The narrative plays as a viral TikTok fruit short-drama: one camera
 * setup, one verb, one shot. Characters SPEAK their Mandarin lines with
 * synced lip-flap and an English subtitle is BURNED INTO the frame
 * (TikTok K-drama teaser style — bold white sans-serif with hard black
 * drop shadow, bottom-center).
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
 *   - Every shot must read as a COMPLETE beat in 4s: setup → action →
 *     legible payoff on the final frame.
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

/** Sora 2 vocabulary treats WHIP_PAN as the single "aggressive" move. */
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
    /** zh-Hans caption. Also the spoken line when `spokenLine` is set. */
    subtitle?: string;
    /**
     * Mandarin line spoken aloud on-camera by the shot's character, with
     * synced lip-flap. Typically identical to `subtitle`. Only present
     * when a character is actually delivering dialogue (not establishing
     * shots, transformation, blender, teaser, etc.).
     */
    spokenLine?: string;
    /**
     * English subtitle burned into the frame (TikTok viral short-drama
     * style — bold white sans-serif, bottom-center, hard black drop
     * shadow). For speaker shots this is a translation of `spokenLine`;
     * for non-speaker shots it is a narrator-style tag line. REQUIRED
     * on every shot — the TikTok overlay is non-negotiable.
     */
    englishOverlay: string;
    /** Full composed Sora 2 prompt (English) including quality suffix. */
    composedPrompt: string;
}

// ── Style anchors (baked into every composed prompt) ──────────────────────

const STYLE_ANCHORS =
    'Pixar-quality 3D, anthropomorphic fruit characters with expressive cartoon faces, vibrant saturated color, TikTok viral short-drama energy';

const QUALITY_SUFFIX =
    '4K, ultra HD, sharp clarity, stable picture, no flickering.';

// ── Prompt composer ────────────────────────────────────────────────────────

/**
 * Human-readable descriptions for the six scenes — give the Sora 2 model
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
    /** When present, character speaks this Mandarin line lip-synced. */
    spokenLine?: string;
    /**
     * English subtitle text burned into the frame (bold white sans-serif,
     * bottom-center, hard black drop shadow, TikTok K-drama style).
     */
    englishOverlay: string;
    /**
     * Speaker display name for the dialogue directive (e.g. "Apple",
     * "Lemon"). Required when `spokenLine` is present, ignored otherwise.
     */
    speakerName?: string;
    /**
     * Mood adjective for the dialogue directive (e.g. "suspicious",
     * "cold", "mocking"). Required when `spokenLine` is present.
     */
    speakerMood?: string;
}

/**
 * Emit the composed Sora 2 prompt string. Pattern:
 *
 *   {frame}, {move} — {subjects}. {action}.[ Acting beat: {beat}.] Setting:
 *   {setting}. {style anchors}.[ Audio: <speaker> speaks in Mandarin…]
 *   Text overlay: …burned-in bold white…
 *   Shot must read as a complete beat: … {quality suffix}
 */
export function composeSeedancePrompt(fields: ComposeArgs): string {
    const {
        frameType,
        cameraMove,
        subjects,
        action,
        setting,
        actingBeat,
        spokenLine,
        englishOverlay,
        speakerName,
        speakerMood,
    } = fields;

    const subjectsStr = subjects.join(', ');
    const actionStr = action.replace(/[.\s]+$/, '') + '.';
    const beatStr = actingBeat
        ? ` Acting beat: ${actingBeat.replace(/[.\s]+$/, '')}.`
        : '';
    const settingStr = SETTING_DESCRIPTIONS[setting] ?? setting;

    const dialogueStr =
        spokenLine && speakerName && speakerMood
            ? ` Audio: ${speakerName} speaks in Mandarin, voice clear and emotive, lips synced to the line: "${spokenLine}". Character tone: ${speakerMood}.`
            : '';

    // Overlay is expressed as a HARD COMPOSITIONAL element — part of the
    // first sentence, before style anchors. Sora 2 Fast reliably drops
    // overlay directives when they appear mid-prompt as "Text overlay:".
    // Phrasing it as an in-camera graphic ("burned into every frame")
    // and repeating the literal string once anchors it.
    const overlayStr = ` The lower third of every frame displays a burned-in bold white sans-serif English subtitle reading exactly «${englishOverlay}», centered, hard black drop shadow, TikTok viral short-drama style, fully legible from the first frame to the last. The subtitle text «${englishOverlay}» must be visible in every frame of the shot — do not omit it.`;

    const completenessStr = ` Shot must read as a complete beat: a clear setup in the first second, the action in the middle, a legible emotional payoff on the final frame.`;

    return `${frameType}, ${cameraMove} — ${subjectsStr}. ${actionStr}${beatStr}${overlayStr} Setting: ${settingStr}. ${STYLE_ANCHORS}.${dialogueStr}${completenessStr} ${QUALITY_SUFFIX}`;
}

// ── Shot data (pre-compose) ────────────────────────────────────────────────

type ShotSeed = Omit<ShotPrompt, 'file' | 'composedPrompt'> & {
    /** Speaker name for the dialogue directive. Required if spokenLine is set. */
    speakerName?: string;
    /** Speaker mood adjective for the dialogue directive. Required if spokenLine is set. */
    speakerMood?: string;
};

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
            'Banana slinks through the doorway avoiding eye contact while a red lipstick stain catches the moonlight high on his yellow collar',
        actingBeat: 'his peel-shoulders sag with guilt',
        setting: 'bg-kitchen',
        englishOverlay: 'HE REEKS OF HER.',
    },
    {
        shotId: 's2_apple_confronts',
        actId: 'act1',
        durationSec: 4,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['apple-worried'],
        action: "Apple's eyes snap to the red stain and her jaw drops open mid-word",
        actingBeat: 'lips tremble once',
        setting: 'bg-kitchen',
        subtitle: 'Why is your collar red?',
        spokenLine: 'Why is your collar red?',
        speakerName: 'Apple',
        speakerMood: 'suspicious and shaking',
        englishOverlay: 'WHY IS YOUR COLLAR RED?',
    },
    {
        shotId: 's3_banana_lie',
        actId: 'act1',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['banana-guilty'],
        action: "Banana's eyes dart left-right as sweat beads on his peel and he forces a crooked grin",
        actingBeat: 'he swallows nervously',
        setting: 'bg-kitchen',
        subtitle: 'Oh… that? I bumped into Tomato, he tripped…',
        spokenLine: 'Oh… that? I bumped into Tomato, he tripped…',
        speakerName: 'Banana',
        speakerMood: 'fumbling and guilty',
        englishOverlay: '"I BUMPED INTO TOMATO…"',
    },
    {
        shotId: 's4_banana_flee',
        actId: 'act1',
        durationSec: 3,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PULL',
        subjects: ['banana-guilty'],
        action: 'Banana breaks eye contact and scrambles backwards into the bathroom, yanking the sliding door shut between himself and Apple',
        actingBeat: 'he refuses to look back',
        setting: 'bg-kitchen',
        englishOverlay: "HE COULDN'T LOOK AT HER.",
    },
    {
        shotId: 's5_lemon_verdict',
        actId: 'act1',
        durationSec: 5,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PUSH',
        subjects: ['lemon-sassy', 'apple-worried'],
        action: "Lemon rolls up beside Apple, flicks a magnifier onto the stain, and taps it once with a wedge-hand as a smug smirk spreads",
        actingBeat: 'a thin smirk curls at the corner of Lemon\u2019s mouth',
        setting: 'bg-kitchen',
        subtitle: "That's not juice. That's lipstick.",
        spokenLine: "Honey — that's not juice. That is high-end lipstick.",
        speakerName: 'Lemon',
        speakerMood: 'sassy and accusatory',
        englishOverlay: "THAT'S NOT JUICE. THAT'S LIPSTICK.",
    },

    // ═══════════════ Act 2 — 垃圾桶里的秘密 ═══════════════
    {
        shotId: 's6_microscope_reveal',
        actId: 'act2',
        durationSec: 4,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['apple-worried'],
        action: 'Inside a round magnifier lens, tiny cherry stem fibers resolve out of the red goo as the focus racks in hard',
        actingBeat: 'the lens barrel squeaks as it tightens',
        setting: 'bg-living-room',
        englishOverlay: 'CHERRY PULP.',
    },
    {
        shotId: 's7_apple_tears',
        actId: 'act2',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-dull'],
        action: "Apple's waxy cheek dulls under the lamp as a single tear escapes and her voice cracks",
        actingBeat: 'a single tear rolls down and catches the light',
        setting: 'bg-living-room',
        subtitle: "It's his new intern…",
        spokenLine: "It's… his new intern.",
        speakerName: 'Apple',
        speakerMood: 'broken-hearted whisper',
        englishOverlay: 'THE INTERN.',
    },
    {
        shotId: 's8_lemon_plan',
        actId: 'act2',
        durationSec: 5,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PAN',
        subjects: ['lemon-smirk', 'apple-worried'],
        action: 'Lemon paces left-to-right past Apple and jabs a wedge-hand toward the padlocked trash bin across the room',
        actingBeat: 'Lemon\u2019s smirk hardens into a verdict',
        setting: 'bg-trash',
        subtitle: 'Get the evidence. Take everything.',
        spokenLine: 'Get the evidence. Take everything he owns.',
        speakerName: 'Lemon',
        speakerMood: 'cold and tactical',
        englishOverlay: 'GET EVIDENCE. TAKE EVERYTHING.',
    },
    {
        shotId: 's9_apple_sprint',
        actId: 'act2',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'DOLLY_IN',
        subjects: ['apple-worried'],
        action: 'Apple rolls full-tilt across the tile toward the trash bin as the camera pushes in on the glinting padlock',
        actingBeat: 'leaves streamline back in the wind',
        setting: 'bg-trash',
        englishOverlay: 'TO THE TRASH.',
    },

    // ═══════════════ Act 3 — 捉奸在"盘" ═══════════════
    {
        shotId: 's10_lock_cut',
        actId: 'act3',
        durationSec: 3,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-worried'],
        action: 'Hydraulic shears clamp onto the padlock shackle and the metal snaps clean through with a sharp crack',
        actingBeat: 'severed metal clangs on tile',
        setting: 'bg-trash',
        englishOverlay: 'SNAP.',
    },
    {
        shotId: 's11_receipt',
        actId: 'act3',
        durationSec: 4,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['apple-worried'],
        action: 'A trembling leaf-hand smooths a crumpled paper receipt showing "FRUIT PLATTER CLUB · VIP ROOM 7" with a time stamp reading 10:42 PM as the camera pushes in on the printed logo',
        actingBeat: 'the leaf-hand trembles once',
        setting: 'bg-trash',
        englishOverlay: 'VIP ROOM 7. 10:42 PM TONIGHT.',
    },
    {
        shotId: 's12_transformation',
        actId: 'act3',
        durationSec: 5,
        frameType: 'MEDIUM',
        cameraMove: 'WHIP_PAN',
        subjects: ['apple-dull', 'apple-awakened'],
        action: "Apple's dull red skin erupts into glowing hyper-saturated crimson as her leaves flare and her pupils snap to LED-red",
        actingBeat: 'her expression hardens from victim to hunter',
        setting: 'bg-vip',
        englishOverlay: 'SHE REMEMBERS HER WORTH.',
    },
    {
        shotId: 's13_door_kick',
        actId: 'act3',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'DOLLY_IN',
        subjects: ['apple-awakened', 'banana-smug'],
        action: 'Apple roundhouse-kicks the lacquered VIP door inward, revealing Banana half-peeled in a yogurt pool flanked by twin Cherries',
        actingBeat: 'splinters scatter in slow-mo',
        setting: 'bg-vip',
        englishOverlay: "SHE DIDN'T KNOCK.",
    },
    {
        shotId: 's14_cherry_taunt',
        actId: 'act3',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['cherry-flirty'],
        action: 'The twin Cherries tilt toward camera in unison and mouth the taunt with a shared stem-wiggle',
        actingBeat: 'both wink at the same instant',
        setting: 'bg-vip',
        subtitle: 'Aww, Banana — is this your wrinkly yellow-face wife?',
        spokenLine: 'Aww, Banana — is this your wrinkly yellow-face wife?',
        speakerName: 'Twin Cherries (in unison)',
        speakerMood: 'mocking and sing-song',
        englishOverlay: '"WRINKLED YELLOW-FACE WIFE."',
    },
    {
        shotId: 's15_banana_snap',
        actId: 'act3',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'SLOW_PUSH',
        subjects: ['banana-angry'],
        action: 'Banana rises to his full height, the peel slides another notch down his chest, and he shouts the words at Apple',
        actingBeat: 'his face twists between shame and aggression',
        setting: 'bg-vip',
        subtitle: 'I want a divorce!',
        spokenLine: 'Then I want a divorce!',
        speakerName: 'Banana',
        speakerMood: 'shouting, defiant',
        englishOverlay: '"I WANT A DIVORCE."',
    },
    {
        shotId: 's16_apple_vow',
        actId: 'act3',
        durationSec: 5,
        frameType: 'CLOSE_UP',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-awakened'],
        action: 'Apple levels her glowing crimson face at camera and lets a slow cold smile spread as she delivers the line',
        actingBeat: 'a single eyebrow lifts a quarter-inch',
        setting: 'bg-vip',
        subtitle: "Fine. But I'll juice you to pulp first.",
        spokenLine: "Fine. But I'll juice you to pulp first.",
        speakerName: 'Apple',
        speakerMood: 'regal, ice-cold, venomous',
        englishOverlay: '"I\'LL JUICE YOU TO PULP."',
    },

    // ═══════════════ Act 4 — 女王的诞生 ═══════════════
    {
        shotId: 's17_blender_roar',
        actId: 'act4',
        durationSec: 4,
        frameType: 'WIDE',
        cameraMove: 'STATIC_HOLD',
        subjects: ['banana-humiliated', 'cherry-scared'],
        action: 'A colossal blender descends over the countertop as its blades tear the yogurt pool into a vortex and Banana and the Cherries scramble away screaming',
        actingBeat: 'tiny fruit limbs claw at the glass',
        setting: 'bg-blender',
        englishOverlay: 'JUICING MODE: ON.',
    },
    {
        shotId: 's18_lemon_hands_sunglasses',
        actId: 'act4',
        durationSec: 4,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PUSH',
        subjects: ['lemon-smirk', 'apple-queen'],
        action: 'Lemon extends a pair of aviator sunglasses with a proud smirk and Apple\u2019s leaf-hand accepts them',
        actingBeat: 'Lemon\u2019s smirk widens into full approval',
        setting: 'bg-juice-bar',
        subtitle: "That's my girl.",
        spokenLine: "That's my girl.",
        speakerName: 'Lemon',
        speakerMood: 'proud, mentor-like',
        englishOverlay: '"THAT\'S MY GIRL."',
    },
    {
        shotId: 's19_queen_walk',
        actId: 'act4',
        durationSec: 6,
        frameType: 'MEDIUM',
        cameraMove: 'SLOW_PULL',
        subjects: ['apple-queen'],
        action: 'Apple slides the aviators onto her face and strides away from the smoking blender toward the golden cider-estate skyline as she delivers the vow',
        actingBeat: 'a single glint tracks across the lenses',
        setting: 'bg-juice-bar',
        subtitle: "Rotten fruit belongs in the bin. Me? I'll ferment into the finest cider.",
        spokenLine: "Rotten fruit belongs in the bin. Me? I'll ferment into the finest cider.",
        speakerName: 'Apple',
        speakerMood: 'regal queen, final word',
        englishOverlay: 'ROTTEN FRUIT BELONGS IN THE BIN.',
    },
    {
        shotId: 's20_teaser',
        actId: 'act4',
        durationSec: 3,
        frameType: 'WIDE',
        cameraMove: 'STATIC_HOLD',
        subjects: ['apple-queen'],
        action: 'The game logo fades up into the dusk sky above the distant cider-estate silhouette as Apple\u2019s silhouette holds frame',
        actingBeat: 'a single star blinks on',
        setting: 'bg-juice-bar',
        subtitle: 'To be continued · Next chapter: Cider Kingdom',
        englishOverlay: 'TO BE CONTINUED: CIDER KINGDOM.',
    },
];

// ── Final composed manifest ────────────────────────────────────────────────

export const SHOTS: ShotPrompt[] = SHOT_SEEDS.map((seed) => {
    // Strip the composer-only fields (speakerName/speakerMood) from the
    // public ShotPrompt — they live in the composed prompt string, not on
    // the shape consumers see.
    const {
        speakerName: _speakerName,
        speakerMood: _speakerMood,
        ...publicFields
    } = seed;
    return {
        ...publicFields,
        file: `${seed.shotId}.mp4`,
        composedPrompt: composeSeedancePrompt({
            frameType: seed.frameType,
            cameraMove: seed.cameraMove,
            subjects: seed.subjects,
            action: seed.action,
            setting: seed.setting,
            actingBeat: seed.actingBeat,
            spokenLine: seed.spokenLine,
            englishOverlay: seed.englishOverlay,
            speakerName: seed.speakerName,
            speakerMood: seed.speakerMood,
        }),
    };
});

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
    /** Full Sora 2-composed English prompt (fed to the API). */
    prompt: string;
    negativePrompt?: string;
}

// NOTE: We now WANT burned-in English subtitles and spoken Mandarin audio,
// so the legacy "no subtitles / no captions / no text" negative prompt has
// been removed. We still suppress watermarks, logos, and split-screen
// artifacts — the overlay we request is the only text allowed in frame.
const NEG = 'no watermarks, no logos, no UI chrome, no split screen, no extra on-screen text beyond the specified subtitle overlay.';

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
