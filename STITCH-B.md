# STITCH-B — VideoScene cross-fade + dialog speaker

Slice owner: Agent B (video + dialog speaker). Edits limited to:
- `src/engine/scenes/VideoScene.ts`
- `src/engine/scenes/StoryScene.ts` (no functional change required —
  current StoryScene already populates `.dialog-speaker` for `kind: 'dialog'`
  beats; no current beat is `'dialog'` so this is dormant)
- `src/main.ts` — only the `case 'video'` block in `renderCurrent()` and
  imports/helpers above it for SHOTS lookup + speaker resolution.

## Fix 8 — kill black gaps (`VideoScene.preload` + cross-fade)

### Public API on `VideoScene`

```ts
class VideoScene {
  /** Decode `file` into the background buffer. No-op if same file already
   *  loaded. Safe to call before any play() has happened. */
  preload(file: string): void;

  /** Play `/videos/{file}`. If `file` was previously preloaded, swap with a
   *  180 ms opacity cross-fade — no black gap. Otherwise load into the
   *  foreground buffer (still seamless because both buffers persist). */
  play(file: string, options?: VideoPlayOptions): Promise<void>;
}

interface VideoPlayOptions {
  caption?: string;     // zh-Hans subtitle (existing)
  speaker?: string;     // NEW — small pill above caption (zh-Hans display name)
  startMuted?: boolean;
  missingFallbackMs?: number;
}
```

### Where it's called from (`main.ts`, `case 'video'`)

```ts
const file = beat.videoFile ?? `${beat.actId}.mp4`;
const shot = SHOT_BY_FILE.get(file);
const speaker = resolveSpeakerForShot(shot);

const playPromise = game.video.play(file, {
  startMuted: false,
  caption: beat.text,
  ...(speaker ? { speaker } : {}),
});

// Decode the next shot into the bg buffer NOW so the next play() can
// swap-and-fade with no black gap. Cheap if the file is already loaded.
const nextBeat = BEATS[state.currentBeatIndex + 1];
if (nextBeat?.kind === 'video') {
  const nextFile = nextBeat.videoFile ?? `${nextBeat.actId}.mp4`;
  game.video.preload(nextFile);
}
await playPromise;
```

The contract: **whoever calls `play(file)` is responsible for calling
`preload(nextFile)` for the subsequent beat.** If the next beat is a
board/dialog (not a video), don't preload — the cross-fade only helps
between consecutive videos.

### Two-buffer invariant (don't fight it from other slices)

`VideoScene` permanently mounts two `<video>` elements:

| element class  | role         | opacity |
|----------------|--------------|---------|
| `.video-fg`    | playing now  | `1`     |
| `.video-bg`    | preloaded    | `0`     |

After a swap, the formerly-bg becomes the new fg and vice versa — the
*role* attaches to whichever buffer is currently in front, not to a fixed
DOM node. Other slices must NOT:
- query `.video-fg` and assume it's a stable element across frames
- inject a third `<video>` into `.video-screen`
- override `.video-fg` / `.video-bg` opacity or transition in `style.css`
  (the cross-fade is driven by inline-style transitions on the elements
  themselves so it survives without any `style.css` edit; if Agent D adds
  `.video-fg` / `.video-bg` rules, keep `transition: opacity 180ms linear`
  intact)

The CSS classes `.video-fg` and `.video-bg` are emitted on every frame —
preserve them for any future style hooks (e.g. blur-bg, edge-vignette).

### Fallback path

If `preload()` was not called for the next file, `play(file)` still works:
it loads the file into the foreground buffer and plays. No cross-fade
(because there's nothing preloaded to fade from), but no regression vs the
old single-buffer behaviour either. The happy path (title → s1 → s2 → ...)
also works on the very first call (no preload had a chance to run yet) —
s1 just loads into the foreground without a cross-fade, then s2 onward
uses the dual-buffer swap.

## Fix 9 — speaker label above the caption

The original `.dialog-speaker` element lives inside the StoryScene dialog
bubble — only used by `kind: 'dialog'` beats, of which there are zero
after the short-drama rewrite. To deliver the user-facing "who's speaking"
label, the speaker pill is rendered **inside the video caption overlay**,
above the zh-Hans subtitle line.

### DOM structure inside `.video-caption`

```html
<div class="video-caption">
  <div class="video-speaker">苹果</div>          <!-- NEW: hidden if no speaker -->
  <div class="video-caption-text">老公，你身上怎么有红色的果汁？</div>
</div>
```

Both children share `.video-caption`'s positioning (style.css owns the
bottom-anchor); inline styles on `.video-speaker` give it a smaller
uppercase letterspaced look (`fontSize: 11px`, `letterSpacing: 0.18em`).
Other slices may add to `style.css`:

```css
.video-speaker {
  /* existing inline defaults the slice ships:
     font-size: 11px; font-weight: 700; letter-spacing: 0.18em;
     text-transform: uppercase; opacity: 0.85; margin-bottom: 6px;
     color: #fff; text-shadow: 0 2px 6px rgba(0,0,0,0.7);
     The inline styles will still win unless Agent D removes them or
     promotes the rule to !important — coordinate before doing so. */
}
.video-caption-text { /* zh-Hans subtitle line */ }
```

### Speaker resolution (in `main.ts`, never inside `VideoScene`)

`VideoScene` never imports content data — speaker resolution lives in
`main.ts` and is passed in via `play(file, { speaker })`:

```ts
import { SHOTS, type ShotPrompt } from './data/videos';
const SHOT_BY_FILE = new Map<string, ShotPrompt>(SHOTS.map((s) => [s.file, s]));

// Public ShotPrompt strips composer-only `speakerName`; derive from the
// first subject (`apple-worried` → `apple` → 苹果) instead. Only resolve
// for shots that actually have a `spokenLine` — establishing/silent shots
// get no pill.
function resolveSpeakerForShot(shot: ShotPrompt | undefined): string | null {
  if (!shot || !shot.spokenLine || shot.subjects.length === 0) return null;
  const head = shot.subjects[0]?.split('-', 1)[0] ?? '';
  if (!isCharacterId(head)) return null;
  return CHARACTER_DISPLAY_NAME[head]; // 苹果 / 香蕉 / 樱桃 / 柠檬
}
```

Edge case: `s14_cherry_taunt` has `subjects: ['cherry-flirty']` and the
speaker collapses to `樱桃` (the seed-only `speakerName` was "Twin Cherries
in unison" — close enough; if Agent C ever exposes `speakerName` on the
public `ShotPrompt`, swap the resolver to read it directly).

## CSS classes other agents must preserve

| class                   | owner        | purpose                                  |
|-------------------------|--------------|------------------------------------------|
| `.video-fg`             | VideoScene   | foreground buffer (opacity 1)            |
| `.video-bg`             | VideoScene   | preloaded background buffer (opacity 0)  |
| `.video-el`             | VideoScene   | both buffers carry this (legacy hook)    |
| `.video-caption`        | VideoScene   | bottom-anchored caption wrapper          |
| `.video-speaker`        | VideoScene   | small uppercase pill above the line      |
| `.video-caption-text`   | VideoScene   | zh-Hans subtitle line                    |

Agent D — if you restyle the caption box, scope rules to
`.video-caption .video-caption-text { ... }` so the speaker pill keeps its
own typography. If you add a `.video-fg` / `.video-bg` rule, keep
`transition: opacity 180ms linear` so the cross-fade survives.

## Smoke-test result (mobile 390×844, headless Chromium)

```
VIDEO STATE 1 (just after start, mid-s1):
  fg=s1_arrival.mp4, opacity=1, bg=s2_apple_confronts.mp4 opacity=0
  speakerText=null, captionText=null  (s1 has no spokenLine)

VIDEO STATE 2 (s2 playing):
  fg=s2_apple_confronts.mp4, opacity=1, bg=s3_banana_lie.mp4 opacity=0,
  bg readyState=4 (HAVE_ENOUGH_DATA)
  speakerText="苹果", captionText="老公，你身上怎么有红色的果汁？"

VIDEO STATE 3 (after skip → s3):
  fg=s3_banana_lie.mp4, opacity=1, bg=s4_banana_flee.mp4 opacity=0
  speakerText="香蕉", captionText="哦……那个啊，西红柿老哥摔了一跤……"

ERRORS: none
```

Mid-fade screenshot at +50 ms post-skip already shows the next shot's
frame — confirms no pure-black flash between shots.
