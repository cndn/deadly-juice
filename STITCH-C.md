# STITCH-C — Audio + Grid Overflow

Slice C delivers the WebAudio engine, fixes the iPhone 390 px grid overflow, and provides the CSS for an audio toggle button. **No game logic, no scene files, no main.ts** were touched — Slice C ships only the surface area listed below.

---

## 1. Files added / changed

| File | Change |
| --- | --- |
| `src/engine/audio/Sound.ts` | **NEW** — zero-asset WebAudio engine, exports singleton `sound` + `Sound` class |
| `src/style.css` | **EDITED** — `.merge-grid` cell/gap shrunk to fit 390 px viewport; new `.audio-toggle` rules |

No other files in `src/` were modified.

---

## 2. `sound` singleton — usage

```ts
import { sound } from './engine/audio/Sound';

// Once, on the first user gesture (title screen start button):
sound.init();

// SFX:
sound.playTap();          // origin-button click + empty-cell tap
sound.playMerge(tier);    // after a successful merge — pass the new tier
sound.playCoin();         // order-reward flyoff
sound.playError();        // invalid drop / out of energy / nope

// Mute:
sound.setMuted(true);     // persists to localStorage['dj:muted']
sound.getMuted();         // boolean; hydrated on construction
```

Mute state persists across reloads. While muted, every `play*` method is a guaranteed no-op and the AudioContext is never created (saves a few ms on cold start + avoids iOS "AudioContext is suspended" noise).

---

## 3. Exact call sites for other agents

> The container/template boundary applies here too — Slice C provides the API; Slice D (UI/shell) and Slice C-data wire it in.

### `sound.init()` — title screen start button (`src/main.ts`)

The start button click handler currently lives near line 171:

```ts
titleEl.querySelector('[data-action="start"]')?.addEventListener('click', () => {
    sound.init();          // <-- add this; unlocks AudioContext on iOS
    startStory();
});
```

This is the only call site — `init()` is idempotent and safe to call again, but only the first user gesture actually unlocks the context.

### `sound.playTap()` — origin-button click (`src/engine/scenes/BoardScene.ts`)

In the origin-button click handler (around line 270):

```ts
btn.addEventListener('click', () => {
    sound.playTap();                         // <-- add
    const ok = this.store.spawnTier1(chainId);
    if (!ok) sound.playError();              // <-- add: board full / out of energy
});
```

Optional: also call `sound.playTap()` from the empty-cell pointer handler if the team wants empty-cell feedback (mentioned in the eval as a dead action).

### `sound.playMerge(tier)` — after merge success (`BoardScene.ts`)

Where `mergeItems()` resolves successfully (around line 453, in the merge branch of the pointerup handler):

```ts
this.store.mergeItems(source.id, targetItem.id);
// store.mergeItems mutates state — read the new tier off the merged item
const merged = this.store.state.items.find(i => i.id === targetItem.id);
if (merged) sound.playMerge(merged.tier);
```

The store should expose the new tier on the merged instance — if not already present, Slice C-data owns adding it.

### `sound.playCoin()` — order completion (wherever order-reward is emitted)

Currently the codebase has no coin reward (per eval gap #3). When Slice C-data adds `coinReward` to `Order` and the reward burst fires, call:

```ts
sound.playCoin();
```

at the same site as the coin sprite flyoff. If multiple coins fly, call once for the burst — not per-coin.

### `sound.playError()` — out of energy / invalid drop (`BoardScene.ts` + `store.ts`)

* In `spawnTier1`'s `false` return branch (board full).
* In the pointerup handler when a drop falls onto an invalid target (after the swap-fallback fails).
* Whenever energy is spent and `state.energy < cost`.

---

## 4. Audio toggle UI — DOM shape + CSS hook

Slice D mounts the DOM. Slice C provides the styling. Proposed shape:

```html
<button
  class="audio-toggle"
  type="button"
  aria-label="切换音效"
  data-action="toggle-mute"
></button>
```

Wiring (in whichever shell registers it):

```ts
const btn = document.querySelector<HTMLButtonElement>('[data-action="toggle-mute"]');
btn?.addEventListener('click', () => {
    const next = !sound.getMuted();
    sound.setMuted(next);
    btn.classList.toggle('is-muted', next);
});

// On first render, sync the visual state to persisted mute:
btn?.classList.toggle('is-muted', sound.getMuted());
```

Either `class="audio-toggle is-muted"` **or** `data-muted="true"` will paint the muted-state icon (red speaker-with-X). Both selectors are wired in CSS — pick the one that fits the shell's existing pattern.

### Suggested mount point

Top-right corner of the phone-frame, above any active screen:

```css
/* Example positioning the shell can use — NOT shipped by Slice C
 * (positioning is layout-specific, owned by Slice D). */
.audio-toggle.is-floating {
  position: absolute;
  top: calc(12px + var(--sa-top));
  right: 12px;
  z-index: 60;          /* above .video-screen (z:50), below toasts (z:500) */
}
```

The default `.audio-toggle` rules paint a 36×36 round button with a centered SVG-mask icon — drop it into any container and it will render correctly. Position is the shell's call.

---

## 5. Grid overflow — what changed

Per the eval, `gridRectW=411 vs viewportW=390` clipped column 6 on iPhone. The fix:

| Token | Before | After |
| --- | --- | --- |
| `--cell` | `clamp(48px, 15vw, 64px)` | `clamp(44px, 13.5vw, 56px)` |
| `--gap` | `6px` | `4px` |
| Inner `padding` | `14px` | `10px` |
| `max-width` | (none) | `calc(100vw - 20px)` |

New worst-case math @ 390 px viewport:
`6 × 56 + 5 × 4 + 2 × 10 = 336 + 20 + 20 = 376 px` (14 px breathing room).

Cells are still tap-friendly (44 px ≥ Apple HIG min, 56 px @ ceiling) and the existing `.merge-cell`/`.merge-item` rules read off the `--cell` var, so item rendering scales automatically.

---

## 6. Hard non-touches

Per slice contract, **Slice C did not touch:**

* `src/state/store.ts` — Slice C-data
* `src/state/types.ts` — Slice C-data
* `src/main.ts` — Slice D
* `src/engine/scenes/*` — Slice D
* `src/engine/ui/HUD.ts` — Slice D
* `index.html` — Slice D
* Any data file (`videos.ts`, `mergeChains.ts`, etc.)

If any of these need to import `sound` or mount `.audio-toggle`, that wiring belongs to the owning slice.
