# Survival Night + SURVIVAL NIGHTS (Phaser 3)

This Vite project now ships **two** complete games from one codebase:

| Page | Game | What it is |
| --- | --- | --- |
| `/nights.html` | **SURVIVAL NIGHTS** | 2.5D isometric survival: three modes (*Lone Survivor*, *Zombie Survival*, *Night Guard*), animated survivors/zombies, shop + upgrade tree, bosses, day/night cycle, buildable defences, HUD with minimap, procedural music and SFX, `localStorage` progress |
| `/index.html` | **Survival Night — hybrid campaign** | the six-room haunted-mansion defence: a 15-night horde, bosses on 5/10/15, six automatic weapon stations, five bot survivors, click-to-move and the sleeping human (below) |

```bash
npm install
npm run dev            # http://localhost:5175/nights.html  (SURVIVAL NIGHTS)
                       # http://localhost:5175/             (room defence)
npm test               # 264 tests: 79 for SURVIVAL NIGHTS, 185 for the hybrid campaign
npm run shot:nights    # re-render docs/nights-preview.png from the real Phaser scene
```

SURVIVAL NIGHTS is documented in full — modes, balance tables, simulation, rendering, interface,
audio, persistence and the test map — in **[docs/NIGHTS.md](docs/NIGHTS.md)**.
Everything it draws or plays is generated in code: no image, font or audio files, so it runs offline.

### SURVIVAL NIGHTS controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | `WASD` / arrows | drag the left half of the screen |
| Aim | mouse (the survivor always faces the cursor) | last touch point |
| Fire | left click / `Space` | **FIRE** |
| Sprint | `Shift` | **RUN** |
| Reload | `R` | **RELOAD** |
| Switch weapon | `Q` / `1`–`5` | **SWAP** |
| Loot / interact | `E` | **GRAB** |
| Shop | `B` or the HUD button | HUD button |
| Pause | `Esc` or the HUD button | HUD button |

Opening any screen releases held keys and zeroes the movement axes, so buying or upgrading can never
move the survivor.

---

# Survival Night — playable room-defence match

The six-room mansion defence, rebuilt as the **hybrid campaign**: you and five AI survivors each
claim a room, sleep for gold, upgrade beds and doors, and install **automatic weapon stations** while
a 15-night horde tries to break in. Bosses arrive on nights 5 (Butcher), 10 (Abomination) and 15
(Behemoth); killing the Behemoth is the only way to win.

The human **sleeps** unless walking: buying, placing, upgrading, reloading and every shot fired by a
station animate the station, never the survivor. You steer with a click (A* route) or a drag, or fall
back to `WASD`; right-click your own floor for the build menu.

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
│  ├─ entities/          Bed · Door · Building · Player · Enemy
│  ├─ systems/           EconomySystem · BuildingSystem · CombatSystem (stations + projectiles)
│  │                     EnemyAI · WaveDirector · HazardSystem
│  │                     BotBrain · TutorialSystem · SaveSystem · Effects
│  ├─ game/HybridConfig  nights · enemy roster · weapons · hazards (single source of balance)
│  ├─ phaser/            BootScene (bakes textures + anims) · PlayScene (sprites, camera, FX)
│  │                     game.ts · textures.ts · sheets.ts · anim-map.ts · anim-state.ts · runtime.ts
│  ├─ render/            paint.ts (shared mansion painters) · actors.ts · anim.ts · Camera
│  │                     SceneRenderer (headless preview renderer used by tools/ + tests)
│  ├─ ui/                Hud · Panels · Screens · Input (keyboard + virtual joystick)
│  └─ audio/Sfx.ts       synthesised blips + ambient drone (Web Audio)
├─ nights.html            SURVIVAL NIGHTS stage + HUD + every screen
├─ src/nights/            SURVIVAL NIGHTS: core · data · sim · render · ui · audio  (see docs/NIGHTS.md)
├─ tests/                264 tests — 185 hybrid campaign, 79 SURVIVAL NIGHTS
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

> Fresh clone from the repository root? Run `npm run dev` there: it forwards to this app and
> installs these dependencies if they are missing. `cd survival-night && vite` without
> `npm install` fails with *Failed to resolve import "phaser"*.

```bash
npm run build        # tsc --noEmit && vite build  → dist/  (offline-ready static files)
npm run preview      # serves dist/ on :4175
npm test             # 264 tests (185 hybrid campaign + 79 SURVIVAL NIGHTS)
npm run shots        # re-render docs/preview-*.png from the shared painters
npm run shot:phaser  # boot the REAL Phaser game headlessly → docs/phaser-preview.png
npx vite-node tools/phaser-shot.ts -- --stage horde --out docs/horde-preview.png  # staged horde shot
npm run sprites      # re-export docs/sprites/*.png (9 sheets, 655 frames)
npm run shot:nights  # boot SURVIVAL NIGHTS headlessly → docs/nights-preview.png
```

`dist/` is a static bundle: serve it from any web server (`npm run preview`, nginx, GitHub Pages…)
with no network access required. Phaser is bundled into a lazy `game-*.js` chunk that is fetched
only when the first match scene boots.

The other projects in this repo stay on their own ports: 2D canvas prototype **5173**, 3D Night
Fortress **5174**.

## Controls

| Action | Input |
| --- | --- |
| Walk | left-click / drag a tile (A* route) or tap a tile |
| Fallback walk | `WASD` / arrow keys (cancels the mouse route) |
| Inspect | click the bed, a door or a station (opens its panel) |
| Build / upgrade | right-click an empty tile of your own room, or the station's panel |
| Shield / Fix | `Space` / `F` (or the HUD buttons) |
| Pause, panels | `Esc` |
| Shield | `Space` or the blue **Shield** button (6 s, 40 s cooldown) |
| Fix the door | `F` or the green **Fix** button (420 HP over 4 s, 18 s cooldown) |
| Pause / resume | `Esc`, or the **II** button in the top bar (Resume · Restart · Back to lobby) |
| Shop / Settings | top-bar **Shop** / **Menu** buttons |
| Close a panel | `Esc` (closes the panel first, then pauses), or the red ✕ on the panel |
| Touch | on touch devices a thumb-stick appears bottom-left and the action buttons move into thumb reach |

## The match

> **Hybrid campaign (current).** The one-hunter match described below has been replaced by a
> 15-night horde campaign: `Enemy` + `WaveDirector` + `EnemyAI` drive many enemies at once, the six
> weapon stations are automatic, and the human sleeps unless walking. Hunter levels, the curse and
> the escape-and-level-up loop are gone; night difficulty comes from the campaign curve instead
> (`src/game/HybridConfig.ts`). See **[docs/HYBRID.md](docs/HYBRID.md)** for the design, the
> verification log and the known gaps, and **[docs/HYBRID_TODO.md](docs/HYBRID_TODO.md)** for status.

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

### Collision and movement

One collision model (`src/systems/Collision.ts`) is shared by the human, the five bots and the Dream
Hunter, so a wall can never be solid for one body and passable for another:

| Geometry | Rule |
| --- | --- |
| Masonry and void | Solid for every actor. Movement is axis-separated, so a body slides along a wall instead of sticking to it. |
| Doorway (closed door) | Solid for everyone, including the door's owner. The room is the playfield. |
| Doorway (smashed door) | Open: survivors *and* the hunter can walk through it. |
| Bed, ballista, cannon, well, any placed building | Solid furniture. A* treats these cells as blocked, so routes go around them instead of jamming into them. |
| Outer ring | Not walkable; positions are clamped to the map and a clamp that would embed a body is rejected. |

Two safety passes run on every simulation step: any body found inside geometry (a tower placed on
top of it, a door rebuilt around it) is nudged to the nearest legal cell, and a survivor that ends up
on the wrong side of a repaired door is returned to its room. Building placement refuses a tile
somebody is standing on, so furniture can never spawn on top of an actor in the first place.

The Dream Hunter uses the same walkable rules through A*: it will not step into masonry, a closed
door or a turret, it re-paths when a door is repaired shut, and a stale route into a wall is dropped.

### The five bots

Each bot is an independent player running a real state machine (`src/systems/BotBrain.ts`) against
the same information the human has. They walk the room with A*, act through the same validated
commands (`placeBuilding`, `upgradeBed`, `upgradeDoor`, `startRepair`, `activateShield`,
`buyShopItem`) and can be eliminated like anyone else.

| State | Entered when | What it does |
| --- | --- | --- |
| `COLLECT_GOLD` | nothing is urgent | holds the income line beside its bed and decides what to buy next |
| `UPGRADE_BED` | bed affordable and door level high enough | walks to the bed, then buys the next tier |
| `UPGRADE_DOOR` | door below the difficulty's target and affordable | buys the next door level |
| `BUILD_DEFENSE` | a turret/tech is affordable | walks to a legal site that keeps its room connected, then places or upgrades |
| `REPAIR_DOOR` | door HP under the difficulty's repair threshold | walks to the doorway, then channels the Fix |
| `DEFEND_ROOM` | hunter is inside the room and the bot is healthy | holds the far side of the room so the hunter walks the turrets' firing line |
| `ESCAPE_DANGER` | hunter inside and health under 50 % (or no defence at all) | runs to the corner furthest from the hunter, raising Shield if it can |
| `RECOVER` | no progress for 2.5 s, or two failed route plans | un-sticks itself, stands a beat, then picks a reachable goal |

Bots also detect the monster explicitly (alive, targeting them, and which room it occupies), keep a
gold reserve scaled by difficulty so they can always reach the next door level, and are throttled by
the difficulty's think interval — Easy reflects for 3.2 s, Expert for 0.9 s. `botReport(match)` exposes
what every bot is doing, which is what the tests assert on.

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

Every actor is animated by state, not moved as a static image, and one module decides the state for
everyone: `src/phaser/anim-state.ts`. The simulation is never asked to know about animation — it
reports facts (speed, action, health, flags) and the state machine turns those into exactly one clip
per frame. Because there is a single decision point, the human, the five bots and the hunter can
never disagree about what "walking" or "hurt" means.

| Actor | States (frames @ fps) |
| --- | --- |
| Survivors (×6) | idle 4@6 · walk 8@12 × 4 directions · **run 8@16 × 4 directions** · attack 6@12 · build 6@12 · **upgrade 6@12** · repair 6@10 · hurt 3@12 · victory 8@8 · eliminated 8@10 |
| Dream Hunter | spawn 6@8 · idle 4@6 · walk 8@12 × 4 · **run 8@16 × 4** · door attack 6@12 · cast 6@6 · hurt 3@12 · level up 6@12 · retreat 8@16 · defeat 8@10 |
| Buildings | barrels/bows track and recoil at their target, radar sweeps, hammers swing, mimics breathe, webs turn, Moon wells pulse |
| Doors | closed → cracked → smashed art per level, shake while breaking, dust puff, smoothed health bar |
| Beds | upgrade pop, gold pulse while generating income |
| Sconces | animated torch flame + glow on every wall torch (three per room) |

**Priority.** When several facts are true at once the loudest wins, so a dying survivor never looks
like it is still mining:

```
eliminated > victory > hurt > repair > upgrade > build > attack > run/walk > idle      (survivors)
defeat > levelUp > spawn > cast > hurt > retreat > doorAttack > run/walk > idle         (hunter)
```

**No flicker, no needless restarts.** `PlayScene` calls `sprite.play(key, true)` and only when the
key actually changed, so an animation is never re-triggered from frame 0 while it is already playing.
One-shots (`hurt`, `attack`, `build`, `upgrade`, `repair`, `cast`, `levelUp`, `spawn`, `doorAttack`)
hold their last frame instead of snapping back to idle; loops restart cleanly. The hunter's
`doorAttack` restarts only when the door actually loses health, not every swing timer tick.

**No sliding.** Two things keep feet and floor in sync:

* **Locomotion is time-scaled to real movement.** `locomotionTimeScale(state, speed, reference)`
  returns `clamp(speed / reference, 0.6, 1.8)` and is applied to the animator only for walk/run, so
  a survivor slowed by a curse or a shield hits the ground at the rate its clip is playing. References
  are `4.2` (survivor) and `2.6` (hunter).
* **Positions are delta-time driven and smoothed.** The simulation is a fixed 20 Hz step fed by real
  elapsed time, so gameplay speed does not depend on frame rate. The renderer chases the simulated
  position with `smoothTo()` (`1 - e^(-rate·dt)`, frame-rate independent) and snaps instead of
  sliding when an actor teleports or respawns. Sprites also face their actual travel direction, so a
  bot is never seen moon-walking.

**Everything is local and pooled.** All 112 animations are baked at boot from code painters into
off-screen canvases (no image files, no network). Damage/gold/energy text, projectiles and impact
puffs are recycled through pools (`takeText`, `pelletPool`, `puffPool`); the headless render test
asserts that views were spawned, that fewer objects were allocated, and that views came back to the
pool. Low quality mode drops the sconces and the hunter aura and keeps the pools.

`src/render/anim.ts` holds the frame tables plus `Animator`/`MonsterAnimator`; `src/phaser/anim-map.ts`
maps state to sheet rows (16 survivor rows, 16 hunter rows, 8 columns, 111 survivor frames);
`src/phaser/anim-state.ts` holds the decision rules, the one-shot list and the smoothing helpers;
`src/phaser/sheets.ts` paints the frames; `src/phaser/PlayScene.ts` only applies them.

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
| `tests/anim.test.ts` | 13 | animation tables match the spec frame counts, walk poses all differ, looping vs one-shot, facing resolution |
| `tests/phaser.test.ts` | 10 | sheet layout (8 columns, 16 survivor / 16 hunter rows, 111 survivor frames), state→row mapping, per-row fps/loop, frame ranges, `animPlan()`, painted cells via a Canvas2D→SVG recorder |
| `tests/phaser-runtime.test.ts` | 3 | imports the **real Phaser 3 ESM bundle** under jsdom and builds the real `BootScene`/`PlayScene` on top of `Phaser.Scene`, so the import shape and class wiring cannot silently rot |
| `tests/anim-state.test.ts` | 15 | the animation state machine: every survivor/hunter transition, priority order, one-shot vs loop, locomotion time-scale clamps, smoothing/snapping, and that no state ever asks for a row that does not exist |
| `tests/phaser-render.test.ts` | 1 | boots the **whole game** headlessly (jsdom + a Skia-backed 2D canvas via `@napi-rs/canvas`), plays 5 s of night, and asserts baked textures, animations, the display list, 18 animated sconces, FX pooling (spawned > created, released > 0) and a non-blank frame |
| `tests/render.test.ts` | 8 | the shared painters drawn through a Canvas2D→SVG recorder (floors, walls, hints, buildings, hunter, bars, effects, camera clamping), no-emoji/no-bitmap-asset checks, required DOM ids |
| `tests/ui.test.ts` | 15 | HUD sync (currencies, roster crosses, mission, countdown, dawn pill, notifications, shield/fix states, player health bar), build menu purchase + disabled states, door→bed upgrade chain, remove/refund, shop purchase, settings persistence, lobby ready countdown, how-to, result screens, replay/lobby buttons |
| `tests/boot.test.ts` | 8 | boots the real `src/main.ts` against the real `index.html` in jsdom: lobby → match, frames, keyboard movement, build/shop/settings, back to lobby, `Esc` pause/resume, lobby difficulty |
| `tests/collision.test.ts` | 16 | the map grid and its fixed boundaries, walls stopping the player from every direction, closed doors blocking (and open doors passing), the hunter kept out of closed doorways and out of masonry, furniture blocking beds/towers, no build on a survivor, embedded bodies pushed out, wall-sliding, and no actor leaving the map |
| `tests/bots.test.ts` | 17 | five independent bots: each reaches its own goal around furniture, never plans through closed doors or towers, stays out of geometry for two minutes, and demonstrably reaches COLLECT_GOLD, UPGRADE_DOOR, UPGRADE_BED, BUILD_DEFENSE, REPAIR_DOOR, DEFEND_ROOM, ESCAPE_DANGER and RECOVER from real conditions; plus per-bot economies and one bot's emergency not touching another's plan |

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
