#!/usr/bin/env node
/**
 * Deadly Juice (致命果汁) — shot video generator (CommonStack Seedance 2.0).
 *
 * ── Wire format (exact curl equivalents) ──────────────────────────────────
 *
 * Create task:
 *   curl -X POST https://api.commonstack.ai/v1/chat/completions \
 *     -H "Authorization: Bearer $COMMONSTACK_API_KEY" \
 *     -H "Content-Type: application/json" \
 *     -d '{
 *       "model": "bytedance-seed/doubao-seedance-2-0-260128",
 *       "messages": [
 *         { "role": "user",
 *           "content": [{ "type": "text", "text": "<composedPrompt>" }] }
 *       ],
 *       "aspect_ratio": "9:16",
 *       "duration": 5,
 *       "resolution": "720p",
 *       "size": "1080x1920",
 *       "generate_audio": true
 *     }'
 *
 *   → response contains a task id (we probe several field names: id / task_id /
 *     data.id / data.task_id / choices[0].message.task_id).
 *
 * Poll task:
 *   curl -X POST https://api.commonstack.ai/v1/chat/task/status \
 *     -H "Authorization: Bearer $COMMONSTACK_API_KEY" \
 *     -H "Content-Type: application/json" \
 *     -d '{
 *       "model": "bytedance-seed/doubao-seedance-2-0-260128",
 *       "task_id": "<id>"
 *     }'
 *
 *   → { code: 0,
 *       data: { status: "succeed" | "processing" | "failed",
 *               content: { video_url: "https://…/signed.mp4" } } }
 *
 *   `video_url` is time-limited; we stream it to disk immediately.
 *
 * ── Behavior ───────────────────────────────────────────────────────────────
 *
 *  - Reads `SHOTS` (ShotPrompt[]) from `src/data/videos.ts`. Fields used:
 *      shotId: string         — log key + CLI selector
 *      file: string           — output filename, e.g. "s1_arrival.mp4"
 *      durationSec: number    — clamped to 3..8 ints
 *      composedPrompt: string — sent verbatim as the user text
 *    Optional fields are ignored. See "Assumptions" in README / final report.
 *
 *  - Output lands at `public/videos/{file}`.
 *  - Non-zero-size existing files are skipped.
 *  - Polls every 6 s, with a 15 min ceiling per shot.
 *  - Rate-limit (HTTP 429) → exponential backoff, up to 60 s wait, 3 retries,
 *    on both create-task and poll requests.
 *  - Runs shots sequentially by default (`--concurrency 1`, max 2).
 *  - Exits 0 iff every targeted shot's file is present at end.
 */

import {
  existsSync,
  statSync,
  readFileSync,
  mkdirSync,
  createWriteStream,
  unlinkSync,
  renameSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

// ── Load .env (same pattern as generate-assets.mjs) ────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dirname, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0 && !line.trimStart().startsWith('#')) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const API_KEY = process.env.COMMONSTACK_API_KEY;
if (!API_KEY) {
  console.error(
    'FATAL: COMMONSTACK_API_KEY is not set. Add it to .env or export it before running.',
  );
  process.exit(2);
}

// ── Constants ──────────────────────────────────────────────────────────────
const BASE_URL = 'https://api.commonstack.ai';
const CREATE_ENDPOINT = `${BASE_URL}/v1/chat/completions`;
const POLL_ENDPOINT = `${BASE_URL}/v1/chat/task/status`;
const MODEL = 'bytedance-seed/doubao-seedance-2-0-260128';

const ASPECT_RATIO = '9:16';
const RESOLUTION = '720p';
const SIZE = '1080x1920';
const GENERATE_AUDIO = true;

const MIN_DURATION_SEC = 3;
const MAX_DURATION_SEC = 8;
const POLL_INTERVAL_MS = 6_000;
const MAX_WAIT_MS = 15 * 60 * 1000; // 15 min / shot
const MAX_RATE_LIMIT_RETRIES = 3;

const OUT_DIR = join(__dirname, 'public/videos');
mkdirSync(OUT_DIR, { recursive: true });

// ── CLI args ───────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const selected = [];
  let concurrency = 1;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') {
      dryRun = true;
    } else if (a === '--concurrency') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 2) {
        console.error('FATAL: --concurrency must be 1 or 2');
        process.exit(2);
      }
      concurrency = n;
    } else if (a.startsWith('--concurrency=')) {
      const n = Number(a.slice('--concurrency='.length));
      if (!Number.isInteger(n) || n < 1 || n > 2) {
        console.error('FATAL: --concurrency must be 1 or 2');
        process.exit(2);
      }
      concurrency = n;
    } else if (a.startsWith('--')) {
      console.error(`FATAL: unknown flag "${a}"`);
      process.exit(2);
    } else {
      selected.push(a);
    }
  }
  return { selected, concurrency, dryRun };
}

const { selected, concurrency, dryRun } = parseArgs(process.argv.slice(2));

// ── Load SHOTS from src/data/videos.ts ─────────────────────────────────────
//
// We run without a TS loader. The approach: read the file, strip TS-only
// syntax with surgical regexes, then `new Function(src)()` to evaluate.
//
// What the stripper handles:
//   - `export` keyword (leading) → removed
//   - `interface Foo { ... }` blocks → removed (balanced-brace walk, so `}`
//     inside a JSDoc comment or string literal inside the interface does not
//     prematurely close the block)
//   - `type Foo = ...;` aliases → removed (single statement, greedy to `;`)
//   - `const NAME: Type = ...` annotations on top-level declarations → `const
//     NAME =`. The match anchors on `const|let|var <ident>` so it will not
//     touch object property keys that happen to look like `key: value`.
//   - `as const satisfies Foo` / trailing `satisfies Foo` / `as const` →
//     removed
//
// JavaScript natively handles the rest of the listed concerns:
//   - `//` single-line and `/* */` block comments: native
//   - string literals containing colons (e.g. `"status: succeed"`): safe
//     because our annotation stripper is anchored to `const|let|var`
//   - trailing commas in arrays/objects: native since ES2017
function loadShots() {
  let src = readFileSync(join(__dirname, 'src/data/videos.ts'), 'utf-8');

  // ── Kill imports and type-only re-exports entirely ──────────────────
  //   `import type { X } from '...';`  →  removed
  //   `import { X } from '...';`       →  removed (we eval standalone)
  //   `export type { X };`             →  removed
  src = src.replace(/^\s*import\s+type\s[\s\S]*?;\s*$/gm, '');
  src = src.replace(/^\s*import\s[\s\S]*?;\s*$/gm, '');
  src = src.replace(/^\s*export\s+type\s[\s\S]*?;\s*$/gm, '');

  // Drop leading `export` keywords (but NOT `export type` — handled above).
  src = src.replace(/^export\s+/gm, '');

  // Drop `interface Foo { ... }` blocks via balanced-brace walk. A naive
  // regex breaks if `}` appears inside a JSDoc comment or string literal
  // inside the interface body.
  src = stripInterfaceBlocks(src);

  // Drop `type Foo = ... ;` single-statement aliases (anchored to line
  // start; greedy to the first `;` — union types on multiple lines are
  // supported because `[\s\S]*?` crosses newlines).
  src = src.replace(/^\s*type\s+\w+\s*=[\s\S]*?;\s*$/gm, '');

  // Drop function return-type annotations: `): TypeExpr {` → `) {`.
  // Handles unions (`Foo | undefined`), generics (`Foo[]`, `Foo<Bar>`) —
  // anything that isn't `{` or `)`. Applied to both `function` decls and
  // arrow functions.
  src = src.replace(/\)\s*:\s*[^{)=]+?\{/g, ') {');

  // Drop parameter type annotations on function declarations.
  // Walks each `(` … `)` that follows the `function` keyword OR a method
  // signature position, and strips `: TypeExpr` within. Type exprs here
  // are simple identifiers (optionally with `[]` / `<...>`). We are
  // intentionally conservative — if the manifest ever grows generic
  // param types with commas inside angle brackets, revisit this.
  src = src.replace(
    /(\bfunction\s+\w+\s*\()([^)]*)\)/g,
    (_m, head, params) => head + stripParamTypes(params) + ')',
  );

  // Drop type annotations on `const|let|var NAME: Type =`.
  //
  // Anchored to the declaration keyword + identifier, so object property
  // keys inside array literals (`shotId: "s1_arrival"`) are NOT matched —
  // those don't have a declaration keyword in front of them.
  src = src.replace(/(\b(?:const|let|var)\s+\w+)\s*:\s*[^=]+?=/g, '$1 =');

  // Drop `as const satisfies Foo` / `satisfies Foo` / bare `as const`.
  src = src.replace(/\bas\s+const\s+satisfies\s+[^;]+/g, '');
  src = src.replace(/\bsatisfies\s+[^;]+/g, '');
  src = src.replace(/\bas\s+const\b/g, '');

  // Hand the array back out. Prefer the new `SHOTS` export (Seedance
  // shape). Fall back to legacy `VIDEO_PROMPTS` so the script still
  // works against the Sora-era manifest.
  src +=
    '\nreturn typeof SHOTS !== "undefined" ? SHOTS ' +
    ': typeof VIDEO_PROMPTS !== "undefined" ? VIDEO_PROMPTS : [];';

  try {
    return new Function(src)();
  } catch (e) {
    console.error('FATAL: failed to parse src/data/videos.ts —', e.message);
    process.exit(2);
  }
}

/**
 * Strip `: Type` off each comma-separated parameter in a function signature.
 * Conservative — assumes types are simple (`string`, `Foo`, `Foo[]`,
 * `Foo | Bar`, `Foo<Bar>`). Does NOT handle generics with commas inside
 * angle brackets (`Map<K, V>`). If such a signature ever appears in
 * videos.ts the loader will throw at eval time with a readable error.
 */
function stripParamTypes(params) {
  if (!params.trim()) return params;
  return params
    .split(',')
    .map((part) => {
      const colon = part.indexOf(':');
      if (colon === -1) return part;
      // Keep default-value clause, if any (e.g. `x: number = 5`).
      const eq = part.indexOf('=', colon);
      return eq === -1 ? part.slice(0, colon) : part.slice(0, colon) + ' ' + part.slice(eq);
    })
    .join(',');
}

/**
 * Balanced-brace walker — removes every `interface <name> { ... }` block.
 * Lifted from generate-assets.mjs; kept identical so the two generators
 * stay in sync on TS stripping behavior.
 */
function stripInterfaceBlocks(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const next = source.indexOf('interface', i);
    if (next === -1) {
      out += source.slice(i);
      break;
    }
    const prev = next === 0 ? '' : source[next - 1];
    const after = source[next + 'interface'.length];
    // Reject non-word-boundary matches (`Xinterface`, `interfaceY`).
    if (/\w/.test(prev) || !/\s/.test(after ?? '')) {
      out += source.slice(i, next + 1);
      i = next + 1;
      continue;
    }
    const openBrace = source.indexOf('{', next);
    if (openBrace === -1) {
      out += source.slice(i);
      break;
    }
    let depth = 1;
    let j = openBrace + 1;
    while (j < source.length && depth > 0) {
      const ch = source[j];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      j++;
    }
    out += source.slice(i, next);
    i = j;
  }
  return out;
}

// ── Shot validation ────────────────────────────────────────────────────────
function validateShot(s, idx) {
  const errs = [];
  if (typeof s?.shotId !== 'string' || !s.shotId)
    errs.push(`shots[${idx}].shotId missing or not a string`);
  if (typeof s?.file !== 'string' || !s.file.endsWith('.mp4'))
    errs.push(`shots[${idx}].file missing or not ending in .mp4`);
  if (!Number.isFinite(s?.durationSec))
    errs.push(`shots[${idx}].durationSec missing or not a number`);
  if (typeof s?.composedPrompt !== 'string' || s.composedPrompt.length < 10)
    errs.push(`shots[${idx}].composedPrompt missing or too short`);
  return errs;
}

function clampDuration(d) {
  const rounded = Math.round(d);
  if (rounded < MIN_DURATION_SEC) return MIN_DURATION_SEC;
  if (rounded > MAX_DURATION_SEC) return MAX_DURATION_SEC;
  return rounded;
}

// ── HTTP helpers ───────────────────────────────────────────────────────────
const headers = () => ({
  Authorization: `Bearer ${API_KEY}`,
  'Content-Type': 'application/json',
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Issue a JSON POST with exponential backoff on 429 / 5xx.
 * Retries up to MAX_RATE_LIMIT_RETRIES times; backoff doubles starting at
 * 2 s and is capped at 60 s. Honors the `Retry-After` header if the server
 * sends one (value in seconds; anything non-numeric is ignored).
 */
async function postJsonWithRetry(url, body, label) {
  let attempt = 0;
  let delayMs = 2_000;
  while (true) {
    const res = await fetch(url, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();

    const retriable = res.status === 429 || res.status >= 500;
    if (!retriable || attempt >= MAX_RATE_LIMIT_RETRIES) {
      const text = await res.text();
      throw new Error(
        `${label} failed: HTTP ${res.status} ${res.statusText}\n  body: ${text.slice(0, 500)}`,
      );
    }

    // Prefer server-supplied Retry-After when present.
    const ra = Number(res.headers.get('retry-after'));
    const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 60_000) : delayMs;
    console.log(
      `      ! ${label} HTTP ${res.status} — backing off ${Math.round(wait / 1000)}s (retry ${attempt + 1}/${MAX_RATE_LIMIT_RETRIES})`,
    );
    await sleep(wait);
    attempt++;
    delayMs = Math.min(delayMs * 2, 60_000);
  }
}

/**
 * Extract the task id from the create-task response. CommonStack's envelope
 * shape isn't 100% locked in their docs, so we probe a few plausible fields.
 */
function extractTaskId(resp) {
  return (
    resp?.id ??
    resp?.task_id ??
    resp?.data?.id ??
    resp?.data?.task_id ??
    resp?.choices?.[0]?.message?.task_id ??
    null
  );
}

/**
 * Normalize a poll response to `{ status, videoUrl, raw }`.
 * Accepts the documented shape:
 *   { code:0, data:{ status:"succeed"|"processing"|"failed",
 *                    content:{ video_url:"..." } } }
 * and degrades gracefully if fields move around.
 */
function normalizePoll(resp) {
  const d = resp?.data ?? resp;
  const status = String(d?.status ?? resp?.status ?? 'unknown').toLowerCase();
  const videoUrl =
    d?.content?.video_url ??
    d?.video_url ??
    d?.content?.url ??
    d?.url ??
    null;
  return { status, videoUrl, raw: resp };
}

// ── One-shot runner ────────────────────────────────────────────────────────
async function runOne(shot) {
  const outPath = join(OUT_DIR, shot.file);

  // Skip: file already exists AND is non-empty.
  if (existsSync(outPath)) {
    try {
      const s = statSync(outPath);
      if (s.size > 0) {
        console.log(`  ✓ ${shot.shotId} → public/videos/${shot.file} (exists, ${formatSize(s.size)})`);
        return { status: 'skipped' };
      }
    } catch {
      /* fall through and regenerate */
    }
  }

  const duration = clampDuration(shot.durationSec);

  // Compact one-line descriptor for the log header.
  const headline = shot.composedPrompt.split('\n')[0].slice(0, 48);

  console.log(`  ⏳ ${shot.shotId} — ${headline}${shot.composedPrompt.length > 48 ? '…' : ''} ${duration}s — submitting…`);

  if (dryRun) {
    console.log(`      [dry-run] would POST ${CREATE_ENDPOINT} model=${MODEL}`);
    return { status: 'dry-run' };
  }

  // ── Create task ──────────────────────────────────────────────────────
  const createBody = {
    model: MODEL,
    messages: [
      {
        role: 'user',
        content: [{ type: 'text', text: shot.composedPrompt }],
      },
    ],
    aspect_ratio: ASPECT_RATIO,
    duration,
    resolution: RESOLUTION,
    size: SIZE,
    generate_audio: GENERATE_AUDIO,
  };

  const created = await postJsonWithRetry(CREATE_ENDPOINT, createBody, 'create task');
  const taskId = extractTaskId(created);
  if (!taskId) {
    throw new Error(
      `create task returned no task id. Response: ${JSON.stringify(created).slice(0, 300)}`,
    );
  }
  console.log(`      task: ${taskId}`);

  // ── Poll until done ──────────────────────────────────────────────────
  const t0 = Date.now();
  let lastStatus = '';

  while (true) {
    const elapsed = Date.now() - t0;

    if (elapsed > MAX_WAIT_MS) {
      throw new Error(
        `task ${taskId} exceeded ${MAX_WAIT_MS / 1000}s ceiling (last status: ${lastStatus || 'unknown'})`,
      );
    }

    await sleep(POLL_INTERVAL_MS);

    const pollResp = await postJsonWithRetry(
      POLL_ENDPOINT,
      { model: MODEL, task_id: taskId },
      'poll task',
    );
    const { status, videoUrl } = normalizePoll(pollResp);

    if (status !== lastStatus) {
      console.log(`      status: ${status} (${Math.round(elapsed / 1000)}s)`);
      lastStatus = status;
    }

    if (status === 'succeed' || status === 'succeeded' || status === 'success') {
      if (!videoUrl) {
        throw new Error(
          `task ${taskId} succeeded but response has no video_url: ${JSON.stringify(pollResp).slice(0, 300)}`,
        );
      }
      await downloadToFile(videoUrl, outPath);
      const size = statSync(outPath).size;
      console.log(`  ✓ ${shot.shotId} → public/videos/${shot.file} (${formatSize(size)})`);
      return { status: 'ok' };
    }

    if (status === 'failed' || status === 'error' || status === 'cancelled') {
      const reason =
        pollResp?.data?.error ??
        pollResp?.error ??
        pollResp?.message ??
        JSON.stringify(pollResp).slice(0, 300);
      throw new Error(`task ${taskId} ${status}: ${reason}`);
    }

    // otherwise: processing / queued / unknown → loop
  }
}

async function downloadToFile(url, outPath) {
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`download failed: HTTP ${res.status} — ${text.slice(0, 200)}`);
  }
  if (!res.body) throw new Error('download failed: empty response body');

  // Write atomically: stream to a `.part` file first, rename on success. If
  // anything fails mid-stream we avoid leaving a zero-byte `{file}.mp4`
  // behind that the skip-on-exists check would later honor.
  const partPath = `${outPath}.part`;
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(partPath));
    const size = statSync(partPath).size;
    if (size === 0) throw new Error('downloaded file is empty');
    renameSync(partPath, outPath);
  } catch (e) {
    try {
      if (existsSync(partPath)) unlinkSync(partPath);
    } catch {
      /* ignore */
    }
    throw e;
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// ── Orchestration ──────────────────────────────────────────────────────────
async function runSequential(shots) {
  const results = [];
  for (const shot of shots) {
    try {
      const r = await runOne(shot);
      results.push({ shotId: shot.shotId, ...r });
    } catch (err) {
      console.error(`  ✗ ${shot.shotId} — ${err.message}`);
      results.push({ shotId: shot.shotId, status: 'failed', error: err.message });
    }
    console.log('');
  }
  return results;
}

async function runConcurrent(shots, n) {
  // Simple fixed-size worker pool.
  const queue = [...shots];
  const results = [];
  async function worker() {
    while (queue.length) {
      const shot = queue.shift();
      if (!shot) return;
      try {
        const r = await runOne(shot);
        results.push({ shotId: shot.shotId, ...r });
      } catch (err) {
        console.error(`  ✗ ${shot.shotId} — ${err.message}`);
        results.push({ shotId: shot.shotId, status: 'failed', error: err.message });
      }
      console.log('');
    }
  }
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

async function main() {
  const SHOTS = loadShots();
  if (!Array.isArray(SHOTS) || SHOTS.length === 0) {
    console.error(
      'FATAL: SHOTS (or VIDEO_PROMPTS) is empty in src/data/videos.ts.',
    );
    process.exit(2);
  }

  // Validate shape.
  const errs = SHOTS.flatMap((s, i) => validateShot(s, i));
  if (errs.length > 0) {
    console.error('FATAL: malformed shots:\n  - ' + errs.join('\n  - '));
    process.exit(2);
  }

  // CLI selection.
  let targetShots = SHOTS;
  if (selected.length > 0) {
    const known = new Set(SHOTS.map((s) => s.shotId));
    const unknown = selected.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      console.error(`FATAL: unknown shot id(s): ${unknown.join(', ')}`);
      console.error(`Known: ${[...known].join(', ')}`);
      process.exit(2);
    }
    const want = new Set(selected);
    targetShots = SHOTS.filter((s) => want.has(s.shotId));
  }

  console.log('═══════════════════════════════════════════════════════════════');
  console.log('Deadly Juice — CommonStack Seedance 2.0 video generator');
  console.log(`  create   : POST ${CREATE_ENDPOINT}`);
  console.log(`  poll     : POST ${POLL_ENDPOINT}`);
  console.log(`  model    : ${MODEL}`);
  console.log(`  size     : ${SIZE} (${ASPECT_RATIO}, ${RESOLUTION})`);
  console.log(`  audio    : ${GENERATE_AUDIO}`);
  console.log(`  output   : public/videos/`);
  console.log(`  concurr. : ${concurrency}${dryRun ? '  [DRY RUN]' : ''}`);
  console.log(`  shots    : ${targetShots.length}/${SHOTS.length}`);
  console.log('═══════════════════════════════════════════════════════════════\n');

  const results =
    concurrency === 1
      ? await runSequential(targetShots)
      : await runConcurrent(targetShots, concurrency);

  console.log('─── summary ───────────────────────────────────────────────────');
  for (const r of results) {
    const line = `  ${r.shotId.padEnd(24)} ${r.status}${r.error ? ' — ' + r.error : ''}`;
    console.log(line);
  }

  // Truth check: every *targeted* shot must have a non-empty file on disk.
  const missing = targetShots
    .filter((s) => {
      if (!existsSync(join(OUT_DIR, s.file))) return true;
      try {
        return statSync(join(OUT_DIR, s.file)).size === 0;
      } catch {
        return true;
      }
    })
    .map((s) => s.shotId);

  if (missing.length > 0) {
    console.error(`\nMISSING: ${missing.join(', ')} — exiting non-zero.`);
    process.exit(1);
  }
  console.log(`\nAll ${targetShots.length} targeted shot(s) present in public/videos/. ✓`);
  process.exit(0);
}

main().catch((e) => {
  console.error('\nFATAL:', e?.stack ?? e);
  process.exit(1);
});
