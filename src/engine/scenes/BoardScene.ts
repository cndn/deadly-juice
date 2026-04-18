/**
 * BoardScene — DOM-based merge-2 board (6 columns × 5 rows).
 *
 * Responsibilities:
 *   - Render the grid of cells and any items currently on the board.
 *   - Handle pointer drag to move / merge / combine items.
 *   - Show origin buttons to spawn tier-1 items for each chain required
 *     by the current `Order`.
 *   - Emit `onOrderComplete` when the order's goal item has been produced
 *     anywhere on the board (the store handles the rest — clearing the
 *     board, finishing the act, etc.).
 *
 * The scene is pure DOM with CSS transforms for the drag preview. No
 * PixiJS — that would be overkill for 30 cells.
 *
 * Contract types used: `Order`, `MergeItem`, `ChainId` from state/types,
 * and `canMerge` from data/mergeLogic. See CONTRACT.md.
 */

import type { ChainId, MergeItem, Order } from '../../state/types';
import { FINAL_COMBINE, getMaxTier } from '../../data/mergeChains';
import { HUD } from '../ui/HUD';
import { FTUE } from '../ui/FTUE';
import { sound } from '../audio/Sound';
import { itemUrl } from '../../template-override';

// ── Sound safety wrapper ────────────────────────────────────────────────────
//
// `Sound.ts` is owned by Agent C and may not exist or may export differently
// in some merge sequences. The static import above resolves at compile time;
// `safePlay` defends the call site from any runtime throws so a missing /
// reshaped audio module never breaks the board.
function safePlay(fn: () => void): void {
    try {
        fn();
    } catch {
        // Audio is non-essential — silently swallow.
    }
}

// ── Chain metadata (zh-Hans labels + emoji fallbacks per CONTRACT.md) ────────

// English chest labels. All four origins read as "chests" in TikTok-mini
// visual grammar — tap the chest to pop out a tier-1 item. Emoji fallback
// stays chest-shaped so the UI reads consistently before sprites load.
const CHAIN_LABEL: Record<ChainId, string> = {
    lens:           'Junk Chest',
    tool:           'Tool Chest',
    blender_power:  'Rage Chest',
    blender_blade:  'Blade Chest',
};

const CHAIN_EMOJI: Record<ChainId, string> = {
    lens:           '🎁',
    tool:           '🧰',
    blender_power:  '💢',
    blender_blade:  '🗡️',
};

/**
 * Fallback emoji for each (chain, tier) cell before art is generated.
 * Matches CONTRACT.md chain specs.
 */
const ITEM_EMOJI: Record<string, string> = {
    // lens — microscope chain
    'lens:1': '🔹',  // glass_shard
    'lens:2': '🔎',  // convex_lens
    'lens:3': '👓',  // reading_glasses
    'lens:4': '🔬',  // microscope (goal)

    // tool — hydraulic shears chain
    'tool:1': '🧷',  // rusty_nail
    'tool:2': '🧵',  // wire
    'tool:3': '🪛',  // screwdriver
    'tool:4': '🔧',  // wrench
    'tool:5': '✂️',  // hydraulic_shears (goal)

    // blender_power
    'blender_power:1': '✨',  // spark
    'blender_power:2': '🔋',  // battery
    'blender_power:3': '⚙️',  // generator
    'blender_power:4': '🛞',  // motor

    // blender_blade
    'blender_blade:1': '🔪',  // dull_blade
    'blender_blade:2': '🗡️',  // sharp_blade
    'blender_blade:3': '🌪️',  // whirlwind_blade

    // electric blender — goal item lives on a synthesized "blender" chain
    // that the store fabricates when motor + whirlwind_blade combine.
    'blender:6': '⚗️',
};

// Item id → asset filename (CONTRACT.md: /assets/item/{chainId}-{itemId}.png).
// The generated files use the full chain id as the filename prefix
// (`blender_power-spark.png`, not `blender-spark.png`). Earlier entries here
// used the shortened `blender-*` form, which 404'd every Act 3 sprite and
// fell through to an emoji placeholder. Keep this table in sync with
// manifest.plan.ts::CHAIN_TIER_TO_ASSET and the files in public/assets/item/.
const ITEM_ASSET_NAME: Record<string, string> = {
    'lens:1': 'lens-glass_shard',
    'lens:2': 'lens-convex_lens',
    'lens:3': 'lens-reading_glasses',
    'lens:4': 'lens-microscope',

    'tool:1': 'tool-rusty_nail',
    'tool:2': 'tool-wire',
    'tool:3': 'tool-screwdriver',
    'tool:4': 'tool-wrench',
    'tool:5': 'tool-hydraulic_shears',

    'blender_power:1': 'blender_power-spark',
    'blender_power:2': 'blender_power-battery',
    'blender_power:3': 'blender_power-generator',
    'blender_power:4': 'blender_power-motor',

    'blender_blade:1': 'blender_blade-dull_blade',
    'blender_blade:2': 'blender_blade-sharp_blade',
    'blender_blade:3': 'blender_blade-whirlwind_blade',

    // Final combined goal (motor + whirlwind_blade → electric_blender).
    // Keyed under the synthetic 'blender' chain with the combined tier so
    // BoardScene can find the goal sprite when the cross-chain combine fires.
    'blender:6': 'blender-electric_blender',
};

export const BOARD_COLS = 6;
export const BOARD_ROWS = 5;

/** Store API the BoardScene expects. Implemented in Agent C's store. */
export interface BoardStoreAdapter {
    /** Snapshot of the current board — a flat list keyed by x/y. */
    getBoardItems(): readonly MergeItem[];

    /** Tier-1 spawn at the first empty cell (returns true if spawned). */
    spawnTier1(chainId: ChainId): boolean;

    /** Move an item to a new cell (no merge). */
    moveItem(itemId: string, x: number, y: number): void;

    /** Swap two items. */
    swapItems(aId: string, bId: string): void;

    /** Merge source onto target — store handles result + cross-chain combines. */
    mergeItems(sourceId: string, targetId: string): void;

    /** Pure predicate — can a, b merge? Matches data/mergeLogic.canMerge. */
    canMerge(a: MergeItem, b: MergeItem): boolean;

    /**
     * Pure predicate — can a, b trigger the cross-chain final combine?
     * Currently only true for motor (blender_power t4) + whirlwind_blade
     * (blender_blade t3) → electric_blender. Without this the Act 3
     * top-tier items look draggable but every drop falls through to
     * `swapItems`, which was the reported "can't merge" symptom.
     */
    canFinalCombine(a: MergeItem, b: MergeItem): boolean;

    /** Subscribe to board changes. Returns unsubscribe. */
    onBoardChange(cb: () => void): () => void;

    /** Subscribe to order-complete signals. Returns unsubscribe. */
    onOrderComplete(cb: (orderId: string) => void): () => void;
}

export interface BoardSceneOptions {
    store: BoardStoreAdapter;
    /** Invoked when an order's target item is produced on this board. */
    onOrderComplete: (orderId: string) => void;
    /**
     * Show a short transient message to the player. Called when a drop
     * is a no-op but we can give the player actionable guidance (e.g.
     * two max-tier blades dropped together — "Pair with a motor!").
     * Optional; when absent the hint is silently skipped.
     */
    onHint?: (message: string) => void;
}

export class BoardScene {
    el: HTMLDivElement;
    private store: BoardStoreAdapter;
    private onOrderComplete: (orderId: string) => void;
    private onHint: (message: string) => void;

    /** Debounce for the "pair with X" hint — one toast per ~2.5 s. */
    private lastHintAt = 0;
    private static readonly HINT_DEBOUNCE_MS = 2500;

    private hud: HUD;
    private topbar: HTMLDivElement;
    private orderSlot: HTMLDivElement;
    private grid: HTMLDivElement;
    private origins: HTMLDivElement;
    private cellEls: HTMLDivElement[][] = [];

    /** Item nodes keyed by MergeItem.id */
    private itemNodes = new Map<string, HTMLDivElement>();

    private currentOrder: Order | null = null;
    private unsubBoard: (() => void) | null = null;
    private unsubOrder: (() => void) | null = null;

    /** FTUE overlay — instantiated lazily on first board entry. */
    private ftue: FTUE | null = null;

    /** Combo timing — used to detect rapid-fire merges. */
    private lastMergeAt = 0;
    private comboCount = 0;
    private static readonly COMBO_WINDOW_MS = 500;

    constructor(options: BoardSceneOptions) {
        this.store = options.store;
        this.onOrderComplete = options.onOrderComplete;
        this.onHint = options.onHint ?? (() => { /* silently drop hints */ });

        this.el = document.createElement('div');
        this.el.className = 'screen board-screen';

        // HUD — owns its own subscription to the store. Mounted when the
        // scene is shown, unmounted when it's hidden, so the listener is
        // not retained across screen transitions.
        this.hud = new HUD();

        // Top bar — order + nav
        this.topbar = document.createElement('div');
        this.topbar.className = 'board-topbar';
        this.el.appendChild(this.topbar);

        this.orderSlot = document.createElement('div');
        this.orderSlot.style.flex = '1';
        this.topbar.appendChild(this.orderSlot);

        // Board area
        const area = document.createElement('div');
        area.className = 'board-area';
        this.el.appendChild(area);

        this.grid = document.createElement('div');
        this.grid.className = 'merge-grid';
        this.grid.style.setProperty('--cols', String(BOARD_COLS));
        this.grid.style.setProperty('--rows', String(BOARD_ROWS));
        area.appendChild(this.grid);

        // Build cell grid once (rows × cols)
        for (let r = 0; r < BOARD_ROWS; r++) {
            this.cellEls[r] = [];
            for (let c = 0; c < BOARD_COLS; c++) {
                const cell = document.createElement('div');
                cell.className = 'merge-cell';
                cell.dataset.row = String(r);
                cell.dataset.col = String(c);
                this.grid.appendChild(cell);
                this.cellEls[r][c] = cell;
            }
        }

        const spacer = document.createElement('div');
        spacer.className = 'spacer';
        area.appendChild(spacer);

        // Origin buttons — populated per-order
        this.origins = document.createElement('div');
        this.origins.className = 'board-origins';
        this.el.appendChild(this.origins);
    }

    mount(parent: HTMLElement) { parent.appendChild(this.el); }

    show() {
        this.el.classList.add('is-active');
        // Mount HUD as the first child of the board screen so it sits above
        // the topbar (the topbar is purely the order card + nav buttons).
        // HUD.mount handles re-subscription idempotently.
        this.hud.mount(this.el);
        if (this.hud.el !== this.el.firstElementChild) {
            this.el.insertBefore(this.hud.el, this.el.firstElementChild);
        }
    }

    hide() {
        this.el.classList.remove('is-active');
        // Detach HUD + its store subscription. Listener leaks would compound
        // every time we re-enter the board (4 acts → 4× extra refreshes).
        this.hud.unmount();
        // Tear down any in-flight FTUE so it doesn't paint over the next scene.
        this.ftue?.dismiss();
        this.ftue = null;
    }

    setTopbarExtras(...nodes: HTMLElement[]) {
        for (const n of Array.from(this.topbar.children)) {
            if (n !== this.orderSlot) n.remove();
        }
        for (const n of nodes) this.topbar.appendChild(n);
    }

    setOrderCard(node: HTMLElement | null) {
        this.orderSlot.replaceChildren();
        if (node) this.orderSlot.appendChild(node);
    }

    /**
     * Start playing an order. Subscribes to board + order events, renders
     * origins for the chain(s) this order needs.
     *
     * If this is the player's first ever board entry (act1 + no FTUE seen
     * yet), seeds two tier-1 items in the leftmost cells of row 0 and
     * triggers the drag-hint coachmark.
     */
    startOrder(order: Order) {
        this.stopOrder();
        this.currentOrder = order;
        this.renderOrigins(order);
        this.renderItems();

        this.unsubBoard = this.store.onBoardChange(() => this.renderItems());
        this.unsubOrder = this.store.onOrderComplete((orderId) => {
            if (orderId === order.id) this.onOrderComplete(orderId);
        });

        // FTUE — only on act1, and only when the player has never seen it.
        if (order.actId === 'act1' && !FTUE.hasBeenSeen()) {
            this.maybeShowFtue(order);
        }
    }

    stopOrder() {
        this.unsubBoard?.();
        this.unsubOrder?.();
        this.unsubBoard = null;
        this.unsubOrder = null;
        this.currentOrder = null;
        this.origins.replaceChildren();
        for (const node of this.itemNodes.values()) node.remove();
        this.itemNodes.clear();
    }

    // ── Origins ─────────────────────────────────────────────────────────

    private renderOrigins(order: Order) {
        this.origins.replaceChildren();

        // For the blender (cross-chain) order, spawn origins for both
        // sub-chains. Otherwise just the target chain.
        const chains: ChainId[] = order.targetChainId === 'blender_power' || order.targetChainId === 'blender_blade'
            ? ['blender_power', 'blender_blade']
            : [order.targetChainId];

        for (const chainId of chains) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'origin-btn';
            btn.dataset.chain = chainId;
            btn.innerHTML = `<span class="emoji">${CHAIN_EMOJI[chainId]}</span><span>${CHAIN_LABEL[chainId]}</span>`;
            btn.addEventListener('click', () => this.handleSpawnClick(btn, chainId));
            this.origins.appendChild(btn);
        }
    }

    /**
     * Origin-button click handler: snapshots board state to find the cell
     * the new item lands in, plays the tap SFX, then animates a clone of
     * the spawned item from the button to its destination cell.
     *
     * The real item is briefly hidden (opacity 0) for the duration of the
     * arc so it appears to "land" exactly when the clone arrives. If spawn
     * fails (board full), flashes the grid + plays the error SFX instead.
     */
    private handleSpawnClick(btn: HTMLButtonElement, chainId: ChainId): void {
        // Snapshot the set of item ids currently on the board so we can
        // identify the freshly spawned one after the store emits.
        const beforeIds = new Set(this.store.getBoardItems().map((i) => i.id));

        safePlay(() => sound.playTap());
        const ok = this.store.spawnTier1(chainId);

        if (!ok) {
            this.flashFullBoard();
            safePlay(() => sound.playError());
            // Distinguish "already have top tier of a cross-combine chain"
            // from "board is actually full" — the first is the common case
            // during Act 3 when the player keeps tapping after the blade
            // or motor is built. Either message also debounces via the
            // same hint latch inside BoardScene.
            const items = this.store.getBoardItems();
            const hasTopTier = items.some(
                (m) => m.chainId === chainId && m.tier >= getMaxTier(chainId),
            );
            if (hasTopTier) {
                const partner = chainId === FINAL_COMBINE.inputA.chainId
                    ? FINAL_COMBINE.inputB
                    : chainId === FINAL_COMBINE.inputB.chainId
                        ? FINAL_COMBINE.inputA
                        : null;
                if (partner) {
                    const partnerLabel = partner.chainId === 'blender_power'
                        ? 'Rage Chest · motor'
                        : 'Blade Chest · whirlwind blade';
                    this.onHint(`Already built — focus on ${partnerLabel}.`);
                }
            }
            return;
        }

        // The store's emit synchronously triggered renderItems — the new
        // node is already in the DOM at its final cell. Find it by id-diff.
        const after = this.store.getBoardItems();
        const fresh = after.find((i) => !beforeIds.has(i.id));
        if (!fresh) return;
        const node = this.itemNodes.get(fresh.id);
        const cell = this.cellEls[fresh.y]?.[fresh.x];
        if (!node || !cell) return;

        this.animateSpawnDrop(node, btn, cell);
    }

    /**
     * Animate `node` from a clone positioned at `btn` to its current
     * resting cell. The real `node` is faded in at the end of the arc.
     */
    private animateSpawnDrop(node: HTMLDivElement, btn: HTMLElement, cell: HTMLElement): void {
        const btnRect = btn.getBoundingClientRect();
        const cellRect = cell.getBoundingClientRect();

        const ghost = node.cloneNode(true) as HTMLElement;
        ghost.classList.add('spawn-ghost');
        ghost.style.left = `${btnRect.left + btnRect.width / 2}px`;
        ghost.style.top = `${btnRect.top + btnRect.height / 2}px`;
        document.body.appendChild(ghost);

        // Hide the real item until the ghost lands; without this the player
        // sees the item teleport into place AND a clone fly to it.
        node.style.opacity = '0';

        const dx = (cellRect.left + cellRect.width / 2) - (btnRect.left + btnRect.width / 2);
        const dy = (cellRect.top + cellRect.height / 2) - (btnRect.top + btnRect.height / 2);

        const anim = ghost.animate(
            [
                { transform: 'translate(-50%, -50%) scale(0.7)', opacity: 0.6 },
                { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1)`, opacity: 1 },
            ],
            {
                duration: 250,
                easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
                fill: 'forwards',
            },
        );
        anim.onfinish = () => {
            ghost.remove();
            node.style.opacity = '';
            // Subtle settle bounce on the real item.
            node.animate(
                [
                    { transform: 'scale(0.85)' },
                    { transform: 'scale(1.06)' },
                    { transform: 'scale(1)' },
                ],
                { duration: 180, easing: 'ease-out' },
            );
        };
    }

    private flashFullBoard() {
        this.grid.animate(
            [{ filter: 'brightness(1)' }, { filter: 'brightness(1.6) saturate(1.4)' }, { filter: 'brightness(1)' }],
            { duration: 280 },
        );
    }

    // ── FTUE (first-time user experience) ───────────────────────────────

    /**
     * Seed the board with two tier-1 items in the first two free cells
     * (typically (0,0) and (1,0) on a clean board) and mount the drag-hint
     * overlay between them. Called once, the first time the player ever
     * enters the act1 board.
     *
     * The store-side `findFreeCell` walks rows left-to-right, top-to-bottom,
     * so placement is deterministic on entry. We re-read the inventory
     * after the spawn calls to pick up the actual coordinates rather than
     * assuming them — robust against any change in the placement strategy.
     */
    private maybeShowFtue(order: Order): void {
        // Defer one frame so the freshly-rendered cells have laid out and
        // their getBoundingClientRect()s are accurate for the hand path.
        requestAnimationFrame(() => {
            this.store.spawnTier1(order.targetChainId);
            this.store.spawnTier1(order.targetChainId);

            const items = this.store.getBoardItems();
            if (items.length < 2) return;
            const a = items[0];
            const b = items[1];
            const cellA = this.cellEls[a.y]?.[a.x];
            const cellB = this.cellEls[b.y]?.[b.x];
            if (!cellA || !cellB) return;

            this.ftue = new FTUE();
            this.ftue.showDragHint(this.el, cellA, cellB);
        });
    }

    // ── Item rendering ─────────────────────────────────────────────────

    private renderItems() {
        const items = this.store.getBoardItems();
        const seen = new Set<string>();

        for (const item of items) {
            seen.add(item.id);
            let node = this.itemNodes.get(item.id);
            if (!node) {
                node = this.buildItemNode(item);
                this.itemNodes.set(item.id, node);
            } else {
                this.updateItemNode(node, item);
            }
            const cell = this.cellEls[item.y]?.[item.x];
            if (cell && node.parentElement !== cell) {
                cell.appendChild(node);
            }
        }

        // Remove stale nodes
        for (const [id, node] of Array.from(this.itemNodes.entries())) {
            if (!seen.has(id)) {
                node.remove();
                this.itemNodes.delete(id);
            }
        }
    }

    private buildItemNode(item: MergeItem): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'merge-item';
        node.dataset.itemId = item.id;
        this.updateItemNode(node, item);

        // Pointer drag
        node.addEventListener('pointerdown', (e) => this.beginDrag(e, item.id));

        return node;
    }

    private updateItemNode(node: HTMLDivElement, item: MergeItem) {
        node.dataset.chain = item.chainId;
        node.dataset.tier = String(item.tier);
        node.replaceChildren();

        const key = `${item.chainId}:${item.tier}`;
        const assetName = ITEM_ASSET_NAME[key];
        const emoji = ITEM_EMOJI[key] ?? '⬦';

        if (assetName) {
            const img = document.createElement('img');
            img.alt = assetName;
            // Prefer the alpha-cut sprite — rembg strips the white bg so the
            // item reads against the dark merge cell. Falls through to the
            // bg'd version via img.onerror below, which itself falls through
            // to the emoji fallback.
            img.src = itemUrl(assetName);
            // Fallback to emoji if img fails
            img.onerror = () => {
                img.remove();
                const fb = document.createElement('div');
                fb.className = 'emoji-fallback';
                fb.textContent = emoji;
                node.appendChild(fb);
            };
            node.appendChild(img);
        } else {
            const fb = document.createElement('div');
            fb.className = 'emoji-fallback';
            fb.textContent = emoji;
            node.appendChild(fb);
        }

        if (item.tier > 1) {
            const badge = document.createElement('div');
            badge.className = 'tier-badge';
            badge.textContent = `T${item.tier}`;
            node.appendChild(badge);
        }
    }

    // ── Drag & drop ─────────────────────────────────────────────────────

    private dragState: {
        itemId: string;
        sourceNode: HTMLDivElement;
        ghost: HTMLDivElement;
        pointerId: number;
        over: HTMLDivElement | null;
    } | null = null;

    private beginDrag(e: PointerEvent, itemId: string) {
        e.preventDefault();
        const items = this.store.getBoardItems();
        const source = items.find(i => i.id === itemId);
        if (!source) return;
        const sourceNode = this.itemNodes.get(itemId);
        if (!sourceNode) return;

        sourceNode.classList.add('is-dragging');

        const ghost = sourceNode.cloneNode(true) as HTMLDivElement;
        ghost.classList.remove('is-dragging');
        ghost.classList.add('merge-drag-ghost');
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY}px`;
        document.body.appendChild(ghost);

        this.dragState = { itemId, sourceNode, ghost, pointerId: e.pointerId, over: null };

        // Highlight valid targets
        this.highlightTargets(source);

        window.addEventListener('pointermove', this.onDragMove, { passive: false });
        window.addEventListener('pointerup', this.onDragEnd, { passive: true });
        window.addEventListener('pointercancel', this.onDragEnd, { passive: true });
    }

    private onDragMove = (e: PointerEvent) => {
        if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
        e.preventDefault();
        const { ghost } = this.dragState;
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY}px`;

        // Detect target cell under pointer
        ghost.style.visibility = 'hidden';
        const target = document.elementFromPoint(e.clientX, e.clientY);
        ghost.style.visibility = '';
        const cell = target?.closest('.merge-cell') as HTMLDivElement | null;
        if (cell !== this.dragState.over) {
            this.dragState.over?.classList.remove('is-target-hover');
            cell?.classList.add('is-target-hover');
            this.dragState.over = cell;
        }
    };

    private onDragEnd = (e: PointerEvent) => {
        if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
        const { itemId, sourceNode, ghost } = this.dragState;
        const targetCell = this.dragState.over;

        ghost.remove();
        sourceNode.classList.remove('is-dragging');
        targetCell?.classList.remove('is-target-hover');
        this.clearHighlights();
        this.dragState = null;

        window.removeEventListener('pointermove', this.onDragMove);
        window.removeEventListener('pointerup', this.onDragEnd);
        window.removeEventListener('pointercancel', this.onDragEnd);

        if (!targetCell) return;

        const tRow = Number(targetCell.dataset.row);
        const tCol = Number(targetCell.dataset.col);
        const items = this.store.getBoardItems();
        const source = items.find(i => i.id === itemId);
        if (!source) return;
        if (source.x === tCol && source.y === tRow) return;

        const targetItem = items.find(i => i.x === tCol && i.y === tRow);
        if (!targetItem) {
            this.store.moveItem(itemId, tCol, tRow);
            return;
        }
        // Same-chain merge OR cross-chain final combine both route through
        // store.mergeItems — it branches internally on canMerge vs
        // canFinalCombine. The BoardScene has to check both or Act 3's
        // motor + whirlwind_blade drop falls through to swapItems and the
        // player can never build the blender.
        const sameChainMerge = this.store.canMerge(source, targetItem);
        const crossChainFinal = this.store.canFinalCombine(source, targetItem);
        if (sameChainMerge || crossChainFinal) {
            // Capture the tier the resulting item will display BEFORE the
            // store mutates, for the VFX. Same-chain: +1. Cross-chain:
            // use the higher input tier (produces a GoalItem, not a
            // MergeItem, but we only use this for sparkle scaling).
            const resultTier = sameChainMerge
                ? Math.max(source.tier, targetItem.tier) + 1
                : Math.max(source.tier, targetItem.tier);

            this.store.mergeItems(source.id, targetItem.id);
            this.playMergeVfx(targetCell, resultTier);
            return;
        }
        // Neither mergeable nor combinable. If the player dropped two
        // max-tier items of the cross-chain pair onto each other (e.g.
        // whirlwind_blade onto whirlwind_blade), they're one step away
        // from the goal but don't realise it — surface a guidance hint
        // before the silent swap. Debounced so rapid drags don't spam.
        this.maybeShowCrossChainHint(source, targetItem);

        this.store.swapItems(source.id, targetItem.id);
    };

    /**
     * If both items are at chain-max and the chain participates in a
     * cross-chain final combine (Act 3 blade+power), tell the player
     * what they actually need — the partner item from the OTHER chain.
     * No-op for chains that don't participate in a cross combine.
     */
    private maybeShowCrossChainHint(a: MergeItem, b: MergeItem): void {
        if (a.chainId !== b.chainId) return;
        if (a.tier !== b.tier) return;
        if (a.tier < getMaxTier(a.chainId)) return;

        const combine = FINAL_COMBINE;
        const partnerChain = a.chainId === combine.inputA.chainId
            ? combine.inputB
            : a.chainId === combine.inputB.chainId
                ? combine.inputA
                : null;
        if (!partnerChain) return;

        const now = Date.now();
        if (now - this.lastHintAt < BoardScene.HINT_DEBOUNCE_MS) return;
        this.lastHintAt = now;

        const partnerLabel = partnerChain.chainId === 'blender_power'
            ? 'Rage Chest · motor'
            : 'Blade Chest · whirlwind blade';
        this.onHint(`Already at top tier — pair with ${partnerLabel} to finish!`);
    }

    private highlightTargets(source: MergeItem) {
        const items = this.store.getBoardItems();
        for (let r = 0; r < BOARD_ROWS; r++) {
            for (let c = 0; c < BOARD_COLS; c++) {
                const cell = this.cellEls[r][c];
                const occ = items.find(i => i.x === c && i.y === r);
                if (!occ) {
                    cell.classList.add('is-target-valid');
                    continue;
                }
                if (occ.id === source.id) continue;
                // Same-chain merge OR cross-chain final combine both show
                // the pink "mergeable" ring. Without the final-combine
                // branch here, motor + whirlwind_blade reads as
                // undroppable to the player even though the drop now
                // succeeds.
                if (
                    this.store.canMerge(source, occ)
                    || this.store.canFinalCombine(source, occ)
                ) {
                    cell.classList.add('is-target-merge');
                }
            }
        }
    }

    private clearHighlights() {
        for (let r = 0; r < BOARD_ROWS; r++) {
            for (let c = 0; c < BOARD_COLS; c++) {
                const cell = this.cellEls[r][c];
                cell.classList.remove('is-target-valid', 'is-target-merge', 'is-target-hover');
            }
        }
    }

    private playMergeVfx(cell: HTMLElement, tier: number) {
        const item = cell.querySelector('.merge-item') as HTMLElement | null;
        if (item) {
            item.classList.remove('is-popping');
            // force reflow to restart animation
            void item.offsetWidth;
            item.classList.add('is-popping');
            item.addEventListener('animationend', () => item.classList.remove('is-popping'), { once: true });
        }

        // Sparkles scale with tier — 6 base + 2 per tier. Tier 2 → 10,
        // tier 5 (hydraulic_shears) → 16. Cap at 24 to avoid runaway perf.
        const sparkleCount = Math.min(24, 6 + tier * 2);
        for (let i = 0; i < sparkleCount; i++) {
            const spark = document.createElement('div');
            spark.className = 'merge-sparkle';
            const angle = (i / sparkleCount) * Math.PI * 2;
            const dist = 28 + tier * 4 + Math.random() * 12;
            spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
            spark.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
            cell.appendChild(spark);
            setTimeout(() => spark.remove(), 520);
        }

        safePlay(() => sound.playMerge(tier));

        // Combo detection — two merges within COMBO_WINDOW_MS bumps the
        // counter. A combo of 2+ floats a "COMBO ×N!" tag from the cell.
        const now = performance.now();
        if (now - this.lastMergeAt < BoardScene.COMBO_WINDOW_MS) {
            this.comboCount += 1;
            if (this.comboCount >= 2) this.spawnComboFloat(cell, this.comboCount);
        } else {
            this.comboCount = 1;
        }
        this.lastMergeAt = now;
    }

    /** Float a "COMBO ×N!" text up from `cell`, fade + drift, ~700ms. */
    private spawnComboFloat(cell: HTMLElement, count: number): void {
        const float = document.createElement('div');
        float.className = 'combo-float';
        float.textContent = `COMBO ×${count}!`;
        cell.appendChild(float);
        const anim = float.animate(
            [
                { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 0 },
                { transform: 'translate(-50%, -120%) scale(1.2)', opacity: 1, offset: 0.4 },
                { transform: 'translate(-50%, -200%) scale(1)', opacity: 0 },
            ],
            { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        );
        anim.onfinish = () => float.remove();
    }

    destroy() {
        this.stopOrder();
        this.hud.unmount();
        this.ftue?.dismiss();
        this.ftue = null;
        this.el.remove();
    }
}
