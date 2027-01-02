/**
 * Persistence: high scores, settings and lifetime stats. Everything goes through
 * a `Store` so tests can use an in-memory backend and Node never touches the DOM.
 */

export type ModeId = 'lone' | 'zombie' | 'guard';

export interface Settings {
  /** 0..1 */
  music: number;
  /** 0..1 */
  sfx: number;
  /** 'high' | 'low' — low drops fog, shadows and particles. */
  quality: 'high' | 'low';
  /** Show/hide the on-screen touch controls. */
  touch: boolean;
}

export interface Progress {
  version: number;
  highScores: Record<ModeId, number>;
  bestNight: Record<ModeId, number>;
  runs: number;
  kills: number;
  settings: Settings;
}

export interface Store {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const STORAGE_KEY = 'survival-nights:v1';

export const defaultSettings = (): Settings => ({ music: 0.5, sfx: 0.7, quality: 'high', touch: true });

export const defaultProgress = (): Progress => ({
  version: 1,
  highScores: { lone: 0, zombie: 0, guard: 0 },
  bestNight: { lone: 0, zombie: 0, guard: 0 },
  runs: 0,
  kills: 0,
  settings: defaultSettings(),
});

/** In-memory store, used by tests and as a fallback when storage is blocked. */
export function memoryStore(seed: Record<string, string> = {}): Store {
  const map = new Map(Object.entries(seed));
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

/** localStorage when available, memory otherwise (private mode, file://, Node). */
export function browserStore(): Store {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = '__sn_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return {
        get: (key) => localStorage.getItem(key),
        set: (key, value) => localStorage.setItem(key, value),
        remove: (key) => localStorage.removeItem(key),
      };
    }
  } catch {
    /* fall through to memory */
  }
  return memoryStore();
}

const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export function loadProgress(store: Store): Progress {
  const base = defaultProgress();
  const raw = store.get(STORAGE_KEY);
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<Progress> & { settings?: Partial<Settings> };
    return {
      version: base.version,
      highScores: {
        lone: num(parsed.highScores?.lone),
        zombie: num(parsed.highScores?.zombie),
        guard: num(parsed.highScores?.guard),
      },
      bestNight: {
        lone: num(parsed.bestNight?.lone),
        zombie: num(parsed.bestNight?.zombie),
        guard: num(parsed.bestNight?.guard),
      },
      runs: num(parsed.runs),
      kills: num(parsed.kills),
      settings: {
        music: Math.min(1, Math.max(0, num(parsed.settings?.music, base.settings.music))),
        sfx: Math.min(1, Math.max(0, num(parsed.settings?.sfx, base.settings.sfx))),
        quality: parsed.settings?.quality === 'low' ? 'low' : 'high',
        touch: parsed.settings?.touch !== false,
      },
    };
  } catch {
    return base;
  }
}

export function saveProgress(store: Store, progress: Progress): void {
  try {
    store.set(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    /* storage full or blocked: the run simply is not persisted */
  }
}

/**
 * Records a finished run. Returns the updated progress plus what changed, so the
 * game-over screen can say "new high score" without re-reading storage.
 */
export function recordRun(
  store: Store,
  progress: Progress,
  result: { mode: ModeId; score: number; night: number; kills: number; victory: boolean },
): { progress: Progress; newHighScore: boolean; newBestNight: boolean } {
  const newHighScore = result.score > progress.highScores[result.mode];
  const newBestNight = result.night > progress.bestNight[result.mode];
  const next: Progress = {
    ...progress,
    runs: progress.runs + 1,
    kills: progress.kills + Math.max(0, result.kills),
    highScores: {
      ...progress.highScores,
      [result.mode]: Math.max(progress.highScores[result.mode], Math.round(result.score)),
    },
    bestNight: {
      ...progress.bestNight,
      [result.mode]: Math.max(progress.bestNight[result.mode], result.night),
    },
  };
  saveProgress(store, next);
  return { progress: next, newHighScore, newBestNight };
}

export function saveSettings(store: Store, progress: Progress, settings: Settings): Progress {
  const next = { ...progress, settings };
  saveProgress(store, next);
  return next;
}
