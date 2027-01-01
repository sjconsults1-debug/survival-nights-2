/** Shared types for Survival Nights. */

export interface Tile {
  x: number;
  y: number;
}

export type EnemyKind = 'walker' | 'runner' | 'brute' | 'ghost' | 'boss';

export type TurretKind = 'nailgun' | 'cannon' | 'cryo' | 'coil';

export type TrapKind = 'spikes' | 'shock';

export type Phase = 'build' | 'wave' | 'gameover';

export type TileKind =
  | 'wall'
  | 'floor'
  | 'room'
  | 'door'
  | 'slot'
  | 'trapSlot'
  | 'spawn'
  | 'bed';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  dps: number;
  radius: number;
  gold: number;
  level: number;
  flying: boolean;
  attacking: boolean;
  slowFactor: number;
  slowUntil: number;
  hurt: number;
  bob: number;
  lane: number;
  dead: boolean;
  /** Tile the monster is currently walking toward. */
  tx: number;
  ty: number;
}

export interface Turret {
  id: number;
  kind: TurretKind;
  x: number;
  y: number;
  level: number;
  angle: number;
  cooldown: number;
  flash: number;
  shots: number;
}

export interface Trap {
  id: number;
  kind: TrapKind;
  x: number;
  y: number;
  level: number;
  cooldown: number;
  flash: number;
}

export interface Projectile {
  id: number;
  kind: 'cannon' | 'cryo';
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  splash: number;
  slowFactor: number;
  slowTime: number;
  life: number;
  targetId: number;
}

export interface Beam {
  points: number[];
  color: string;
  width: number;
  ttl: number;
  maxTtl: number;
}

export interface Floater {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  ttl: number;
  maxTtl: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
}

export interface Ally {
  name: string;
  hp: number;
  maxHp: number;
  fallen: boolean;
  hue: string;
}

export interface SpawnEntry {
  kind: EnemyKind;
  at: number;
}

export type GameEvent =
  | { type: 'banner'; text: string; sub?: string; tone: 'good' | 'bad' | 'neutral'; duration?: number }
  | { type: 'toast'; text: string; tone: 'good' | 'bad' | 'neutral' }
  | { type: 'sfx'; name: SfxName; gain?: number }
  | { type: 'gameover'; wave: number; kills: number; gold: number }
  | { type: 'waveclear'; wave: number; reward: number };

export type SfxName =
  | 'click'
  | 'build'
  | 'coin'
  | 'shoot'
  | 'cannon'
  | 'zap'
  | 'cryo'
  | 'hit'
  | 'doorHit'
  | 'waveStart'
  | 'waveClear'
  | 'levelUp'
  | 'lose'
  | 'alarm';

export interface Stats {
  kills: number;
  goldEarned: number;
  damageDealt: number;
  wavesCleared: number;
}
