# Architecture

> **SURVIVAL NIGHTS** — the 2.5D isometric survival game — lives in `src/nights/` and has its own
> design + architecture document: **[NIGHTS.md](NIGHTS.md)**. It shares this Vite project (second page,
> `nights.html`) but no code with the room-defence match described below: its simulation is pure
> TypeScript (`src/nights/sim/`), its renderer is a single Phaser scene, and its UI is a separate DOM
> skin. The room-defence match documented here is unchanged and still green.

Survival Night is three layers stacked in one Vite app. Only the middle layer knows anything about
the game rules, so the rules are testable without a browser.

```
┌──────────────────────────────────────────────────────────────────────┐
│ DOM / CSS  (index.html, src/style.css, src/ui/*)                     │
│ lobby · HUD · build/upgrade/shop/settings panels · pause · results    │
└───────────────▲───────────────────────────────┬──────────────────────┘
                │ window.survivalNight.tick(dt) │ clicks, keys, sticks
┌───────────────┴───────────────────────────────▼──────────────────────┐
│ src/main.ts — the "shell"                                            │
│ fixed 20 Hz accumulator (SIM_STEP = 0.05, ≤10 steps/frame)           │
│ input → Match commands · HUD sync at 15 Hz · GameRuntime impl        │
└───────────────┬───────────────────────────────▲──────────────────────┘
                │ runtime (match, tick, …)      │ onTileClick / onTileHover
┌───────────────▼───────────────────────────────┴──────────────────────┐
│ src/phaser — BootScene, PlayScene, textures, sheets, anim-map        │
│ src/systems — Match systems: collision, bots, monster, combat, build │
│ baked textures · y-sorted sprites · camera follow · FX · selection   │
└───────────────┬──────────────────────────────────────────────────────┘
                │ read-only snapshots each rendered frame
┌───────────────▼──────────────────────────────────────────────────────┐
│ src/game + src/entities + src/systems — the simulation               │
│ pure TypeScript, zero DOM, zero Phaser, injectable RNG               │
└──────────────────────────────────────────────────────────────────────┘
```

`Match` is the single source of truth: `match.update(dt, input)` advances everything (economy,
buildings, turrets, hunter, bots, tutorial, effects, victory checks). Both the Phaser scene and the
DOM HUD read from it; neither writes to it except through `Match` command methods (`place`,
`upgradeDoor`, `repair`, `shield`, …) so validation, refunds and notifications always run.

## Boot sequence

1. `main.ts` builds the DOM shell and a `GameRuntime` object (`{ match, tick, isPaused,
   isLowQuality, onTileClick, onTileHover }`), then lazily imports `src/phaser/game.ts`.
2. `createGame(parent, runtime)` makes `new Phaser.Game({ type: Phaser.AUTO, width: 420,
   height: 760, scale: { mode: Scale.FIT, autoCenter: CENTER_BOTH }, fps: { target: 60 },
   disableContextMenu: true })` with `[BootScene, PlayScene]`.
3. `BootScene.create()` bakes every texture from Canvas2D painters and registers one animation per
   row of `animPlan()`, then `scene.start('PlayScene')`.
4. `PlayScene.create()` places the mansion image, door/bed/building sprites, the six survivors and
   the hunter, sets up camera follow on the human, and wires pointer → `runtime.onTileClick`.
5. `PlayScene.update(time, delta)` calls `runtime.tick(dt)` (the fixed-step simulation lives in
   `main.ts`, so pausing is one flag), then `sync()`s sprites from the match state.

The Phaser import is dynamic, so the ~1.5 MB engine is a separate lazy chunk and never blocks the
lobby. Under Vitest (`import.meta.env.MODE === 'test'`) the import is skipped entirely and tests
drive `window.survivalNight.tick()` directly.

## Textures and sheets

Nothing is loaded from disk or network. `src/phaser/textures.ts` bakes:

| Texture | Source | Notes |
| --- | --- | --- |
| `mansion` | `render/paint.ts` (`paintMansion`) | whole 45×32 map painted once into one canvas, then drawn under the sprites |
| `survivor-0…5` | `phaser/sheets.ts` `paintSurvivorSheet` | 8 columns × 16 rows, 48×56 cells, 111 frames |
| `hunter` | `phaser/sheets.ts` `paintHunterSheet` | 8 columns × 16 rows, 88×96 cells, 111 frames |
| `bed-1…6` | `render/paint.ts` `paintBedSprite` | one per bed tier |
| `door-{level}-{intact\|damaged\|broken}` | `paint.ts` door painter | 5 levels × 3 states |
| `building-{type}-{1..3}` | `paint.ts` building painters | animated turret/bow/radar/hammer parts |
| `torch` | `phaser/textures.ts` `bakeTorchTexture` | sconce flame, one per wall torch (18) |
| `pellet` | `phaser/textures.ts` `bakePelletTexture` | turret projectiles (pooled) |
| `glow` | radial gradient | shield aura, hunter level-up aura, impact puffs |

Sheets are added with `textures.addCanvas(key, canvas)` followed by one `texture.add(index, 0, col*w,
row*h, w, h)` per cell. That numbering is what makes `anims.generateFrameNumbers(sheetKey, {start,
end})` line up; adding a canvas as a "sprite sheet" directly letter-boxes the frames in this Phaser
version.

`render/paint.ts` is renderer-agnostic: the same functions feed Phaser textures, the headless
`SceneRenderer` used by `tests/render.test.ts`, and the PNG exporters (`npm run shots` / `npm run
sprites`). One art source, three outputs.

## Frame mapping

`src/phaser/anim-map.ts` is the contract between simulation states and sheet rows:

* `SURVIVOR_ROWS` (16) — idle, walk-×4, run-×4, attack, build, upgrade, repair, hurt, victory,
  eliminated.
* `HUNTER_ROWS` (16) — spawn, idle, walk-×4, run-×4, doorAttack, cast, hurt, levelUp, retreat, defeat.
* `rowForActorState(state)` / `rowForHunterState(state)` pick the row (`run` → `run-{facing}`);
  `parseRowName()` is the inverse and is what the painters use, so adding a row can never silently
  break state inference; `frameRange(rowIndex, row)` gives `{ start, end }` = `row*8 … row*8 + frames - 1`.
* `animKey(sheetKey, row)` = `"sheetKey:row"`, so the same lookup works for all six survivors.
* `animPlan()` returns every `{ sheetKey, row, frames, fps, loop }` that `BootScene` registers.

## Animation state machine

`src/phaser/anim-state.ts` is the only place that decides which clip plays. It has no Phaser import,
so it is unit-tested in Node (`tests/anim-state.test.ts`) without a renderer.

```
survivor: eliminated > victory > hurt > repair > upgrade > build > attack(cornered) > run/walk > idle
hunter:   defeat > levelUp > spawn > cast > hurt > retreat > doorAttack > run(chasing)/walk > idle
```

Inputs are plain facts from the simulation (`speed`, `moving`, `action`, `hp`, `cornered`,
`eliminated`, `victory`, `retreating`, `chasing`, …). Two consequences worth keeping:

* `PlayScene` calls `sprite.play(key, true)` **only** when the key string changes, so nothing
  restarts on a timer and nothing flickers. `isOneShot(state)` marks clips that must not be re-entered
  mid-play; they hold their last frame.
* `locomotionTimeScale(state, speed, reference)` = `clamp(speed / reference, 0.6, 1.8)` is applied to
  the animator for walk/run only, which keeps the stride locked to real movement instead of letting
  the feet slide.

Positions are delta-time driven: `main.ts` accumulates real elapsed time and steps the simulation at a
fixed 20 Hz, so gameplay is frame-rate independent. Because 20 Hz arrives in 3-frame jumps at 60 fps,
the renderer chases the simulated position with `smoothTo()` (`1 - e^(-rate·dt)`) and snaps when the
gap exceeds `SNAP_DISTANCE` (teleport/respawn). Sprite facing is taken from actual travel when the
actor is moving, so bots never strafe sideways.

Animation frame counts come from `src/render/anim.ts` (`ACTOR_ANIMS`, `MONSTER_ANIMS`), which is
unit-tested against the spec and reused by the sprite-sheet exporter, so the exported PNGs and the
runtime animations can never disagree.

## Collision

`src/systems/Collision.ts` is the single source of truth for "can a body be here".

* `canStandAt(ctx, x, y, r)` samples the tile grid through `World.circleHitsSolid`, treating void,
  masonry and **closed** doorways as solid and open (smashed) doorways as passable, plus
  `solidObjectAt()` for beds and every placed building.
* `tryMoveActor()` moves on one axis at a time so actors slide along geometry, clamps to the map and
  rolls back a clamp that would embed the body.
* `unstickActor()` and `keepSurvivorInside()` are the two safety passes `Match.update` runs each step:
  nobody stays inside furniture, nobody is sealed out of its own room.
* `World.findPath(from, to, passDoor, blocked)` takes the same door policy and object predicate, so
  pathfinding and walking can never disagree about what is solid.

`Match.tryMove` (human), `BotBrain.moveBot` (bots) and the hunter's `walk` all funnel through it.
Regression tests: `tests/collision.test.ts`.

## Bots

`src/systems/BotBrain.ts` runs a per-bot state machine (`game/botTypes.ts` holds the types, the state
list and the runtime record):

```
COLLECT_GOLD → UPGRADE_BED → UPGRADE_DOOR → BUILD_DEFENSE
             ↑                                        │
             └── REPAIR_DOOR · DEFEND_ROOM · ESCAPE_DANGER · RECOVER
```

* `moveBot()` runs every simulation step (A* route, `tryMoveActor`, facing, walk clock, stuck
  detector), `act()` runs the pending command on arrival, and `think()` re-decides on the
  difficulty's beat (`DIFFICULTIES[d].thinkInterval`).
* Monster detection is explicit: `hunterActive`, the room the hunter occupies, and whether it is
  currently targeting this bot decide between DEFEND_ROOM and ESCAPE_DANGER.
* A build site is only accepted if it keeps the bot's bed and doorway reachable, so a bot can never
  wall itself in.
* `botReport(ctx)` returns `{ index, state, goal, stuck }` for the HUD and the tests.

Regression tests: `tests/bots.test.ts` (state coverage, navigation, independence, recovery).

## Depth and sorting

`PlayScene` uses two depth bands: the mansion image at `DEPTH_GROUND = 0` and everything with height
at `DEPTH_OBJECT_BASE (100) + y * TILE`. Each frame the actors, doors, beds, buildings and the hunter
are re-sorted by `y`, so a survivor walking behind the bed is drawn behind it. Overlay text
(floating damage/gold, name labels) sits at `DEPTH_OVERLAY = 9000`.

## Testing strategy

* **Simulation** — plain Node + Vitest, no DOM. This is where balance, collisions, AI, victory and
  every resource rule are pinned (`match.test.ts`, `match-full.test.ts`).
* **Phaser wiring** — `phaser-runtime.test.ts` imports the real engine bundle under jsdom, stubs just
  enough of a 2D context for its feature detection, and constructs the real scenes, so a bad import
  shape or a broken `extends Phaser.Scene` fails the build instead of black-screening.
* **Art** — Canvas2D painters are recorded into SVG (`tools/canvas-svg.ts`) and asserted structurally;
  the same painters produce the committed preview images.
* **Shell** — `boot.test.ts` boots `src/main.ts` against the real `index.html` in jsdom and drives
  `window.survivalNight`, which is the same entry point the app exposes for debugging.

* **Renderer** — `tools/phaser-harness.ts` boots the real game in jsdom with a Skia-backed 2D canvas
  (`@napi-rs/canvas`): it fakes only what a browser would provide (canvas element contexts, decoded
  images, rAF via timers) and runs the real scenes, so `tests/phaser-render.test.ts` inspects a frame
  the engine actually drew. `npm run shot:phaser` uses the same harness to write
  `docs/phaser-preview.png`.

The harness stubs three browser behaviours, nothing else: `canvas.getContext('2d')` (Skia instead of
a real canvas), image decoding (the 1×1 placeholder textures Phaser waits on), and
`requestAnimationFrame` (timer based). Everything above that is the production code path.
