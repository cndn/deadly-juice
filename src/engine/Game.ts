/**
 * Game — thin orchestration layer that owns all DOM scenes and mediates
 * screen transitions driven by main.ts.
 *
 * Scene instances are singletons: mounted once into the root element, and
 * shown/hidden via `.is-active`. This keeps DOM churn minimal and lets
 * mid-scene state (e.g., VideoScene <video>) survive across transitions.
 */

import { StoryScene } from './scenes/StoryScene';
import { BoardScene } from './scenes/BoardScene';
import { VideoScene } from './scenes/VideoScene';
import { ShotCardScene } from './scenes/ShotCardScene';
import { Toast } from './ui/Toast';
import { HUD } from './ui/HUD';

export type ScreenName = 'title' | 'story' | 'board' | 'video' | 'outro';

export interface GameDeps {
    /** Dependency injected by main.ts — must satisfy BoardStoreAdapter. */
    boardAdapter: import('./scenes/BoardScene').BoardStoreAdapter;
    /** Called when a board order is completed, forwarded from BoardScene. */
    onOrderComplete: (orderId: string) => void;
    /**
     * Transient toast shown by the scene when a drop gave the player
     * actionable guidance (e.g. two max-tier blades — "Pair with a
     * motor!"). main.ts wires this to `game.toast.show(msg, 'info')`.
     */
    onHint?: (msg: string) => void;
}

export class Game {
    root: HTMLElement;
    toast: Toast;

    /** Scenes — mounted once, shown/hidden via `.is-active` class. */
    story: StoryScene;
    board: BoardScene;
    video: VideoScene;
    shotCard: ShotCardScene;

    /** Arbitrary screens (title/outro) mounted directly by main.ts. */
    private rawScreens = new Map<ScreenName, HTMLElement>();

    /** Optional HUD instance — main.ts owns its lifecycle. */
    hud: HUD | null = null;

    private activeScreen: ScreenName | null = null;

    constructor(root: HTMLElement, deps: GameDeps) {
        this.root = root;

        this.story = new StoryScene();
        this.board = new BoardScene({
            store: deps.boardAdapter,
            onOrderComplete: deps.onOrderComplete,
            ...(deps.onHint ? { onHint: deps.onHint } : {}),
        });
        this.video = new VideoScene();
        this.shotCard = new ShotCardScene();
        this.toast = new Toast();

        this.story.mount(root);
        this.board.mount(root);
        this.video.mount(root);
        this.shotCard.mount(root);
        this.toast.mount(root);
    }

    /** Register a "raw" screen element — e.g., title screen, outro screen. */
    registerScreen(name: ScreenName, el: HTMLElement) {
        el.classList.add('screen');
        this.rawScreens.set(name, el);
        this.root.appendChild(el);
    }

    /** Switch which screen is visible. Does not unmount anything. */
    gotoScreen(name: ScreenName) {
        // Hide all
        this.story.hide();
        this.board.hide();
        this.video.hide();
        this.shotCard.hide();
        for (const [, el] of this.rawScreens) el.classList.remove('is-active');

        switch (name) {
            case 'story': this.story.show(); break;
            case 'board': this.board.show(); break;
            case 'video': this.video.show(); break;
            default: {
                const raw = this.rawScreens.get(name);
                raw?.classList.add('is-active');
                break;
            }
        }
        this.activeScreen = name;
    }

    getActiveScreen(): ScreenName | null { return this.activeScreen; }
}
