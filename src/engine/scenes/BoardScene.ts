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

// ── Chain metadata (zh-Hans labels + emoji fallbacks per CONTRACT.md) ────────

const CHAIN_LABEL: Record<ChainId, string> = {
    lens:           '杂物箱',
    tool:           '工具箱',
    blender_power:  '复仇怒火',
    blender_blade:  '厨房五金',
};

const CHAIN_EMOJI: Record<ChainId, string> = {
    lens:           '🔍',
    tool:           '🔧',
    blender_power:  '⚡',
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

    /** Subscribe to board changes. Returns unsubscribe. */
    onBoardChange(cb: () => void): () => void;

    /** Subscribe to order-complete signals. Returns unsubscribe. */
    onOrderComplete(cb: (orderId: string) => void): () => void;
}

export interface BoardSceneOptions {
    store: BoardStoreAdapter;
    /** Invoked when an order's target item is produced on this board. */
    onOrderComplete: (orderId: string) => void;
}

export class BoardScene {
    el: HTMLDivElement;
    private store: BoardStoreAdapter;
    private onOrderComplete: (orderId: string) => void;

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

    constructor(options: BoardSceneOptions) {
        this.store = options.store;
        this.onOrderComplete = options.onOrderComplete;

        this.el = document.createElement('div');
        this.el.className = 'screen board-screen';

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
    show() { this.el.classList.add('is-active'); }
    hide() { this.el.classList.remove('is-active'); }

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
            btn.addEventListener('click', () => {
                const ok = this.store.spawnTier1(chainId);
                if (!ok) this.flashFullBoard();
            });
            this.origins.appendChild(btn);
        }
    }

    private flashFullBoard() {
        this.grid.animate(
            [{ filter: 'brightness(1)' }, { filter: 'brightness(1.6) saturate(1.4)' }, { filter: 'brightness(1)' }],
            { duration: 280 },
        );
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
            img.src = `/assets/item-nobg/${assetName}.png`;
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
        if (this.store.canMerge(source, targetItem)) {
            this.store.mergeItems(source.id, targetItem.id);
            this.playMergeVfx(targetCell);
            return;
        }
        // Same chain but not mergeable, or different chain — fall back to swap
        this.store.swapItems(source.id, targetItem.id);
    };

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
                if (this.store.canMerge(source, occ)) {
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

    private playMergeVfx(cell: HTMLElement) {
        const item = cell.querySelector('.merge-item') as HTMLElement | null;
        if (item) {
            item.classList.remove('is-popping');
            // force reflow to restart animation
            void item.offsetWidth;
            item.classList.add('is-popping');
            item.addEventListener('animationend', () => item.classList.remove('is-popping'), { once: true });
        }
        for (let i = 0; i < 6; i++) {
            const spark = document.createElement('div');
            spark.className = 'merge-sparkle';
            const angle = (i / 6) * Math.PI * 2;
            const dist = 28 + Math.random() * 12;
            spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
            spark.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
            cell.appendChild(spark);
            setTimeout(() => spark.remove(), 520);
        }
    }

    destroy() {
        this.stopOrder();
        this.el.remove();
    }
}
