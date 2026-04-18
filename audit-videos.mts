#!/usr/bin/env node
/**
 * Audit every shot in public/videos/ against its spec.
 *
 * For each mp4:
 *   1. Extract 4 evenly-spaced frames via ffmpeg.
 *   2. Check audio presence via ffprobe (mean_volume).
 *   3. Ask Claude (multimodal) to judge the frames against the spec.
 *   4. Emit audit-report.json with pass/fail + notes.
 *
 * Reads `SHOTS` from src/data/videos.ts using the same TS-strip eval pattern
 * as generate-videos.mjs.
 *
 * Env: ANTHROPIC_API_KEY (required)
 *
 * Usage:
 *   node audit-videos.mjs                # audit all
 *   node audit-videos.mjs s1_arrival     # audit one
 *   node audit-videos.mjs --concurrency 4
 */
import { readFileSync, existsSync, statSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Env loader ─────────────────────────────────────────────────────────────
const envPath = join(__dirname, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
if (!OPENAI_API_KEY) {
  console.error('FATAL: OPENAI_API_KEY is not set.');
  process.exit(2);
}

// ── Load SHOTS from videos.ts ──────────────────────────────────────────────
// Direct TS import (file is .mts, runs via `bunx tsx`).
import { SHOTS } from './src/data/videos';
function loadShots() { return SHOTS; }

// ── Args ───────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
let concurrency = 3;
const selected = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--concurrency') concurrency = Number(args[++i]);
  else selected.push(a);
}

// ── ffmpeg helpers ─────────────────────────────────────────────────────────
function getDurationSec(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]);
  return Number(r.stdout.toString().trim()) || 4;
}

function getMeanVolumeDb(file) {
  const r = spawnSync('ffmpeg', ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const stderr = r.stderr.toString();
  const m = stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/);
  return m ? Number(m[1]) : null;
}

function extractFrames(file, outDir, count = 4) {
  mkdirSync(outDir, { recursive: true });
  // Clear old frames
  for (const f of readdirSync(outDir)) rmSync(join(outDir, f));
  const duration = getDurationSec(file);
  // Extract 'count' frames at evenly-spaced timestamps across duration.
  // Using -ss before -i for fast seek is inaccurate on short clips; use -vf select.
  for (let i = 0; i < count; i++) {
    const ts = ((i + 0.5) / count) * duration;
    const out = join(outDir, `frame_${String(i).padStart(2, '0')}.jpg`);
    const r = spawnSync('ffmpeg', ['-ss', String(ts), '-i', file, '-frames:v', '1', '-q:v', '3', '-y', out], { stdio: 'ignore' });
    if (r.status !== 0 && !existsSync(out)) {
      console.warn(`  ! frame ${i} failed for ${basename(file)}`);
    }
  }
  return readdirSync(outDir).filter(f => f.endsWith('.jpg')).sort().map(f => join(outDir, f));
}

// ── Claude multimodal judge ────────────────────────────────────────────────
async function judge(shot, frames, meanDb) {
  const imageBlocks = [];
  for (const f of frames) {
    const b64 = readFileSync(f).toString('base64');
    imageBlocks.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${b64}` },
    });
  }

  const expectedOverlay = shot.englishOverlay ?? '(none specified)';
  const expectedSpoken = shot.spokenLine ?? '(none — non-dialogue shot)';
  const audioInfo = meanDb === null
    ? 'unknown'
    : meanDb < -50 ? `effectively silent (${meanDb.toFixed(1)}dB)` : `audio present (${meanDb.toFixed(1)}dB mean)`;

  const instruction = `You are auditing a shot from a TikTok-style viral fruit short-drama.

Expected spec for this shot (id=${shot.shotId}, ${shot.frameType}, ${shot.cameraMove}, ${shot.durationSec}s):
- Subjects: ${shot.subjects.join(', ')}  (anthropomorphic fruit characters with faces)
- Action: ${shot.action}
- English on-screen overlay (must be burned in, large, bold, bottom of frame): "${expectedOverlay}"
- Mandarin spoken line (audio): "${expectedSpoken}"
- Audio track analysis: ${audioInfo}

Look at the ${frames.length} frames (sampled evenly across the shot) and answer:
1. overlayPresent: true/false — is there a bold English subtitle burned into the frame?
2. overlayMatches: true/false — does the overlay text roughly match "${expectedOverlay}"? Typos/linebreaks OK.
3. overlayText: exact text you see (empty string if none)
4. fruitCharactersVisible: true/false — anthropomorphic fruit with face matching ${shot.subjects.join('/')}?
5. narrativeComplete: true/false — does the shot read as a complete emotional beat (setup + payoff in ~4s)?
6. notes: one-sentence summary of what's good/bad

Return ONLY JSON, no prose:
{"overlayPresent": bool, "overlayMatches": bool, "overlayText": "...", "fruitCharactersVisible": bool, "narrativeComplete": bool, "notes": "..."}`;

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      max_tokens: 600,
      messages: [
        { role: 'user', content: [...imageBlocks, { type: 'text', text: instruction }] },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content ?? '';
  try { return JSON.parse(text); } catch {
    throw new Error(`bad JSON response: ${text.slice(0, 200)}`);
  }
}

// ── Main ───────────────────────────────────────────────────────────────────
async function main() {
  const SHOTS = loadShots();
  const targets = selected.length > 0 ? SHOTS.filter(s => selected.includes(s.shotId)) : SHOTS;

  console.log(`Auditing ${targets.length} shots with concurrency=${concurrency}…\n`);

  const framesRoot = join(__dirname, '.audit-frames');
  mkdirSync(framesRoot, { recursive: true });

  const results = [];
  const queue = [...targets];
  let idx = 0;

  async function worker() {
    while (queue.length > 0) {
      const shot = queue.shift();
      if (!shot) break;
      const myIdx = ++idx;
      const videoPath = join(__dirname, 'public/videos', shot.file);
      if (!existsSync(videoPath)) {
        console.log(`[${myIdx}/${targets.length}] ${shot.shotId} — MISSING mp4`);
        results.push({ shotId: shot.shotId, status: 'missing', pass: false });
        continue;
      }
      const meanDb = getMeanVolumeDb(videoPath);
      const frames = extractFrames(videoPath, join(framesRoot, shot.shotId), 4);
      try {
        const v = await judge(shot, frames, meanDb);
        const pass = v.overlayPresent && v.overlayMatches && v.fruitCharactersVisible && v.narrativeComplete;
        const emoji = pass ? '✓' : '✗';
        console.log(`[${myIdx}/${targets.length}] ${emoji} ${shot.shotId} — overlay=${v.overlayPresent}(match=${v.overlayMatches}) fruit=${v.fruitCharactersVisible} narrative=${v.narrativeComplete}`);
        console.log(`     notes: ${v.notes}`);
        results.push({ shotId: shot.shotId, pass, meanDb, ...v });
      } catch (e) {
        console.log(`[${myIdx}/${targets.length}] ! ${shot.shotId} — judge failed: ${e.message}`);
        results.push({ shotId: shot.shotId, pass: false, error: e.message });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const report = {
    auditedAt: new Date().toISOString(),
    total: targets.length,
    passed: results.filter(r => r.pass).length,
    failed: results.filter(r => !r.pass).length,
    results,
  };
  const reportPath = join(__dirname, 'audit-report.json');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log(`\n═══════════════════════════════════════════════════════════════`);
  console.log(`Passed: ${report.passed}/${report.total}  ·  Failed: ${report.failed}`);
  if (report.failed > 0) {
    console.log('\nFailed shots:');
    for (const r of results.filter(x => !x.pass)) {
      console.log(`  ✗ ${r.shotId} — ${r.notes ?? r.error ?? 'unknown'}`);
    }
  }
  console.log(`\nFull report: audit-report.json`);
  process.exit(report.failed > 0 ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
