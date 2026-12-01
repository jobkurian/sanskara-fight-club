/**
 * Core settings store. Values persist in localStorage.
 */
export interface GameSettings {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  shake: boolean;
  flash: boolean;
  muted: boolean;
}

const KEY = 'sanskara-fight-club.settings.v1';

export const defaultSettings = (): GameSettings => ({
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  voice: 0.9,
  shake: true,
  flash: true,
  muted: false,
});

export function loadSettings(): GameSettings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      master: clamp01(parsed.master ?? base.master),
      music: clamp01(parsed.music ?? base.music),
      sfx: clamp01(parsed.sfx ?? base.sfx),
      voice: clamp01(parsed.voice ?? base.voice),
      shake: parsed.shake ?? base.shake,
      flash: parsed.flash ?? base.flash,
      muted: parsed.muted ?? base.muted,
    };
  } catch {
    return base;
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage can be blocked; settings still work for the session */
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}
