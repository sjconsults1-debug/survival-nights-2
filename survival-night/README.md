# Survival Night — playable room-defence match

The full **Survival Night** match from the spec: you and five AI survivors each claim a room
in a haunted mansion, sleep for gold, upgrade beds and doors, build turrets and workshops,
and try to outlast the **Dream Hunter** that stalks the corridors.

Everything is drawn from code (no image files, no web fonts, no external assets), every actor is
**frame-animated**, and the whole build ships offline. The same painters that draw the game also
export reviewable sprite sheets into `docs/sprites/` (`npm run sprites`).

```
survival-night/
├─ index.html            stage, HUD, panels, lobby, result screens
├─ src/
│  ├─ main.ts            fixed-step loop, input, camera, wiring
│  ├─ game/              GameConfig · World · Match · types   (pure logic, no DOM)
│  ├─ entities/          Bed · Door · Building · Player · DreamHunter
│  ├─ systems/           EconomySystem · BuildingSystem · CombatSystem · MonsterAI
│  │                     BotBrain · TutorialSystem · SaveSystem · Effects
│  ├─ render/            Camera · draw helpers · anim.ts (animation tables/players)
│  │                     actors.ts (survivor + hunter painters) · SceneRenderer
│  ├─ ui/                Hud · Panels · Screens · Input (keyboard + virtual joystick)
│  └─ audio/Sfx.ts       synthesised blips + ambient drone (Web Audio)
├─ tests/                82 tests (logic, renderer, animation, UI, boot)
├─ tools/                canvas-svg.ts (Canvas2D→SVG recorder) · preview.ts (PNG shots)
│                        sprites.ts (sprite-sheet exporter)
└─ docs/                 preview-*.png (game shots) · sprites/*.png (532 animation frames)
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
npm test             # 82 tests
npm run shots        # re-render docs/preview-*.png from the real renderer
npm run sprites      # re-export docs/sprites/*.png (9 sheets, 532 frames)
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
| Pause / resume | `Esc`, or the **II** button in the top bar (Resume · Restart · Back to lobby) |
| Shop / Settings | top-bar **Shop** / **Menu** buttons |
| Close a panel | `Esc` (closes the panel first, then pauses), or the red ✕ on the panel |
| Touch | on touch devices a thumb-stick appears bottom-left and the action buttons move into thumb reach |

## The match

0. **Difficulty** — pick **Easy / Medium / Hard / Expert** in the lobby (saved to LocalStorage).
   It changes how often each bot thinks, how early it repairs, whether it uses Shield, how much
   gold it reserves for door levels and how far it pushes turrets/tech. Bots never get extra
   resources — they spend exactly what they earn.
2. **Build phase** — a 21-second countdown, then *"The Dream Hunter has entered the mansion"*.
   Your bed prints gold (`Damp Cot` 2/s → `Royal Dream Bed` 64/s), but every bed above the
   Rusty Cot is gated behind a door level, so economy and defence compete for the same gold.
3. **Night** — the hunter picks a survivor at random, A*-paths through the corridor to their
   door, batters it (door HP 500 → 10 000 across five levels), breaks in and hunts them. From
   level 2 it also **channels a curse** every 11 s: a 1.2 s purple telegraph, then a 45-damage
   bite out of the door (stunning it interrupts the channel). Turrets shoot it, survivors shield
   and repair; when it drops below 22 % HP it escapes, levels up and returns stronger. Kill it
   and it comes back one level higher after 6 s.
4. **End** — last survivor standing wins. Victory screen shows survival time, gold earned and
   buildings built; defeat shows the cause. Both offer replay → full state reset.

Five bots play by the same rules through the same validated commands: they upgrade doors and
beds, build turrets, Moon Energy and workshops, repair under attack, and buy dream-shop items.
They can and do get eliminated.

### Animation

Every actor is animated by state, not moved as a static image:

| Actor | States (frames) |
| --- | --- |
| Survivors (×6) | idle 4 · walk 8 × 4 directions · build 6 · repair 6 · hurt 4 · victory 8 · eliminated 8 |
| Dream Hunter | spawn 6 · idle 4 · walk 8 × 4 directions · door attack 6 · cast 6 · hurt 4 · level up 6 · retreat 6 · defeat 8 |
| Buildings | barrels/bows track and recoil at their target, radar sweeps, hammers swing, mimics breathe, webs turn, Moon wells pulse |

`src/render/anim.ts` holds the tables plus `Animator`/`MonsterAnimator` (frame clock, looping,
one-shot holds, facing). `src/render/actors.ts` paints the poses. The renderer picks the state
from the simulation (moving, building, repairing, hit-flashed, eliminated, casting, stunned,
escaping …) so what you see is what the simulation is doing.

## What is implemented, and where

| Spec area | Implementation |
| --- | --- |
| Map, mansion, thick walls, one door per room | `game/World.ts` (45×32 tiles: 3 rooms above / corridor / 3 below) |
| Six survivors, six hairstyles/outfits, big-head cartoon proportions | `game/GameConfig.ts` `SURVIVORS`, `render/actors.ts` |
| Frame animation per state, four walk directions | `render/anim.ts`, `render/actors.ts`, `tools/sprites.ts` |
| Hunter animation + behaviour states | `render/anim.ts` `MONSTER_ANIMS`, `systems/MonsterAI.ts` |
| Animated buildings (tracking turrets, sweeps, moving parts) | `render/SceneRenderer.ts` `drawBuilding` |
| Bed progression art (Damp Cot → Royal Dream Bed) | `render/SceneRenderer.ts` `paintBedSprite` |
| Bot difficulty Easy → Expert | `game/GameConfig.ts` `DIFFICULTIES`, `systems/BotBrain.ts` |
| Pause / resume / restart from an overlay | `src/main.ts`, `ui/Screens.ts` |
| Touch thumb-stick + thumb-reach action buttons | `ui/Input.ts`, `src/style.css` |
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
| `tests/match.test.ts` | 41 | boot, countdown, income, bed/door gating, placement validation, refunds, turret LoS damage, door breach, repair, shield, monster kill/escape/level-up, A* routes, collisions, frame-rate independence, victory/defeat, restart, bot economy, tutorial, shop, save system, 8-minute stability run |
| `tests/anim.test.ts` | 11 | animation tables match the spec frame counts, walk poses all differ, looping vs one-shot, facing resolution |
| `tests/render.test.ts` | 8 | the real `SceneRenderer` drawn through a Canvas2D→SVG recorder (floors, walls, hints, buildings, hunter, bars, effects, camera clamping), no-emoji/no-bitmap-asset checks, required DOM ids |
| `tests/ui.test.ts` | 14 | HUD sync (currencies, roster crosses, mission, countdown, notifications, shield/fix states), build menu purchase + disabled states, door→bed upgrade chain, remove/refund, shop purchase, settings persistence, lobby ready countdown, how-to, result screens, replay/lobby buttons |
| `tests/boot.test.ts` | 8 | boots the real `src/main.ts` against the real `index.html` in jsdom with a fake 2D context: renders behind the lobby, starts a match, runs frames, moves with the keyboard, opens build/shop/settings, returns to the lobby, pauses/resumes with `Esc`, applies the lobby difficulty |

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
* **Art is code, not painted PNGs.** The survivors, hunter, buildings and beds are drawn with
  Canvas 2D paths. `npm run sprites` exports those exact frames to `docs/sprites/*.png`, so the
  sheets are real deliverables, but they are generated from the painters rather than handed to a
  sprite atlas at runtime. A Phaser/atlas port would replace `render/` only.
* **Touch support is wired but untested on hardware.** The thumb-stick appears when the device
  reports a coarse pointer, and the action buttons move into thumb reach; only jsdom-level checks
  and a no-phone sandbox stand behind it.
* **Bot difficulty is tuned by simulation, not by humans.** The differentiation is verified in
  `tests/match.test.ts` (Expert out-builds Easy over 4 minutes) — it has not been play-tuned by a
  person yet.
* **Multiplayer**: not implemented; the simulation is already a deterministic fixed-step loop
  over a single `Match`, which is the shape a server-authoritative loop would take.
