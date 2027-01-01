/**
 * The nine-mission tutorial from spec §17. Every mission is checked against
 * real game state — nothing is marked complete by a script or a timer.
 */

import type { Player } from '../entities/Player';
import type { MatchContext } from '../game/types';

export interface MissionDef {
  id: number;
  title: string;
  hint: string;
  check: (ctx: MatchContext, player: Player) => boolean;
}

export const MISSIONS: MissionDef[] = [
  {
    id: 1,
    title: 'Inspect your bed',
    hint: 'Tap your bed to see what it earns.',
    check: (_ctx, player) => player.bedInspected,
  },
  {
    id: 2,
    title: 'Upgrade the Iron Door',
    hint: 'Tap your door and upgrade it — better beds need door levels.',
    check: (_ctx, player) => player.door.level >= 2,
  },
  {
    id: 3,
    title: 'Upgrade the Damp Cot',
    hint: 'Now open your bed and upgrade it to a Rusty Cot.',
    check: (_ctx, player) => player.bed.level >= 2,
  },
  {
    id: 4,
    title: 'Build the first Ballista',
    hint: 'Pick a free tile in your room and build a Ballista I.',
    check: (_ctx, player) => player.countOf('ballista') >= 1,
  },
  {
    id: 5,
    title: 'Upgrade the Torn Bed',
    hint: 'Bed III also needs door level 2.',
    check: (_ctx, player) => player.bed.level >= 3,
  },
  {
    id: 6,
    title: 'Build two Ballista I towers',
    hint: 'Two barrels are better than one.',
    check: (_ctx, player) => player.countOf('ballista') >= 2,
  },
  {
    id: 7,
    title: 'Upgrade the Standard Bed',
    hint: 'Bed IV needs door level 3 — then keep the gold flowing.',
    check: (_ctx, player) => player.bed.level >= 4,
  },
  {
    id: 8,
    title: 'Build Moon Energy',
    hint: 'Energy powers the high-tech buildings.',
    check: (_ctx, player) => player.countOf('moon') >= 1,
  },
  {
    id: 9,
    title: 'Upgrade the Premium Comfort Bed',
    hint: 'The final bed — it needs door level 4.',
    check: (_ctx, player) => player.bed.level >= 5,
  },
];

export class Tutorial {
  index = 0;
  completed = false;

  get current(): MissionDef | null {
    return this.index < MISSIONS.length ? MISSIONS[this.index] : null;
  }

  get progress(): { done: number; total: number } {
    return { done: Math.min(this.index, MISSIONS.length), total: MISSIONS.length };
  }

  update(ctx: MatchContext, player: Player): void {
    if (!player.alive || this.index >= MISSIONS.length) return;
    const mission = MISSIONS[this.index];
    if (!mission.check(ctx, player)) return;
    this.index += 1;
    ctx.notify(`Mission ${mission.id} complete — ${mission.title}`, 'good');
    if (this.index >= MISSIONS.length) {
      this.completed = true;
      ctx.notify('Tutorial complete. Survive the night!', 'level');
    }
  }

  reset(): void {
    this.index = 0;
    this.completed = false;
  }
}
