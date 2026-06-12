// Per-model generation parameters (temperature, top-p, max tokens), persisted
// to localStorage — unlike API keys these are preferences, not secrets, so they
// may survive the tab. Keyed by model id ("specific to that model").
export interface ModelSettings {
  temperature: number;
  topP: number;
  maxTokens: number;
}

// temperature 0.2 matches the editing default the app always used; topP 1 means
// "not set" (we only send top_p when the user lowers it); maxTokens 2048 was
// the previous hardcoded Anthropic cap.
export const DEFAULT_SETTINGS: ModelSettings = { temperature: 0.2, topP: 1, maxTokens: 2048 };

const KEY = 'elegantbook:modelsettings:v1';

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(hi, Math.max(lo, n));
};

// Coerce an untrusted (possibly hand-edited) stored entry into a valid one.
// These are storage-level bounds; the send path additionally clamps to each
// vendor's documented ranges (see paramLimits in providers.ts).
export function sanitizeSettings(s: unknown): ModelSettings {
  const o = (s && typeof s === 'object' ? s : {}) as Partial<ModelSettings>;
  return {
    temperature: clamp(o.temperature, 0, 2, DEFAULT_SETTINGS.temperature),
    topP: clamp(o.topP, 0.05, 1, DEFAULT_SETTINGS.topP),
    maxTokens: Math.round(clamp(o.maxTokens, 1, 65536, DEFAULT_SETTINGS.maxTokens)),
  };
}

export function loadModelSettings(): Record<string, ModelSettings> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, ModelSettings> = {};
    for (const [k, v] of Object.entries(parsed)) out[k] = sanitizeSettings(v);
    return out;
  } catch {
    return {};
  }
}

export function saveModelSettings(map: Record<string, ModelSettings>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable — settings stay in memory */
  }
}

export function getSettings(map: Record<string, ModelSettings>, modelId: string): ModelSettings {
  return map[modelId] ?? DEFAULT_SETTINGS;
}
