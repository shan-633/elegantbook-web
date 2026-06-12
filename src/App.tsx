import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { ChatPanel } from './components/ChatPanel';
import { PreviewPanel } from './components/PreviewPanel';
import type { PreviewTab } from './components/PreviewPanel';
import type { NavTarget } from './components/RenderedView';
import type { SourceHighlight } from './components/SourceEditor';
import { Toast } from './components/Toast';
import type { ToastMsg } from './components/Toast';
import { useRenderer } from './worker/useRenderer';
import { buildDocContext, WELCOME_MESSAGE, LocalAssistant } from './chat/assistant';
import type { ChatMessage, DocContext } from './chat/assistant';
import {
  getModel,
  getVendor,
  callProvider,
  extractLatex,
  buildEditPrompt,
  buildChatPrompt,
  describeError,
  EDIT_SYSTEM,
  CHAT_SYSTEM,
} from './ai/providers';
import type { ProviderId } from './ai/providers';
import { setKey, loadAllKeys } from './ai/keystore';
import { loadModelSettings, saveModelSettings, getSettings } from './ai/settings';
import type { ModelSettings } from './ai/settings';
import type { Doc } from './workspace';
import { loadWorkspace, saveWorkspace, uid, BLANK_TEMPLATE, MAX_DOCS } from './workspace';
import { seedHistory, commitHistory, canUndo as histCanUndo, canRedo as histCanRedo } from './history';
import type { History } from './history';

const base = import.meta.env.BASE_URL;

// Stable default so the chat panel's effects don't fire on every render.
const DEFAULT_MESSAGES: ChatMessage[] = [WELCOME_MESSAGE];

const EMPTY_CONTEXT = (name: string): DocContext => ({
  fileName: name || 'document',
  outline: [],
  counts: { headings: 0, theorems: 0, callouts: 0, lists: 0, figures: 0, equations: 0 },
  renderMs: 0,
});

async function seedFromSamples(): Promise<Doc[]> {
  try {
    const list = (await fetch(`${base}samples/manifest.json`).then((r) => r.json())) as Array<{
      file: string;
      label: string;
    }>;
    const docs = await Promise.all(
      list.map(async (f) => {
        const content = await fetch(`${base}samples/${f.file}`)
          .then((r) => r.text())
          .catch(() => `% Failed to load ${f.file}`);
        return { id: uid(), name: f.label, content };
      }),
    );
    return docs.length ? docs : [{ id: uid(), name: 'Untitled 1', content: BLANK_TEMPLATE }];
  } catch {
    return [{ id: uid(), name: 'Untitled 1', content: BLANK_TEMPLATE }];
  }
}

export default function App() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [activeId, setActiveId] = useState('');
  const [chats, setChats] = useState<Record<string, ChatMessage[]>>({});
  const [activeTab, setActiveTab] = useState<PreviewTab>('rendered');
  const [navTarget, setNavTarget] = useState<NavTarget | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  // True when Ctrl+A selected the whole file (so the source range is the entire
  // document, incl. \documentclass/preamble — not just the rendered blocks).
  const [wholeDocSelected, setWholeDocSelected] = useState(false);
  const [sourceHighlight, setSourceHighlight] = useState<SourceHighlight | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [modelId, setModelId] = useState('local');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  // Per-model generation parameters (⚙ in the provider bar), localStorage-backed.
  const [modelSettings, setModelSettings] = useState<Record<string, ModelSettings>>({});
  const [exporting, setExporting] = useState(false);
  // Per-document Photoshop-style history (in-memory; capped at 6 per doc).
  const [histories, setHistories] = useState<Record<string, History>>({});
  const localAssistant = useRef(new LocalAssistant());

  // Live refs so window keyboard handlers read current state, not stale closures.
  const docsRef = useRef<Doc[]>(docs);
  const activeIdRef = useRef(activeId);
  const chatsRef = useRef(chats);
  const historiesRef = useRef<Record<string, History>>(histories);
  docsRef.current = docs;
  activeIdRef.current = activeId;
  chatsRef.current = chats;
  historiesRef.current = histories;

  const hydrated = useRef(false);
  const lastEdit = useRef<{ id: string; t: number }>({ id: '', t: 0 });
  const nonceRef = useRef(0);
  const sourceCursor = useRef(0);

  const seedAll = (ds: Doc[]): Record<string, History> =>
    Object.fromEntries(ds.map((d) => [d.id, seedHistory(d.content)]));

  const activeDoc = docs.find((d) => d.id === activeId);
  const tex = activeDoc?.content ?? '';

  const { result, busy, offThread } = useRenderer(tex);
  const resultRef = useRef(result);
  resultRef.current = result;

  const showToast = useCallback((msg: string) => {
    nonceRef.current += 1;
    setToast({ msg, nonce: nonceRef.current });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
    setSelectionAnchor(null);
    setWholeDocSelected(false);
    setSourceHighlight(null);
  }, []);

  // ---- Hydration: restore from localStorage, else seed from the samples ----
  useEffect(() => {
    let cancelled = false;
    const restored = loadWorkspace();
    if (restored) {
      setDocs(restored.docs);
      setActiveId(restored.activeId);
      setChats(restored.chats);
      setHistories(seedAll(restored.docs));
      hydrated.current = true;
    } else {
      void seedFromSamples().then((seeded) => {
        if (cancelled) return;
        setDocs(seeded);
        setActiveId(seeded[0].id);
        setHistories(seedAll(seeded));
        hydrated.current = true;
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Debounced persistence (gated until hydration completes) ----
  useEffect(() => {
    if (!hydrated.current) return;
    const h = window.setTimeout(() => saveWorkspace({ docs, activeId, chats }), 400);
    return () => window.clearTimeout(h);
  }, [docs, activeId, chats]);

  // Flush synchronously on unload so an edit made inside the debounce window
  // isn't lost on a fast refresh/close.
  useEffect(() => {
    const flush = () => {
      if (hydrated.current) {
        saveWorkspace({ docs: docsRef.current, activeId: activeIdRef.current, chats: chatsRef.current });
      }
    };
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  // Hydrate API keys from this tab's sessionStorage (never localStorage) and
  // the per-model parameters from localStorage.
  useEffect(() => {
    setApiKeys(loadAllKeys());
    setModelSettings(loadModelSettings());
  }, []);

  // ---- The single choke point for ALL document content mutations ----
  const setDocContent = useCallback(
    (id: string, content: string, source: 'type' | 'ai' | 'history' = 'type') => {
      const prev = docsRef.current.find((d) => d.id === id)?.content;
      if (prev === undefined || prev === content) return;
      setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, content } : d)));
      // Selection is about the active doc's view; don't clear it for a
      // background edit (e.g. an AI edit landing on a non-active document).
      if (id === activeIdRef.current) clearSelection();

      if (source !== 'history') {
        // Commit a history state (computed OUTSIDE the setState updater, which
        // StrictMode double-invokes). A typing burst coalesces into one state.
        const now = Date.now();
        const coalesce = source === 'type' && lastEdit.current.id === id && now - lastEdit.current.t < 700;
        const base = historiesRef.current[id] ?? seedHistory(prev);
        const next = commitHistory(base, content, source === 'ai' ? 'ai' : 'type', coalesce);
        lastEdit.current = { id, t: now };
        setHistories((hs) => ({ ...hs, [id]: next }));
      }
    },
    [clearSelection],
  );

  // Time-travel within the active document's history. Resets the coalescing
  // timer so the next edit starts a fresh state (and truncates the future).
  const goToState = useCallback(
    (targetIndex: number) => {
      const id = activeIdRef.current;
      const h = historiesRef.current[id];
      if (!h || targetIndex < 0 || targetIndex >= h.states.length || targetIndex === h.index) return;
      lastEdit.current = { id: '', t: 0 };
      setHistories((hs) => ({ ...hs, [id]: { ...hs[id], index: targetIndex } }));
      setDocContent(id, h.states[targetIndex].content, 'history');
    },
    [setDocContent],
  );

  const undo = useCallback(() => {
    const h = historiesRef.current[activeIdRef.current];
    if (histCanUndo(h)) goToState(h.index - 1);
    else showToast('Nothing to undo');
  }, [goToState, showToast]);

  const redo = useCallback(() => {
    const h = historiesRef.current[activeIdRef.current];
    if (histCanRedo(h)) goToState(h.index + 1);
    else showToast('Nothing to redo');
  }, [goToState, showToast]);

  // Ctrl/Cmd+A in the rendered view → select every block.
  const selectAll = useCallback(() => {
    const order = (resultRef.current?.sections.flatMap((s) => s.blocks) ?? []).map((b) => b.id);
    if (!order.length) return;
    setActiveTab('rendered');
    setSelectedIds(order);
    setSelectionAnchor(order[0]);
    setWholeDocSelected(true);
    setSourceHighlight(null);
  }, []);

  const saveNow = useCallback(() => {
    saveWorkspace({ docs: docsRef.current, activeId: activeIdRef.current, chats: chatsRef.current });
    showToast('File saved successfully');
  }, [showToast]);

  // ---- Global shortcuts: Ctrl/Cmd+S (save), Ctrl/Cmd+Z (undo), Ctrl/Cmd+Y or
  //      Cmd+Shift+Z (redo). Chat <input> keeps native undo/redo. ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      const el = document.activeElement;
      const inInput = el instanceof HTMLInputElement;
      const inTextField = inInput || el instanceof HTMLTextAreaElement;
      if (k === 's') {
        e.preventDefault();
        saveNow();
      } else if (k === 'a') {
        // In the source editor / chat input, keep native "select all text".
        if (inTextField) return;
        e.preventDefault();
        selectAll();
      } else if (k === 'z' && !e.shiftKey) {
        if (inInput) return;
        e.preventDefault();
        undo();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        if (inInput) return;
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveNow, undo, redo, selectAll]);

  // ---- Document CRUD ----
  const onSelectDoc = useCallback(
    (id: string) => {
      setActiveId(id);
      clearSelection();
    },
    [clearSelection],
  );

  const onCreate = useCallback(() => {
    if (docsRef.current.length >= MAX_DOCS) {
      window.alert(`Maximum limit of ${MAX_DOCS} documents reached.`);
      return;
    }
    const names = new Set(docsRef.current.map((d) => d.name));
    let i = docsRef.current.length + 1;
    let name = `Untitled ${i}`;
    while (names.has(name)) name = `Untitled ${++i}`;
    const doc: Doc = { id: uid(), name, content: BLANK_TEMPLATE };
    setDocs((ds) => [...ds, doc]);
    setActiveId(doc.id);
    setHistories((hs) => ({ ...hs, [doc.id]: seedHistory(doc.content) }));
    clearSelection();
  }, [clearSelection]);

  const onRename = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, name: trimmed } : d)));
  }, []);

  const onDelete = useCallback(() => {
    const id = activeIdRef.current;
    if (!docsRef.current.some((d) => d.id === id)) return;
    if (!window.confirm('Are you sure you want to delete this document? This action cannot be undone.')) return;
    const remaining = docsRef.current.filter((d) => d.id !== id);
    let removedHistorySeed: Doc | null = null;
    if (remaining.length) {
      setDocs(remaining);
      setActiveId(remaining[0].id);
    } else {
      const blank: Doc = { id: uid(), name: 'Untitled 1', content: BLANK_TEMPLATE };
      removedHistorySeed = blank;
      setDocs([blank]);
      setActiveId(blank.id);
    }
    setChats((c) => {
      const next = { ...c };
      delete next[id];
      return next;
    });
    setHistories((hs) => {
      const next = { ...hs };
      delete next[id];
      if (removedHistorySeed) next[removedHistorySeed.id] = seedHistory(removedHistorySeed.content);
      return next;
    });
    clearSelection();
  }, [clearSelection]);

  // ---- Per-document chat ----
  const appendMessages = useCallback((docId: string, msgs: ChatMessage[]) => {
    // Ignore a late async reply whose document was deleted meanwhile.
    if (!docsRef.current.some((d) => d.id === docId)) return;
    setChats((c) => ({ ...c, [docId]: [...(c[docId] ?? [WELCOME_MESSAGE]), ...msgs] }));
  }, []);

  // ---- Editing / nav / block selection ----
  const onChangeTex = (value: string) => setDocContent(activeId, value, 'type');

  const onNavigate = (id: string) => {
    setActiveTab('rendered');
    nonceRef.current += 1;
    setNavTarget({ id, nonce: nonceRef.current });
  };

  // Record the source-editor caret so "view rendered" can anchor to its block.
  const onCursor = useCallback((offset: number) => {
    sourceCursor.current = offset;
  }, []);

  // Source → Rendered: center the block under the cursor (Bidirectional switch).
  const onViewRendered = () => {
    setActiveTab('rendered');
    const blocks = (result?.sections.flatMap((s) => s.blocks) ?? []).filter(
      (b) => b.srcStart != null && b.srcEnd != null,
    );
    if (!blocks.length) return;
    const cur = sourceCursor.current;
    let target = blocks.find((b) => cur >= (b.srcStart as number) && cur < (b.srcEnd as number));
    if (!target) {
      const before = blocks.filter((b) => (b.srcStart as number) <= cur);
      target = before.length ? before[before.length - 1] : blocks[0];
    }
    nonceRef.current += 1;
    // Apply the blue selection overlay to the cursor's block, then center it.
    setSelectedIds([target.id]);
    setSelectionAnchor(target.id);
    setNavTarget({ id: target.id, nonce: nonceRef.current, align: 'center' });
  };

  // Single click selects one block (the anchor); Shift-click selects the
  // contiguous range from the anchor to the clicked block (File-Explorer style).
  const onSelectBlock = (id: string | null, shift: boolean) => {
    if (id === null) {
      clearSelection();
      return;
    }
    setWholeDocSelected(false);
    const order = (result?.sections.flatMap((s) => s.blocks) ?? []).map((b) => b.id);
    if (shift && selectionAnchor && order.includes(selectionAnchor)) {
      const a = order.indexOf(selectionAnchor);
      const b = order.indexOf(id);
      if (a !== -1 && b !== -1) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        setSelectedIds(order.slice(lo, hi + 1));
        setSourceHighlight(null);
        return; // keep the same anchor for further shift-clicks
      }
    }
    setSelectedIds([id]);
    setSelectionAnchor(id);
    setSourceHighlight(null);
  };

  // Source range of the selection. Ctrl+A (whole file) → the ENTIRE .tex
  // (incl. \documentclass / preamble); otherwise the first→last span of the
  // selected blocks. Memoized — App re-renders on every keystroke.
  const selRange = useMemo(() => {
    if (selectedIds.length === 0) return null;
    if (wholeDocSelected) return { start: 0, end: tex.length };
    const blocks = result
      ? result.sections
          .flatMap((s) => s.blocks)
          .filter((b) => selectedIds.includes(b.id) && b.srcStart != null && b.srcEnd != null)
      : [];
    return blocks.length
      ? {
          start: Math.min(...blocks.map((b) => b.srcStart as number)),
          end: Math.max(...blocks.map((b) => b.srcEnd as number)),
        }
      : null;
  }, [result, selectedIds, wholeDocSelected, tex.length]);
  const canShowSource = !!selRange;

  const onShowInSource = () => {
    if (!selRange) return;
    nonceRef.current += 1;
    setActiveTab('source');
    setSourceHighlight({ start: selRange.start, end: selRange.end, nonce: nonceRef.current });
  };

  const name = activeDoc?.name ?? 'document';
  const context = useMemo(() => (result ? buildDocContext(name, result) : EMPTY_CONTEXT(name)), [name, result]);
  const messages = chats[activeId] ?? DEFAULT_MESSAGES;

  const activeHistory = histories[activeId];
  const historyProps = {
    states: activeHistory?.states ?? [],
    index: activeHistory?.index ?? 0,
    canUndo: histCanUndo(activeHistory),
    canRedo: histCanRedo(activeHistory),
    onSave: saveNow,
    onUndo: undo,
    onRedo: redo,
    onJump: goToState,
  };

  // ---- AI model selection + API key (kept in sessionStorage only) ----
  // Selecting a commercial vendor switches immediately; the inline key bar
  // above the chat dialogue handles (confirmed) key entry.
  const onModelChange = (id: string) => setModelId(getModel(id).id);
  const onSaveKey = useCallback(
    (provider: ProviderId, key: string) => {
      setKey(provider, key);
      setApiKeys((prev) => ({ ...prev, [provider]: key }));
      showToast('API key saved for this tab');
    },
    [showToast],
  );

  // Per-model parameter changes persist immediately (computed outside the
  // setState updater — StrictMode double-invokes updaters).
  const onChangeSettings = (id: string, s: ModelSettings) => {
    const next = { ...modelSettings, [id]: s };
    setModelSettings(next);
    saveModelSettings(next);
  };
  const onResetSettings = (id: string) => {
    const next = { ...modelSettings };
    delete next[id];
    setModelSettings(next);
    saveModelSettings(next);
  };

  // ---- The assistant: local stub, or a commercial model that can edit the
  //      selected block's LaTeX in place and hot-reload it. ----
  const respond = async (
    docId: string,
    userText: string,
    history: ChatMessage[],
    images: string[] = [],
  ): Promise<string> => {
    const m = getModel(modelId);
    if (m.provider === 'local') return localAssistant.current.reply(history, context);

    const key = apiKeys[m.provider];
    if (!key) return `Add an API key for ${getVendor(m.provider).label} in the key field above the chat first.`;
    const gen = getSettings(modelSettings, modelId);

    // Capture the selected block(s)' combined range + LaTeX synchronously.
    const sel = selRange
      ? {
          start: selRange.start,
          end: selRange.end,
          latex: (docsRef.current.find((d) => d.id === docId)?.content ?? '').slice(selRange.start, selRange.end),
        }
      : null;

    try {
      if (sel) {
        const raw = await callProvider(m, key, EDIT_SYSTEM, buildEditPrompt(sel.latex, userText), images, gen);
        const newLatex = extractLatex(raw);
        if (!newLatex) return 'The model returned an empty response — nothing to apply.';
        const cur = docsRef.current.find((d) => d.id === docId)?.content ?? '';
        // Only apply if that exact range is still present (doc not edited meanwhile).
        if (cur.slice(sel.start, sel.end) === sel.latex) {
          setDocContent(docId, cur.slice(0, sel.start) + newLatex + cur.slice(sel.end), 'ai');
          return '✅ Updated the selected block — press Ctrl+Z to undo.';
        }
        return 'Suggested LaTeX (not auto-applied — the block changed):\n\n```\n' + newLatex + '\n```';
      }
      // No blocks selected → the ENTIRE LaTeX file is sent as context by default.
      const fullDoc = docsRef.current.find((d) => d.id === docId)?.content ?? '';
      const reply = await callProvider(m, key, CHAT_SYSTEM, buildChatPrompt(fullDoc, userText), images, gen);
      return reply.trim() || '(empty response)';
    } catch (e) {
      return describeError(e, m.label);
    }
  };

  // ---- Export the rendered document to PDF via the browser's print engine ----
  // This prints the real DOM (vector text, KaTeX math, fonts, CJK all intact) —
  // far higher fidelity than rasterizing to canvas. The user picks "Save as PDF"
  // in the print dialog. A print-only stylesheet (index.css @media print) hides
  // the app chrome and shows just the rendered document.
  const exportPdf = async () => {
    if (exporting) return;
    setActiveTab('rendered');
    setExporting(true);
    try {
      await new Promise((r) => window.setTimeout(r, 150)); // let the rendered view mount
      await document.fonts.ready; // fonts/math must be painted before print
      const prevTitle = document.title;
      document.title = activeDoc?.name ?? 'document'; // default PDF filename
      window.print();
      document.title = prevTitle;
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="app">
      <Sidebar
        docs={docs}
        activeId={activeId}
        onSelect={onSelectDoc}
        onCreate={onCreate}
        onRename={onRename}
        onDelete={onDelete}
        outline={result?.outline ?? []}
        onNavigate={onNavigate}
      />
      <div className="workspace">
        <ChatPanel
          key={activeId}
          docId={activeId}
          messages={messages}
          onAppend={appendMessages}
          respond={respond}
          modelId={modelId}
          onModelChange={onModelChange}
          selectionActive={!!canShowSource}
          apiKeys={apiKeys}
          onSaveKey={onSaveKey}
          settings={getSettings(modelSettings, modelId)}
          onChangeSettings={(s) => onChangeSettings(modelId, s)}
          onResetSettings={() => onResetSettings(modelId)}
        />
        <PreviewPanel
          activeName={activeDoc?.name ?? '—'}
          tex={tex}
          onChangeTex={onChangeTex}
          result={result}
          busy={busy}
          offThread={offThread}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          navTarget={navTarget}
          selectedIds={selectedIds}
          onSelectBlock={onSelectBlock}
          canShowSource={!!canShowSource}
          onShowInSource={onShowInSource}
          onViewRendered={onViewRendered}
          sourceHighlight={sourceHighlight}
          onCursor={onCursor}
          onExportPdf={exportPdf}
          exporting={exporting}
          history={historyProps}
        />
      </div>
      <Toast toast={toast} />
    </div>
  );
}
