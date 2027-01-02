# SURVIVAL NIGHTS — hybrid campaign

The room-defence game (`/index.html`) rebuilt as the hybrid brief describes it: six survivors, six
rooms, a **15-night horde**, six **automatic weapon stations**, bosses on nights 5 / 10 / 15, and a
human who **sleeps unless walking**.

Everything below was produced in this repository. Balance data lives in one file
(`src/game/HybridConfig.ts`); simulation never touches the DOM or Phaser, and the fixed step is
20 Hz (`SIM_STEP`).

## What changed, in one screen

| Old (single hunter) | Now (horde campaign) |
| --- | --- |
| `Match.monster: DreamHunter` | `Match.enemies: Enemy[]` + `Match.waves: WaveDirector` |
| `systems/MonsterAI.ts` | `systems/EnemyAI.ts` (archetypes: melee, ranged, explode, blink, boss) |
| one hunter that levels up and escapes | 9 enemy types, night curve `1 + 0.11(n-1)` HP / `1 + 0.06(n-1)` damage |
| dawn after 420 s = win | 15 nights, `38 + 3n` seconds each, bosses gate progression |
| turrets fire hitscan bolts | six stations fire **pooled projectiles** with magazines and reloads |
| human always "idle" | human sleeps; pose, breath and `z` while stationary, walks only on input |
| click a room tile = build menu | LMB walks (A* route), RMB builds, objects open panels |

## Campaign (`src/game/HybridConfig.ts`)

```
duration  = 38 + 3n
interval  = max(0.32, (1.5 - 0.075n) / modeMul)
group     = 1 + floor(n / 4)
maxAlive  = round((16 + 4n) * modeMul)
hpMul     = 1 + 0.11 (n - 1)
dmgMul    = 1 + 0.06 (n - 1)
modeMul   = guard 0.9 · zombie 1.05 · lone 1
```

* Bosses: night 5 **Butcher**, 10 **Abomination**, 15 **Behemoth**. Bosses never appear in the pool.
* Unlocks: walker 1, runner 2, spitter 4, brute 6, bloater 8, wraith 11. Weighted pool, later nights
  lean on the tougher half.
* Hazards: night 3 burning ground, night 9 lightning (both telegraphed before they can hurt anyone),
  night 12 blood moon (ambient +15 % speed/damage, warned up front).

## Weapon stations

| Station | dmg | rate (s) | mag | reload | range | speed | cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pistol Nest | 20 | 0.26 | 12 | 0.95 | 12 | 16 | 0 |
| SMG Nest | 12 | 0.075 | 34 | 1.4 | 11 | 18 | 120 |
| Shotgun Nest | 15 | 0.72 | 6 | 1.7 | 7 | 14 | 200 |
| Marksman Rifle | 52 | 0.36 | 10 | 1.6 | 16 | 26 | 320 |
| Flamethrower | 7 | 0.045 | 110 | 2.1 | 4.6 | 7 | 460 |
| Plasma Cannon | 95 | 0.62 | 8 | 1.9 | 13 | 11 | 700 |

* Shotgun: 7 pellets with spread · Rifle: pierce 4 · Flame: burn 9 dps for 2.4 s · Plasma: 1.9-tile AoE.
* Five levels: damage ×(1 + .28(L−1)), fire rate ×(1 + .07(L−1)) applied to the **cooldown**,
  range ×(1 + .04(L−1)); upgrade prices 45 / 85 / 145 / 230.
* Every station owns its magazine and reload timer, fires automatically, and needs line of fire
  (walls block, intact doors block, destroyed doors pass).
* The survivor never aims, fires or reloads — those actions animate the station.

## Human sleep + input

* Spawns curled up **beside** the bed; never overlapping its collision.
* `Player.sleeping` is authoritative simulation state, recomputed every step:
  `moving → awake`, `hurt → awake for 0.6 s`, otherwise asleep.
* Buying, placing, upgrading, auto-reload and automatic fire never touch `sleeping`.
  Tests assert this directly (`tests/hybrid-match.test.ts`).
* Pose: curled lean + breath scale + closed-eye line + floating `z`, in both the Canvas renderer and
  the Phaser scene.
* LMB: `Match.setRoute(cell)` plots A* through floor, the survivor's own open doorway and around
  furniture. Unreachable → notification, no movement. Drag re-plots at ~10 requests/s.
* RMB on an empty buildable tile of your own room opens the build menu; the browser context menu is
  disabled in the scene. WASD/joystick cancels the route. Touch uses the same click path.

## Endings

* Victory **only** when the night-15 Behemoth dies; a timeout on a boss night keeps the fight going.
* Defeat when the human dies (bots dying does not end the run).
* Intermission (8 s) between nights: gold bonus `40 + 12n`, doors repaired 25 %, survivors healed 20.
* Result screen: night reached, enemies killed, bosses felled, rooms surviving, gold, score, and a
  restart that returns to a clean night 1.
* Dawn clears stragglers: an enemy sealed behind a repaired door can never soft-lock the campaign
  (5 s watchdog → direct assault on the doorway → 25 s grace after dawn).

## Verification log (this branch)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npx vitest run` | **264 passed / 19 files** |
| `npm run build` (root → survival-night) | OK, `dist/index.html` + `dist/nights.html` |
| 15-night headless soak (`tests/hybrid-match.test.ts`) | reaches night 15, no NaN, arrays capped |
| Phaser frame capture | `docs/horde-preview.png` (horde + boss + sleep marks), `docs/phaser-preview.png` |
| Campaign formula tests | `tests/hybrid-config.test.ts` (19 tests) |
| Sleep / routing / nights / bosses / hazards / stations | `tests/hybrid-match.test.ts` (17 tests) |

## Known gaps (honest list)

1. **Art**: enemies reuse the hunter sprite sheet with archetype tints and scales. The supplied
   reference art has not been redrawn; that is the biggest visual gap.
2. **Manual browser pass** at 1280×720 / 1920×1080 / 375×667 is not yet recorded, and the mobile
   layout is functional rather than tuned.
3. **Offline check** is structural (no remote assets, no network calls) but not yet verified with
   DevTools throttling in this session.
4. **Bot tuning under horde load**: bots judge threat by their own door and climb the station ladder,
   but they still over-repair and do not reposition stations.
5. **Difficulty** currently scales bot skill only; the campaign curve is shared by every difficulty.
6. Station-specific art, reload/level pips in the panel (data exists, widget is textual) and
   per-enemy animation sets remain.
7. Enemy projectiles do not yet collide with other enemies; hazards only damage survivors.

## Next steps, in order

1. Redraw enemy/station sprites against the reference art (per-archetype sheets, 4 directions).
2. Browser QA pass with screenshots at the three target sizes, then the mobile layout pass.
3. Bot behaviour: repositioning under fire, station choice by night and threat, retreat thresholds.
4. Difficulty modifiers for the campaign curve (not just bot skill), plus score/loot tuning.
5. Hazard polish: burning-ground particles, lightning strikes that also hit enemies, blood-moon tint.
