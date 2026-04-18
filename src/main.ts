/**
 * Deadly Juice — main entry.
 *
 * Top-level DOM controller. Owns the render root, subscribes to the store,
 * and drives the screen machine:
 *
 *   title → story ─┬─ video beat  → VideoScene.play()  → advanceBeat
 *                  ├─ dialog beat → StoryScene.renderBeat() → advanceBeat
 *                  └─ board beat  → BoardScene.startOrder() → store.finishAct
 *                  → (after last beat) outro
 *
 * The store (owned by Agent C) holds the authoritative currentBeatIndex,
 * inventory, and screen. This file derives the correct visual state from
 * a subscribe() callback.
 *
 * Board-order completion detection: the store's `inventory` contains goal
 * items (BoardItem with kind='goal') when a cross-chain or top-tier build
 * succeeds. We watch for (a) presence of a matching goal item, or (b) a
 * MergeItem at the order's targetTier — whichever fires first calls
 * store.finishAct(actId) which advances past the board beat.
 */

import './style.css';
import { Game } from './engine/Game';
import type { BoardStoreAdapter } from './engine/scenes/BoardScene';
import type { ActId, BoardItem, MergeItem, Order, StoryBeat } from './state/types';
import { store } from './state/store';
import { BEATS } from './data/story';
import { getOrderForAct } from './data/orders';
import { canMerge, canFinalCombine, spawnFromOrigin, type OriginId } from './data/mergeLogic';
import { FINAL_COMBINE, getMaxTier } from './data/mergeChains';
import { sound } from './engine/audio/Sound';
import { isStudioMode, getStudioShot, videoUrl as resolveVideoUrl } from './template-override';

// ── Act metadata (CONTRACT.md §Acts) ────────────────────────────────────────

const ACT_ORDER: ActId[] = ['act1', 'act2', 'act3', 'act4'];

const ACT_TITLE: Record<ActId, string> = {
    act1: 'The Red Stain',
    act2: 'Secret in the Trash',
    act3: 'Caught in the VIP Room',
    act4: 'Rise of the Queen',
};

// ── Root mount ──────────────────────────────────────────────────────────────

// Accept `game-root` as a fallback — the game-studio preview wraps the
// engine in `<div id="game-root">` whereas the standalone index.html uses
// `#root`. Matching either keeps both contexts working without a second
// bundle.
const root =
    document.getElementById('root') ?? document.getElementById('game-root');
if (!root) throw new Error('No #root or #game-root element — did index.html change?');

// ── Store adapter for BoardScene ────────────────────────────────────────────
//
// The store is the source of truth for board items (state.inventory). The
// scene is a pure renderer + input handler.
//
// Because store.addItem() doesn't currently assign a free grid cell, we
// place the spawn's x/y here before handing it off. This is a reasonable
// responsibility for the adapter layer — Agent C's store just accepts a
// BoardItem as-is.

function getMergeItems(): MergeItem[] {
    return store.getState().inventory
        .filter((b): b is Extract<BoardItem, { kind: 'merge' }> => b.kind === 'merge')
        .map((b) => b.item);
}

function findFreeCell(items: readonly MergeItem[]): { x: number; y: number } | null {
    const taken = new Set(items.map((i) => `${i.x},${i.y}`));
    for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 6; x++) {
            if (!taken.has(`${x},${y}`)) return { x, y };
        }
    }
    return null;
}

const ORIGIN_BY_CHAIN: Record<string, OriginId> = {
    lens: 'lens_origin',
    tool: 'tool_origin',
    blender_power: 'power_origin',
    blender_blade: 'blade_origin',
};

/**
 * Chain IDs that participate in the Act 3 cross-chain final combine.
 * Each of these chains only ever needs ONE top-tier instance on the
 * board — the second one is pure waste and, crucially, eats a cell
 * that the OTHER sub-chain may need to finish building. A stress-test
 * agent produced a real softlock by spawning 28× T3 whirlwind_blades,
 * leaving no room for a motor. Refusing to over-produce the terminal
 * tier of a cross-combine chain makes that softlock unrepresentable.
 */
const CROSS_COMBINE_CHAINS = new Set<string>(['blender_power', 'blender_blade']);

const boardAdapter: BoardStoreAdapter = {
    getBoardItems: () => getMergeItems(),
    spawnTier1: (chainId) => {
        const originId = ORIGIN_BY_CHAIN[chainId];
        if (!originId) return false;
        const items = getMergeItems();

        // Softlock guard: for sub-chains whose only use for the top tier
        // is to cross-combine with another chain's goal, don't allow a
        // second top-tier to accumulate. The player already has what
        // they need — spawning more just starves the partner sub-chain
        // of board space.
        if (CROSS_COMBINE_CHAINS.has(chainId)) {
            const maxTier = getMaxTier(chainId);
            const hasTopTier = items.some(
                (m) => m.chainId === chainId && m.tier >= maxTier,
            );
            if (hasTopTier) return false;
        }

        const cell = findFreeCell(items);
        if (!cell) return false;
        const item = spawnFromOrigin(originId);
        item.x = cell.x;
        item.y = cell.y;
        return store.addItem({ kind: 'merge', item });
    },
    // Wire through to the store. Previously both were no-op stubs, which
    // made dragging ANY item to an empty cell or non-mergeable neighbour
    // silently do nothing. That was the root cause of the user-reported
    // "T3 blade can't be dragged" — the pointer drag fired cleanly but
    // the drop produced zero state change, so the item looked frozen.
    moveItem: (id, x, y) => { store.moveItem(id, x, y); },
    swapItems: (aId, bId) => { store.swapItems(aId, bId); },
    mergeItems: (aId, bId) => { store.mergeItems(aId, bId); },
    canMerge,
    canFinalCombine,
    onBoardChange: (cb) => {
        const listener = () => cb();
        store.subscribe(listener);
        return () => store.unsubscribe(listener);
    },
    onOrderComplete: (cb) => {
        // The order's goal is either a tier-N merge item (Acts 1/2) or a
        // GoalItem produced by FINAL_COMBINE (Act 3). Act 3's Order points
        // at motor as a placeholder — we MUST check for the GoalItem only.
        //
        // **Latch guard**: once we've fired `cb(order.id)` for a given
        // order, the listener becomes inert until BoardScene calls the
        // returned unsubscribe (which also resets `firedForOrderId`).
        // Without this, `handleOrderComplete` running `store.addCoins(...)`
        // re-enters the subscriber list synchronously, still sees the goal
        // item in inventory, and recurses until the stack blows.
        let firedForOrderId: string | null = null;
        const listener = () => {
            const state = store.getState();
            const order = getOrderForAct(state.currentAct);
            if (!order) return;
            if (firedForOrderId === order.id) return;
            const isAct3 = order.actId === 'act3';
            const inv = state.inventory;
            if (isAct3) {
                const hasGoal = inv.some(
                    (b) => b.kind === 'goal' && b.item.id === FINAL_COMBINE.output.itemId,
                );
                if (hasGoal) {
                    firedForOrderId = order.id;
                    cb(order.id);
                }
                return;
            }
            const hasTopTier = inv.some((b) =>
                b.kind === 'merge'
                && b.item.chainId === order.targetChainId
                && b.item.tier >= getMaxTier(order.targetChainId),
            );
            if (hasTopTier) {
                firedForOrderId = order.id;
                cb(order.id);
            }
        };
        store.subscribe(listener);
        return () => {
            store.unsubscribe(listener);
            firedForOrderId = null;
        };
    },
};

// ── Game setup ──────────────────────────────────────────────────────────────

const game = new Game(root, {
    boardAdapter,
    onOrderComplete: (orderId) => handleOrderComplete(orderId),
    onHint: (msg) => { game.toast.show(msg, 'info'); },
});

// Dev-only hooks for Playwright play-tests. Gated on Vite's DEV flag so
// the production bundle does not expose game internals.
if (import.meta.env.DEV) {
    const w = window as unknown as {
        __devFulfillOrder?: () => void;
        __devState?: () => unknown;
    };
    w.__devFulfillOrder = () => {
        const s = store.getState();
        if (s.currentAct) store.finishAct(s.currentAct);
    };
    w.__devState = () => store.getState();
}

// ── Title screen ────────────────────────────────────────────────────────────

const titleEl = document.createElement('div');
titleEl.className = 'screen title-screen';
// When running under the game studio, meta.title/description/tagline on
// window.GAME_TEMPLATE override the default branding so a remixed template
// shows its own identity instead of "Deadly Juice · A Fruit Noir".
const tplMeta = (window as unknown as {
    GAME_TEMPLATE?: {
        meta?: { title?: string; subtitle?: string; tagline?: string; description?: string };
    };
}).GAME_TEMPLATE?.meta;
const titleMain = tplMeta?.title ?? 'Deadly Juice';
const titleSub = tplMeta?.subtitle ?? 'A Fruit Noir';
const titleTagline = tplMeta?.tagline ?? tplMeta?.description
    ?? "She was the sweetest apple.<br/>Until she found cherry juice<br/>on her husband's collar.";
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c] ?? c));
titleEl.innerHTML = `
  <div class="title-cover" aria-hidden="true">
    <span style="position: relative; z-index: 1;">🍎🍌🍒🍋</span>
  </div>
  <h1 class="title-main">${escapeHtml(titleMain)}</h1>
  <p class="title-sub">${escapeHtml(titleSub)}</p>
  <p class="title-tagline">${titleTagline}</p>
  <button class="btn-primary" type="button" data-action="start">Start</button>
`;
game.registerScreen('title', titleEl);
titleEl.querySelector('[data-action="start"]')?.addEventListener('click', () => {
    // First user gesture — unlock the WebAudio context. Must happen in
    // the click handler (not later) or iOS silently refuses to play SFX.
    sound.init();
    startStory();
});

// Try to load a generated cover image; fall back to emoji montage.
(() => {
    const cover = titleEl.querySelector('.title-cover') as HTMLElement | null;
    if (!cover) return;
    const img = new Image();
    img.src = '/assets/cover/title.png';
    img.onload = () => {
        cover.replaceChildren(img);
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'cover';
    };
    img.onerror = () => { /* stay with emoji montage */ };
})();

// ── Outro screen ────────────────────────────────────────────────────────────

const outroEl = document.createElement('div');
outroEl.className = 'screen outro-screen';
outroEl.innerHTML = `
  <h1 class="outro-title">To Be Continued</h1>
  <p class="outro-sub">SEASON 1 COMPLETE</p>
  <p class="outro-teaser">
    The apple queen puts on her crown.<br/>
    The estate lights flicker on, one by one.<br/>
    Next season: <span class="outro-sequel-name">Cider Kingdom</span>
  </p>
  <button class="btn-ghost" type="button" data-action="restart">Restart</button>
`;
game.registerScreen('outro', outroEl);
outroEl.querySelector('[data-action="restart"]')?.addEventListener('click', () => {
    // Wipe persisted save BEFORE reload. Without this the rehydrated
    // store would put us right back on the outro screen
    // (currentBeatIndex = BEATS.length, completedActs full) → reload
    // → outro → reload loop. resetAll() also clears the one-shot FTUE
    // flag so the tutorial can play again.
    store.resetAll();
    try { localStorage.removeItem('dj:ftue-v1-seen'); } catch { /* private-mode safe */ }
    window.location.reload();
});

// ── Story driver ────────────────────────────────────────────────────────────

function currentBeat(): StoryBeat | null {
    const idx = store.getState().currentBeatIndex;
    return BEATS[idx] ?? null;
}

/**
 * Renders whatever state the store says we're in. Safe to call repeatedly;
 * idempotent on stable state.
 */
let lastRenderKey = '';
let videoInProgress = false;

async function renderCurrent(): Promise<void> {
    const state = store.getState();
    const beat = BEATS[state.currentBeatIndex] ?? null;

    if (!beat) {
        // Past the last beat → outro.
        if (lastRenderKey !== 'outro') {
            lastRenderKey = 'outro';
            game.gotoScreen('outro');
        }
        return;
    }

    const key = `${state.currentBeatIndex}:${beat.kind}`;
    if (key === lastRenderKey) return;

    switch (beat.kind) {
        case 'video': {
            // Guard against re-entry when store emits mid-playback.
            if (videoInProgress) return;
            videoInProgress = true;
            lastRenderKey = key;
            const file = beat.videoFile ?? `${beat.actId}.mp4`;
            const shotId = file.replace(/\.mp4$/i, '');
            // Studio mode: if the worker has regenerated this shot via
            // Sora 2 Fast, the template's videoUrl now points at the
            // per-session R2 render — play it as video. If not (videoUrl
            // still points at the default /videos/ path that resolves to
            // the original fruit render), fall back to a static shot card
            // built from the remixed text + character portraits so the
            // narrative stays coherent with the new theme.
            const studioShot = isStudioMode()
                ? getStudioShot(shotId)
                : null;
            const resolvedUrl = resolveVideoUrl(shotId, file);
            const isOriginalFruitVideo =
                /\/game-studio\/deadly-juice\/videos\//.test(resolvedUrl);
            const useShotCard = studioShot !== null && isOriginalFruitVideo;
            try {
                if (useShotCard) {
                    // Swap in the card scene — no video element created so
                    // the original fruit frames never touch the DOM.
                    game.gotoScreen('video');
                    game.shotCard.show();
                    await game.shotCard.play(studioShot!);
                } else {
                    game.gotoScreen('video');
                    const playPromise = game.video.play(file, {
                        startMuted: false,
                    });
                    // Cross-fade prep: if the next beat is also a video,
                    // decode it into the background buffer NOW so the next
                    // play() can swap with no black gap.
                    const nextBeat = BEATS[state.currentBeatIndex + 1];
                    if (nextBeat?.kind === 'video') {
                        const nextFile = nextBeat.videoFile ?? `${nextBeat.actId}.mp4`;
                        game.video.preload(nextFile);
                    }
                    await playPromise;
                }
            } finally {
                videoInProgress = false;
            }
            store.advanceBeat();
            // subscribe callback will re-invoke renderCurrent for the new beat
            return;
        }

        case 'dialog': {
            lastRenderKey = key;
            game.gotoScreen('story');
            game.story.setOrderCard(buildOrderCard(beat.actId));
            game.story.setTopbarExtras(buildSkipButton());
            game.story.renderBeat(beat);
            game.story.setOnAdvance(() => {
                store.advanceBeat();
                // subscribe will re-render
            });
            return;
        }

        case 'board': {
            lastRenderKey = key;
            const order = getOrderForAct(beat.actId);
            if (!order) {
                store.advanceBeat();
                return;
            }
            // Clear per-act inventory before re-entering the board. Without
            // this, items from the previous act visually carry over because
            // the store still holds the old items and BoardScene renders
            // from that inventory. startBoard() also sets screen='board'.
            store.startBoard(beat.actId);
            game.gotoScreen('board');
            game.board.setOrderCard(buildOrderCard(beat.actId));
            game.board.setTopbarExtras(buildSkipButton());
            game.board.startOrder(order);
            return;
        }
    }
}

function handleOrderComplete(orderId: string) {
    const actId = resolveActForOrder(orderId);
    if (!actId) return;

    // Tear down the board's order-complete subscription FIRST. Paying
    // rewards below emits store changes; if the listener were still
    // attached it would re-enter this handler synchronously and the
    // stack would blow before we ever reached finishAct(). The listener
    // also has an internal latch guard, but explicit unsubscribe is the
    // primary defence.
    game.board.stopOrder();

    // Pay out per-order rewards if they're defined. Fields are optional
    // so an order without rewards is a silent no-op. Coin chime only
    // fires if we actually paid coins — keeps the audio signal meaningful.
    const order = getOrderForAct(actId);
    if (order?.coinReward && order.coinReward > 0) {
        store.addCoins(order.coinReward);
        try { sound.playCoin(); } catch { /* non-essential */ }
    }
    if (order?.gemReward && order.gemReward > 0) {
        store.addGems(order.gemReward);
    }

    game.toast.show('Order complete — the story continues', 'success');
    store.finishAct(actId);
}

function resolveActForOrder(orderId: string): ActId | null {
    for (const act of ACT_ORDER) {
        if (getOrderForAct(act)?.id === orderId) return act;
    }
    return null;
}

// ── Top-of-screen widgets ──────────────────────────────────────────────────

function buildOrderCard(actId: ActId): HTMLElement | null {
    const order = getOrderForAct(actId);
    const actNumber = ACT_ORDER.indexOf(actId) + 1;

    const card = document.createElement('div');
    card.className = 'order-card';

    const icon = document.createElement('div');
    icon.className = 'order-card-icon';
    icon.textContent = order ? '🎯' : '🎬';
    card.appendChild(icon);

    const body = document.createElement('div');
    body.className = 'order-card-body';
    const label = document.createElement('div');
    label.className = 'order-card-label';
    label.textContent = `Act ${actNumber} · ${ACT_TITLE[actId]}`;
    const desc = document.createElement('div');
    desc.className = 'order-card-desc';
    desc.textContent = order?.label ?? 'Finale';
    body.appendChild(label);
    body.appendChild(desc);
    card.appendChild(body);

    return card;
}

function buildSkipButton(): HTMLElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'navbar-btn';
    btn.textContent = 'Skip';
    btn.addEventListener('click', () => {
        const beat = currentBeat();
        if (!beat) return;
        if (beat.kind === 'board') {
            game.board.stopOrder();
            store.finishAct(beat.actId);
        } else if (beat.kind === 'video') {
            game.video.finish();
        } else {
            store.advanceBeat();
        }
    });
    return btn;
}

// ── Screen machine entry points ────────────────────────────────────────────

function startStory() {
    store.setScreen('story');
    void renderCurrent();
}

// ── Keyboard shortcuts (desktop QA) ────────────────────────────────────────

window.addEventListener('keydown', (e) => {
    const beat = currentBeat();
    if (e.key === 'Escape') {
        if (!beat) { game.gotoScreen('title'); return; }
        if (beat.kind === 'video') {
            game.video.finish();
        } else if (beat.kind === 'board') {
            game.board.stopOrder();
            store.finishAct(beat.actId);
        } else {
            store.advanceBeat();
        }
    } else if (e.key === ' ' || e.key === 'Enter') {
        if (beat?.kind === 'dialog') store.advanceBeat();
    }
});

// ── Store subscription: any state change re-renders ────────────────────────

store.subscribe(() => { void renderCurrent(); });

// ── Boot ────────────────────────────────────────────────────────────────────

const initial = store.getState();
if (initial.currentBeatIndex > 0) {
    void renderCurrent();
} else {
    game.gotoScreen('title');
}

// Signal the game-studio preview iframe that the engine has booted. In any
// other host (dev, direct browse, deployed app) the callback is absent and
// this is a no-op.
(window as unknown as { __GAME_STUDIO_BOOT__?: () => void }).__GAME_STUDIO_BOOT__?.();

// Debug handle
(window as unknown as { juice?: unknown }).juice = {
    store, game, BEATS,
};
