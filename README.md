# Survival Nights — playable games

Two complete games live in this repo.

## SURVIVAL NIGHTS — the 2.5D isometric survival game (`survival-night/`)

A full game with **three modes** — *Lone Survivor*, *Zombie Survival* and *Night Guard* — rendered in
2.5D isometric on Phaser 3, with animated survivors and zombies, a shop and upgrade tree, bosses,
day/night cycles, buildable defences, a HUD with minimap, procedural music/SFX and `localStorage`
progress. Every texture, animation frame and sound is generated in code: no asset files, no CDN, no
backend.

```bash
cd survival-night
npm install
npm run dev            # http://localhost:5175/nights.html
```

```bash
npm run build          # → dist/ (index.html = room defence, nights.html = SURVIVAL NIGHTS)
npm test               # 229 tests, including 79 for SURVIVAL NIGHTS
npm run shot:nights    # re-render docs/nights-preview.png from the real scene
```

![SURVIVAL NIGHTS](survival-night/docs/nights-preview.png)

Controls: `WASD`/arrows to move, mouse to aim, click or `Space` to fire, `Shift` sprint, `R` reload,
`Q`/`1`–`5` swap weapon, `E` loot, `B` shop, `Esc` pause. On touch, drag the left half of the screen to
walk and use the on-screen FIRE / RUN / RELOAD / GRAB / SWAP buttons.

Read the full design, balance tables, architecture and test map in
[`survival-night/docs/NIGHTS.md`](survival-night/docs/NIGHTS.md).

## Survival Night — the room-defence prototype

A browser-playable prototype of the **room-based survival tower-defense** loop from the
*Survival Night: Room Escape* design blueprint in this repo (see
[`docs/DESIGN.md`](docs/DESIGN.md)): claim a room, **sleep for gold**, turn that gold into
turrets, traps and a stronger door, then outlast the night.

Everything renders from code — no sprites, fonts or audio assets are shipped — so the whole
game is ~75 kB of JavaScript and runs offline once built.

![Build phase](docs/preview-build.png)
![Wave phase](docs/preview-wave.png)

## Survival Night — the full match (`survival-night/`)

The current, most complete build lives in [`survival-night/`](survival-night/README.md): claim one
of six rooms in a haunted mansion, grow gold with your beds, upgrade the door and install
**automatic weapon stations**, and hold out against a **15-night horde** with bosses on nights
5 / 10 / 15 — with five bots playing by the same rules at Easy / Medium / Hard / Expert difficulty.
The human **sleeps unless walking**; clicking a tile walks there, right-clicking your own floor opens
the build menu. Rendered with **Phaser 3** (TypeScript + Vite) over a DOM HUD, fully offline: every
texture is baked from code at startup.

* Design + verification log: [`survival-night/docs/HYBRID.md`](survival-night/docs/HYBRID.md)
* Status checklist: [`survival-night/docs/HYBRID_TODO.md`](survival-night/docs/HYBRID_TODO.md)
* Layer map: [`survival-night/docs/ARCHITECTURE.md`](survival-night/docs/ARCHITECTURE.md)

```bash
npm run setup:full   # installs root + survival-night + night-fortress
npm run dev          # http://localhost:5175 (index.html = hybrid campaign, nights.html = SURVIVAL NIGHTS)
npm test             # 264 tests  (185 hybrid campaign + 79 SURVIVAL NIGHTS)
```

Root scripts route `dev` / `build` / `test` / `preview` to `survival-night/`; the old 2D canvas
prototype and the 3D build keep their own commands (`dev:prototype`, `dev:3d`).

## First run (fresh clone, Codespaces, CI)

```bash
npm install          # root tooling (vite, vitest, jsdom, resvg…)
npm run dev          # installs the app's own deps if missing, then starts :5175
```

Each app has its own `package.json`; the game's dependencies (Phaser) live in
`survival-night/node_modules`, **not** in the root one. `npm run dev`, `npm run build` and `npm test`
run `tools/ensure-deps.mjs` first, which installs `survival-night` dependencies when they are missing.
`npm run setup:full` installs everything up front (root + survival-night + night-fortress), and
`npm run check:deps` only reports.

**If you see**

```
[plugin:vite:import-analysis] Failed to resolve import "phaser" from "survival-night/src/phaser/game.ts"
```

you started a server without the app's dependencies. Two ways to fix it:

```bash
npm --prefix survival-night install   # or: npm run setup:full
npm run dev                           # → http://localhost:5175/
```

Running `vite` directly at the repository root serves the **old 2D prototype** on :5173; its
`/survival-night/` path now answers with a pointer to the right command instead of a broken import.

![Horde campaign](survival-night/docs/horde-preview.png)
![Room defence](survival-night/docs/preview-02-defence.png)
![Survivor walk cycle](survival-night/docs/sprites/survivor-you.png)
![Dream Hunter animations](survival-night/docs/sprites/hunter.png)

## Night Fortress — the 3D game

The 3D follow-up lives in [`night-fortress/`](night-fortress/README.md): a
third-person Three.js + Rapier build with a haunted four-room house, a proper
character controller and a collision-aware camera. It is developed in phases and
currently covers **Phase 1** (world, movement, camera, physics, room claiming).

```bash
cd night-fortress
npm install
npm run dev          # http://localhost:5174 (the 2D prototype stays on 5173)
```

## Play

```bash
npm install
npm run dev          # http://localhost:5173
```

Production build / preview:

```bash
npm run build        # type-check + bundle into dist/
npm run preview      # serves dist/ on :4173
```

Tests and the art preview generator:

```bash
npm test             # 150 tests: map, pathfinding, economy, animation, renderer, UI, headless match
npm run art          # re-renders docs/preview-*.png from the real renderer
```

## Controls

| Action | Input |
| --- | --- |
| Build / inspect | Tap a glowing slot in your room, or a dashed plate in the corridor |
| Sleep / wake | `SLEEP` in the dock, or tap the bed |
| Upgrade bed / door | Dock buttons, or tap the furniture itself |
| Start the wave early | `START` in the dock (Space / Enter) |
| Pause | `⏸` in the header, or Escape |
| Keyboard shortcuts | `S` sleep, `B` bed, `D` door, `Space` start wave |

## The loop, in numbers

| Thing | Behaviour |
| --- | --- |
| Gold | Bed makes 3.4 g/s awake (18 % trickle), **2.6× while asleep**; kills and wave clears pay too |
| Build phase | 30 s at wave 1, −0.9 s per wave, floor of 18 s; starting a wave early pays a bonus |
| Doors | Two doors share one integrity pool (280 HP at level 1, +190/+55 quadratic curve) |
| Turrets | Nailgun → Cannon (wave 2) → Cryo (wave 3) → Tesla Coil (wave 5), 10 levels each |
| Traps | Spike plate → Shock floor (wave 3), placed in the corridors outside each door |
| Monsters | Shambler / Stalker / Brute (w3) / Wraith (w4, flies over traps) / Devourer boss (every 5th) |
| Scaling | Enemy HP ×1.16–1.22 per wave; damage and speed ramp more gently |
| Teammates | Four allies in other rooms lose HP each wave; every fallen room buffs monsters +12 % |

A headless bot that sleeps for gold, spreads turrets across both fronts and upgrades the
door reaches **wave ~11** (`npm test` prints its run log). A player who only sleeps dies in
the first few waves — the build/sleep trade-off is the whole game.

## What is implemented

- **Core loop** — room claim → sleep income → build/upgrade → wave → wave clear → repeat.
- **Two-door room layout** — monsters path to the nearest door from four vents, so both
  fronts need attention; the room's slots sit around the walls, traps cover the approaches.
- **Economy** — exponential soft-currency sinks, level curves, repair cost, sell value,
  early-start bonus, persistent best-wave record in `localStorage`.
- **Combat** — five monster archetypes, boss waves, targeting that prioritises monsters
  closest to the door, splash / slow / chain-lightning effects, damage numbers, hit flashes,
  screen shake and a red damage vignette.
- **Enemy AI** — one baked BFS flow field to both doors (O(1) per monster per frame), lane
  offsets so hordes don't stack, attack parking around the door.
- **Team meta** — four survivor cards with HP, reinforce/revive costs, and a difficulty buff
  when their rooms fall.
- **Second wind** — one free revival per run (40 % door HP, shorter build phase), wired as the
  future rewarded-ad placement.
- **Presentation** — procedural cartoon art, brick/tile floor bake, sconces, blood stains,
  crates, cobwebs, floating gold and "Level Up" text, WebAudio synth SFX, mobile-first HUD.
- **Testability** — pure economy/map modules under unit test, a balance simulation, and a
  jsdom boot test that drives the real HUD and renderer.

## What is deliberately out of scope

The blueprint targets a Unity mobile release with ads, IAP, analytics and optional co-op.
This repo is the **playable vertical slice** of that plan:

- Real-time co-op / async house state — not implemented (design sketch in `docs/DESIGN.md`).
- Ads, IAP, remote config, analytics SDK — not implemented; the event taxonomy that would
  be instrumented is documented instead.
- Unity-specific systems (NavMesh, Animator, ScriptableObjects) are mapped 1:1 to their
  equivalents here in `docs/DESIGN.md`, so the prototype can be ported.

## Code map

```
src/
  main.ts             boot, input, frame loop, save bookkeeping
  style.css           mobile-first HUD styling
  save.ts             localStorage profile (best wave, kills, sound)
  game/
    types.ts          shared data shapes
    map.ts            ASCII floor plan, tile helpers, BFS flow field
    economy.ts        every balance number + curve in one testable module
    game.ts           simulation: phases, economy actions, waves, combat, allies, events
    *.test.ts         map/economy/balance tests
  render/
    art.ts            procedural monsters, turrets, traps, survivor
    renderer.ts       static floor bake + per-frame dynamic layer, hit-testing
  ui/
    hud.ts            dock, panels, banners, toasts, overlays
  audio/
    sfx.ts            WebAudio synth (no audio files)
tools/
  canvas-svg.ts       Canvas2D → SVG recorder
  preview.ts          renders real frames to docs/preview-*.png
```

The simulation never touches the DOM: `Game` emits typed events (`banner`, `toast`, `sfx`,
`gameover`, …) which `main.ts` routes to the HUD and the audio engine. That split is what
makes the headless balance bot and the jsdom boot test possible.

## Next steps

1. Meta-progression between runs (survivor ranks, turret unlocks, permanent buffs).
2. Per-door damage split and door-specific upgrades (currently one integrity pool).
3. Rewarded-ad style "second wind" and a daily challenge board.
4. Analytics instrumentation + funnel dashboard before any soft launch.
5. Port to Unity with the mapping documented in `docs/DESIGN.md`.
