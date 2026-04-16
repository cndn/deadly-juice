# `/public/videos/` — act video bundle

This directory holds the four act videos played between merge boards in
**致命果汁 (Deadly Juice)**. The game loads them directly from
`/videos/actN.mp4` at runtime, so every file here is served as static
content by Vite.

## Files

| File       | Act | Title                | Target length |
| ---------- | --- | -------------------- | ------------- |
| `act1.mp4` | 1   | 领口的可疑红印       | ~8 s          |
| `act2.mp4` | 2   | 垃圾桶里的秘密       | ~8 s          |
| `act3.mp4` | 3   | 捉奸在"盘"           | ~10 s         |
| `act4.mp4` | 4   | 女王的诞生 (outro)   | ~9 s          |

Required format: vertical **1080×1920 (9:16) mp4**, no burned-in subtitles
(the game overlays Chinese captions on top).

## Generating with Sora 2

From the repo root:

```bash
node generate-videos.mjs
```

The script:

1. Reads prompts from `src/data/videos.ts`.
2. Submits one Sora 2 job per act, **sequentially** (rate-limit friendly).
3. Polls each job every 5 s, up to 10 min per video.
4. Streams the finished mp4 into this directory.
5. Skips any act whose output file already exists.
6. Exits 0 only if all four files are present afterward.

### Environment variables

Set one of these (add to repo-root `.env` or export in your shell):

| Env var              | Base URL                   | Notes                                                                                                 |
| -------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`     | `https://api.openai.com`   | **Preferred.** Official Sora 2 endpoint.                                                              |
| `OPENAI_HK_API_KEY`  | `https://api.openai-hk.com` | Fallback proxy. Used only if `OPENAI_API_KEY` is unset. Sora 2 availability here is **not guaranteed** — if the proxy rejects `model: "sora-2"` the script prints the upstream error verbatim and exits non-zero. |

The script calls:

```
POST {BASE_URL}/v1/videos      { model: "sora-2", size: "1080x1920", ... }
GET  {BASE_URL}/v1/videos/{id}                         (poll)
GET  {BASE_URL}/v1/videos/{id}/content                 (stream mp4)
```

## Manual fallback

If Sora 2 is unavailable (outage, no API access, proxy refuses the model),
you can drop in the mp4s by hand:

1. Produce four vertical 1080×1920 mp4 files that match the beats described
   in `src/data/videos.ts`.
2. Name them exactly `act1.mp4`, `act2.mp4`, `act3.mp4`, `act4.mp4`.
3. Place them in this directory (`public/videos/`).

The game will pick them up on next `bun run dev` / `bun run build` with no
code changes — `generate-videos.mjs` itself will also happily skip any act
that already has a file on disk, so mixing manual drops with generated runs
is safe.
