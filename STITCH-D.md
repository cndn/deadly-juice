# STITCH-D — HUD Mount + FTUE + Merge Juice

Slice owner: Agent D.
Files touched: `src/engine/ui/HUD.ts`, `src/engine/ui/FTUE.ts` (new), `src/engine/scenes/BoardScene.ts`, `src/style.css` (HUD + FTUE + spawn-ghost + combo-float blocks only).
No file outside the slice was modified — `store.ts`, `types.ts`, `Sound.ts`, `main.ts`, `VideoScene.ts`, `StoryScene.ts`, `Game.ts` are untouched.

---

## 1. HUD — DOM shape + lifecycle

`src/engine/ui/HUD.ts` is now a fully reactive currency display:

```html
<div class="hud">
  <div class="hud-pill is-coin">
    <span class="hud-pill-icon">🪙</span><span class="hud-pill-value">0</span>
  </div>
  <div class="hud-pill is-gem">
    <span class="hud-pill-icon">💎</span><span class="hud-pill-value">0</span>
  </div>
  <div class="hud-pill is-energy">
    <span class="hud-pill-icon">⚡</span><span class="hud-pill-value">30/30</span>
  </div>
</div>
```

### Public API

| Method | Behaviour |
|---|---|
| `new HUD()` | Constructs DOM; not yet mounted, not yet subscribed. |
| `mount(parent: HTMLElement): void` | Appends to `parent`, subscribes to `store`, refreshes immediately. Idempotent. |
| `unmount(): void` | Detaches from DOM, unsubscribes. Idempotent. |
| `animateCoinGain(amount, fromRect)` | Flies a `+N 🪙` sprite from `fromRect` to the coin pill (600 ms cubic-bezier), then bumps the pill. Pure cosmetic — caller still calls `store.addCoins()`. |

### Mount point

`BoardScene.show()` mounts the HUD as the FIRST child of `this.el` (above the topbar). `BoardScene.hide()` unmounts it. The store subscription lives only while the board is on-screen — no leaks across screen transitions.

`Game.ts` still has a placeholder `hud: HUD | null = null` field; it is unused. The board owns its own HUD; if other screens later need a HUD, instantiate one there. Game.ts was intentionally not touched by this slice.

---

## 2. FTUE — first-time user experience

`src/engine/ui/FTUE.ts` (new). Translucent dim layer + pulsing pointing-hand emoji animating between two cells.

### Lifecycle

| Phase | Trigger | Effect |
|---|---|---|
| **Show** | `BoardScene.startOrder(order)` for `actId === 'act1'` AND `FTUE.hasBeenSeen() === false` | Spawns 2 tier-1 items via `store.spawnTier1(order.targetChainId)` → mounts overlay → starts looped hand animation between the two cells. |
| **Dismiss** | First global `pointerdown` (capture phase, `once: true`) | Fade-out (220 ms), removes overlay, persists `localStorage['dj:ftue-v1-seen'] = '1'`. |
| **Persist** | Once dismissed, never shows again on subsequent visits. |

### Storage key

```js
localStorage['dj:ftue-v1-seen'] // '1' once dismissed
```

To re-test the FTUE locally: `localStorage.removeItem('dj:ftue-v1-seen')` then reload.

### Why capture-phase + once

The capture-phase listener wins the race against `BoardScene.beginDrag`'s pointerdown. The FTUE dismisses itself + the player's drag proceeds in the same gesture — zero learning friction. `once: true` auto-removes the listener so we don't keep firing on subsequent taps.

### `hasBeenSeen()` static check

```ts
if (FTUE.hasBeenSeen()) return; // skip — already shown
```

Wraps localStorage in try/catch (private mode, sandboxed iframes return `false`).

---

## 3. Merge VFX (Fix 6)

### Spawn-drop animation (origin-button click)

Click handler sequence:

1. Snapshot board item ids (so we can identify the freshly spawned item via diff).
2. `safePlay(() => sound.playTap())` — Sound.ts hit immediately on tap.
3. `store.spawnTier1(chainId)` → store emits → `renderItems` synchronously places the new item in its cell.
4. Find the freshly spawned item (`id` not in the snapshot set).
5. `animateSpawnDrop(node, btn, cell)`:
   - Clones the item node, positions it at the button centre, hides the real item (`opacity: 0`).
   - Animates the clone via WAAPI: `cubic-bezier(0.34, 1.56, 0.64, 1)` over **250 ms** to the cell centre.
   - On finish, removes the clone, restores the real item, plays a 180 ms settle bounce.
6. Spawn fail → `flashFullBoard()` + `safePlay(() => sound.playError())`.

### Sparkle scaling formula

`sparkleCount = min(24, 6 + tier * 2)`

| tier | sparkles |
|---|---|
| 2 | 10 |
| 3 | 12 |
| 4 | 14 |
| 5 | 16 |
| 6 (cross-chain blender) | 18 |

Sparkle distance also scales: `28 + tier * 4 + Math.random() * 12` px from cell centre.

### Sound on merge

`safePlay(() => sound.playMerge(resultTier))` — `resultTier` is computed BEFORE `store.mergeItems()` mutates so it is correct even for cross-chain combines (Math.max of inputs for cross-chain, Math.max + 1 for same-chain).

### Combo system

Class-level state:
```ts
private lastMergeAt = 0;
private comboCount = 0;
private static readonly COMBO_WINDOW_MS = 500;
```

If two merges fire within 500 ms, `comboCount` increments and a `COMBO ×N!` text floats up from the cell (-50% → -200% Y over 700 ms). Resets to 1 after a 500 ms gap.

---

## 4. `safePlay` wrapper

Defined in `BoardScene.ts`:

```ts
function safePlay(fn: () => void): void {
  try { fn(); } catch { /* audio is non-essential */ }
}
```

`Sound.ts` is statically imported at the top of `BoardScene.ts` — the file exists in `src/engine/audio/Sound.ts` (Slice C). `safePlay` defends each call site against any future refactor that might throw (or against a partial merge in which Sound is mid-rewrite).

---

## 5. CSS additions (in `src/style.css`)

| Block | Lines (approx.) | Purpose |
|---|---|---|
| `.hud`, `.hud-pill`, `.hud-pill.is-{coin\|gem\|energy}`, `.hud-pill.is-bumped`, `@keyframes hud-pill-bump` | ~50 | Currency pill row at top of board |
| `.hud-coin-flyoff` | ~12 | Drifting "+N 🪙" sprite |
| `.ftue-overlay`, `.ftue-hand`, `.ftue-hint`, `@keyframes ftue-fade-in`, `@keyframes ftue-hint-pulse` | ~50 | Drag-hint overlay |
| `.spawn-ghost`, `.combo-float` | ~25 | Spawn-drop clone + combo float |

The old `.hud-energy` / `.hud-progress` / `.hud-progress-fill` blocks were **removed** — they targeted the old (never-mounted) HUD shape. The `.merge-grid` rules are owned by Slice C and were not touched.

---

## 6. Stitch points for `main.ts` (Agent D-shell wiring not done here)

This slice does NOT modify `main.ts`. The following wires are still TODO and are the responsibility of whoever owns `main.ts` next:

### a. Reward currency on order completion

In `handleOrderComplete(orderId)`:

```ts
function handleOrderComplete(orderId: string) {
  const actId = resolveActForOrder(orderId);
  if (!actId) return;
  const order = getOrderForAct(actId);
  if (order?.coinReward) {
    store.addCoins(order.coinReward);
    // Optional juice: fly the coin sprite from the goal cell to the HUD.
    // const goalCell = game.board.findGoalCellRect(); // would need a public method
    // game.board.hud.animateCoinGain(order.coinReward, goalCell);
  }
  if (order?.gemReward) store.addGems(order.gemReward);
  // ...rest of existing handler
}
```

The coin flyoff is optional — `animateCoinGain` exists on the HUD instance and takes a `DOMRect` source. The board would need to expose either the HUD or a "rect of the goal cell" method to call it. Skipped here to keep the slice focused; main.ts owner can plumb if desired.

### b. Energy spend on origin tap

If/when energy gating is added (Fix from STITCH-A), the spawn click handler in `BoardScene.handleSpawnClick` currently does NOT call `store.spendEnergy(1)`. Decision deferred — adding it is a one-line change but needs a UX decision (visual feedback when at 0).

### c. `sound.init()` on title-screen start

Per STITCH-C, this is a one-liner in `main.ts` line ~171. Not in this slice.

---

## 7. Dev-server probe

```bash
$ curl -sI http://localhost:5173/src/engine/ui/HUD.ts | head -1
HTTP/1.1 200 OK
$ curl -sI http://localhost:5173/src/engine/ui/FTUE.ts | head -1
HTTP/1.1 200 OK
```

Vite serves both new modules. `bunx tsc --noEmit` is clean for slice files; only the pre-existing `import.meta.env` error in `main.ts` remains (unrelated, Vite types config).
