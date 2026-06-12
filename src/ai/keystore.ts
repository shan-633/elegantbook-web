import { VENDORS } from './providers';
import type { ProviderId } from './providers';

// API keys are held ONLY in sessionStorage (per-tab, cleared when the tab/session
// closes) — never in localStorage, never in the persisted workspace, never sent
// anywhere except the provider's own API endpoint. Different tabs do not share
// keys because sessionStorage is scoped per browsing context.
const PREFIX = 'elegantbook:apikey:';

export function getKey(provider: ProviderId): string {
  try {
    return sessionStorage.getItem(PREFIX + provider) ?? '';
  } catch {
    return '';
  }
}

export function setKey(provider: ProviderId, key: string): void {
  try {
    if (key) sessionStorage.setItem(PREFIX + provider, key);
    else sessionStorage.removeItem(PREFIX + provider);
  } catch {
    /* sessionStorage unavailable — key stays in memory only */
  }
}

// Derived from the vendor registry so every commercial provider rehydrates —
// a hardcoded list here once silently dropped Qwen/Ernie/Zhipu/Moonshot keys.
export function loadAllKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of VENDORS) {
    if (v.id === 'local') continue;
    const k = getKey(v.id);
    if (k) out[v.id] = k;
  }
  return out;
}
