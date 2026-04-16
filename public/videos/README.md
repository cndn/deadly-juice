# `/public/videos/` — shot video bundle

This directory holds the short-drama reels played between merge boards in
**致命果汁 (Deadly Juice)**. Each reel is a single Seedance 2.0 shot
(3–6 s, vertical 9:16, 1080×1920). The game loads them directly from
`/videos/{file}` at runtime, so every file here is served as static
content by Vite.

## Files

The canonical list lives in `src/data/videos.ts` — the `SHOTS` array
exports ~20 `ShotPrompt` entries. Each one's `file` field is the exact
filename expected in this directory. At time of writing the full set is:

| # | Shot id | Act | Duration |
|---|---|---|---|
| 1 | `s1_arrival.mp4` | act1 | 4 s |
| 2 | `s2_apple_confronts.mp4` | act1 | 4 s |
| 3 | `s3_banana_lie.mp4` | act1 | 5 s |
| 4 | `s4_banana_flee.mp4` | act1 | 3 s |
| 5 | `s5_lemon_verdict.mp4` | act1 | 5 s |
| 6 | `s6_microscope_reveal.mp4` | act2 | 4 s |
| 7 | `s7_apple_tears.mp4` | act2 | 5 s |
| 8 | `s8_lemon_plan.mp4` | act2 | 5 s |
| 9 | `s9_apple_sprint.mp4` | act2 | 4 s |
| 10 | `s10_lock_cut.mp4` | act3 | 3 s |
| 11 | `s11_receipt.mp4` | act3 | 4 s |
| 12 | `s12_transformation.mp4` | act3 | 5 s |
| 13 | `s13_door_kick.mp4` | act3 | 4 s |
| 14 | `s14_cherry_taunt.mp4` | act3 | 5 s |
| 15 | `s15_banana_snap.mp4` | act3 | 5 s |
| 16 | `s16_apple_vow.mp4` | act3 | 5 s |
| 17 | `s17_blender_roar.mp4` | act4 | 4 s |
| 18 | `s18_lemon_hands_sunglasses.mp4` | act4 | 4 s |
| 19 | `s19_queen_walk.mp4` | act4 | 6 s |
| 20 | `s20_teaser.mp4` | act4 | 3 s |

Required format: vertical **1080×1920 (9:16) mp4**, no burned-in
subtitles (the game overlays Chinese captions on top).

## Generating with Seedance 2.0 (CommonStack)

From the repo root:

```bash
# Generate every shot (skips files already present)
node generate-videos.mjs

# Generate only the listed shot ids
node generate-videos.mjs s1_arrival s5_lemon_verdict

# Dry-run — print what would be submitted, no API calls
node generate-videos.mjs --dry-run

# Optional: run 2 shots in parallel (max). Default is sequential.
node generate-videos.mjs --concurrency 2
```

The script:

1. Reads `SHOTS` from `src/data/videos.ts` (falls back to legacy
   `VIDEO_PROMPTS` if `SHOTS` is absent).
2. For each targeted shot, skips it if `public/videos/{file}` already
   exists and is non-empty.
3. Submits one `POST /v1/chat/completions` job per shot, with the
   shot's `composedPrompt` as the user text.
4. Polls `POST /v1/chat/task/status` every 6 s, up to 15 min per shot.
5. Streams the finished mp4 (from the time-limited `video_url` in the
   poll response) directly into this directory.
6. Retries HTTP 429 / 5xx responses with exponential backoff (up to
   60 s wait, 3 attempts) on both the create and poll endpoints.
7. Exits `0` only if every targeted shot's file is present on disk
   afterward.

### Environment variable

Set in repo-root `.env` or export in your shell:

| Env var                 | Purpose                                      |
| ----------------------- | -------------------------------------------- |
| `COMMONSTACK_API_KEY`   | CommonStack bearer token for Seedance 2.0    |

### API endpoints

```
POST https://api.commonstack.ai/v1/chat/completions
POST https://api.commonstack.ai/v1/chat/task/status
```

Model id: `bytedance-seed/doubao-seedance-2-0-260128`

Request parameters sent by the script:

```
aspect_ratio   "9:16"
resolution     "720p"
size           "1080x1920"
duration       <int>, clamped to 3..8 seconds
generate_audio true
```

## Manual fallback

If Seedance is unavailable (outage, quota, regional block), you can drop
in mp4s by hand:

1. Produce vertical 1080×1920 mp4 files that match the beats described
   in `src/data/videos.ts` → `SHOTS` → `composedPrompt`.
2. Name each file exactly the value of the shot's `file` field
   (`s1_arrival.mp4`, `s5_lemon_verdict.mp4`, etc.).
3. Place them in this directory (`public/videos/`).

The game will pick them up on next `bun run dev` / `bun run build` with
no code changes. `generate-videos.mjs` itself also happily skips any
shot that already has a non-empty file on disk, so mixing manual drops
with generated runs is safe.
