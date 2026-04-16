/**
 * Sora 2 video prompt manifest for Deadly Juice.
 *
 * One entry per act. Each prompt describes a single scene/beat, directed
 * cinematically for the Sora 2 API. Output: vertical 9:16 1080x1920 mp4
 * files, 6–10 s each, no burned-in subtitles (captions are overlaid in-app).
 *
 * Character bible (kept consistent across acts):
 *  - Apple (🍎 wife): red-apple woman. "dull" = dusty muted skin, tired
 *    eyes. "awakened" = glossy crimson with a red-orange aura. "queen" =
 *    jewel-polish skin haloed by golden sparks.
 *  - Banana (🍌 husband): yellow banana man in a peel-suit, brown
 *    speckles signalling fatigue / guilt.
 *  - Cherry (🍒 mistress): twin cherries sharing one green stem, flirty.
 *  - Lemon (🍋 detective friend): lemon woman in a tiny noir trench coat
 *    and sunglasses, dry smirk.
 */

export type ActId = 'act1' | 'act2' | 'act3' | 'act4';

export interface VideoPrompt {
  actId: ActId;
  file: string; // relative path under /videos/
  title: string; // zh-Hans act title
  durationSec: number; // target length 6–10 s
  prompt: string; // Sora 2 prompt, English, 300–600 chars
  negativePrompt?: string;
}

const OPENER =
  'Vertical 9:16 cinematic animation, 1080x1920. Style: Pixar-quality 3D, vibrant, moody lighting, no on-screen text.';

const CLOSER = 'cinematic, filmic depth of field, 24fps, 4k clarity.';

const NEG =
  'no subtitles, no captions, watermarks, logos, text, UI, or split screen.';

export const VIDEO_PROMPTS = [
  {
    actId: 'act1',
    file: 'act1.mp4',
    title: '领口的可疑红印',
    durationSec: 8,
    prompt: `${OPENER} Dim suburban kitchen at night, warm tungsten light, rain on the window. A weary banana husband in a peel-suit trudges in. A dull muted-red apple wife slides his jacket off; camera pushes in on a stark crimson lipstick smear on his yellow collar. Her pupils dilate; he stammers and flees toward a steamy shower. Tilt down: a sassy lemon friend in a tiny noir trench coat rolls in, lifting sunglasses with a smirk. ${CLOSER}`,
    negativePrompt: NEG,
  },
  {
    actId: 'act2',
    file: 'act2.mp4',
    title: '垃圾桶里的秘密',
    durationSec: 8,
    prompt: `${OPENER} Macro through a brass microscope: a crimson smear resolves into curling cherry-stem fibers under cool blue light. Pull back to the dull-red apple wife at the scope, lip trembling — it is the intern cherry. The lemon friend in trench coat points a claw toward a chrome trash bin sealed by a brass padlock, a note peeking through the slot. The apple wife bolts in a low tracking shot along the tile. ${CLOSER}`,
    negativePrompt: NEG,
  },
  {
    actId: 'act3',
    file: 'act3.mp4',
    title: '捉奸在"盘"',
    durationSec: 10,
    prompt: `${OPENER} Neon-pink and gold luxury private room. A giant porcelain bowl brims with thick creamy yogurt like a hot-spring pool; a half-peeled banana husband lounges between twin glossy cherries on a shared stem, who giggle and splash. The lacquered VIP door EXPLODES inward — the apple wife kicks it open and her dull skin erupts into glossy awakened crimson with a red-orange aura. Low heroic angle, slow push-in on her blazing eyes. ${CLOSER}`,
    negativePrompt: NEG,
  },
  {
    actId: 'act4',
    file: 'act4.mp4',
    title: '女王的诞生',
    durationSec: 9,
    prompt: `${OPENER} A colossal chrome blender roars, whirlwind blades spinning up a glossy yogurt tornado that vacuums the pool upward. The banana husband and twin cherries scramble back in terror, dragged toward the vortex. Cut to the apple wife in queen form — jewel-polished crimson, haloed by golden sparks. The lemon friend slides black sunglasses onto her face. Slow hero turn; fade to black, tiny orchard silhouette teasing a sequel. ${CLOSER}`,
    negativePrompt: NEG,
  },
] as const satisfies readonly VideoPrompt[];
