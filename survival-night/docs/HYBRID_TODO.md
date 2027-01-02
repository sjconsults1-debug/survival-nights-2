# SURVIVAL NIGHTS — hybrid campaign TODO

Tick an item only when the code exists **and** a test (or a real browser check) proves it.
Last updated: this branch (`arena/3ad2f122-survival-nights-2`).

## 0. Project routing
- [x] Root `npm run dev|build|test|preview` forward to `survival-night/`
- [x] `npm run setup:full` installs root + survival-night + night-fortress
- [x] `dev:prototype` (old root `src/`) and `dev:3d` (night-fortress) stay separate
- [x] 2D top-down only; simulation separate from render/DOM; fixed 20 Hz step

## 1. Campaign data (`src/game/HybridConfig.ts`)
- [x] `MAX_NIGHTS 15`, bosses 5/10/15 (butcher / abomination / behemoth)
- [x] `duration = 38+3n`, `interval = max(.32,(1.5-.075n)/mul)`, `group = 1+floor(n/4)`,
      `maxAlive = round((16+4n)*mul)`, `hpMul = 1+.11(n-1)`, `dmgMul = 1+.06(n-1)`
- [x] Mode guard 0.9 / zombie 1.05
- [x] Unlock nights walker 1, runner 2, spitter 4, brute 6, bloater 8, wraith 11
- [x] Hazards 3 burning ground / 9 lightning / 12 blood moon, all telegraphed
- [x] Weighted night pool; bosses never appear in the pool
- [x] Six weapons with the supplied damage/rate/magazine/reload/range/cost values
- [x] Station levels: damage ×(1+.28(L−1)), rate ×(1+.07(L−1)) applied to the
      cooldown, range ×(1+.04(L−1)), upgrade prices 45/85/145/230

## 2. Horde architecture
- [x] `Enemy` entity (`src/entities/Enemy.ts`) with per-archetype stats, burn, phases
- [x] `WaveDirector` (`src/systems/WaveDirector.ts`): deterministic start, injectable
      RNG, group beats, alive cap, boss exactly once, halt on defeat
- [x] `MatchContext` has `enemies[]`, `waves`, `projectiles`, `night` — no `monster`
- [x] `MonsterAI`/`DreamHunter` deleted; every consumer (Match, CombatSystem,
      BuildingSystem rewards, BotBrain, Collision, PlayScene, HUD, tests) migrated
- [x] Deleting enemies iterates a copy; rewards paid exactly once (`Enemy.rewarded`)
- [x] No spawns after night end / victory / defeat; dawn clears stragglers
- [x] Boss spawns exactly once per boss night; HUD/boss bar shows its HP

## 3. Weapon stations
- [x] Six station types placeable/upgradable through the existing build system
- [x] Automatic fire only; no manual aim/fire anywhere
- [x] Per-station magazine, automatic reload, manual reload button (never wakes the human)
- [x] Pooled projectiles with TTL, per-kind speed/size, muzzle flash on fire only
- [x] LOS: walls block, intact doors block, destroyed doors pass
- [x] Shotgun 7 pellets, rifle pierce 4, flamethrower burn DoT, plasma AoE 1.9
- [x] Reload indicator + level pips data exposed (`Building.reloadProgress`, `level`)
- [ ] Bespoke station art per weapon (currently one turret sprite set + tint)

## 4. Human sleep + input
- [x] Starts asleep beside the bed (never overlapping bed collision)
- [x] Wakes only while walking; curls up on arrival / when safe and still
- [x] Buying, placing, upgrading, auto-reload and auto-fire never wake the human
- [x] Damage wakes them briefly (`wakeTimer`) then back to sleep
- [x] Sleep pose: curled lean, breath scale, closed-eye line, floating `z` (both renderers)
- [x] LMB click on a walkable tile → A* route; unreachable → message, no move
- [x] Drag steers the route at ~10 requests/second
- [x] Clicking bed / door / station opens its panel instead of moving
- [x] RMB on an empty owned-room tile opens the build menu; browser context menu suppressed
- [x] WASD/joystick cancels the mouse route
- [x] Tap-to-move and tap-object work through the same click path (mobile)
- [ ] Dedicated mobile layout pass at 375×667 (functional, not tuned)

## 5. Endings and progression
- [x] Victory only after the night-15 Behemoth dies (timer alone is not enough)
- [x] Defeat only when the human dies (bot death does not end the run)
- [x] Intermission between nights with a gold bonus and partial door repair
- [x] Game-over reports night, kills, gold, rooms surviving, bosses and score
- [x] Restart restores a clean night 1 (enemies, effects, projectiles, counters)
- [x] Campaign is winnable headlessly (15-night soak test passes)

## 6. Bots
- [x] Threat judged against each bot's own door, not a global monster
- [x] Bots buy pistol nests then climb the station ladder (smg → plasma)
- [x] Per-bot state machine / RNG / cooldowns / routes preserved
- [ ] Long-horde tuning: bots still over-repair instead of repositioning under heavy load
- [ ] Bot station-choice heuristics per night (currently greedy by affordability)

## 7. Rendering / HUD
- [x] Horde sprites pooled per enemy uid, tinted per archetype, boss scaled/crowned
- [x] Projectiles drawn from the simulation pool
- [x] Night clock `Night n / 15` + live horde counter + boss HP bar
- [x] Hazard zones and telegraphs drawn
- [ ] Art pass against the supplied reference art (sprites are still tinted hunter silhouettes)
- [ ] Per-enemy sprite sheets/animation sets

## 8. Verification
- [x] `npx tsc --noEmit` clean
- [x] `npx vitest run` → 264 tests / 19 files
- [x] `npm run build` (root forwards to survival-night)
- [x] Headless 15-night campaign soak (no NaN, capped arrays)
- [x] Phaser frame capture (`docs/horde-preview.png`) shows horde + sleep marks
- [ ] Manual browser pass at 1280×720 / 1920×1080 / 375×667
- [ ] Offline check with DevTools network throttled (assets are all local; needs a recorded run)
