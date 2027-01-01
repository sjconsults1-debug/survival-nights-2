# Survival Night — playable room-defence match (Phaser 3)

The full **Survival Night** match from the spec: you and five AI survivors each claim a room in a
haunted mansion, sleep for gold, upgrade beds and doors, build turrets and workshops, and try to
outlast the **Dream Hunter** that stalks the corridors — or survive until dawn.

Rendering runs on **Phaser 3** (`phaser@3.90.0`, WebGL with a Canvas fallback). The UI (HUD, panels,
lobby, results) stays in DOM/CSS on top of the Phaser canvas, which is what makes the mobile
conversion path short. Simulation is 100 % TypeScript and renderer-agnostic, so it is tested
headlessly.

Every texture, animation frame and sound is generated in code at startup — no image files, no web
fonts, no CDN. The build is fully offline: `npm install` once, then everything runs from `dist/`.

```
survival-night/
├─ index.html            stage (<div id="game">), HUD, panels, lobby, result screens
├─ src/
│  ├─ main.ts            DOM UI + input + GameRuntime: fixed 20 Hz sim, HUD sync, lazy Phaser boot
│  ├─ game/              GameConfig · World · Match · types           (pure logic, no DOM, no Phaser)
│  ├─ entities/          Bed · Door · Building · Player · DreamHunter
│  ├─ systems/           EconomySystem · BuildingSystem · CombatSystem · MonsterAI
│  │                     BotBrain · TutorialSystem · SaveSystem · Effects
│  ├─ phaser/            BootScene (bakes textures + anims) · PlayScene (sprites, camera, FX)
│  │                     game.ts (Game factory) · textures.ts · sheets.ts · anim-map.ts · runtime.ts
│  ├─ render/            paint.ts (shared mansion painters) · actors.ts · anim.ts · Camera
│  │                     SceneRenderer (headless preview renderer used by tools/ + tests)
│  ├─ ui/                Hud · Panels · Screens · Input (keyboard + virtual joystick)
│  └─ audio/Sfx.ts       synthesised blips + ambient drone (Web Audio)
├─ tests/                99 tests (logic, animation, renderer, UI, boot, Phaser interop + headless render, full match)
├─ tools/                canvas-svg.ts (Canvas2D→SVG recorder) · preview.ts (PNG shots)
│                        sprites.ts (sprite-sheet exporter)
└─ docs/                 preview-*.png (art shots) · sprites/*.png (532 frames) · ARCHITECTURE.md
```

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for the layer diagram, the Phaser scene graph,
the sprite-sheet layout and the animation keys.

## Run it

```bash
cd survival-night
npm install
npm run dev          # http://localhost:5175
```

```bash
npm run build        # tsc --noEmit && vite build  → dist/  (offline-ready static files)
npm run preview      # serves dist/ on :4175
npm test             # 99 tests
npm run shots        # re-render docs/preview-*.png from the shared painters
npm run shot:phaser  # boot the REAL Phaser game headlessly → docs/phaser-preview.png
npm run sprites      # re-export docs/sprites/*.png (9 sheets, 532 frames)
```

`dist/` is a static bundle: serve it from any web server (`npm run preview`, nginx, GitHub Pages…)
with no network access required. Phaser is bundled into a lazy `game-*.js` chunk that is fetched
only when the first match scene boots.

The other projects in this repo stay on their own ports: 2D canvas prototype **5173**, 3D Night
Fortress **5174**.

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
   It changes how often each bot thinks, how early it repairs, whether it uses Shield, how much gold
   it reserves for door levels, how far it pushes turrets/tech — **and the Dream Hunter's starting
   level / reward** (see the table below). Bots never get extra resources: they spend what they earn.
2. **Build phase** — a 21-second countdown, then *"The Dream Hunter has entered the mansion"*.
   Your bed prints gold (`Damp Cot` 2/s → `Royal Dream Bed` 64/s), but every bed above the Rusty Cot
   is gated behind a door level, so economy and defence compete for the same gold. The hunter leaves
   **you** alone for the first 60 s (it farms the bots) so your first defence can go up.
3. **Night** — the hunter picks a victim, A*-paths through the corridor to their door, batters it
   (door HP 500 → 10 000 across five levels), breaks in and hunts them. Its door damage is
   `max(55 + 18·level, 4.5 % of the door's own pool)`, so an upgraded door never becomes unbreakable.
   From level 2 it also **channels a curse** every 11 s: a 1.2 s purple telegraph, then a 45-damage
   bite out of the door (stunning it interrupts the channel). Turrets shoot it, survivors shield and
   repair; when it drops below 22 % HP it escapes toward the portal, heals there, levels up and
   returns stronger. Kill it and it comes back one level higher after 6 s.
4. **End** — you win by surviving to **dawn (7:00 of match time)** or by being the last survivor
   standing; you lose the moment you are eliminated. The victory screen shows survival time, gold
   earned and buildings built; the defeat screen shows the cause. Both offer replay → full reset.

Difficulty is felt through the hunter, not only through the bots:

| Difficulty | Bot think | Repairs at | Turrets | Door target | Shield | Hunter starts | Hunter reward |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Easy | 3.2 s | 35 % | 1–2 | L2 | no | L1 | ×1.00 |
| Medium | 2.0 s | 60 % | 2–4 | L3 | no | L1 | ×1.15 |
| Hard | 1.3 s | 75 % | 2–5 | L4 | yes | L2 | ×1.30 |
| Expert | 0.9 s | 85 % | 3–6 | L5 | yes | L3 | ×1.50 |

Five bots play by the same rules through the same validated commands: they upgrade doors and beds,
build turrets, Moon Energy and workshops, repair under attack, and buy dream-shop items. They can and
do get eliminated.

### Hunter behaviour (spec §13 — "no stuck monsters")

* **Spreads the hunt.** It prefers whoever it has ignored longest, with a 30 % wander chance, so no
  survivor can sit out a whole night untouched.
* **Rotates targets.** After 50 s on a healthy door it prowls to another room — an unrepaired door
  never becomes a permanent safe wall.
* **Commits to a breach.** Once inside a room it stops fleeing at the usual 22 % threshold and fights
  on down to ~10 %.
* **Never stands in a wall.** Closed doors are solid: it may only occupy a doorway it has smashed open.
  If a survivor re-closes a door on it, it is pushed back to the corridor side.
* **Never freezes.** If it makes no progress for 4.5 s (sealed in a room, unreachable victim) it
  dissolves and reforms at its own portal, picks a new victim and carries on.

### Animation

Every actor is animated by state, not moved as a static image. Animations are registered once in
`BootScene` as `"{sheetKey}:{row}"` (e.g. `survivor-0:walk-left`, `hunter:cast`).

| Actor | States (frames) |
| --- | --- |
| Survivors (×6) | idle 4 · walk 8 × 4 directions · build 6 · repair 6 · hurt 4 · victory 8 · eliminated 8 |
| Dream Hunter | spawn 6 · idle 4 · walk 8 × 4 directions · door attack 6 · cast 6 · hurt 4 · level up 6 · retreat 6 · defeat 8 |
| Buildings | barrels/bows track and recoil at their target, radar sweeps, hammers swing, mimics breathe, webs turn, Moon wells pulse |

`src/render/anim.ts` holds the tables plus `Animator`/`MonsterAnimator`; `src/phaser/anim-map.ts` maps
actor/monster state to sheet rows; `src/phaser/sheets.ts` paints the frames; `src/phaser/PlayScene.ts`
picks the state from the simulation (moving, building, repairing, hit-flashed, eliminated, casting,
stunned, escaping …) so what you see is what the simulation is doing.

## What is implemented, and where

| Spec area | Implementation |
| --- | --- |
| Map, mansion, thick walls, one door per room | `game/World.ts` (45×32 tiles: 3 rooms above / corridor / 3 below) |
| Phaser scene, sprites, camera follow, y-sort | `phaser/BootScene.ts`, `phaser/PlayScene.ts`, `phaser/game.ts` |
| Texture + sprite-sheet generation (no asset files) | `phaser/textures.ts`, `phaser/sheets.ts`, `render/paint.ts` |
| Six survivors, six hairstyles/outfits, big-head cartoon proportions | `game/GameConfig.ts` `SURVIVORS`, `render/actors.ts` |
| Frame animation per state, four walk directions | `render/anim.ts`, `phaser/anim-map.ts`, `tools/sprites.ts` |
| Hunter animation + behaviour states | `render/anim.ts` `MONSTER_ANIMS`, `systems/MonsterAI.ts` |
| Animated buildings (tracking turrets, sweeps, moving parts) | `render/paint.ts`, `phaser/PlayScene.ts` |
| Bed progression art (Damp Cot → Royal Dream Bed) | `render/paint.ts` `paintBedSprite`, `phaser/textures.ts` |
| Bot difficulty Easy → Expert (+ hunter scaling) | `game/GameConfig.ts` `DIFFICULTIES`, `systems/BotBrain.ts` |
| Pause / resume / restart from an overlay | `src/main.ts`, `ui/Screens.ts` |
| Touch thumb-stick + thumb-reach action buttons | `ui/Input.ts`, `src/style.css` |
| Buildable tiles, plus signs, green selection | `phaser/PlayScene.ts` (`setSelection`, hover/select rects) |
| Five build tabs, real costs, disabled/locked states | `game/GameConfig.ts` `TOWERS`, `systems/BuildingSystem.ts` |
| Placement validation (walls, other rooms, bed, occupied, funds, tech, limits) | `systems/BuildingSystem.ts` `validatePlacement` |
| Beds, income, floating `+N` indicators, upgrade panel | `entities/Bed.ts`, `systems/EconomySystem.ts`, `ui/Panels.ts` |
| Doors: 5 levels, damage states, Fix channel + cooldown | `entities/Door.ts`, `systems/CombatSystem.ts` |
| Turrets: targeting, range, projectiles, cooldowns, no firing through walls | `systems/CombatSystem.ts` `tickTurrets` + `lineOfFire` |
| Moon Energy, stored separately from gold | `entities/Player.ts`, `systems/EconomySystem.ts` |
| Repair Bench, Mimic, Radar, Scripture, Devil's Book, Aegis, Spider Net, ATM, Refrigerator, Vampire Statue, Exorcism Bell | `game/GameConfig.ts` + `systems/CombatSystem.ts`, `BotBrain.ts` |
| Dream Hunter state machine, A\*, door/player attacks, escape, level scaling, anti-stuck | `systems/MonsterAI.ts`, `game/Match.ts` |
| Shield / Fix buttons with correct states | `ui/Hud.ts`, `systems/CombatSystem.ts` |
| Dawn countdown + last-survivor victory | `game/Match.ts` (`dawnIn`, `checkVictory`), `ui/Hud.ts` |
| Lobby, VS screen, ready countdown | `ui/Screens.ts` |
| Dream Shop with its own currency | `ui/Panels.ts`, `systems/BuildingSystem.ts` `buyShopItem` |
| Nine-part tutorial tracking real actions | `systems/TutorialSystem.ts`, `ui/Hud.ts` |
| Notifications, particles, 20 Hz fixed simulation | `game/Match.ts`, `systems/Effects.ts`, `src/main.ts` |
| Victory / defeat screens, settings, reset | `ui/Screens.ts`, `ui/Panels.ts`, `systems/SaveSystem.ts` |

Balance lives in one place: **`src/game/GameConfig.ts`**. Every number the game uses — income, costs,
HP, damage, cooldowns, monster scaling, shop prices, dawn length, camera smoothing, the 21-second
countdown — is a named, documented constant there.

## Verification

```bash
npx tsc --noEmit && npm test && npm run build
```

| Suite | Tests | Covers |
| --- | --- | --- |
| `tests/match.test.ts` | 41 | boot, countdown, income, bed/door gating, placement validation, refunds, turret LoS damage, door breach, repair, shield, monster kill/escape/level-up, A\* routes, collisions, frame-rate independence, victory/defeat, restart, bot economy, tutorial, shop, save system, difficulty scaling, 8-minute stability run |
| `tests/match-full.test.ts` | 3 | the complete match: one human (scripted through the same public API a player uses) + five bots, played to a terminal state on three difficulties, with every resource/door/building invariant checked; clean restart afterwards |
| `tests/anim.test.ts` | 11 | animation tables match the spec frame counts, walk poses all differ, looping vs one-shot, facing resolution |
| `tests/phaser.test.ts` | 10 | sheet layout (8 columns, 68 survivor / 78 hunter frames), state→row mapping, frame ranges, anim keys, painted cells via a Canvas2D→SVG recorder |
| `tests/phaser-runtime.test.ts` | 3 | imports the **real Phaser 3 ESM bundle** under jsdom and builds the real `BootScene`/`PlayScene` on top of `Phaser.Scene`, so the import shape and class wiring cannot silently rot |
| `tests/phaser-render.test.ts` | 1 | boots the **whole game** headlessly (jsdom + a Skia-backed 2D canvas via `@napi-rs/canvas`), plays 3 s of night, and asserts the baked texture count, animation count, display list and a non-blank frame |
| `tests/render.test.ts` | 8 | the shared painters drawn through a Canvas2D→SVG recorder (floors, walls, hints, buildings, hunter, bars, effects, camera clamping), no-emoji/no-bitmap-asset checks, required DOM ids |
| `tests/ui.test.ts` | 14 | HUD sync (currencies, roster crosses, mission, countdown, dawn pill, notifications, shield/fix states), build menu purchase + disabled states, door→bed upgrade chain, remove/refund, shop purchase, settings persistence, lobby ready countdown, how-to, result screens, replay/lobby buttons |
| `tests/boot.test.ts` | 8 | boots the real `src/main.ts` against the real `index.html` in jsdom: lobby → match, frames, keyboard movement, build/shop/settings, back to lobby, `Esc` pause/resume, lobby difficulty |

`npm run shots` re-renders `docs/preview-*.png` through the same painters the Phaser textures are
baked from, and `npm run shot:phaser` boots the actual Phaser game headlessly and exports the frame
it renders to `docs/phaser-preview.png` — that image is engine output, not a mockup:

![Phaser output](docs/phaser-preview.png)

### Honest limitations

* **No browser in this environment.** Playwright/Chromium cannot be installed here, so the game has
  not been played in a real browser by me. What *is* verified: the real Phaser game boots and renders
  frames headlessly (jsdom + Skia canvas — `tests/phaser-render.test.ts`, `docs/phaser-preview.png`),
  the whole simulation and DOM shell run in jsdom (`tests/boot.test.ts`, `tests/ui.test.ts`), and
  `npm run build` bundles everything into an offline `dist/`. What remains unverified is
  browser-specific: real WebGL context creation, `Scale.FIT` letterboxing in a live viewport,
  touch hardware, audio autoplay policy and 60 fps pacing. If the renderer ever fails to start, the
  game shows a visible *"The 2D renderer could not start"* banner instead of a black stage. Please
  play it and tell me what feels wrong.
* **Text in the headless shots renders blank** — the harness has no system fonts, so survivor name
  labels are invisible in `docs/phaser-preview.png` even though they exist in the scene. In a browser
  they use the page font stack.
* **Audio is synthesised** (Web Audio oscillators). There is no music track — the Music slider
  controls a low ambient drone.
* **Art is code, not painted PNGs.** Survivors, hunter, buildings and beds are drawn with Canvas 2D
  paths, baked once into Phaser textures at boot. `npm run sprites` exports those exact frames to
  `docs/sprites/*.png`, so the sheets are real deliverables — they are generated from the painters
  rather than shipped as a hand-drawn atlas.
* **Touch support is wired but untested on hardware.** The thumb-stick appears when the device
  reports a coarse pointer, the canvas is `touch-action: none`, and Phaser runs `Scale.FIT` so the
  420×760 portrait stage letterboxes into any viewport; only jsdom-level checks stand behind it.
* **Bot / hunter balance is tuned by simulation, not by humans.** The differentiation is verified in
  `tests/match.test.ts` and `tests/match-full.test.ts`; a scripted competent player wins roughly a
  third of matches across difficulties, which is the intended tension, but nobody has play-tuned it.
* **Multiplayer**: not implemented. The simulation is a deterministic fixed-step loop over a single
  `Match` with an injectable RNG, which is the shape a server-authoritative loop would take.
