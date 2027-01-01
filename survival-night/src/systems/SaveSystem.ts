/**
 * Local-only persistence: settings and lifetime records. No accounts, no
 * network. Every access is guarded so a locked-down browser cannot crash the
 * game.
 */

export type Quality = 'low' | 'medium' | 'high';

import type { Difficulty } from '../game/GameConfig';
import { DIFFICULTIES } from '../game/GameConfig';

export interface Settings {
  music: number;
  sfx: number;
  muted: boolean;
  quality: Quality;
  /** Bot skill level chosen in the lobby. */
  difficulty: Difficulty;
}

export interface Records {
  matches: number;
  wins: number;
  bestSurvivalSeconds: number;
  bestMonstersFelled: number;
}

export const DEFAULT_SETTINGS: Settings = {
  music: 0.5,
  sfx: 0.7,
  muted: false,
  quality: 'high',
  difficulty: 'medium',
};
export const DEFAULT_RECORDS: Records = { matches: 0, wins: 0, bestSurvivalSeconds: 0, bestMonstersFelled: 0 };

const SETTINGS_KEY = 'survival-night.settings.v1';
const RECORDS_KEY = 'survival-night.records.v1';

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const probe = '__sn_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  const store = storage();
  if (!store) return { ...DEFAULT_SETTINGS };
  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      music: clamp01(parsed.music ?? DEFAULT_SETTINGS.music),
      sfx: clamp01(parsed.sfx ?? DEFAULT_SETTINGS.sfx),
      muted: Boolean(parsed.muted),
      quality: parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
        ? parsed.quality
        : DEFAULT_SETTINGS.quality,
      difficulty:
        parsed.difficulty && parsed.difficulty in DIFFICULTIES
          ? (parsed.difficulty as Difficulty)
          : DEFAULT_SETTINGS.difficulty,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage full or blocked — settings are a nicety, never fatal */
  }
}

export function loadRecords(): Records {
  const store = storage();
  if (!store) return { ...DEFAULT_RECORDS };
  try {
    const raw = store.getItem(RECORDS_KEY);
    if (!raw) return { ...DEFAULT_RECORDS };
    const parsed = JSON.parse(raw) as Partial<Records>;
    return {
      matches: Number(parsed.matches) || 0,
      wins: Number(parsed.wins) || 0,
      bestSurvivalSeconds: Number(parsed.bestSurvivalSeconds) || 0,
      bestMonstersFelled: Number(parsed.bestMonstersFelled) || 0,
    };
  } catch {
    return { ...DEFAULT_RECORDS };
  }
}

export function recordMatch(result: {
  victory: boolean;
  survivalSeconds: number;
  monstersFelled: number;
}): Records {
  const records = loadRecords();
  const next: Records = {
    matches: records.matches + 1,
    wins: records.wins + (result.victory ? 1 : 0),
    bestSurvivalSeconds: Math.max(records.bestSurvivalSeconds, Math.round(result.survivalSeconds)),
    bestMonstersFelled: Math.max(records.bestMonstersFelled, result.monstersFelled),
  };
  const store = storage();
  if (store) {
    try {
      store.setItem(RECORDS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

export function resetProgress(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(SETTINGS_KEY);
    store.removeItem(RECORDS_KEY);
  } catch {
    /* ignore */
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
