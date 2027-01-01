/** Persistent profile: a handful of numbers plus the sound preference. */

const KEY = 'survival-nights.save.v1';

export interface SaveData {
  bestWave: number;
  totalKills: number;
  runs: number;
  bestGold: number;
  muted: boolean;
  seenIntro: boolean;
}

const DEFAULTS: SaveData = {
  bestWave: 0,
  totalKills: 0,
  runs: 0,
  bestGold: 0,
  muted: false,
  seenIntro: false,
};

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      bestWave: Number(parsed.bestWave) || 0,
      totalKills: Number(parsed.totalKills) || 0,
      runs: Number(parsed.runs) || 0,
      bestGold: Number(parsed.bestGold) || 0,
      muted: Boolean(parsed.muted),
      seenIntro: Boolean(parsed.seenIntro),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage can be blocked — the game still runs without persistence */
  }
}
