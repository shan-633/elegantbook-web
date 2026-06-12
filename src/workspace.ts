import type { ChatMessage } from './chat/assistant';

export interface Doc {
  id: string;
  name: string;
  content: string;
}

export interface Workspace {
  docs: Doc[];
  activeId: string;
  chats: Record<string, ChatMessage[]>;
}

export const MAX_DOCS = 5;

const KEY = 'elegantbook:workspace:v1';

export function loadWorkspace(): Workspace | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const w = JSON.parse(raw) as Partial<Workspace>;
    if (!w || !Array.isArray(w.docs) || w.docs.length === 0) return null;
    const docs = w.docs
      .filter((d): d is Doc => !!d && typeof d.id === 'string' && typeof d.content === 'string')
      .map((d) => ({ ...d, name: typeof d.name === 'string' && d.name ? d.name : 'Untitled' }));
    if (!docs.length) return null;
    const activeId = docs.some((d) => d.id === w.activeId) ? (w.activeId as string) : docs[0].id;

    // Keep only chat entries that are arrays AND belong to an existing doc, so a
    // corrupt payload can't crash the chat panel and orphans can't accumulate.
    const ids = new Set(docs.map((d) => d.id));
    const chats: Record<string, ChatMessage[]> = {};
    if (w.chats && typeof w.chats === 'object' && !Array.isArray(w.chats)) {
      for (const [k, v] of Object.entries(w.chats)) {
        if (ids.has(k) && Array.isArray(v)) chats[k] = v as ChatMessage[];
      }
    }
    return { docs, activeId, chats };
  } catch {
    return null;
  }
}

export function saveWorkspace(w: Workspace): void {
  try {
    // Don't persist attached image data URLs — they can be large and would
    // risk blowing the localStorage quota (which would drop the whole save).
    const chats: Record<string, ChatMessage[]> = {};
    for (const [k, msgs] of Object.entries(w.chats)) {
      chats[k] = msgs.map((m) => (m.images ? { role: m.role, content: m.content } : m));
    }
    localStorage.setItem(KEY, JSON.stringify({ ...w, chats }));
  } catch {
    /* storage full / unavailable — ignore */
  }
}

// Unique id for a document (browser-only code, so Date/Math are available).
export function uid(): string {
  return 'd' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}

export const BLANK_TEMPLATE = [
  '\\documentclass{elegantbook}',
  '',
  '\\title{Untitled Document}',
  '\\author{}',
  '',
  '\\begin{document}',
  '\\maketitle',
  '',
  '\\section{New Section}',
  '',
  'Start writing here. Inline math like $a^2 + b^2 = c^2$ works,',
  'and so do theorem boxes:',
  '',
  '\\begin{definition}{A Definition}{def:new}',
  '  Replace this with your own content.',
  '\\end{definition}',
  '',
  '\\end{document}',
  '',
].join('\n');
