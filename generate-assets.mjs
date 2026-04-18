/**
 * Deadly Juice (致命果汁) — sprite asset generator.
 *
 * Primary endpoint:  `fal-ai/nano-banana-2`
 *                    (Google Nano Banana 2 / Gemini 3 Flash Image, via FAL)
 *   Docs:    https://fal.ai/models/fal-ai/nano-banana-2
 *   Pricing: $0.04 / image @ 1K (source: fal.ai model card, Nov 2025)
 *
 * Cut-out pass:      `fal-ai/imageutils/rembg`
 *   Run only for `character` and `item` categories — Nano Banana 2 does NOT
 *   natively return transparent PNGs, so we do a second pass to produce the
 *   alpha-cut versions the game renderer actually reads
 *   (`public/assets/character-nobg/` and `public/assets/item-nobg/`, see
 *   `src/engine/utils/AssetLoader.ts` and `src/main.ts`).
 *
 * Why this endpoint (vs Recraft v4 that the repo used before):
 *   - Nano Banana 2 is significantly better at stylized, character-consistent
 *     illustrated sprites — essential for keeping Apple / Banana / Cherry /
 *     Lemon visually coherent across many mood variants.
 *   - Nano Banana 2 also renders Chinese calligraphy cleanly (the cover
 *     needs "致命果汁" + "苹果妻子的复仇") whereas Recraft v4 frequently
 *     produces garbled glyphs.
 *
 * Model I/O quirks vs Recraft v4:
 *   - No `image_size` string — takes `aspect_ratio` + `resolution`.
 *   - `resolution ∈ { "512x512", "1K", "2K", "4K" }`.
 *   - `aspect_ratio ∈ { "auto", "21:9", "16:9", "3:2", "4:3", "5:4",
 *                        "1:1", "4:5", "3:4", "2:3", "9:16" }`.
 *   - Returns PNG, but without alpha — hence the rembg pass for sprites.
 *
 * Usage:
 *   FAL_KEY=... node generate-assets.mjs             # everything
 *   FAL_KEY=... node generate-assets.mjs character   # one category only
 *   FAL_KEY=... node generate-assets.mjs item
 *   FAL_KEY=... node generate-assets.mjs background
 *   FAL_KEY=... node generate-assets.mjs ui
 *   FAL_KEY=... node generate-assets.mjs cover
 *
 * Idempotent: any asset whose output PNG already exists is skipped. For
 * character/item assets, the base PNG and the no-bg PNG are tracked
 * independently, so a half-finished rembg pass can be resumed without
 * re-spending on image generation.
 */
import { fal } from "@fal-ai/client";
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
} from "fs";
import { join } from "path";

// ── 0. Load .env ───────────────────────────────────────────────────────────
try {
  for (const line of readFileSync(".env", "utf-8").split("\n")) {
    const eq = line.indexOf("=");
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (k && !process.env[k]) process.env[k] = v;
    }
  }
} catch {
  // no .env — rely on ambient env
}

if (!process.env.FAL_KEY) {
  console.error("✗ FAL_KEY missing — set it in .env or the environment.");
  process.exit(1);
}
fal.config({ credentials: process.env.FAL_KEY });

// ── 1. Model slugs ─────────────────────────────────────────────────────────
const MODEL_IMAGE = "fal-ai/nano-banana-2";
const MODEL_REMBG = "fal-ai/imageutils/rembg";

// ── 2. Load the manifest ───────────────────────────────────────────────────
//
// We evaluate `src/assets/manifest.plan.ts` after stripping its TypeScript
// syntax to plain JS. This avoids an extra tsc step and keeps the generator
// a single standalone file.
let src = readFileSync("src/assets/manifest.plan.ts", "utf-8");

/**
 * Remove every `interface Foo { ... }` block by walking balanced braces.
 * Resilient to `}` occurring inside JSDoc comments within the interface.
 */
function stripInterfaceBlocks(source) {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const next = source.indexOf("interface", i);
    if (next === -1) {
      out += source.slice(i);
      break;
    }
    // Ensure the match is a word boundary (not `Xinterface` or `interfaceY`).
    const prev = next === 0 ? "" : source[next - 1];
    const after = source[next + "interface".length];
    if (/\w/.test(prev) || !/\s/.test(after ?? "")) {
      out += source.slice(i, next + 1);
      i = next + 1;
      continue;
    }
    // Find the opening brace after `interface <name>`.
    const openBrace = source.indexOf("{", next);
    if (openBrace === -1) {
      out += source.slice(i);
      break;
    }
    // Walk balanced braces forward.
    let depth = 1;
    let j = openBrace + 1;
    while (j < source.length && depth > 0) {
      const ch = source[j];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      j++;
    }
    // Drop `[i .. j)` — the entire interface declaration.
    out += source.slice(i, next);
    i = j;
  }
  return out;
}

// Strip type-only constructs. Order matters.
src = src.replace(/^export\s+/gm, "");
// Remove `interface Foo { ... }` blocks using a balanced-brace walk. A naive
// `[^}]*` match breaks if a JSDoc comment inside the interface contains `}`.
src = stripInterfaceBlocks(src);
// Remove `type Foo = ...;` aliases (single-statement, possibly multi-line).
src = src.replace(/^\s*type\s+\w+\s*=[\s\S]*?;\s*$/gm, "");
// Strip return-type annotations:  `): Foo { ` → `) { `
src = src.replace(/\)\s*:\s*[^{)]+?\{/g, ") {");
// Strip param annotations — whitelist our known types.
src = src.replace(
  /(\w)\s*:\s*(?:string|number|boolean|AssetEntry\[\]|AssetEntry|AssetCategory|ImageSize|Record<[^>]+>)(?:\s*\|\s*\w+)*/g,
  "$1",
);
// Strip annotations on `const`/`let` declarations.
src = src.replace(
  /:\s*(?:AssetEntry\[\]|AssetEntry|AssetCategory|ImageSize|Record<[^>]+>|string|number)\s*(?=[=,;\)])/g,
  "",
);
// Drop `as const` (runtime-only narrowing marker).
src = src.replace(/\bas\s+const\b/g, "");

// Bundle the stripped module into a function that hands us back the manifest.
src += '\nreturn typeof ASSET_MANIFEST !== "undefined" ? ASSET_MANIFEST : [];';

/** @type {Array<Record<string, unknown>>} */
let ASSETS;
try {
  ASSETS = new Function(src)();
} catch (e) {
  console.error("✗ Failed to parse manifest.plan.ts:", e.message);
  console.error(e.stack?.split("\n").slice(0, 5).join("\n"));
  process.exit(1);
}

console.log(`Loaded ${ASSETS.length} assets from manifest.plan.ts`);

// ── 3. Filter by category (optional CLI arg) ───────────────────────────────
const filterCat = process.argv[2];
const toGenerate = filterCat
  ? ASSETS.filter((e) => e.category === filterCat)
  : ASSETS;
console.log(
  `Generating ${toGenerate.length} asset(s)${
    filterCat ? ` (category: ${filterCat})` : ""
  }\n`,
);

// ── 4. Output dirs ─────────────────────────────────────────────────────────
const outDir = "public/assets";
const ALL_DIRS = [
  "character",
  "item",
  "background",
  "ui",
  "cover",
  "character-nobg",
  "item-nobg",
];
for (const cat of ALL_DIRS) {
  mkdirSync(join(outDir, cat), { recursive: true });
}

// ── 5. Logical `size` → Nano Banana 2 (aspect_ratio, resolution) ──────────
//
// Keep in sync with the `ImageSize` union in `src/assets/manifest.plan.ts`.
// Logical pixels documented here are the target — Nano Banana 2 returns
// images sized by its own internal heuristic from `aspect_ratio + resolution`
// which matches closely enough for sprite use.
const SIZE_MAP = {
  square:        { aspect_ratio: "1:1",  resolution: "1K"       }, // 1024 × 1024
  // 512×512 is documented but rejected at runtime by fal-ai/nano-banana-2
  // (Unprocessable Entity). Use 1K and let the game renderer scale down.
  square_small:  { aspect_ratio: "1:1",  resolution: "1K"       }, // 1024 × 1024
  portrait_2_3:  { aspect_ratio: "2:3",  resolution: "2K"       }, // 1024 × 1536
  portrait_9_16: { aspect_ratio: "9:16", resolution: "2K"       }, // 1080 × 1920
};

function sizeToNanoBanana(size) {
  const mapped = SIZE_MAP[size];
  if (!mapped) {
    console.warn(`  ! unknown size "${size}" — falling back to 1:1 / 1K`);
    return { aspect_ratio: "1:1", resolution: "1K" };
  }
  return mapped;
}

// Categories that need a transparent-background cut-out pass.
const NOBG_CATEGORIES = new Set(["character", "item"]);

// ── 6. Generate one asset (image + optional rembg) ────────────────────────
const BATCH_SIZE = 5;
let baseSuccess = 0;
let baseSkipped = 0;
let baseFailed = 0;
let nobgSuccess = 0;
let nobgSkipped = 0;
let nobgFailed = 0;

async function generateOne(entry) {
  const basePath = join(outDir, entry.category, `${entry.id}.png`);
  const needsNobg = NOBG_CATEGORIES.has(entry.category);
  const nobgPath = needsNobg
    ? join(outDir, `${entry.category}-nobg`, `${entry.id}.png`)
    : null;

  const baseExists = existsSync(basePath);
  const nobgExists = needsNobg && existsSync(nobgPath);

  // Nothing to do — both outputs already on disk.
  if (baseExists && (!needsNobg || nobgExists)) {
    console.log(`  ✓ SKIP ${entry.id} (already on disk)`);
    baseSkipped++;
    if (needsNobg) nobgSkipped++;
    return;
  }

  const { aspect_ratio, resolution } = sizeToNanoBanana(entry.size);

  // ── Pass 1: Nano Banana 2 (base PNG) ──────────────────────────────────
  //
  // Holds the URL to feed into rembg below — either the freshly generated
  // image URL (from FAL) or a re-uploaded URL when only the nobg pass is
  // missing.
  let sourceUrlForRembg = null;

  if (!baseExists) {
    try {
      console.log(
        `  ⏳ ${entry.id} — ${entry.label} (${aspect_ratio} ${resolution})`,
      );
      const result = await fal.subscribe(MODEL_IMAGE, {
        input: {
          prompt: entry.prompt,
          aspect_ratio,
          resolution,
          num_images: 1,
          output_format: "png",
        },
      });

      const imageUrl = result?.data?.images?.[0]?.url;
      if (!imageUrl) {
        throw new Error(
          `No image URL in response: ${JSON.stringify(
            result?.data,
          )?.slice(0, 200)}`,
        );
      }
      sourceUrlForRembg = imageUrl;

      const imgRes = await fetch(imageUrl);
      if (!imgRes.ok) throw new Error(`download HTTP ${imgRes.status}`);
      const buffer = Buffer.from(await imgRes.arrayBuffer());
      writeFileSync(basePath, buffer);
      console.log(
        `  ✓ ${entry.id} (${Math.round(buffer.length / 1024)}KB)`,
      );
      baseSuccess++;
    } catch (err) {
      console.error(`  ✗ ${entry.id} — ${err.message}`);
      baseFailed++;
      return; // can't do rembg without a base
    }
  } else {
    baseSkipped++;
    // Base already exists but nobg is missing. We need a URL for rembg —
    // upload the local PNG to FAL storage to get one.
    if (needsNobg && !nobgExists) {
      try {
        const buffer = readFileSync(basePath);
        const blob = new Blob([buffer], { type: "image/png" });
        sourceUrlForRembg = await fal.storage.upload(blob);
      } catch (err) {
        console.error(
          `  ✗ ${entry.id} — cannot re-upload for rembg: ${err.message}`,
        );
        nobgFailed++;
        return;
      }
    }
  }

  // ── Pass 2: rembg (transparent cut-out, characters + items only) ──────
  if (!needsNobg || nobgExists || !sourceUrlForRembg) return;

  try {
    console.log(`  ⏳ rembg ${entry.id}`);
    const rembgRes = await fal.subscribe(MODEL_REMBG, {
      input: { image_url: sourceUrlForRembg },
    });
    const outUrl = rembgRes?.data?.image?.url;
    if (!outUrl) throw new Error("No rembg image URL in response");

    const imgRes = await fetch(outUrl);
    if (!imgRes.ok) throw new Error(`rembg download HTTP ${imgRes.status}`);
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    writeFileSync(nobgPath, buffer);
    console.log(
      `  ✓ rembg ${entry.id} (${Math.round(buffer.length / 1024)}KB)`,
    );
    nobgSuccess++;
  } catch (err) {
    console.error(`  ✗ rembg ${entry.id} — ${err.message}`);
    nobgFailed++;
  }
}

// ── 7. Drive batches ──────────────────────────────────────────────────────
async function run() {
  const t0 = Date.now();
  for (let i = 0; i < toGenerate.length; i += BATCH_SIZE) {
    const batch = toGenerate.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(toGenerate.length / BATCH_SIZE);
    console.log(`Batch ${batchNum}/${totalBatches}`);
    await Promise.all(batch.map(generateOne));
    console.log("");
  }
  const elapsed = Math.round((Date.now() - t0) / 1000);
  console.log("═".repeat(60));
  console.log(
    `Base:  ${baseSuccess} generated, ${baseSkipped} skipped, ${baseFailed} failed`,
  );
  console.log(
    `Rembg: ${nobgSuccess} generated, ${nobgSkipped} skipped, ${nobgFailed} failed`,
  );
  console.log(`Done in ${elapsed}s`);
  console.log(`Assets at: ${outDir}/`);
}

run().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
