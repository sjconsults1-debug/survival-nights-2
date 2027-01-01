# Survival Night — playable room-defence match

The full **Survival Night** match from the spec: you and five AI survivors each claim a room
in a haunted mansion, sleep for gold, upgrade beds and doors, build turrets and workshops,
and try to outlast the **Dream Hunter** that stalks the corridors.

Everything is drawn from code — no sprite sheets, no fonts, no audio files — and the whole
build is **~84 kB of JavaScript (26 kB gzipped)**.

```
survival-night/
├─ index.html            stage, HUD, panels, lobby, result screens
├─ src/
│  ├─ main.ts            fixed-step loop, input, camera, wiring
│  ├─ game/              GameConfig · World · Match · types   (pure logic, no DOM)
│  ├─ entities/          Bed · Door · Building · Player · DreamHunter
│  ├─ systems/           EconomySystem · BuildingSystem · CombatSystem · MonsterAI
│  │                     BotBrain · TutorialSystem · SaveSystem · Effects
│  ├─ render/            Camera · draw helpers · SceneRenderer   (Canvas 2D)
│  ├─ ui/                Hud · Panels · Screens
│  └─ audio/Sfx.ts       synthesised blips + ambient drone (Web Audio)
├─ tests/                61 tests (logic, renderer, UI, boot)
├─ tools/                canvas-svg.ts (Canvas2D→SVG recorder) · preview.ts (PNG shots)
└─ docs/preview-*.png    headless snapshots of the real renderer
```

## Run it

```bash
cd survival-night
npm install
npm run dev          # http://localhost:5175
```

```bash
npm run build        # tsc --noEmit && vite build  → dist/
npm run preview      # serves dist/ on :4175
npm test             # 61 tests
npm run shots        # re-render docs/preview-*.png from the real renderer
```

The other two projects in this repo stay on their own ports: 2D canvas prototype **5173**,
3D Night Fortress **5174**.

## Controls

| Action | Input |
| --- | --- |
| Move | `WASD` / arrow keys (smooth acceleration, wall + building collisions) |
| Walk to a spot | click/tap a floor tile in the hall or corridor |
| Build | click a green `+` tile in your room → choose a building |
| Inspect / upgrade | click your bed, your door, or any building you own |
| Shield | `Space` or the blue **Shield** button (6 s, 40 s cooldown) |
| Fix the door | `F` or the green **Fix** button (420 HP over 4 s, 18 s cooldown) |
| Shop / Settings | top-bar **Shop** / **Menu** buttons |
| Close a panel | `Esc`, or the red ✕ on the panel |

## The match

1. **Lobby** — Dream Hunter portrait, VS, six survivor slots, `Ready` (3-2-1 countdown).
2. **Build phase** — a 21-second countdown, then *"The Dream Hunter has entered the mansion"*.
   Your bed prints gold (`Damp Cot` 2/s → `Royal Dream Bed` 64/s), but every bed above the
   Rusty Cot is gated behind a door level, so economy and defence compete for the same gold.
3. **Night** — the hunter picks a survivor at random, A*-paths to their door, batters it
   (door HP 500 → 10 000 across five levels), breaks in and hunts them. Turrets shoot it,
   survivors shield and repair; when it drops below 22 % HP it escapes, levels up and returns
   stronger. Kill it and it comes back one level higher after 6 s.
4. **End** — last survivor standing wins. Victory screen shows survival time, gold earned and
   buildings built; defeat shows the cause. Both offer replay → full state reset.

Five bots play by the same rules through the same validated commands: they upgrade doors and
beds, build turrets, Moon Energy and workshops, repair under attack, and buy dream-shop items.
They can and do get eliminated.

## What is implemented, and where

| Spec area | Implementation |
| --- | --- |
| Map, mansion, thick walls, one door per room | `game/World.ts` (53×46 tiles, hall + six rooms) |
| Buildable tiles, plus signs, green selection | `render/SceneRenderer.ts` (`drawBuildHints`), `ui/Panels.ts` |
| Five build tabs, real costs, disabled/locked states | `game/GameConfig.ts` `TOWERS`, `systems/BuildingSystem.ts` |
| Placement validation (walls, other rooms, bed, occupied, funds, tech, limits) | `systems/BuildingSystem.ts` `validatePlacement` |
| Beds, income, floating `+N` indicators, upgrade panel | `entities/Bed.ts`, `systems/EconomySystem.ts`, `ui/Panels.ts` |
| Doors: 5 levels, damage states, Fix channel + cooldown | `entities/Door.ts`, `systems/CombatSystem.ts` |
| Turrets: targeting, range, projectiles, cooldowns, no firing through walls | `systems/CombatSystem.ts` `tickTurrets` + `lineOfFire` |
| Moon Energy, stored separately from gold | `entities/Player.ts`, `systems/EconomySystem.ts` |
| Repair Bench, Mimic, Radar, Scripture, Devil's Book, Aegis, Spider Net, ATM, Refrigerator, Vampire Statue, Exorcism Bell | `game/GameConfig.ts` + `systems/CombatSystem.ts`, `BotBrain.ts` |
| Dream Hunter state machine, A*, door/player attacks, escape, level scaling | `systems/MonsterAI.ts`, `game/Match.ts` |
| Shield / Fix buttons with correct states | `ui/Hud.ts`, `systems/CombatSystem.ts` |
| Lobby, VS screen, ready countdown | `ui/Screens.ts` |
| Dream Shop with its own currency | `ui/Panels.ts`, `systems/BuildingSystem.ts` `buyShopItem` |
| Nine-part tutorial tracking real actions | `systems/TutorialSystem.ts`, `ui/Hud.ts` |
| Notifications, particles, 20 Hz fixed simulation | `game/Match.ts`, `systems/Effects.ts`, `src/main.ts` |
| Victory / defeat screens, settings, reset | `ui/Screens.ts`, `ui/Panels.ts`, `systems/SaveSystem.ts` |

Balance lives in one place: **`src/game/GameConfig.ts`**. Every number the game uses —
income, costs, HP, damage, cooldowns, monster scaling, shop prices, camera smoothing, the
21-second countdown — is a named, documented constant there.

## Verification

```bash
npm test
```

| Suite | Tests | Covers |
| --- | --- | --- |
| `tests/match.test.ts` | 33 | boot, countdown, income, bed/door gating, placement validation, refunds, turret LoS damage, door breach, repair, shield, monster kill/escape/level-up, A* routes, collisions, frame-rate independence, victory/defeat, restart, bot economy, tutorial, shop, save system, 8-minute stability run |
| `tests/render.test.ts` | 8 | the real `SceneRenderer` drawn through a Canvas2D→SVG recorder (floors, walls, hints, buildings, hunter, bars, effects, camera clamping), no-emoji/no-bitmap-asset checks, required DOM ids |
| `tests/ui.test.ts` | 14 | HUD sync (currencies, roster crosses, mission, countdown, notifications, shield/fix states), build menu purchase + disabled states, door→bed upgrade chain, remove/refund, shop purchase, settings persistence, lobby ready countdown, how-to, result screens, replay/lobby buttons |
| `tests/boot.test.ts` | 6 | boots the real `src/main.ts` against the real `index.html` in jsdom with a fake 2D context: renders behind the lobby, starts a match, runs frames, moves with the keyboard, opens build/shop/settings, returns to the lobby |

`npm run shots` re-renders `docs/preview-*.png` through the same renderer, so the images in
this folder are the game's real output, not mockups.

### Honest limitations

* **No browser in this environment.** Playwright/Chromium cannot be installed here, so the
  game has never been run in a real browser. Interaction is verified in jsdom against a fake
  Canvas 2D context (`tests/boot.test.ts`) and the art is verified by rasterising the real
  renderer's output (`npm run shots`). Keyboard timing, rAF pacing and audio are therefore
  untested end-to-end — please play it and tell me what feels wrong.
* **Renderer deviation.** The spec suggested Phaser 3 + Vite. This build uses a hand-written
  Canvas 2D renderer instead (no Phaser dependency) because that made the art testable
  headlessly here. The scene graph, camera, effects and UI are otherwise as specified; porting
  to Phaser would only replace `render/`.
* **Audio is synthesised** (Web Audio oscillators). There is no music track — the Music slider
  controls a low ambient drone.
* **Mobile**: input is pointer-based with `touch-action: none` and a portrait stage, so it is
  close to touch-ready, but no on-screen joystick has been built yet.
* **Multiplayer**: not implemented; the simulation is already a deterministic fixed-step loop
  over a single `Match`, which is the shape a server-authoritative loop would take.
