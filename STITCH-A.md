# STITCH-A — Persistence + Currencies

Slice owner: Agent A.
Files touched: `src/state/types.ts`, `src/state/store.ts`.
No file outside `src/state/` was modified.

## What shipped

### 1. Type changes (`src/state/types.ts`)

`Order` (CONTRACT-defined) now carries optional reward metadata:

```ts
coinReward?: number;
gemReward?: number;
```

Both optional — omitting means "no payout". Concrete order values live in `src/data/orders.ts` (different agent's slice — not modified here).

`GameState` adds two currency fields:

```ts
coins: number;   // soft currency, default 0
gems: number;    // hard currency, default 0
```

`energy` was already present. The default + cap is now **30** (was 100) per spec.

### 2. Store API additions (`src/state/store.ts`)

All methods are on the singleton `store` exported from `src/state/store.ts`.

| Method                                  | Returns   | Notes                                                                                 |
|-----------------------------------------|-----------|---------------------------------------------------------------------------------------|
| `addCoins(n: number): void`             | —         | No-op for `n <= 0`. Emits.                                                            |
| `spendCoins(n: number): boolean`        | `boolean` | `false` if insufficient (state untouched). Emits on success.                          |
| `addGems(n: number): void`              | —         | No-op for `n <= 0`. Emits.                                                            |
| `spendEnergy(n: number): boolean`       | `boolean` | `false` if insufficient (state untouched). Emits on success. *(was already present)*  |
| `refundEnergy(n: number): void`         | —         | Capped at `maxEnergy`. Use for merge refunds, daily grant, rewarded ads. Emits.       |
| `get maxEnergy(): number`               | `number`  | Read-only property on the store instance — no `getState()` round-trip needed.         |

**Renamed:** the old `refillEnergy(n)` is now `refundEnergy(n)` — same behaviour (capped add), better verb. There were no existing callers in the codebase, so the rename is safe.

### 3. localStorage persistence (`dj:v1`)

Self-contained. Hooks into the constructor + a private internal listener, no external wiring required.

- **Hydrate:** constructor reads `localStorage['dj:v1']` and merges into state — `currentBeatIndex` (clamped to `[0, BEATS.length]`), `currentAct` (validated against `'act1'|'act2'|'act3'|'act4'`), `completedActs` (filtered to valid ActIds), `coins`, `gems`, `energy` (clamped to `[0, maxEnergy]`).
- **NOT hydrated:** `inventory` (per-act / transient), `screen` (always boots to `'title'`), `maxEnergy` (config).
- **Write:** every `emit()` schedules a debounced write — max 1 `setItem` per **200 ms** to avoid hot-loop writes during merge cascades. `scheduleWrite()` is the helper.
- **Robustness:** all reads/writes wrapped in `try/catch`. Malformed JSON or unknown extra fields are tolerated (logs and continues, never throws). Missing `localStorage` (SSR / private mode) is detected and skipped.

**Storage shape (forward-compatible):**

```jsonc
{
  "currentAct": "act2",
  "currentBeatIndex": 6,
  "completedActs": ["act1"],
  "coins": 120,
  "gems": 3,
  "energy": 22
}
```

## Stitch points for other agents

### Agent D (UI/shell — `src/main.ts`, `src/engine/scenes/*`)

**No constructor wiring needed.** Persistence is self-contained — the store just works. Subscribe to the store as before, the snapshot will already include hydrated `coins` / `gems` / `energy` / `currentAct` / `currentBeatIndex` / `completedActs` on first emit.

**Energy spend flow** — when wiring the generator / spawn-on-tap, call:

```ts
if (!store.spendEnergy(1)) {
  // play "no energy" SFX, shake the energy bolt, etc.
  return;
}
// proceed to spawn the merge item
```

Use `store.refundEnergy(1)` for the optional "successful merge refunds 1 energy" mechanic, and `store.refundEnergy(30)` (or whatever the daily grant is) for daily login.

**maxEnergy access** — read `store.maxEnergy` directly (it's a getter), or `getState().maxEnergy` — both return 30.

### Agent C (game data — `src/data/orders.ts`)

`Order` now accepts optional `coinReward` / `gemReward`. Add them to existing order entries without breaking anything — if omitted, no payout. Suggested wiring (driven from `main.ts` / board scene, not data file):

```ts
// pseudo, in the board completion hook
const order = getOrderForAct(actId);
if (order?.coinReward) store.addCoins(order.coinReward);
if (order?.gemReward) store.addGems(order.gemReward);
```

### Agent for HUD mounting

The HUD class in `src/engine/ui/HUD.ts` already takes `energy` / `maxEnergy` props. Plumb the store snapshot into `setEnergy(state.energy, store.maxEnergy)` on every emit.

## Verification

- `npx tsc --noEmit` — clean for `src/state/*`. (Pre-existing unrelated error in `main.ts` line 145 about `import.meta.env` — Vite type config, not our slice.)
- Vite dev-server transform of `store.ts` confirmed serving the new code.
