/**
 * Equipment table. Every number the balance depends on lives here, so tuning the
 * game never means touching a system.
 */

export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'flamer';

export type WeaponShape = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'flamer';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  blurb: string;
  price: number;
  /** Damage per projectile, before upgrade scaling. */
  damage: number;
  /** Tiles. Bullets fade out past this range. */
  range: number;
  /** Shots per second. */
  fireRate: number;
  magSize: number;
  /** Seconds for a full magazine reload. */
  reloadTime: number;
  /** Projectiles per shot (shotgun pellets). */
  pellets: number;
  /** Radians of random spread per pellet. */
  spread: number;
  /** Tiles per second. */
  bulletSpeed: number;
  /** How many enemies a projectile can pass through. */
  pierce: number;
  /** Visual muzzle offset in tiles. */
  muzzle: number;
  shape: WeaponShape;
  colour: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    name: 'M1911 Sidearm',
    blurb: 'Reliable starter pistol. Cheap rounds, honest damage.',
    price: 0,
    damage: 24,
    range: 9,
    fireRate: 3.4,
    magSize: 12,
    reloadTime: 1.25,
    pellets: 1,
    spread: 0.03,
    bulletSpeed: 26,
    pierce: 0,
    muzzle: 0.45,
    shape: 'pistol',
    colour: '#cfd6e2',
  },
  smg: {
    id: 'smg',
    name: 'Vector-9 SMG',
    blurb: 'Spray the horde. Fast, inaccurate, hungry.',
    price: 180,
    damage: 14,
    range: 7.5,
    fireRate: 11,
    magSize: 32,
    reloadTime: 1.7,
    pellets: 1,
    spread: 0.085,
    bulletSpeed: 30,
    pierce: 0,
    muzzle: 0.42,
    shape: 'smg',
    colour: '#9fb0c8',
  },
  shotgun: {
    id: 'shotgun',
    name: 'Breacher 12g',
    blurb: 'Six pellets. Devastating at arm’s length.',
    price: 320,
    damage: 15,
    range: 5.2,
    fireRate: 1.5,
    magSize: 6,
    reloadTime: 2.3,
    pellets: 6,
    spread: 0.24,
    bulletSpeed: 22,
    pierce: 0,
    muzzle: 0.5,
    shape: 'shotgun',
    colour: '#c79a5b',
  },
  rifle: {
    id: 'rifle',
    name: 'Nightfall Rifle',
    blurb: 'Precision semi-auto with punch-through rounds.',
    price: 520,
    damage: 52,
    range: 14,
    fireRate: 2.1,
    magSize: 8,
    reloadTime: 1.9,
    pellets: 1,
    spread: 0.012,
    bulletSpeed: 44,
    pierce: 1,
    muzzle: 0.62,
    shape: 'rifle',
    colour: '#8b6b45',
  },
  flamer: {
    id: 'flamer',
    name: 'Cinder Projector',
    blurb: 'Short-range torrent that burns through a crowd.',
    price: 760,
    damage: 9,
    range: 4.2,
    fireRate: 16,
    magSize: 120,
    reloadTime: 2.8,
    pellets: 1,
    spread: 0.18,
    bulletSpeed: 12,
    pierce: 2,
    muzzle: 0.5,
    shape: 'flamer',
    colour: '#e0813c',
  },
};

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'shotgun', 'rifle', 'flamer'];

export const MAX_LEVEL = 5;

/** Cost to take a weapon from `level` to `level + 1`. */
export const upgradePrice = (weapon: WeaponDef, level: number): number =>
  Math.round((weapon.price * 0.55 + 60) * Math.pow(1.55, Math.max(0, level - 1)));

/** Stat scaling per level: +22 % damage, +6 % range, −4 % reload. */
export const levelScale = (level: number): { damage: number; range: number; reload: number } => ({
  damage: 1 + 0.22 * (Math.max(1, level) - 1),
  range: 1 + 0.06 * (Math.max(1, level) - 1),
  reload: Math.max(0.5, 1 - 0.04 * (Math.max(1, level) - 1)),
});

export interface ResolvedWeapon {
  damage: number;
  range: number;
  fireRate: number;
  magSize: number;
  reloadTime: number;
  pellets: number;
  spread: number;
  bulletSpeed: number;
  pierce: number;
}

/** Final numbers for a weapon at a level, with the player's damage upgrade applied. */
export function weaponStats(id: WeaponId, level: number, damageBonus = 0): ResolvedWeapon {
  const def = WEAPONS[id];
  const scale = levelScale(level);
  return {
    damage: def.damage * scale.damage * (1 + damageBonus),
    range: def.range * scale.range,
    fireRate: def.fireRate,
    magSize: def.magSize,
    reloadTime: def.reloadTime * scale.reload,
    pellets: def.pellets,
    spread: def.spread,
    bulletSpeed: def.bulletSpeed,
    pierce: def.pierce,
  };
}

/** Which weapon ids are affordable and which are owned, for the shop UI. */
export function shopRows(
  owned: Record<WeaponId, boolean>,
  coins: number,
): { id: WeaponId; def: WeaponDef; owned: boolean; affordable: boolean }[] {
  return WEAPON_ORDER.map((id) => ({
    id,
    def: WEAPONS[id],
    owned: Boolean(owned[id]),
    affordable: coins >= WEAPONS[id].price,
  }));
}
