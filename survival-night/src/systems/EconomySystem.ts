import { MOON_ENERGY_PER_SECOND } from '../game/GameConfig';
import type { MatchContext } from '../game/types';

/**
 * Beds make gold, Moon Energy wells make energy. Everything is time-based:
 * income is `rate * dt` per fixed simulation step, never per rendered frame.
 */
export function tickIncome(ctx: MatchContext, dt: number): void {
  if (dt <= 0) return;
  for (const player of ctx.players) {
    if (!player.alive) continue;
    const room = ctx.world.roomById(player.roomId);
    const bedX = room.bed.x + 0.5;
    const bedY = room.bed.y + 0.5;

    const { gold, indicator } = player.bed.tick(dt);
    if (gold > 0) {
      player.gold += gold;
      player.totalGoldEarned += gold;
    }
    if (indicator > 0) ctx.effects.gold(bedX, bedY - 0.4, indicator);

    const rate = player.energyPerSecond;
    if (rate > 0) {
      player.energyPending += rate * dt;
      const whole = Math.floor(player.energyPending);
      if (whole > 0) {
        player.energyPending -= whole;
        player.energy += whole;
      }
      player.energyIndicatorTimer += dt;
      if (player.energyIndicatorTimer >= 1) {
        player.energyIndicatorTimer = 0;
        const moon = player.buildings.find((b) => b.type === 'moon');
        if (moon) {
          const value = rate >= MOON_ENERGY_PER_SECOND[1] ? 2 : 1;
          ctx.effects.energy(moon.cell.x + 0.5, moon.cell.y - 0.2, value);
        }
      }
    }
    player.clampResources();
  }
}
