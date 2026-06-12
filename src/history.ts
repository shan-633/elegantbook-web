// Photoshop-style per-document history: a linear stack of content snapshots
// capped at MAX_HISTORY, with an index marking the active state. States after
// the index are "future" (redo-able / grayed); a new edit truncates them.
//
// All transitions are PURE functions so the branching/cap behavior can be
// unit-tested (see test/smoke.ts).

export type HistoryKind = 'open' | 'type' | 'ai';

export interface HistoryEntry {
  content: string;
  label: string;
  kind: HistoryKind;
}

export interface History {
  states: HistoryEntry[];
  index: number;
}

export const MAX_HISTORY = 6;

export function seedHistory(content: string): History {
  return { states: [{ content, label: 'Open', kind: 'open' }], index: 0 };
}

/**
 * Commit an edit, returning a NEW history.
 * - Truncates any future states (branching).
 * - When `coalesce` and this is a typing edit at a typing tip, updates the tip
 *   in place instead of adding a state (a typing burst = one state).
 * - Caps the stack at MAX_HISTORY (dropping the oldest).
 */
export function commitHistory(
  h: History,
  content: string,
  kind: 'type' | 'ai',
  coalesce: boolean,
): History {
  let states = h.states.slice(0, h.index + 1); // drop future (overwrite branch)
  const tip = states[states.length - 1];
  if (coalesce && kind === 'type' && tip && tip.kind === 'type') {
    states = states.slice(0, -1).concat([{ ...tip, content }]);
  } else {
    states = states.concat([{ content, label: kind === 'ai' ? 'AI edit' : 'Typing', kind }]);
  }
  if (states.length > MAX_HISTORY) states = states.slice(states.length - MAX_HISTORY);
  return { states, index: states.length - 1 };
}

export function canUndo(h?: History): boolean {
  return !!h && h.index > 0;
}

export function canRedo(h?: History): boolean {
  return !!h && h.index < h.states.length - 1;
}
