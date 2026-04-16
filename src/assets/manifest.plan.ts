/**
 * Deadly Juice (致命果汁) — Asset Generation Manifest
 *
 * Every entry maps to a single FAL `fal-ai/nano-banana-2` text-to-image call
 * (Google Nano Banana 2 / Gemini 3 Flash Image via FAL). Prompts follow a
 * consistent Pixar-y / clean-sticker style with explicit transparent / isolated
 * composition callouts for characters and items.
 *
 * Nano Banana 2 does not accept a single `image_size` string — it takes an
 * `aspect_ratio` + `resolution`. We keep a logical `ImageSize` union here
 * (what the game actually needs) and the generator translates each value to
 * the correct FAL `(aspect_ratio, resolution)` pair.
 *
 *   ImageSize           Logical pixels     FAL aspect_ratio   FAL resolution
 *   "square"            1024 × 1024        "1:1"              "1K"
 *   "square_small"       512 ×  512        "1:1"              "512x512"
 *   "portrait_2_3"      1024 × 1536        "2:3"              "2K"
 *   "portrait_9_16"     1080 × 1920        "9:16"             "2K"
 *
 * Nano Banana 2 does NOT reliably produce transparent PNGs. The generator
 * runs a second pass through `fal-ai/imageutils/rembg` for the "character"
 * and "item" categories, writing the cut-out versions to
 * `public/assets/character-nobg/` and `public/assets/item-nobg/` respectively
 * (which is what `AssetLoader.ts` and `main.ts` actually read).
 */

// ── Types ──────────────────────────────────────────────────────────────────

export type AssetCategory =
    | "character"
    | "item"
    | "background"
    | "ui"
    | "cover";

// Logical sizes:
//   "square"        → 1024 × 1024
//   "square_small"  →  512 ×  512
//   "portrait_2_3"  → 1024 × 1536
//   "portrait_9_16" → 1080 × 1920
export type ImageSize =
    | "square"
    | "square_small"
    | "portrait_2_3"
    | "portrait_9_16";

export interface AssetEntry {
    /** Unique kebab-case identifier, used as the PNG filename under the category's output dir */
    id: string;
    /** Detailed Nano Banana 2 prompt */
    prompt: string;
    /** Logical image size — see ImageSize table above */
    size: ImageSize;
    /** Logical grouping */
    category: AssetCategory;
    /** Human-readable label for pipeline logs */
    label: string;
}

// ── Shared style tokens (reused across prompts) ────────────────────────────

const STYLE_CHARACTER =
    "clean sticker illustration, Pixar-inspired stylized 3D look with soft cel shading, glossy skin highlights, rounded appealing proportions, vivid saturated colors, thick subtle outline, centered isolated subject on a pure solid white background, no shadow under subject, no props, no text, no watermark";

const STYLE_ITEM =
    "single photorealistic-leaning illustrated game icon object, ultra clean Pixar / mobile-game sticker style, crisp outlines, subtle rim light, centered and isolated on a pure solid white background, no shadow, no text, no watermark, high detail miniature prop";

const STYLE_BG =
    "cinematic illustrated mobile game background, painterly textures, strong depth of field, rich moody color grading, vertical 9:16 friendly composition with the center of interest kept clear for UI overlay";

const STYLE_UI =
    "clean mobile game UI element, flat-plus-subtle-gradient, soft inner shadow, no typography, isolated on a solid white background";

// ── 1. CHARACTER SPRITES (fruit cast × mood) ───────────────────────────────
//
// Every character is an anthropomorphic fruit with clearly animated eyes and
// mouth. The fruit body is the head — there is no separate human body.

const CHARACTERS: AssetEntry[] = [
    // ── Apple 🍎 ───────────────────────────────────────────────────────────
    {
        id: "apple-dull",
        label: "Apple — dull / pre-awakening (wife)",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic red apple character, slightly dull faded red skin with a muted matte finish instead of glossy shine, droopy tired almond-shaped eyes with dim highlights, faint dark circles under the eyes, small downturned mouth, a single green leaf on top drooping sideways, posture and expression conveying a housewife worn down by a loveless marriage, melancholic but still soft and sympathetic. ${STYLE_CHARACTER}.`,
    },
    {
        id: "apple-worried",
        label: "Apple — worried / suspicious",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic red apple character, red skin beginning to regain a slight sheen, wide anxious eyes looking sideways with shrinking pupils, eyebrows pulled together in worry, mouth a tight small line, one tiny sweat drop near the temple, green leaf on top slightly bent as if alert, expression of dawning suspicion and anxiety. ${STYLE_CHARACTER}.`,
    },
    {
        id: "apple-awakened",
        label: "Apple — awakened (glowing red, post-reveal)",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic red apple character at the moment of awakening, deep saturated crimson skin with a brilliant glossy wet shine, subtle red inner glow radiating from within as if backlit, fierce narrowed eyes with sharp bright highlights and a cold determined stare, mouth set in a confident smirk, green leaf on top standing straight and proud, faint heat-shimmer aura around the silhouette, dangerous and powerful energy. ${STYLE_CHARACTER}.`,
    },
    {
        id: "apple-queen",
        label: "Apple — queen (final form)",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic red apple character reborn as a queen, immaculate mirror-glossy crimson skin, tiny delicate gold crown resting on top next to the green leaf, confident half-smile with a glint on the lower lip, piercing regal eyes with long lashes and subtle jewel-toned eyeshadow, posture implying total composure and power, faint golden sparkle particles floating around, triumphant aura. ${STYLE_CHARACTER}.`,
    },

    // ── Banana 🍌 ──────────────────────────────────────────────────────────
    {
        id: "banana-smug",
        label: "Banana — smug (cheating husband, Act 1)",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic yellow banana character standing upright on its stem-end like a head, smooth glossy yellow peel slightly half-peeled at the bottom revealing a hint of creamy flesh, cocky half-lidded eyes, one eyebrow raised, smirking open mouth with a bright tooth glint, slicked peel-tip like gelled hair, vibe of a smarmy cheating husband who thinks he is getting away with it. ${STYLE_CHARACTER}.`,
    },
    {
        id: "banana-guilty",
        label: "Banana — guilty / caught",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic yellow banana character, peel spotted with a few small brown guilt-marks, shifty eyes darting to the side, tiny bead of sweat rolling down, mouth a forced awkward smile trying to deflect, shoulders-equivalent sagging, body slightly hunched, expression of a husband caught red-handed trying to pretend nothing happened. ${STYLE_CHARACTER}.`,
    },
    {
        id: "banana-angry",
        label: "Banana — angry / defensive",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic yellow banana character, peel flushed with an angry reddish-orange tint at the edges, eyes glaring with furrowed sharp eyebrows, open shouting mouth showing gritted teeth, tiny anger vein popping on the peel, peel slightly curling as if tensing up, defensive confrontational energy. ${STYLE_CHARACTER}.`,
    },
    {
        id: "banana-humiliated",
        label: "Banana — humiliated / defeated",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic yellow banana character almost fully peeled, drooping wilted posture, dull bruised yellow with brown overripe spots, hollow defeated eyes with tiny pinprick pupils, mouth hanging open in a pitiful O, single tear at the corner of one eye, exposed flesh looking soft and pathetic, complete public humiliation vibe. ${STYLE_CHARACTER}.`,
    },

    // ── Cherry 🍒 ──────────────────────────────────────────────────────────
    {
        id: "cherry-flirty",
        label: "Cherry — flirty (mistress)",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic twin cherries character — two glossy deep-red cherries joined by a single curved green stem, the front cherry has a flirty coquettish face with half-lidded bedroom eyes, long curled lashes, a tiny beauty-mark dot, glossy red heart-shaped lip-mouth blowing a small pink kiss heart, a single drop of bright juice sliding down the cheek, seductive troublemaker energy. ${STYLE_CHARACTER}.`,
    },
    {
        id: "cherry-scared",
        label: "Cherry — scared / exposed",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic twin cherries character, both cherries with wide terrified eyes and tiny shrunken pupils, mouths in small trembling O shapes, the pair physically leaning back and away as if caught in a spotlight, green stem curling defensively inward, a few droplets of cold-sweat juice, exposed-mistress panic energy. ${STYLE_CHARACTER}.`,
    },

    // ── Lemon 🍋 ──────────────────────────────────────────────────────────
    {
        id: "lemon-sassy",
        label: "Lemon — sassy (detective friend)",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic bright yellow lemon character, textured slightly bumpy peel with a vivid fresh shine, sharp confident eyes with a raised single eyebrow, mouth pursed in a sassy unimpressed pout, tiny green leaf perched like a jaunty hat, arms-akimbo implied posture, bitter-but-loyal best-friend detective energy. ${STYLE_CHARACTER}.`,
    },
    {
        id: "lemon-smirk",
        label: "Lemon — smirk / i-told-you-so",
        category: "character",
        size: "square",
        prompt: `Anthropomorphic bright yellow lemon character with a knowing smug smirk, one eye closed in a half-wink, the other eye sharp and twinkling, sideways grin showing a single sparkle on the lower lip, tiny green leaf tilted like a cocked fedora, i-told-you-so energy of a friend who saw the betrayal coming a mile away. ${STYLE_CHARACTER}.`,
    },
];

// ── 2. MERGE ITEMS ─────────────────────────────────────────────────────────
//
// Per CONTRACT.md: `/assets/item/{chainId}-{itemId}.png`
// So ids are `{chainId}-{itemId}` — e.g. `lens-glass_shard`, `blender_power-spark`.

// Chain `lens` (Act 1) — glass_shard → convex_lens → reading_glasses → microscope
const LENS_CHAIN: AssetEntry[] = [
    {
        id: "lens-glass_shard",
        label: "Lens T1 — glass shard",
        category: "item",
        size: "square_small",
        prompt: `Small jagged broken glass shard, clear crystalline with a faint cool blue tint, sharp uneven edges catching a single thin highlight, tiny translucent fingerprint smudge, dust-speck sparkle, looks like it was fished out of a junk box. ${STYLE_ITEM}.`,
    },
    {
        id: "lens-convex_lens",
        label: "Lens T2 — convex lens",
        category: "item",
        size: "square_small",
        prompt: `Single polished convex glass lens, perfectly round, thick in the middle and tapering at the edges, soft refracted light bending through the center, a subtle golden rim highlight, clean and simple. ${STYLE_ITEM}.`,
    },
    {
        id: "lens-reading_glasses",
        label: "Lens T3 — reading glasses",
        category: "item",
        size: "square_small",
        prompt: `Pair of vintage round reading glasses with thin brass wire frames, crystal-clear lenses with a gentle cyan reflection, tiny screws visible at the hinges, one earpiece folded, soft specular sheen on the lenses. ${STYLE_ITEM}.`,
    },
    {
        id: "lens-microscope",
        label: "Lens T4 — microscope (GOAL, Act 1)",
        category: "item",
        size: "square_small",
        prompt: `Ornate brass-and-chrome desktop microscope, glossy polished body, multiple precision lenses stacked on the turret, a small stage with a slide, rich warm golden glow outlining the silhouette, tiny star-sparkles around it indicating this is the goal item, premium legendary tier. ${STYLE_ITEM}.`,
    },
];

// Chain `tool` (Act 2) — rusty_nail → wire → screwdriver → wrench → hydraulic_shears
const TOOL_CHAIN: AssetEntry[] = [
    {
        id: "tool-rusty_nail",
        label: "Tool T1 — rusty nail",
        category: "item",
        size: "square_small",
        prompt: `Single old rusty iron nail, pitted orange-brown corrosion crusting the shaft, slightly bent tip, flat round head, tiny flakes of rust coming off, humble starting-tier junk-box object. ${STYLE_ITEM}.`,
    },
    {
        id: "tool-wire",
        label: "Tool T2 — coil of wire",
        category: "item",
        size: "square_small",
        prompt: `Small tidy coil of thick copper wire, warm reddish-orange metallic sheen, two wire ends poking out, faint oxidation here and there, crisp specular highlights on the loops. ${STYLE_ITEM}.`,
    },
    {
        id: "tool-screwdriver",
        label: "Tool T3 — screwdriver",
        category: "item",
        size: "square_small",
        prompt: `Classic flat-head screwdriver with a translucent red-and-yellow plastic handle, polished chromed steel shaft reflecting a bright highlight, slightly worn rubber grip, clean and simple hardware-store look. ${STYLE_ITEM}.`,
    },
    {
        id: "tool-wrench",
        label: "Tool T4 — wrench",
        category: "item",
        size: "square_small",
        prompt: `Heavy adjustable wrench, brushed chrome steel body with crisp reflections, knurled thumb-wheel adjuster, subtle oil-smear patina near the jaws, strong specular sheen indicating quality workshop tool. ${STYLE_ITEM}.`,
    },
    {
        id: "tool-hydraulic_shears",
        label: "Tool T5 — hydraulic shears (GOAL, Act 2)",
        category: "item",
        size: "square_small",
        prompt: `Compact red hydraulic bolt-cutter shears, glossy industrial crimson body with black rubber grips, a small hydraulic pressure gauge, thick chrome cutting jaws with a menacing sharp bevel, warm orange glow and tiny sparkle particles around the silhouette, premium legendary goal-tier weapon-tool. ${STYLE_ITEM}.`,
    },
];

// Chain `blender_power` (Act 3, sub-chain A) — spark → battery → generator → motor
const BLENDER_POWER_CHAIN: AssetEntry[] = [
    {
        id: "blender_power-spark",
        label: "Blender Power T1 — spark",
        category: "item",
        size: "square_small",
        prompt: `Tiny bright electric spark, vivid cyan-white core with a soft yellow halo, jagged lightning-shaped radial arms, a few small particle sparkles around it, looks like pure raw fury energy captured at the start of a chain. ${STYLE_ITEM}.`,
    },
    {
        id: "blender_power-battery",
        label: "Blender Power T2 — battery",
        category: "item",
        size: "square_small",
        prompt: `Single chunky cartoon D-cell battery, glossy red-and-black wrap with a bright yellow plus-terminal on top, crisp metallic bottom, tiny lightning bolt icon printed on the side, subtle specular highlights. ${STYLE_ITEM}.`,
    },
    {
        id: "blender_power-generator",
        label: "Blender Power T3 — generator",
        category: "item",
        size: "square_small",
        prompt: `Small portable electric generator unit, glossy yellow industrial housing with a black handle on top, visible cooling vents, a tiny gauge and a red power switch, a faint arc of electric energy crackling at the output port. ${STYLE_ITEM}.`,
    },
    {
        id: "blender_power-motor",
        label: "Blender Power T4 — motor (sub-chain A goal)",
        category: "item",
        size: "square_small",
        prompt: `Heavy-duty polished electric motor, chromed cylindrical body with cooling fins, copper-wound coils visible at one end, thick power cable coiled neatly, strong specular sheen, faint blue electric glow and subtle sparkle particles indicating this is a sub-chain goal component. ${STYLE_ITEM}.`,
    },
];

// Chain `blender_blade` (Act 3, sub-chain B) — dull_blade → sharp_blade → whirlwind_blade
const BLENDER_BLADE_CHAIN: AssetEntry[] = [
    {
        id: "blender_blade-dull_blade",
        label: "Blender Blade T1 — dull blade",
        category: "item",
        size: "square_small",
        prompt: `Small X-shaped blender blade, dull gray matte steel with visible nicks and light surface scratches, unimpressive muted finish, sitting flat and slightly off-kilter, clearly a beat-up starter component. ${STYLE_ITEM}.`,
    },
    {
        id: "blender_blade-sharp_blade",
        label: "Blender Blade T2 — sharp blade",
        category: "item",
        size: "square_small",
        prompt: `Mid-tier X-shaped blender blade, polished stainless steel with mirror-bright cutting edges, thin crisp highlight along each edge, clean and dangerous, a hint of cool blue reflected light. ${STYLE_ITEM}.`,
    },
    {
        id: "blender_blade-whirlwind_blade",
        label: "Blender Blade T3 — whirlwind blade (sub-chain B goal)",
        category: "item",
        size: "square_small",
        prompt: `Top-tier multi-tiered blender blade assembly with six razor-sharp curved blades stacked in a spiral, chromed mirror finish, a visible swirl of motion-blur wind vortex around it, tiny sparkles and a faint cyan energy aura, premium legendary sub-chain goal component. ${STYLE_ITEM}.`,
    },
];

// Final combined goal — motor + whirlwind_blade → electric_blender
const BLENDER_FINAL: AssetEntry[] = [
    {
        id: "blender-electric_blender",
        label: "Blender GOAL — electric blender (Act 3 final)",
        category: "item",
        size: "square_small",
        prompt: `Sleek high-end kitchen electric blender, thick tempered glass pitcher with measurement markings, glossy red-and-chrome base with a chunky control dial and a glowing power button, the whirlwind blade visible inside catching a highlight, subtle motion-blur hint around the pitcher suggesting latent power, warm golden rim glow and tiny sparkle particles indicating ultimate-weapon goal tier. ${STYLE_ITEM}.`,
    },
];

// ── 3. BACKGROUNDS ─────────────────────────────────────────────────────────

const BACKGROUNDS: AssetEntry[] = [
    {
        id: "bg-kitchen",
        label: "Kitchen — dim tupperware/fridge interior (Act 1)",
        category: "background",
        size: "portrait_2_3",
        prompt: `Dim moody interior view looking into a half-open refrigerator at night, rows of shadowy tupperware containers and half-eaten leftovers on the shelves, cold blue fridge-light spilling onto a scratched laminate countertop, a single flickering yellow kitchen bulb in the ceiling behind casting long hard shadows, subtle condensation fog, melancholy housewife-at-midnight atmosphere. ${STYLE_BG}.`,
    },
    {
        id: "bg-living-room",
        label: "Living room — modest couch (Act 1 microscopy reveal)",
        category: "background",
        size: "portrait_2_3",
        prompt: `Modest middle-class living room at night, a worn beige fabric couch with a slightly lumpy cushion, a low coffee table with a cooling cup of tea, a dim warm floor lamp casting honey-colored light, family photo frames slightly askew on the wall, muted TV glow flickering from off-frame, intimate domestic tension atmosphere. ${STYLE_BG}.`,
    },
    {
        id: "bg-trash",
        label: "Trash — grimy padlocked kitchen bin (Act 2)",
        category: "background",
        size: "portrait_2_3",
        prompt: `Close-up of a grimy dented metal kitchen trash bin in a narrow alley behind a house, a heavy rusted padlock chained through the lid, greasy stains and a few flies, a single harsh fluorescent security lamp overhead casting a cold green-tinged light, crumpled receipts peeking out through the lid gap, noir-investigation atmosphere. ${STYLE_BG}.`,
    },
    {
        id: "bg-vip",
        label: "VIP — opulent fruit bowl room w/ yogurt bath (Act 3)",
        category: "background",
        size: "portrait_2_3",
        prompt: `Opulent private VIP lounge inside a giant ornate fruit bowl themed like a luxury karaoke room, a steaming white yogurt bath in the center like a hot-tub, neon pink and violet backlighting reflecting off polished gold trim, plush velvet booths with scattered champagne flutes and fruit platters, mirror-ball sparkles on the ceiling, decadent scandalous nightlife atmosphere. ${STYLE_BG}.`,
    },
    {
        id: "bg-blender",
        label: "Blender — spinning blades close-up (Act 4)",
        category: "background",
        size: "portrait_2_3",
        prompt: `Extreme close-up looking down inside a blender pitcher, chrome blades spinning at full speed with a violent radial motion blur, a swirling vortex of red-pink juice and pulp splashing up the glass walls, hot white specular flashes on the blade edges, faint electric-arc sparks, terrifying kitchen-weapon atmosphere with visceral intensity. ${STYLE_BG}.`,
    },
    {
        id: "bg-juice-bar",
        label: "Juice bar — elegant fruit wine soiree (Act 4 epilogue)",
        category: "background",
        size: "portrait_2_3",
        prompt: `Elegant upscale rooftop fruit-wine soiree at dusk, long marble bar lined with tall crystal glasses of glowing amber, rosé and ruby fruit wines, warm string-lights overhead casting soft bokeh, lush potted fruit trees, a silk banner reading as pure pattern (no text), smartly dressed silhouettes of fruit guests mingling in the background, sophisticated triumphant epilogue atmosphere. ${STYLE_BG}.`,
    },
];

// ── 4. UI ELEMENTS ─────────────────────────────────────────────────────────

const UI_ELEMENTS: AssetEntry[] = [
    {
        id: "ui-order-card",
        label: "Order card — parchment task frame",
        category: "ui",
        size: "square_small",
        prompt: `Vertical parchment-style task card frame for a mobile merge game, aged cream paper with softly curled top and bottom edges, a tiny red wax-seal stamp in the upper-right corner, faint horizontal ruled lines in the center indicating where text will go, thin dark ink-line border, subtle paper fiber texture, no typography, centered on a solid white background. ${STYLE_UI}.`,
    },
    {
        id: "ui-energy-bolt",
        label: "Energy / stamina bolt icon",
        category: "ui",
        size: "square_small",
        prompt: `Bright stylized energy lightning-bolt icon for a mobile game stamina meter, vivid golden yellow core with a warm orange outer glow, thick rounded cartoon bevel, tiny white sparkle highlights, embossed 3D feel, centered on a solid white background. ${STYLE_UI}.`,
    },
];

// ── 5. COVER IMAGE ─────────────────────────────────────────────────────────

const COVER_ASSETS: AssetEntry[] = [
    {
        id: "cover-title",
        label: "Title card — 致命果汁 · 苹果妻子的复仇",
        category: "cover",
        size: "portrait_9_16",
        prompt: `Dramatic vertical 9:16 title card for a revenge-drama mobile mini-game. A glowing crimson anthropomorphic apple (the wife) stands heroic at center-bottom with fierce narrowed eyes, a subtle red aura radiating behind her. Behind her looms the ominous silhouette of a blender pitcher with spinning blades, lit with cinematic red and magenta rim lighting. Splashes of fruit juice arc across the scene like blood. At the top, the title is rendered in bold brush-stroked Chinese calligraphy: "致命果汁" (large, crimson with a gold outline), and directly beneath it a smaller subtitle in the same brush style: "苹果妻子的复仇". High-contrast cinematic lighting, tabloid-poster energy, premium vertical movie-poster composition, rich deep blacks and glossy reds.`,
    },
];

// ── Full manifest ──────────────────────────────────────────────────────────

export const ASSET_MANIFEST: AssetEntry[] = [
    ...CHARACTERS,
    ...LENS_CHAIN,
    ...TOOL_CHAIN,
    ...BLENDER_POWER_CHAIN,
    ...BLENDER_BLADE_CHAIN,
    ...BLENDER_FINAL,
    ...BACKGROUNDS,
    ...UI_ELEMENTS,
    ...COVER_ASSETS,
];

// ── Lookup helpers ─────────────────────────────────────────────────────────

/** Get all assets in a category */
export function getAssetsByCategory(category: AssetCategory): AssetEntry[] {
    return ASSET_MANIFEST.filter((a) => a.category === category);
}

/** Get a single asset by id */
export function getAsset(id: string): AssetEntry | undefined {
    return ASSET_MANIFEST.find((a) => a.id === id);
}

/**
 * Map `{chainId}:{tier}` → asset id. Consumed by `src/main.ts` and
 * `src/engine/utils/AssetLoader.ts` to resolve merge-item sprites.
 *
 * ChainIds match CONTRACT.md: `lens` | `tool` | `blender_power` | `blender_blade`.
 * The final combined goal (`electric_blender`) is exposed under a synthetic
 * `blender:final` key so the UI can request it without knowing which
 * sub-chain assembled it.
 */
export const CHAIN_TIER_TO_ASSET: Record<string, string> = {
    // Chain `lens` (Act 1)
    "lens:1": "lens-glass_shard",
    "lens:2": "lens-convex_lens",
    "lens:3": "lens-reading_glasses",
    "lens:4": "lens-microscope",
    // Chain `tool` (Act 2)
    "tool:1": "tool-rusty_nail",
    "tool:2": "tool-wire",
    "tool:3": "tool-screwdriver",
    "tool:4": "tool-wrench",
    "tool:5": "tool-hydraulic_shears",
    // Chain `blender_power` (Act 3, sub-chain A)
    "blender_power:1": "blender_power-spark",
    "blender_power:2": "blender_power-battery",
    "blender_power:3": "blender_power-generator",
    "blender_power:4": "blender_power-motor",
    // Chain `blender_blade` (Act 3, sub-chain B)
    "blender_blade:1": "blender_blade-dull_blade",
    "blender_blade:2": "blender_blade-sharp_blade",
    "blender_blade:3": "blender_blade-whirlwind_blade",
    // Final combined goal (motor + whirlwind_blade → electric_blender)
    "blender:final": "blender-electric_blender",
};

// ── Stats ──────────────────────────────────────────────────────────────────

export const MANIFEST_STATS = {
    total: ASSET_MANIFEST.length,
    characters: CHARACTERS.length,
    items:
        LENS_CHAIN.length +
        TOOL_CHAIN.length +
        BLENDER_POWER_CHAIN.length +
        BLENDER_BLADE_CHAIN.length +
        BLENDER_FINAL.length,
    backgrounds: BACKGROUNDS.length,
    ui: UI_ELEMENTS.length,
    covers: COVER_ASSETS.length,
} as const;
