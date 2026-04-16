# 致命果汁 · Deadly Juice

A TikTok-style vertical-scroll mini-drama + merge-2 puzzle game built on PixiJS / Vite / TS.

Narrative is delivered through **Sora 2 generated videos** between acts; sprites/assets are generated via **Nano Banana 2** (Google Gemini 2.5 Flash Image via FAL).

## Cast

| Role | Character | Vibe |
|---|---|---|
| Protagonist | 🍎 Apple (妻子) | Once-glossy red apple, dulled by a loveless marriage |
| Antagonist | 🍌 Banana (出轨丈夫) | Slick peel, "working late" but half-peeled already |
| Homewrecker | 🍒 Cherry (小三) | Twin cherries, juicy, dripping tea |
| Detective friend | 🍋 Lemon (闺蜜) | Bitter tongue, sees through every lie |

## Four-act structure

1. **领口的可疑红印** — Apple spots red stain on Banana's collar → merge to build `Microscope` → reveals cherry pulp
2. **垃圾桶里的秘密** — Locked trash hides a receipt → merge to build `Hydraulic Shears` → cuts the lock
3. **捉奸在"盘"** — VIP 酸奶浴果盘 confrontation → merge to build `Electric Blender` → ultimate weapon
4. **女王的诞生** — Apple juices the cheaters, fades to black with "未完待续"

## Architecture

```
src/
├── main.ts                  # DOM shell, scene router, video controller
├── style.css
├── assets/
│   └── manifest.plan.ts     # All sprite prompts for Nano Banana 2
├── data/
│   ├── videos.ts            # Sora 2 prompt manifest
│   ├── story.ts             # Act/scene structure with Chinese dialog
│   ├── mergeChains.ts       # 3 chains: lens / tool / blender
│   ├── mergeLogic.ts        # Merge-2 rules
│   └── orders.ts            # Task/quest definitions (per act)
├── engine/
│   ├── Game.ts
│   └── scenes/
│       ├── StoryScene.ts    # Plays Sora 2 video, then advances to next board
│       ├── BoardScene.ts    # Merge board
│       └── HubScene.ts
└── state/
    ├── store.ts
    └── types.ts

public/
├── assets/{character,item,background,ui,cover}/  # Nano Banana 2 output
└── videos/                                        # Sora 2 output

generate-assets.mjs         # Nano Banana 2 batch generator (FAL)
generate-videos.mjs         # Sora 2 batch generator
```

## Env (`.env`)

```
FAL_KEY=...                 # Nano Banana 2 (sprites)
OPENAI_API_KEY=...          # Sora 2 (videos) — preferred
OPENAI_HK_API_KEY=...       # Fallback proxy for video models
```

## Scripts

```
bun run dev                 # Vite dev server
bun run build               # Production build
node generate-assets.mjs    # Generate/refresh sprites via Nano Banana 2
node generate-videos.mjs    # Generate/refresh Sora 2 videos
```
