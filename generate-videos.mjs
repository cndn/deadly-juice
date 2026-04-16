#!/usr/bin/env node
/**
 * Generate all act videos via OpenAI Sora 2.
 *
 * ── API ────────────────────────────────────────────────────────────────────
 * Endpoint (as of April 2026): POST {BASE_URL}/v1/videos
 * Model slug: "sora-2"
 * Size: "1080x1920" (vertical 9:16)
 * Returns: { id, status: "queued" | "in_progress" | "completed" | "failed", ... }
 * Poll:    GET {BASE_URL}/v1/videos/{id}            → same shape + output url
 * Fetch:   GET {BASE_URL}/v1/videos/{id}/content   → mp4 stream (preferred)
 *
 * ── Auth ───────────────────────────────────────────────────────────────────
 * Primary:  OPENAI_API_KEY           → BASE_URL = https://api.openai.com
 * Fallback: OPENAI_HK_API_KEY        → BASE_URL = https://api.openai-hk.com
 *
 * NOTE on the openai-hk.com proxy: it routes OpenAI-compatible requests to
 * alternate providers. Sora 2 availability through this proxy is NOT
 * guaranteed — if the proxy rejects `model: "sora-2"` the script logs the
 * error response body verbatim and exits non-zero so the caller can see it.
 *
 * ── Behavior ───────────────────────────────────────────────────────────────
 *  - Skips any act whose `public/videos/{actId}.mp4` already exists.
 *  - Polls each job every 5 s, with a hard ceiling of 10 min per video.
 *  - Streams the finished mp4 directly to disk.
 *  - Runs all 4 acts in sequence (Sora 2 is rate-limited; do not parallelize).
 *  - Exits 0 iff every expected output file is present after the run.
 */

import {
  existsSync,
  readFileSync,
  mkdirSync,
  createWriteStream,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

// ── Load .env if present (same pattern as generate-assets.mjs) ─────────────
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

// ── Resolve auth ───────────────────────────────────────────────────────────
const PRIMARY_KEY = process.env.OPENAI_API_KEY;
const FALLBACK_KEY = process.env.OPENAI_HK_API_KEY;

let API_KEY;
let BASE_URL;
let AUTH_MODE;

if (PRIMARY_KEY) {
  API_KEY = PRIMARY_KEY;
  BASE_URL = 'https://api.openai.com';
  AUTH_MODE = 'OPENAI_API_KEY (official)';
} else if (FALLBACK_KEY) {
  API_KEY = FALLBACK_KEY;
  BASE_URL = 'https://api.openai-hk.com';
  AUTH_MODE = 'OPENAI_HK_API_KEY (proxy, sora-2 availability not guaranteed)';
} else {
  console.error(
    'FATAL: neither OPENAI_API_KEY nor OPENAI_HK_API_KEY is set. ' +
      'Add one to .env or export it before running.',
  );
  process.exit(2);
}

const MODEL = 'sora-2';
const SIZE = '1080x1920';

// ── Load prompts ───────────────────────────────────────────────────────────
// videos.ts is TypeScript; we do the same light strip-and-eval dance as
// generate-assets.mjs so this script stays dependency-free (no tsc/tsx).
function loadPrompts() {
  let src = readFileSync(join(__dirname, 'src/data/videos.ts'), 'utf-8');

  // Drop `export` keyword.
  src = src.replace(/^export\s+/gm, '');
  // Drop standalone `type`/`interface` declarations.
  src = src.replace(/^\s*type\s+\w+\s*=[\s\S]*?;\s*$/gm, '');
  src = src.replace(/interface\s+\w+\s*\{[\s\S]*?\n\}\s*/gm, '');
  // Drop type annotations on const/let: `const FOO: Bar[] = ...` → `const FOO = ...`
  src = src.replace(/(\b(?:const|let|var)\s+\w+)\s*:\s*[^=]+?=/g, '$1 =');
  // Drop `as const satisfies ...` and trailing `satisfies ...` (keeps runtime identical).
  src = src.replace(/\bas\s+const\s+satisfies\s+[^;]+/g, '');
  src = src.replace(/\bsatisfies\s+[^;]+/g, '');
  src = src.replace(/\bas\s+const\b/g, '');

  src += '\nreturn typeof VIDEO_PROMPTS !== "undefined" ? VIDEO_PROMPTS : [];';
  try {
    return new Function(src)();
  } catch (e) {
    console.error('FATAL: failed to parse src/data/videos.ts —', e.message);
    process.exit(2);
  }
}

const PROMPTS = loadPrompts();
if (!Array.isArray(PROMPTS) || PROMPTS.length === 0) {
  console.error('FATAL: VIDEO_PROMPTS is empty.');
  process.exit(2);
}

// ── HTTP helpers ───────────────────────────────────────────────────────────
const OUT_DIR = join(__dirname, 'public/videos');
mkdirSync(OUT_DIR, { recursive: true });

const headers = () => ({
  Authorization: `Bearer ${API_KEY}`,
  'Content-Type': 'application/json',
});

async function createJob(prompt) {
  const body = {
    model: MODEL,
    prompt: prompt.prompt,
    size: SIZE,
    seconds: prompt.durationSec,
    ...(prompt.negativePrompt ? { negative_prompt: prompt.negativePrompt } : {}),
  };

  const res = await fetch(`${BASE_URL}/v1/videos`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `create job failed: HTTP ${res.status} ${res.statusText}\n  body: ${text.slice(0, 500)}`,
    );
  }

  const data = await res.json();
  if (!data?.id) {
    throw new Error(`create job returned no id: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data;
}

async function pollJob(id) {
  const res = await fetch(`${BASE_URL}/v1/videos/${encodeURIComponent(id)}`, {
    headers: headers(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `poll failed: HTTP ${res.status}\n  body: ${text.slice(0, 300)}`,
    );
  }
  return res.json();
}

async function streamToFile(id, outPath) {
  const res = await fetch(
    `${BASE_URL}/v1/videos/${encodeURIComponent(id)}/content`,
    { headers: { Authorization: `Bearer ${API_KEY}` } },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `download failed: HTTP ${res.status}\n  body: ${text.slice(0, 300)}`,
    );
  }
  if (!res.body) throw new Error('download failed: empty response body');

  // Node 20+: res.body is a web ReadableStream; convert for pipeline.
  await pipeline(Readable.fromWeb(res.body), createWriteStream(outPath));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractVideoUrl(job) {
  // Different OpenAI/proxy shapes — check the common ones.
  return (
    job?.output?.url ??
    job?.output?.[0]?.url ??
    job?.video?.url ??
    job?.url ??
    null
  );
}

// ── Main per-video runner ──────────────────────────────────────────────────
const POLL_INTERVAL_MS = 5_000;
const MAX_WAIT_MS = 10 * 60 * 1000; // 10 min per video

async function runOne(prompt) {
  const outPath = join(OUT_DIR, prompt.file);
  if (existsSync(outPath)) {
    console.log(`  [SKIP] ${prompt.actId} — already exists at ${prompt.file}`);
    return { status: 'skipped' };
  }

  const promptChars = prompt.prompt.length;
  console.log(
    `  [START] ${prompt.actId} "${prompt.title}" — ${prompt.durationSec}s, ${promptChars} prompt chars`,
  );

  const created = await createJob(prompt);
  const jobId = created.id;
  console.log(`    job id: ${jobId} (initial status: ${created.status ?? 'unknown'})`);

  const t0 = Date.now();
  let job = created;

  while (true) {
    const elapsed = Date.now() - t0;
    const status = String(job.status ?? 'unknown');

    if (status === 'completed' || status === 'succeeded') {
      const urlFromJob = extractVideoUrl(job);
      console.log(
        `    [OK] ${prompt.actId} completed in ${Math.round(elapsed / 1000)}s, downloading…`,
      );
      if (urlFromJob) {
        // Some APIs return a direct CDN url; stream it.
        const r = await fetch(urlFromJob);
        if (!r.ok) throw new Error(`CDN download failed: HTTP ${r.status}`);
        await pipeline(Readable.fromWeb(r.body), createWriteStream(outPath));
      } else {
        await streamToFile(jobId, outPath);
      }
      console.log(`    saved → public/videos/${prompt.file}`);
      return { status: 'ok' };
    }

    if (status === 'failed' || status === 'cancelled' || status === 'error') {
      const reason =
        job.error?.message ?? job.failure_reason ?? JSON.stringify(job).slice(0, 300);
      throw new Error(`job ${status}: ${reason}`);
    }

    if (elapsed > MAX_WAIT_MS) {
      throw new Error(
        `job ${jobId} exceeded ${MAX_WAIT_MS / 1000}s wait ceiling (last status: ${status})`,
      );
    }

    const progress = typeof job.progress === 'number' ? ` ${job.progress}%` : '';
    process.stdout.write(
      `    …${status}${progress} (${Math.round(elapsed / 1000)}s)\r`,
    );

    await sleep(POLL_INTERVAL_MS);
    job = await pollJob(jobId);
  }
}

// ── Orchestration ──────────────────────────────────────────────────────────
async function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('Deadly Juice — Sora 2 video generator');
  console.log(`  endpoint : ${BASE_URL}/v1/videos`);
  console.log(`  model    : ${MODEL}`);
  console.log(`  size     : ${SIZE}`);
  console.log(`  auth     : ${AUTH_MODE}`);
  console.log(`  output   : public/videos/`);
  console.log(`  acts     : ${PROMPTS.map((p) => p.actId).join(', ')}`);
  console.log('═══════════════════════════════════════════════════════════════\n');

  const results = [];
  for (const p of PROMPTS) {
    try {
      const r = await runOne(p);
      results.push({ actId: p.actId, ...r });
    } catch (err) {
      console.error(`  [FAIL] ${p.actId} — ${err.message}`);
      results.push({ actId: p.actId, status: 'failed', error: err.message });
    }
    console.log('');
  }

  console.log('─── summary ───────────────────────────────────────────────────');
  for (const r of results) {
    console.log(`  ${r.actId.padEnd(6)} ${r.status}${r.error ? ' — ' + r.error : ''}`);
  }

  // Final truth: are all 4 files present on disk?
  const missing = PROMPTS.filter(
    (p) => !existsSync(join(OUT_DIR, p.file)),
  ).map((p) => p.actId);

  if (missing.length > 0) {
    console.error(`\nMISSING: ${missing.join(', ')} — exiting non-zero.`);
    process.exit(1);
  }
  console.log('\nAll 4 videos present in public/videos/. ✓');
  process.exit(0);
}

main().catch((e) => {
  console.error('\nFATAL:', e?.stack ?? e);
  process.exit(1);
});
