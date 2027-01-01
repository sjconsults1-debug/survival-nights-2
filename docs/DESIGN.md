# Survival Nights — design & technical blueprint (implementation notes)

This document turns the *Survival Night: Room Escape* development blueprint into a concrete,
buildable vertical slice, and records what exists in this repository today. It is written so
the same systems can be ported to Unity for the eventual mobile release.

Status legend: **[built]** ships in this prototype · **[next]** specced but not built ·
**[later]** monetisation/live-ops scope.

---

## 1. Reference and positioning

The reference game (HIGAME / Apus Media) is a free-to-play portrait mobile game where you
claim a room in a haunted house, sleep to earn gold, and spend it on a door, a bed, turrets
and traps before waves of monsters break in. The business model is ads + IAP, and its most
reviewed weakness is ad pressure and shallow mid-game depth.

Our adaptation keeps the loop and the readability of a one-thumb portrait game, and adds
three things the reference does not do well:

1. **Two doors, one integrity pool.** Monsters route to the nearest entrance, so defence
   placement is a real decision rather than "stack everything by the door".
2. **A visible economy trade-off.** Sleeping multiplies income but blocks building, and the
   wave timer keeps running — the core tension is a button, not a menu.
3. **Honest telegraphed difficulty.** Wave composition, boss cadence and per-wave scaling
   live in one data module and are covered by a headless balance simulation.

---

## 2. Why a browser prototype

The blueprint describes a Unity/C# mobile build. Shipping that here is impossible (no Unity
licence, no device build pipeline, no asset budget). A TypeScript prototype running on Canvas
2D validates the parts of the plan that are expensive to change later — loop pacing, economy
curves, placement readability, wave difficulty — at a fraction of the cost, and it can be
played immediately from a link.

Everything that is *game logic* is engine-agnostic: pure functions and plain objects, no DOM.
The port map in §14 shows how each module becomes a Unity system.

---

## 3. Core loop and session flow

```
TITLE ─start─▶ BUILD PHASE ─timer/START─▶ WAVE PHASE ─all monsters dead─▶ BUILD PHASE …
                    │                          │
                    └──────── door integrity 0 ─┴─▶ GAME OVER ─retry─▶ TITLE / BUILD
```

**Build phase** — 30 s at wave 1, −0.9 s per wave, floor 18 s.
The player can sleep (2.6× income, no building), spend gold, and start the wave early for a
bonus equal to `1.5 × seconds remaining`. When the timer expires the wave starts on its own.

**Wave phase** — monsters spawn on a per-wave schedule from four vents, path to the nearest
door, and chew through the shared door integrity. Turrets and traps fire automatically. The
phase ends when the spawn queue is empty and no monsters remain, which pays
`28 + 11 × wave` gold, restores 4 % door HP, damages the teammate rooms, and returns to build.

**Game over** — door integrity reaches zero. The run's wave and kills are written to
`localStorage`, and the best-wave record is shown on the title screen.

**Session length** — the greedy bot reaches wave 11 in roughly 8–10 minutes of wall clock.
That is a deliberate "one bus ride" run length for the genre.

---

## 4. Level layout

```
###########
#P.......P#     P  monster vent      S  turret slot
#.........#     t  trap slot         D  door
#...ttt...#     B  bed
#.###D###.#
#.#S.S.S#.#     room interior: 5 × 4 tiles
#.#S.B.S#.#     two doors on the north and south wall
#.#.....#.#     one shared integrity pool
#.#S.S.S#.#
#.###D###.#
#...ttt...#
#.........#
#.........#
#P.......P#
###########
```

**Why two doors.** With a single door, every monster converges on one tile, so only the slots
adjacent to that door matter and the rest feel like traps for new players (this was observed
in the first playable iteration : building five turrets on the "wrong" side lost wave 1).
Two doors split the horde, give every wall slot a front, and create a legible decision:
fortify north, fortify south, or balance.

**Pathfinding.** A breadth-first flow field is baked once from both doors (`map.ts`), so each
monster reads one integer per frame instead of running A*. Tiles are 48 px; movement is
continuous with a per-monster lateral lane offset (±0.17 tiles) so hordes fan out instead of
stacking. Flying wraiths ignore traps but still follow the same path.

**Placement.** Turrets live in eight wall-adjacent interior slots; traps live in the six
corridor plates directly outside the doors. Empty slots pulse during the build phase, and a
selection draws the turret's range circle.

---

## 5. Economy and balance

All numbers live in `src/game/economy.ts` and are unit-tested.

| System | Formula | Notes |
| --- | --- | --- |
| Bed income | `3.4 × 1.42^(level−1)` g/s | asleep ×2.6, awake ×0.18 |
| Bed upgrade | `55 × 1.48^(level−1)` | 10 levels |
| Door HP | `280 + 190·l + 55·l²` | l = level − 1 |
| Door upgrade | `70 × 1.5^(level−1)` | heals by the HP gained |
| Repair | `missing HP / 2.2` gold | partial repairs allowed |
| Turret stats | `dmg × 1.34^l`, `interval × 0.965^l`, `range + 0.05·l` | 10 levels, chip shows damage |
| Turret upgrade | `cost × 0.85 × 1.52^(level−1)` | |
| Sell | 65 % of everything invested | refunds, not a tax trap |
| Enemy HP | `base × growth^(wave−1)` | growth 1.16–1.22 by archetype |
| Enemy damage | `base × (1 + min(1.4, 0.045·(wave−1)))` | |
| Wave reward | `28 + 11·wave` | plus kill gold |

**Starting gold 80**, enough for one turret plus a trap, or a door upgrade.

**Sinks vs faucets.** Faucets: sleep income, kills, wave clears, early-start bonus. Sinks:
turrets, traps, upgrades, repairs, ally reinforcement. Because the bed is the main faucet and
sleeping costs build time, the economy is self-limiting: the player cannot bank income and
build at the same time, and the wave timer refuses to wait.

**Balance harness.** `src/game/balance.test.ts` runs the real simulation with a greedy bot
that sleeps to a gold target, alternates turrets between the north and south front, keeps the
door one level ahead of the wave, then starts the wave. Current result: **wave 11**, with the
door untouched until wave 6 and the first real danger at wave 9. A sleeping-only control run
dies by wave 4. Both are asserted, so tuning changes cannot silently trivialise or brick the
game.

**Tuning knobs, in order of impact:** `ENEMIES[*].hpGrowth`, wave count
(`3 + 1.7·wave`), `BUILD_TIME_BASE`, `BED.incomeGrowth`, door `hpPerGold`.

---

## 6. Defensive roster

| Turret | Cost | Unlock | Role |
| --- | --- | --- | --- |
| Nailgun | 45 | wave 1 | Cheap sustained single target; the default backbone |
| Boom Cannon | 95 | wave 2 | Slow splash, punishes clumped hordes |
| Cryo Sprayer | 75 | wave 3 | 45 %+ slow, sets up traps and cannons |
| Tesla Coil | 140 | wave 5 | Chains to 3+ targets, scales with crowd density |

| Trap | Cost | Unlock | Role |
| --- | --- | --- | --- |
| Spike Plate | 40 | wave 1 | Direct damage on every monster crossing the tile |
| Shock Floor | 70 | wave 3 | Damage + 40 % slow, combos with Cryo and Cannon |

Targeting prefers the monster closest to a door (flow-field distance), not the closest to the
turret, so turrets behave defensively without extra micro-management. All turrets can hit
flying monsters; traps cannot.

---

## 7. Monster roster and AI

| Monster | HP | Speed | Door DPS | Notes |
| --- | --- | --- | --- | --- |
| Shambler | 38 | 36 px/s | 9 | Bread and butter |
| Stalker | 22 | 64 px/s | 6 | Fast, ignores slow resistance |
| Brute | 135 | 24 px/s | 24 | Introduced wave 3, tanky |
| Wraith | 60 | 46 px/s | 11 | Wave 4+, flies over traps |
| Devourer | 780 | 19 px/s | 48 | Boss every 5th wave |

Behaviour is a two-state machine: **advance** along the flow field, then **attack** once the
monster steps onto a door tile. Attackers park around the door on a deterministic offset ring
so a horde reads as a crowd rather than one sprite. A boss kill adds a screen shake and a
toast; the boss spawns with a longer gap so it lands as a wave climax.

The "monsters level up over time" fantasy is implemented as per-wave HP/DPS scaling with a
visible `Lv.N` label above every health bar.

---

## 8. Teammates (the co-op fantasy, offline)

Four survivor cards sit above the board. Each wave after the first, every living teammate
loses `9 + 2.4·wave` HP (±40 % variance). A fallen teammate is removed from the strip and
permanently buffs monster HP by 12 % for the rest of the run. The player can reinforce a
living teammate for 55 gold (+40 HP) or revive a fallen one for 200 gold.

This delivers the reference game's "if their rooms fall, the monster grows stronger" promise
without a backend — the difficulty curve is the social pressure. **[next]** Async house state
(Firebase/PlayFab) where friends' real outcomes drive the buff.

---

## 9. Persistence and meta

Built: best wave, total kills, runs, best gold and sound preference in `localStorage`; the
title screen shows the record and the game-over screen flags a new best.

**[next]** Meta-progression between runs: survivor rank XP from waves cleared, permanent
unlocks for the Coil and Shock trap, cosmetic room skins, daily challenge seed. Keep meta
power small (≤15 % swing) so the run itself stays the skill test.

---

## 10. UI/UX and controls

Portrait, one-thumb, information at the edges of the board:

- **Header** — night number, gold with live income rate, pause.
- **Teammate strip** — avatars, HP bars, tap to reinforce.
- **Board** — tap slots/furniture/corridor plates to build and inspect; range ring and
  pulsing build affordances; monsters show level and HP.
- **Dock** — build timer, door integrity, then four buttons: bed (upgrade), door
  (repair/upgrade), sleep toggle, start wave.
- **Contextual panel** — bottom sheet with costs, stats, upgrade/sell.
- **Banners** — `SURVIVAL STARTS NOW`, `MONSTER INCOMING`, `DESTROY THE MONSTER`,
  `BUILD. UPGRADE. PROSPER.` and `BE LAST TO SURVIVE` on the same beats as the reference.
- **Dynamic hint line** replaces a scripted tutorial: it teaches sleeping, the first turret,
  the first trap, then door upgrades, and disappears once the player is self-sufficient.

Overlays lock the dock (`#stage.locked`) so the title, pause and game-over screens cannot be
clicked through. Input is `pointerdown` only (no hover, no double-tap zoom) and the canvas is
letterboxed with hit-testing that mirrors the render transform.

Accessibility: ≥44 px tap targets, contrast-checked text, no colour-only state (affordability
uses opacity and the cost number, not just green), and `prefers-reduced-motion` would be the
next pass for shake and flash effects.

---

## 11. Audio

All sound is synthesised at runtime (`src/audio/sfx.ts`) so there are no assets: UI clicks,
build, coin, nailgun, cannon, zap, cryo hiss, hit, door thud, wave horn, wave-clear arpeggio,
level-up, defeat and the teammate alarm. Identical sounds are throttled (45–260 ms depending
on type) and the master gain is persisted with the save. In production this is replaced by a
licensed SFX library plus one or two loopable horror beds.

---

## 12. Technical architecture

```
Game (simulation) ──events──▶ main.ts ──▶ Hud (DOM) + Sfx (WebAudio)
        ▲                        │
        └──── Renderer ◀─────────┘   (reads state only)
```

- **Fixed-ish timestep** — `Game.update(dt)` clamps dt to 50 ms; all timers use seconds.
- **Pure economy module** — every cost/curve is a function, so balance changes are one file
  and are covered by tests.
- **Static bake** — the floor plan (bricks, tiles, blood, props, room light) is rendered once
  into an offscreen canvas at 2× and blitted per frame; only doors, traps, turrets, monsters,
  beams, particles, floaters and glows are dynamic.
- **Budgets** — particle cap 420, floater cap 70, beam cap 90, DPR capped at 2.5. The board is
  11 × 15 tiles, so a full wave is a few dozen sprites.
- **Audio** — one `AudioContext`, oscillators and noise buffers only; unlocked on first input.
- **Save** — defensive `localStorage` wrapper that survives blocked storage.
- **Tooling** — `tools/canvas-svg.ts` records Canvas 2D calls into SVG and `tools/preview.ts`
  rasterises real frames with resvg, which is how `docs/preview-*.png` are produced without a
  browser.

---

## 13. Testing and QA

Automated today (`npm test`, 16 tests):

- **Map/pathfinding** — rectangular geometry, slot/door/spawn counts, walkability, flow field
  reachability from every vent.
- **Economy** — monotonic curves, repair maths, scaling behaviour, deterministic wave
  composition, boss cadence.
- **Balance simulation** — greedy bot reaches a sane wave count; sleeping-only dies early.
- **HUD (jsdom)** — paints a frame, opens the palette, builds a turret and a trap, sleeps and
  wakes, upgrades/repairs the door, shows the game-over screen with stats, pause and mute.
- **Boot (jsdom)** — the real `main.ts` starts paused, plays after `START THE NIGHT`, builds
  from a world tap and starts a wave.

Manual QA matrix for a device build: Android 10–14 on a 2 GB low-end and a mid-range device,
iOS 15+, both aspect extremes (20:9 and 4:3 tablets), 30/60 fps, muted/airplane mode, blocked
storage, and a 30-minute soak with repeated restarts to check for leaks.

---

## 14. Unity port map

| Prototype | Unity equivalent |
| --- | --- |
| `Game` (plain TS class) | `GameManager` + `RunState` ScriptableObject |
| `economy.ts` tables | ScriptableObjects (`TurretDef`, `TrapDef`, `EnemyDef`, `WaveDef`) |
| `map.ts` ASCII grid + BFS | `RoomLayout` prefab + baked NavMesh (or the same grid flow field) |
| `FlowField` | `NavMeshAgent.SetDestination(door)` or a custom grid agent |
| `Renderer` + `art.ts` | Sprite/2.5D prefabs, Animator, particle systems |
| Event queue | C# events / `UnityEvent` / a tiny message bus |
| `Hud` DOM | uGUI + TextMeshPro, CanvasScaler set to portrait 1080×1920 |
| `Sfx` synth | AudioMixer + FMOD/Unity audio clips |
| `save.ts` | `PlayerPrefs` + cloud save |
| Balance sim test | Unity Test Framework + a headless build sim |
| `tools/canvas-svg` | Editor tooling to snapshot frames for review |

---

## 15. Analytics taxonomy (to instrument before any soft launch)

Name these events exactly, on both platforms, with a shared `run_id`:

`run_start`, `build_phase_end {wave, gold, turrets, traps}`, `turret_built {kind, slot_side}`,
`turret_upgraded {kind, level}`, `trap_built {kind}`, `door_upgraded {level, hp}`,
`door_repaired {gold, hp}`, `sleep_toggled {on, seconds}`, `wave_start {wave, manual}`,
`wave_clear {wave, seconds, door_hp, gold}`, `ally_fell {name, wave}`, `ally_reinforced`,
`game_over {wave, kills, gold, duration}`, `run_restart`, plus `ad_offer_shown` /
`ad_watched` / `iap_purchased` once monetisation exists.

Dashboards: funnel title → first wave → wave 5 → game over, retry rate, median wave reached,
sleep-seconds per wave, turret-mix per wave, gold curve against the tuned model, and
sink-to-faucet ratio.

---

## 16. Monetisation plan (not implemented)

Built to avoid the reference game's "ad wall" reputation:

- **Rewarded only, opt-in.** The "second wind" revive (one per run, 40 % door HP, shorter
  build phase) already ships as a **free** button on the death screen — in production the
  same button becomes the rewarded-ad placement, so the flow is validated before any SDK is
  added. One "double wave reward" offer per run is the second slot. No interstitials
  mid-wave, no forced ads.
- **IAP, cosmetic first.** Room skins, a character bundle, and a one-off "remove ads" SKU that
  also grants the daily reward automatically.
- **Guardrails.** Rewarded value is ≤50 % of a wave's gold; no pay-to-win stat boosts in the
  first 90 days; every offer is measured with a holdout to prove it is not cannibalising
  retention.
- **A/B candidates.** Revive at wave 5 vs wave 8, price points $0.99/$2.99/$4.99, rewarded
  placement pre-wave vs post-wave, boss-wave teaser on the title screen.

---

## 17. Roadmap after the slice

1. **Weeks 1–2** — meta-progression (rank, unlocks), per-door tuning, second room template.
2. **Weeks 3–4** — analytics + remote config, difficulty telemetry, soft-launch build.
3. **Weeks 5–8** — asset production: hand-drawn 2D monsters and rooms replacing procedural
   art, final UI kit, music beds, store art.
4. **Weeks 9–12** — Unity port of the validated systems, device performance pass, closed beta,
   then a staged soft launch in 2–3 English-speaking markets.

Budget and team shape follow the blueprint: a 4–6 person team, ~$140k–$220k for a 6–12 month
production, with this prototype as the scope-and-risk reduction step paid for in days rather
than months.

---

## 18. Legal and compliance notes

Original names, art and audio only; the reference game is used for mechanic study, not assets.
Any third-party asset needs a recorded licence. Since the plan includes ads/analytics, ship a
privacy policy, a GDPR consent gate for EEA, COPPA-safe defaults (no behavioural ads for
under-13 audiences, age gate), and the store-required data-safety declarations. Keep
"Escape Room" style naming clear of trademarks and avoid trade dress that mimics the
reference's key art.

---

## 19. Known limitations of this prototype

- One room template, one monster path network; variety comes from placement and wave mix.
- Door integrity is a single pool: the north door is a visual target, not an independent
  object. Per-door HP is the next iteration.
- No meta-progression, ads, IAP or analytics yet (deliberate: see §16 and §15).
- Co-op is simulated with the teammate strip, not networked.
- Procedural art is intentionally stylised; production art is a separate work-stream (§17).
