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
import type { ActId, BoardItem, CharacterId, MergeItem, Order, StoryBeat } from './state/types';
import { store } from './state/store';
import { BEATS } from './data/story';
import { getOrderForAct } from './data/orders';
import { canMerge, spawnFromOrigin, type OriginId } from './data/mergeLogic';
import { FINAL_COMBINE, getMaxTier } from './data/mergeChains';
import { SHOTS, type ShotPrompt } from './data/videos';
import { sound } from './engine/audio/Sound';

// ── Act metadata (CONTRACT.md §Acts) ────────────────────────────────────────

const ACT_ORDER: ActId[] = ['act1', 'act2', 'act3', 'act4'];

const ACT_TITLE: Record<ActId, string> = {
    act1: '领口的可疑红印',
    act2: '垃圾桶里的秘密',
    act3: '捉奸在「盘」',
    act4: '女王的诞生',
};

// ── Video shot lookup (for cross-fade preload + speaker label) ──────────────
//
// SHOTS is the source of truth for everything-about-a-shot (CONTRACT.md
// §Shot manifest). We index by mp4 filename so lookups from a StoryBeat
// (which only carries `videoFile`) are O(1) and fail loud if the manifest
// drifts.

const SHOT_BY_FILE = new Map<string, ShotPrompt>(SHOTS.map((s) => [s.file, s]));

/** Display name shown above a video caption. zh-Hans, matches CONTRACT.md. */
const CHARACTER_DISPLAY_NAME: Record<CharacterId, string> = {
    apple: '苹果',
    banana: '香蕉',
    cherry: '樱桃',
    lemon: '柠檬',
};

/**
 * Resolve the speaker label for a video caption from a SHOTS entry. The
 * public ShotPrompt strips `speakerName` (it's a composer-only field), so
 * we derive it from `subjects[0]` which is `{characterId}-{mood}` per the
 * CONTRACT.md asset convention. Returns `null` for non-spoken shots so the
 * caption renders without a speaker pill.
 */
function resolveSpeakerForShot(shot: ShotPrompt | undefined): string | null {
    if (!shot || !shot.spokenLine || shot.subjects.length === 0) return null;
    // subjects[0] is `apple-worried`, `cherry-flirty`, etc. Split on the
    // first dash; rest is mood and irrelevant here.
    const head = shot.subjects[0]?.split('-', 1)[0] ?? '';
    if (!isCharacterId(head)) return null;
    return CHARACTER_DISPLAY_NAME[head];
}

function isCharacterId(s: string): s is CharacterId {
    return s === 'apple' || s === 'banana' || s === 'cherry' || s === 'lemon';
}

// ── Root mount ──────────────────────────────────────────────────────────────

const root = document.getElementById('root');
if (!root) throw new Error('No #root element — did index.html change?');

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

const boardAdapter: BoardStoreAdapter = {
    getBoardItems: () => getMergeItems(),
    spawnTier1: (chainId) => {
        const originId = ORIGIN_BY_CHAIN[chainId];
        if (!originId) return false;
        const items = getMergeItems();
        const cell = findFreeCell(items);
        if (!cell) return false;
        const item = spawnFromOrigin(originId);
        item.x = cell.x;
        item.y = cell.y;
        return store.addItem({ kind: 'merge', item });
    },
    // No-ops: Agent C's store has no move/swap. Drops silently; drag-to-empty
    // is treated as a no-op by the scene (callers check this return via the
    // ensuing store snapshot).
    moveItem: () => { /* unsupported by current store */ },
    swapItems: () => { /* unsupported by current store */ },
    mergeItems: (aId, bId) => { store.mergeItems(aId, bId); },
    canMerge,
    onBoardChange: (cb) => {
        const listener = () => cb();
        store.subscribe(listener);
        return () => store.unsubscribe(listener);
    },
    onOrderComplete: (cb) => {
        // The order's goal is either a tier-N merge item (Acts 1/2) or a
        // GoalItem produced by FINAL_COMBINE (Act 3). Act 3's Order points
        // at motor as a placeholder — we MUST check for the GoalItem only.
        const listener = () => {
            const state = store.getState();
            const order = getOrderForAct(state.currentAct);
            if (!order) return;
            const isAct3 = order.actId === 'act3';
            const inv = state.inventory;
            if (isAct3) {
                const hasGoal = inv.some(
                    (b) => b.kind === 'goal' && b.item.id === FINAL_COMBINE.output.itemId,
                );
                if (hasGoal) cb(order.id);
                return;
            }
            const hasTopTier = inv.some((b) =>
                b.kind === 'merge'
                && b.item.chainId === order.targetChainId
                && b.item.tier >= getMaxTier(order.targetChainId),
            );
            if (hasTopTier) cb(order.id);
        };
        store.subscribe(listener);
        return () => store.unsubscribe(listener);
    },
};

// ── Game setup ──────────────────────────────────────────────────────────────

const game = new Game(root, {
    boardAdapter,
    onOrderComplete: (orderId) => handleOrderComplete(orderId),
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
titleEl.innerHTML = `
  <div class="title-cover" aria-hidden="true">
    <span style="position: relative; z-index: 1;">🍎🍌🍒🍋</span>
  </div>
  <h1 class="title-main">致命果汁</h1>
  <p class="title-sub">Deadly Juice</p>
  <p class="title-tagline">她曾是最甜的苹果。<br/>直到她发现——丈夫的领口上<br/>沾着樱桃汁。</p>
  <button class="btn-primary" type="button" data-action="start">开 始</button>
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
  <h1 class="outro-title">未完待续</h1>
  <p class="outro-sub">TO BE CONTINUED</p>
  <p class="outro-teaser">
    苹果女王戴上王冠，<br/>
    酒庄的灯光次第亮起。<br/>
    下一季：<span class="outro-sequel-name">苹果酒庄 · Cider Kingdom</span>
  </p>
  <button class="btn-ghost" type="button" data-action="restart">重新开始</button>
`;
game.registerScreen('outro', outroEl);
outroEl.querySelector('[data-action="restart"]')?.addEventListener('click', () => {
    // Reload to reset (store has no public reset()). Cheap + safe.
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
            game.gotoScreen('video');
            const file = beat.videoFile ?? `${beat.actId}.mp4`;
            const shot = SHOT_BY_FILE.get(file);
            const speaker = resolveSpeakerForShot(shot);
            try {
                const playPromise = game.video.play(file, {
                    startMuted: false,
                    caption: beat.text,
                    ...(speaker ? { speaker } : {}),
                });
                // Cross-fade prep: if the next beat is also a video, decode
                // it into the background buffer NOW so the next play() can
                // swap with no black gap. Cheap if already preloaded.
                const nextBeat = BEATS[state.currentBeatIndex + 1];
                if (nextBeat?.kind === 'video') {
                    const nextFile = nextBeat.videoFile ?? `${nextBeat.actId}.mp4`;
                    game.video.preload(nextFile);
                }
                await playPromise;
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

    // Pay out per-order rewards if they're defined. Fields are optional so
    // an order without rewards is a silent no-op. Coin chime only fires if
    // we actually paid coins — keeps the audio signal meaningful.
    const order = getOrderForAct(actId);
    if (order?.coinReward && order.coinReward > 0) {
        store.addCoins(order.coinReward);
        try { sound.playCoin(); } catch { /* non-essential */ }
    }
    if (order?.gemReward && order.gemReward > 0) {
        store.addGems(order.gemReward);
    }

    game.toast.show('任务完成 · 剧情继续', 'success');
    game.board.stopOrder();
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
    label.textContent = `第 ${actNumber} 幕 · ${ACT_TITLE[actId]}`;
    const desc = document.createElement('div');
    desc.className = 'order-card-desc';
    desc.textContent = order?.label ?? '终章';
    body.appendChild(label);
    body.appendChild(desc);
    card.appendChild(body);

    return card;
}

function buildSkipButton(): HTMLElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'navbar-btn';
    btn.textContent = '跳过';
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

// Debug handle
(window as unknown as { juice?: unknown }).juice = {
    store, game, BEATS,
};
