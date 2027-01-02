/** Lightweight, data-only visual effects: the renderer turns them into pixels. */

export type EffectKind =
  | 'gold'
  | 'energy'
  | 'damage'
  | 'hit'
  | 'shield'
  | 'repair'
  | 'build'
  | 'projectile'
  | 'death'
  | 'levelup'
  | 'cast'
  | 'burn'
  | 'blink'
  | 'explode'
  | 'muzzle'
  | 'enemyHit'
  | 'text';

export interface Effect {
  kind: EffectKind;
  /** World position in tile units. */
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  text?: string;
  colour?: string;
  age: number;
  life: number;
  radius?: number;
}

export class Effects {
  readonly list: Effect[] = [];
  private readonly max = 260;

  add(effect: Omit<Effect, 'age'> & { age?: number }): void {
    this.list.push({ age: 0, ...effect });
    if (this.list.length > this.max) this.list.splice(0, this.list.length - this.max);
  }

  gold(x: number, y: number, value: number): void {
    this.add({ kind: 'gold', x, y, text: `+${Math.round(value)}`, life: 1.1 });
  }

  energy(x: number, y: number, value: number): void {
    this.add({ kind: 'energy', x, y, text: `+${Math.round(value)}`, life: 1.1 });
  }

  damage(x: number, y: number, value: number): void {
    this.add({ kind: 'damage', x, y, text: `-${Math.max(1, Math.round(value))}`, life: 0.9 });
  }

  text(x: number, y: number, text: string, life = 1.4): void {
    this.add({ kind: 'text', x, y, text, life });
  }

  burst(kind: EffectKind, x: number, y: number, radius = 0.6, life = 0.45): void {
    this.add({ kind, x, y, radius, life });
  }

  projectile(fromX: number, fromY: number, toX: number, toY: number): void {
    this.add({ kind: 'projectile', x: fromX, y: fromY, tx: toX, ty: toY, life: 0.16 });
  }

  /** Short muzzle flash at the barrel, along `angle` radians. */
  muzzle(x: number, y: number, angle: number): void {
    this.add({ kind: 'muzzle', x, y, tx: x + Math.cos(angle) * 0.4, ty: y + Math.sin(angle) * 0.4, life: 0.09 });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const effect = this.list[i];
      effect.age += dt;
      if (effect.age >= effect.life) this.list.splice(i, 1);
    }
  }

  clear(): void {
    this.list.length = 0;
  }
}
