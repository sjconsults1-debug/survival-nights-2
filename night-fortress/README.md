# Night Fortress — Phase 1

A third-person 3D survival / base-building / tower-defence game for the browser.
This repository folder is the 3D game; the parent folder holds the earlier 2D
prototype.

**Phase 1 scope (this milestone):** a haunted four-room house, a third-person
character controller on a fixed-timestep Rapier physics world, a collision-aware
camera, procedural art and audio, and room claiming — the foundation the monster,
economy, building and wave systems plug into next.

Everything is procedural and offline: no downloaded models, textures, fonts,
audio files or services. The only runtime dependencies are Three.js and Rapier.

---

## Run it

```bash
cd night-fortress
npm install
npm run dev        # http://localhost:5174  (the 2D prototype stays on 5173)
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on port **5174**, bound to `0.0.0.0` |
| `npm run build` | `tsc --noEmit` type-check, then a production build into `dist/` |
| `npm test` | Vitest: 104 tests (physics, camera, level, rooms, HUD, input, loop, page) |
| `npm run scene` | Headless scene preview → `docs/preview-*.png` |
| `npm run preview` | Serve the production build on port 4174 |

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` / arrows | Move (camera-relative) |
| Mouse (click to lock, or drag) | Look |
| `Shift` | Run |
| `Space` | Jump |
| `E` | Claim the room you are standing in (from its bed) |
| Mouse wheel | Zoom the camera |
| `Esc` | Pause / resume |
| `M` | Mute |

On touch devices an on-screen stick appears bottom-left with `JUMP` / `USE`
buttons; dragging anywhere on the canvas looks around, so it plays without a
keyboard. Resizing, tab-switching (auto-pause) and the WebGL context being lost
are handled.

## What is actually implemented and tested

**World** (`src/world/`)
- 23 × 17 cell floor plan (46 m × 34 m) parsed from ASCII: four 16 × 10 m rooms,
  each with exactly one 2 m doorway onto a cross-shaped corridor.
- Walls, floors, wallpaper liners, skirting, beds, wardrobes, nightstands,
  candles, floor lamps, crates, barrels, sconces, boarded windows, rugs,
  cobwebs, blood decals, floating dust — all generated at runtime.
- Every wall cell and prop gets a static Rapier collider; the map is fully
  connected (verified by breadth-first search in `tests/level.test.ts`).

**Timing** (`src/engine/GameLoop.ts`)
- Fixed 1/60 s physics steps with an interpolation factor for rendering, capped
  catch-up (max 5 steps) and a clamped frame delta, so a tab switch cannot
  teleport the player. Pure functions, unit-tested.

**Physics** (`src/engine/Physics.ts`)
- Rapier 3D, fixed 1/60 s timestep, kinematic character controller with autostep,
  ground snapping and slope limits.
- Ray queries for the camera boom (the query pipeline is primed after the world
  is built, otherwise fresh colliders are invisible to rays).

**Player** (`src/entities/Player.ts`)
- Camera-relative acceleration, walk 4.2 m/s / run 7.2 m/s, gravity −20 m/s²,
  jump ≈ 1 m, ground and head-bump detection, smooth facing, walk cycle,
  lantern light, interpolated rendering between fixed steps.

**Camera** (`src/engine/ThirdPersonCamera.ts`)
- Orbiting boom with mouse/touch look, zoom, pitch clamps, and a ray-cast pull-in
  that ignores the player's own capsule — the camera never enters a wall.

**Rooms** (`src/systems/RoomSystem.ts`)
- Claiming is only possible from inside the room, within reach of its bed, and
  never twice: every path returns a reason instead of throwing.
- Claiming relabels the doorway sign, brightens the room lamp and updates the HUD.

**UX** (`src/ui/Hud.ts`, `src/main.ts`)
- Loading, title, pause and HUD screens; health, room counter, FPS, context
  prompt, toasts; fatal errors are shown instead of a black screen.
- Every button is wired to real behaviour; `tests/page.test.ts` fails if the HTML
  and the code drift apart or if the page references a remote asset.

**Audio** (`src/audio/AudioManager.ts`)
- Web Audio only: filtered drone, wind hiss, random creaks, footsteps and UI
  chimes, started on the first user gesture, mutable with `M`.

## Verified how

No browser is available in this environment, so verification is layered and
honest about what it can prove:

1. `npx tsc --noEmit` — strict TypeScript, zero errors.
2. `npm test` — 104 tests, including the real Rapier world: walls block the
   player, doorways pass, gravity lands, jumps arc, walls are not tunnelled at
   20 FPS, the camera pulls in, rooms cannot be double-claimed.
3. `npm run build` — production bundle builds.
4. `npm run dev` — the served page, entry module, CSS and the Rapier chunk all
   return HTTP 200.
5. `npm run scene` — projects the **real** scene graph with a small software
   rasteriser and writes `docs/preview-corridor.png` / `docs/preview-room.png`.
   These are geometry/framing checks, not browser screenshots: textures,
   lighting, fog and shadows are only approximated there.

## Known limitations (Phase 1)

- Monsters, towers, waves, economy and beds-as-income are **not** in yet — they
  are Phase 2+. The only gameplay verb today is moving, jumping and claiming.
- Doors are visual only (open leaf, no HP) until the door system lands.
- The bundle is ~900 kB gzipped (Three.js + Rapier wasm). Code-splitting is on
  the list before adding more content.
- The camera can see over walls at the default pitch; that is intentional (rooms
  have no ceiling) but will be revisited once monsters need to be hidden.
- Audio is synthesised and sparse; music and mix polish come later.

## Layout

```
night-fortress/
├── index.html               # canvas + all UI screens (no remote assets)
├── src/
│   ├── main.ts              # boot, menus, error surface
│   ├── Game.ts              # loop, fixed-step accumulator, interactions
│   ├── config/gameConfig.ts # every tunable number in one place
│   ├── engine/              # Physics (Rapier), GameLoop scheduling, InputManager,
│   │                        # ThirdPersonCamera
│   ├── entities/Player.ts   # character controller + model + animation
│   ├── systems/RoomSystem.ts# claiming rules and room state
│   ├── world/               # level grid, procedural textures, world builder
│   ├── ui/Hud.ts            # DOM UI, no game logic
│   ├── audio/AudioManager.ts
│   └── style.css
├── tests/                   # 104 Vitest tests across 10 files
├── tools/                   # software renderer + headless scene preview
└── docs/                    # generated preview images
```

## Next phases

1. ✅ Phase 1 — world, player, camera, physics, room claiming.
2. Rooms deep-dive: bed income, door HP, upgrade terminals, room states.
3. Monster base + one monster type with the full state machine.
4. Wave manager, spawn points, scaling, boss.
5. Towers and placement validation, combat, projectiles.
6. Economy, HUD expansion, win/lose, save/load, touch polish, balance pass.
