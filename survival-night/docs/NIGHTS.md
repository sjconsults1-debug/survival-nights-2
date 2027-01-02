# SURVIVAL NIGHTS — design and architecture

A complete 2.5D isometric survival game built on **Phaser 3 + TypeScript + Vite**, playable in
`survival-night/nights.html`. Three modes, real simulation, procedural art and audio, offline, no
backend, progress saved to `localStorage`.

![SURVIVAL NIGHTS](nights-preview.png)

```
         ┌───────────────────────────── nights.html ─────────────────────────────┐
         │  #game  ← Phaser canvas          #hud / .screen ← DOM UI             │
         └──────────────────────────────────────────────────────────────────────┘
                          │                                   ▲
              ┌───────────▼───────────┐          ┌────────────┴────────────┐
              │ render/scene.ts       │          │ ui/screens.ts           │
              │ (Phaser, read-only)   │          │ ui/hud.ts               │
              └───────────┬───────────┘          └────────────┬────────────┘
                          │ tick(dtMs)                        │ commands
              ┌───────────▼───────────────────────────────────▼────────────┐
              │ sim/game.ts — the entire game state machine               │
              │ updateGame(state, dt, input) · buy/upgrade/build/restart  │
              └───┬─────────────┬──────────────┬───────────────┬──────────┘
                  │             │              │               │
        sim/worldgen.ts   sim/path.ts    sim/collide.ts   data/*.ts (balance)
                  │             │              │               │
                  └─────────────┴──────────────┴───────────────┘
                          core/ math · rng · input · storage
```

The rule the whole codebase follows: **`sim/` never imports Phaser or touches the DOM**, and the
renderer never mutates state. That is why every gameplay rule below can be — and is — tested
headlessly in Node.

## Modes

| | Lone Survivor | Zombie Survival | Night Guard |
| --- | --- | --- | --- |
| Map | 30 × 30 ruined plaza | 44 × 44 district | 32 × 32 camp |
| Goal | survive 10 nights | recover 8 supplies | keep the base alive 8 nights |
| Nights | 10 | 4 (day/night cycle) | 8 |
| Waves | 5 + 3·(n−1) | 4 + 2·(n−1), ×1.15 | 6 + 4·(n−1), ×1.25 |
| Boss | every 3rd night | every 4th night | every 4th night |
| Special | shop between nights | daylight looting, `SUPPLIES_TO_WIN` | base HP, barricades/spikes/turrets |
| Lose | survivor dies | survivor dies | survivor dies **or** base destroyed |

Day/night in Zombie Survival: 34 s of daylight (no spawns, loot crates and supply crates are safe to
reach) then 46 s of night; the night only ends when the wave is cleared, so the timer re-arms instead
of skipping a fight.

## Simulation

`updateGame(state, dt, input)` is the only entry point. Order per step:

```
player (movement → aim → weapon → animation) → waves → enemies → bullets
       → structures → pickups → supply crates → day/night → win/lose checks
```

* **Delta-time everywhere.** `dt` is clamped to 100 ms so a backgrounded tab cannot teleport bodies.
  Movement uses damping towards a target velocity (`MOVE_ACCEL = 18`), so the survivor accelerates
  and stops instead of sliding, and identical input produces the same path at 30 fps and 144 fps
  (asserted by a test).
* **Collision** (`sim/collide.ts`) is circle-vs-tile, axis-separated: a blocked axis has its velocity
  zeroed, so bodies slide along walls, and a wedged body is reverted rather than pushed through.
  Enemies are separated pairwise (mass-weighted, two iterations), so a horde crowds instead of
  stacking.
* **Pathfinding** (`sim/path.ts`) is A* on the 8-connected grid with no corner cutting, a node budget
  and a direct-line fallback. Enemies re-path every ~0.6 s or when the player leaves their target
  cell, and a blocked goal snaps to the nearest open neighbour instead of failing.
* **Bullets** are pooled (256) and use swept segment-vs-circle tests with a small radius pad, so a
  point-blank shot or a 14-tile rifle round cannot tunnel through a target. Walls are tested after
  actors, so a shot that starts inside an enemy still connects.
* **Weapons** (`data/weapons.ts`): pistol / SMG / shotgun (6 pellets) / rifle (pierce 1) / flamer
  (pierce 2). Each has damage, range, rate, magazine, reload, spread, bullet speed and pierce.
  Upgrades cost `(price·0.55 + 60)·1.55^(level−1)` for +22 % damage, +6 % range, −4 % reload time.
  Reloading, empty-magazine auto-reload, switching and equipping all run through the same code path
  the UI calls, so the HUD can never disagree with the gun.
* **Enemies** (`data/enemies.ts`): Shambler, Sprinter, Brute, Elite, Night Stalker. Each night scales
  HP ×(1 + 0.16 n), damage ×(1 + 0.09 n) and speed ×(1 + min(0.35, 0.03 n)). Enemy count is capped at
  14 alive so the frame budget is safe; the rest queue.
* **Economy**: kills pay coins, a cleared night pays `45 + 30 n`, each supply pays 35 coins + 18
  rounds. Abilities: Vitality (+18 max HP), Endurance (+20 stamina), Swiftness (+6 % speed) and
  Marksman (+8 % damage), five levels each, cost `base·1.6^level`.
* **Structures** (Night Guard, and any mode with spare coins): barricade 60, spike strip 90, auto
  turret 240. Structures are solid for pathfinding and soak damage; turrets pick the nearest target in
  range and fire pooled bullets.
* **Between nights** the survivor patches up 25 % of max HP and refills stamina. Without it the later
  nights are unwinnable regardless of shopping.
* **Exhaustion**: sprint drains 20 stamina/s; hitting 10 % locks sprinting out until a quarter of the
  bar has recovered, which kills the "stutter-sprint forever" exploit.

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | `WASD` / arrows | drag anywhere on the left 55 % of the canvas |
| Aim | mouse (the survivor always faces the cursor) | last touch point |
| Fire | left click / `Space` | **FIRE** |
| Sprint | `Shift` | **RUN** |
| Reload | `R` | **RELOAD** |
| Switch weapon | `Q` cycles, `1`–`5` picks | **SWAP** |
| Interact / loot | `E` | **GRAB** |
| Shop | `B` or the HUD button | HUD button |
| Pause / resume | `Esc` or the HUD button | HUD button |

Every screen gates gameplay input through `InputBinder.setEnabled(false)`: held keys are released,
the stick is zeroed and edge-triggered actions are dropped. **Buying or upgrading therefore cannot
move the survivor or fire a shot** — there is a dedicated test for exactly that.

## Rendering

`render/iso.ts` projects tiles (64 × 32 px diamonds, 30 px block height) and bakes the entire map —
floors, props, static shadows — into one canvas per run. Per frame the scene only draws entities:
depth is `(x + y)`, so a zombie behind a wall is genuinely drawn behind it. Ground tiles and props are
painted with deterministic noise (`hash2`) so a seed always produces the same map art.

`render/actors.ts` is one parametric humanoid used for every character: legs, torso, head, two arm
segments and a held weapon are posed from a phase value. Eight clips × four directions for the
survivor (idle, walk, run, attack, reload, hurt, heal, death) and five clips × four directions for each
enemy, baked into a 76 × 112 px cell grid at startup and sliced into Phaser textures + animations. The
stride is eased (`|swing|^0.82`) and the animation only restarts when the clip actually changes, so
feet stay planted and nothing flickers.

Atmosphere: a per-mode night veil, drifting fog sprites, moonlight-blue rim light baked into the
characters, blood pools on death, muzzle flashes, floating loot text, and a minimap that caches the
map layer and redraws only the moving dots.

Graphics quality `low` skips fog, shadows, health bars and the decorative props (lamps, fences) and
paints a cheaper ground bake — the same switch is available in Settings.

## Interface

Screens: loading, main menu, mode select, how to play, settings, shop, upgrades, pause, intermission,
results (defeat and victory) and high scores. The shop has Weapons / Supplies / Defence tabs; the
upgrades screen covers weapon levels and the ability tree. Every button is wired: there are no
placeholder controls.

The HUD shows health, stamina, base integrity (Guard), mode, night/cycle and phase, enemies left,
coins, score, weapon + ammo + level with a reload bar, night progress, an interaction prompt, toasts
and the minimap.

## Audio

`audio/audio.ts` synthesises everything with WebAudio: a slow minor pad progression per mode with a
soft pulse and a distant bell, plus gunshots (one per weapon), reloads, hits, kills, hurt, heals,
loot, coins, building, base damage, night/day transitions, boss stingers, victory and footsteps.
Music and SFX have independent gains and a mute switch; the context is only created on the first user
gesture and voices are capped so a busy wave cannot pile up nodes.

## Persistence

`core/storage.ts` keeps `{ highScores, bestNight, runs, kills, settings }` under the key
`survival-nights:v1`, through a `Store` interface so tests use an in-memory backend. Storage failures
(private mode, quota) degrade to memory instead of throwing. `recordRun` reports whether the run set a
new high score or best night, which is what the results screen shows.

## Tests

`npm test` — 229 tests across 17 files. The SURVIVAL NIGHTS files are:

| File | Covers |
| --- | --- |
| `tests/nights-sim.test.ts` (40) | acceleration and stopping, frame-rate independence, sprint + exhaustion, wall clipping, aiming/anim state, aimed and point-blank fire, enemy pursuit and separation, damage/upgrade maths, weapon buy/equip/upgrade, abilities, supplies, base reinforce, structure placement, "a purchase never moves the player", all three modes, night clear + next night, boss spawning, night progress, day/night cycling, supply victory, final-night victory, base destruction, death, pause/resume, restart, score saving, keyboard/stick maths, weapon switching, pickups, event draining |
| `tests/nights-render.test.ts` (14) | iso projection round-trip, tile geometry, hashing, ambient tint, every tile and prop kind, ground bakes per mode, low-quality bake, sheet layout and frame indices, pose ranges, player/enemy sheets, weapon + item sprites |
| `tests/nights-ui.test.ts` (17) | HUD vitals/currency/weapon/base/prompt/toast/minimap, menu and mode cards, every menu button, shop purchase/equip and tab switching, upgrade cards, settings sliders, pause/intermission/results, screen hiding, input gating (movement, fire and reload blocked; Escape still works), stick normalisation |
| `tests/nights-phaser.test.ts` (2) | boots the real scene in jsdom on a Skia canvas, bakes textures/animations, renders a non-blank frame in all three modes |
| `tests/nights-app.test.ts` (6) | imports the real `main.ts` on top of the real `nights.html`: menu boot, run start with a live Phaser loop, pause → shop → buy → resume (time and position frozen), Zombie/Night Guard switching, pause → restart, defeat → results → score saved → play again, and the touch action buttons |

`npm run shot:nights` re-renders `docs/nights-preview.png` from the real scene.

## Files

```
survival-night/
├─ nights.html                 markup: HUD, every screen
├─ src/nights/
│  ├─ main.ts                  app: boot, frame loop, screen/run wiring, input gate
│  ├─ style.css                the whole UI skin
│  ├─ core/                    math · rng · input (keyboard/mouse/stick, gating) · storage
│  ├─ data/                    weapons · enemies · modes/abilities/structures (all balance)
│  ├─ sim/                     worldgen · path (A*) · collide · game (state machine)
│  ├─ render/                  iso (projection + ground bake) · actors (sheets) · scene (Phaser)
│  ├─ ui/                      screens · hud (+minimap)
│  └─ audio/audio.ts           WebAudio music + SFX
├─ tools/nights-harness.ts     headless Phaser harness (Skia + jsdom)
├─ tools/nights-shot.ts        preview renderer
└─ tests/nights-*.test.ts      79 tests for this game
```
