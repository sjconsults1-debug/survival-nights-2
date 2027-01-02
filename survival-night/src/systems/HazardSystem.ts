/**
 * Night hazards: burning ground (night 3), lightning (night 9) and the ambient
 * blood moon (night 12).
 *
 * Every damaging hazard is telegraphed: the zone appears, a warning ring pulses
 * for `telegraph` seconds, and only then does it bite. Nothing here can kill a
 * survivor without a visible warning first.
 */

import type { HazardDef } from '../game/HybridConfig';
import type { MatchContext } from '../game/types';
import type { Rng } from '../game/rng';

export interface HazardZone {
  id: number;
  kind: 'burning' | 'lightning';
  x: number;
  y: number;
  radius: number;
  damage: number;
  /** Seconds of warning left before it can hurt anyone. */
  telegraph: number;
  /** Seconds of active danger left. */
  remaining: number;
  /** Time until the next damage tick while active. */
  tick: number;
}

let nextZoneId = 1;

export function resetHazardIds(): void {
  nextZoneId = 1;
}

export const HAZARD_TICK = 0.45;
export const HAZARD_ACTIVE = 2.2;

/**
 * Create a telegraphed zone on a random floor tile near a living survivor.
 * Returns null when there is nowhere legal to put it.
 */
export function spawnHazardZone(
  ctx: MatchContext,
  def: HazardDef,
  zones: HazardZone[],
  rng: Rng,
): HazardZone | null {
  if (def.id === 'bloodmoon') return null;
  const alive = ctx.players.filter((player) => player.alive);
  if (alive.length === 0) return null;
  const anchor = alive[Math.floor(rng() * alive.length) % alive.length];
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const x = Math.floor(anchor.x + (rng() - 0.5) * 6);
    const y = Math.floor(anchor.y + (rng() - 0.5) * 6);
    if (!ctx.world.isFloor(x, y)) continue;
    const zone: HazardZone = {
      id: nextZoneId++,
      kind: def.id === 'lightning' ? 'lightning' : 'burning',
      x: x + 0.5,
      y: y + 0.5,
      radius: def.radius,
      damage: def.damage,
      telegraph: def.telegraph,
      remaining: HAZARD_ACTIVE,
      tick: 0,
    };
    zones.push(zone);
    if (zones.length > 12) zones.shift();
    return zone;
  }
  return null;
}

/** Advance every zone. Damage only lands after the telegraph has expired. */
export function tickHazards(ctx: MatchContext, zones: HazardZone[], dt: number): void {
  for (let i = zones.length - 1; i >= 0; i -= 1) {
    const zone = zones[i];
    if (zone.telegraph > 0) {
      const before = zone.telegraph;
      zone.telegraph = Math.max(0, zone.telegraph - dt);
      // Spill the leftover step into the active phase so a hazard that becomes
      // live this tick can actually bite this tick.
      const spill = dt - before;
      if (zone.telegraph > 0 || spill <= 0) continue;
      dt = spill;
    }
    zone.remaining -= dt;
    zone.tick -= dt;
    if (zone.tick <= 0) {
      zone.tick = HAZARD_TICK;
      for (const player of ctx.players) {
        if (!player.alive) continue;
        if (Math.hypot(player.x - zone.x, player.y - zone.y) > zone.radius) continue;
        player.health -= zone.damage * (HAZARD_TICK / HAZARD_ACTIVE) * 1.6;
        player.hitFlash = 0.3;
        player.wakeTimer = Math.max(player.wakeTimer, 0.8);
        player.sleeping = false;
        player.sleepReason = 'hurt';
        ctx.effects.damage(player.x, player.y - 0.6, zone.damage * 0.4);
        player.clampResources();
        if (player.health <= 0) ctx.eliminate(player, `killed by ${zone.kind === 'burning' ? 'burning ground' : 'lightning'}`);
      }
    }
    if (zone.remaining <= 0) zones.splice(i, 1);
  }
}

/** True while a zone is still only a warning (used by the renderer/tests). */
export function isTelegraphing(zone: HazardZone): boolean {
  return zone.telegraph > 0;
}
