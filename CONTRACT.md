# Shared Contract — Deadly Juice

All agents writing code/data MUST conform to these IDs, paths, and types.
Nothing else crosses boundaries.

## Characters (IDs)

| id       | 名字   | role                | emoji |
|----------|--------|---------------------|-------|
| `apple`  | 苹果   | protagonist / wife  | 🍎    |
| `banana` | 香蕉   | cheating husband    | 🍌    |
| `cherry` | 樱桃   | mistress (pair)     | 🍒    |
| `lemon`  | 柠檬   | detective friend    | 🍋    |

### Character moods (for sprite variations)
- `apple`: `dull` (start), `worried`, `awakened` (glowing red, post-reveal), `queen` (final)
- `banana`: `smug`, `guilty`, `angry`, `humiliated`
- `cherry`: `flirty`, `scared`
- `lemon`: `sassy`, `smirk`

## Acts (IDs)

| id         | 标题                 | video            | merge chain | goal item            |
|------------|----------------------|------------------|-------------|----------------------|
| `act1`     | 领口的可疑红印       | `act1.mp4`       | `lens`      | `microscope`         |
| `act2`     | 垃圾桶里的秘密       | `act2.mp4`       | `tool`      | `hydraulic_shears`   |
| `act3`     | 捉奸在"盘"           | `act3.mp4`       | `blender`   | `electric_blender`   |
| `act4`     | 女王的诞生 (outro)   | `act4.mp4`       | —           | —                    |

## Merge chains

### Chain `lens` (Act 1 — microscope)
- tier 1: `glass_shard` (click origin: 杂物箱 / junk box)
- tier 2: `convex_lens`
- tier 3: `reading_glasses`
- tier 4: `microscope` ← goal

### Chain `tool` (Act 2 — hydraulic shears)
- tier 1: `rusty_nail` (click origin: 工具箱)
- tier 2: `wire`
- tier 3: `screwdriver`
- tier 4: `wrench`
- tier 5: `hydraulic_shears` ← goal

### Chain `blender` (Act 3 — electric blender, 2 sub-chains that combine)
- Sub-chain A "power" (origin: 复仇怒火 / rage)
  - `spark` → `battery` → `generator` → `motor`
- Sub-chain B "blade" (origin: 厨房五金 / kitchen hardware)
  - `dull_blade` → `sharp_blade` → `whirlwind_blade`
- Final combine: `motor` + `whirlwind_blade` → `electric_blender` ← goal

## Asset paths

```
/assets/character/{id}-{mood}.png      e.g. apple-dull.png, banana-smug.png
/assets/item/{chainId}-{itemId}.png    e.g. lens-glass_shard.png
/assets/background/{sceneId}.png       e.g. bg-kitchen.png, bg-vip.png
/assets/ui/{name}.png                  e.g. ui-order-card.png
/videos/{actId}.mp4                    e.g. videos/act1.mp4
```

## Scenes (backgrounds)

- `bg-kitchen` (昏暗的厨房保鲜盒) — Act 1
- `bg-living-room` (客厅) — Act 1 microscopy reveal
- `bg-trash` (垃圾桶特写) — Act 2
- `bg-vip` (高级果盘 VIP 包厢 — 酸奶浴) — Act 3
- `bg-blender` (轰鸣的榨汁机 close-up) — Act 4
- `bg-juice-bar` (果酒酒会 epilogue) — Act 4

## Video file contract (Sora 2 output)

- Vertical 1080×1920, 9:16
- 6–10 s per act
- No burned-in subtitles (in-app text overlay handles captions)
- Named `act1.mp4`, `act2.mp4`, `act3.mp4`, `act4.mp4`
- Path: `/public/videos/{file}`

## TypeScript types (single source of truth)

```ts
// src/state/types.ts must export:

export type CharacterId = 'apple' | 'banana' | 'cherry' | 'lemon';
export type ActId = 'act1' | 'act2' | 'act3' | 'act4';
export type ChainId = 'lens' | 'tool' | 'blender_power' | 'blender_blade';

export interface MergeItem {
  id: string;                // unique instance id
  chainId: ChainId;
  tier: number;
  x: number;                 // grid col
  y: number;                 // grid row
}

export interface Order {
  id: string;
  actId: ActId;
  label: string;             // zh-Hans
  targetChainId: ChainId;
  targetTier: number;
  description: string;       // zh-Hans
}

export interface StoryBeat {
  kind: 'video' | 'dialog' | 'board';
  actId: ActId;
  videoFile?: string;        // act1.mp4 etc.
  speakerId?: CharacterId;
  mood?: string;
  text?: string;             // zh-Hans
  background?: string;
}
```

## Runtime flow

```
Title → act1 video → act1 dialog → act1 board (merge → microscope)
      → act2 video → act2 dialog → act2 board (merge → hydraulic shears)
      → act3 video → act3 dialog → act3 board (merge → electric blender)
      → act4 video → "未完待续" screen → teaser for "苹果酒庄" sequel map
```

## File ownership (for parallel work)

- **Agent A (sprites):** `src/assets/manifest.plan.ts`, `generate-assets.mjs`
- **Agent B (videos):** `src/data/videos.ts`, `generate-videos.mjs`, `public/videos/.keep`
- **Agent C (game data):** `src/data/mergeChains.ts`, `src/data/mergeLogic.ts`, `src/data/orders.ts`, `src/data/story.ts`, `src/state/types.ts`, `src/state/store.ts`
- **Agent D (UI/shell):** `src/main.ts`, `src/style.css`, `src/engine/scenes/*.ts`, `src/engine/Game.ts`, `index.html`

No agent may write outside its owned files.

## Shot manifest

After the viral short-drama rewrite the four long per-act videos
(`act1.mp4`…`act4.mp4`) have been retired. The narrative is now delivered
as ~20 single-verb Seedance 2.0 shots (3–6 s each), with zh-Hans
subtitles overlaid by the player (never burned into the render).

Source of truth: `src/data/videos.ts §SHOTS`. Files land at
`/public/videos/{shotId}.mp4`.

| shotId                        | actId | file                           | dur | subtitle |
|-------------------------------|-------|--------------------------------|-----|----------|
| `s1_arrival`                  | act1  | `s1_arrival.mp4`               | 4 s | — |
| `s2_apple_confronts`          | act1  | `s2_apple_confronts.mp4`       | 4 s | 老公，你身上怎么有红色的果汁？ |
| `s3_banana_lie`               | act1  | `s3_banana_lie.mp4`            | 5 s | 哦……那个啊，西红柿老哥摔了一跤…… |
| `s4_banana_flee`              | act1  | `s4_banana_flee.mp4`           | 3 s | — |
| `s5_lemon_verdict`            | act1  | `s5_lemon_verdict.mp4`         | 5 s | 这印记这么丝滑，分明是高级唇釉！ |
| `s6_microscope_reveal`        | act2  | `s6_microscope_reveal.mp4`     | 4 s | — |
| `s7_apple_tears`              | act2  | `s7_apple_tears.mp4`           | 5 s | 是他新招的那个实习生…… |
| `s8_lemon_plan`               | act2  | `s8_lemon_plan.mp4`            | 5 s | 拿住把柄才能让他净身出户。 |
| `s9_apple_sprint`             | act2  | `s9_apple_sprint.mp4`          | 4 s | — |
| `s10_lock_cut`                | act3  | `s10_lock_cut.mp4`             | 3 s | — |
| `s11_receipt`                 | act3  | `s11_receipt.mp4`              | 4 s | — |
| `s12_transformation`          | act3  | `s12_transformation.mp4`       | 5 s | — |
| `s13_door_kick`               | act3  | `s13_door_kick.mp4`            | 4 s | — |
| `s14_cherry_taunt`            | act3  | `s14_cherry_taunt.mp4`         | 5 s | 哎呀！蕉哥，这就是你那个皮都皱了的黄脸婆吗？ |
| `s15_banana_snap`             | act3  | `s15_banana_snap.mp4`          | 5 s | 我们离婚吧！ |
| `s16_apple_vow`               | act3  | `s16_apple_vow.mp4`            | 5 s | 离婚可以，但是我把你榨成渣。 |
| `s17_blender_roar`            | act4  | `s17_blender_roar.mp4`         | 4 s | — |
| `s18_lemon_hands_sunglasses`  | act4  | `s18_lemon_hands_sunglasses.mp4` | 4 s | 干得漂亮，亲爱的。 |
| `s19_queen_walk`              | act4  | `s19_queen_walk.mp4`           | 6 s | 烂掉的水果就该待在垃圾桶里。而我，要去发酵成最顶级的苹果酒。 |
| `s20_teaser`                  | act4  | `s20_teaser.mp4`               | 3 s | 未完待续 · 下一章：苹果酒庄 |

Total: 20 shots · 87 s runtime. Aggressive camera move used exactly once
(`s12_transformation` / `WHIP_PAN`) — the awakening beat.
