# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A browser app that previews LaTeX **ElegantBook** content. It is **not** a TeX
engine — it is a hand-written LaTeX→HTML converter (math via KaTeX) that renders
a practical subset of LaTeX and ElegantBook's custom environments. See
`README.md` for the supported subset and limitations, and `spec.md` for the
original requirements.

Stack: React 18 + TypeScript + Vite, KaTeX, a Web Worker for off-thread rendering.

## Commands

```cmd
npm install
npm run dev         :: Vite dev server (http://localhost:5173)
npm run build       :: tsc -p tsconfig.app.json && vite build
npm run typecheck   :: type-check only
npm run smoke        :: headless engine test (parses samples, runs KaTeX, checks the cache)
```

`npm run smoke` bundles `test/smoke.ts` with esbuild and runs it under Node — the
fastest way to validate parser/renderer changes without a browser. Strict TS is
on (`noUnusedLocals`/`noUnusedParameters`), so unused symbols fail the build.

Dev-server note: Vite may bind to IPv6 `::1`. If you drive it from a headless
browser, start it with `npm run dev -- --host 127.0.0.1` and use the IPv4 URL.

## Architecture

Two layers: a **pure rendering engine** (`src/latex/`) and a thin **React UI**
(`src/components/`, `src/App.tsx`) that drives it through a **Web Worker**
(`src/worker/`).

### The engine pipeline — `src/latex/`

`renderDocument(tex, cache)` in `index.ts` is the single entry point. It runs:

1. **`parsePreamble`** (`parse.ts`) — pulls `\title` etc. and the body between
   `\begin{document}`/`\end{document}`.
2. **`extractMath`** (`parse.ts`) — **runs before structural parsing**. It pulls
   every math span (`$…$`, `\[…\]`, `equation`/`align`/… envs) out and replaces
   it with an opaque token, strips comments, and copies `verbatim`/`lstlisting`
   through untouched. This is why brace-heavy math never confuses the macro
   logic — respect this ordering if you touch parsing.
3. **`parseBlocks`** (`parse.ts`) — structural parse of the tokenized body into a
   flat `ParsedBlock[]` (headings, paragraphs, theorem/callout envs, lists, code,
   figures, display math). Environment registry + colors live in
   `environments.ts`.
4. **Cached expensive render** — for each block, `renderBlockCore` (`render.ts`)
   builds its HTML (resolving math tokens to KaTeX via `math.ts`). Results are
   cached in a `Map` keyed by `hash(block.source)`. Unchanged blocks across
   edits are served from cache — this is the incremental optimization.
5. **Cheap assembly** (`index.ts`) — walks blocks once to apply numbering, group
   sections, build the outline, and render `\maketitle`/`\tableofcontents`.

**Language (en/cn):** `parsePreamble` detects the ElegantBook language from the
`\documentclass[lang=cn|en]` option (falling back to a CJK-vs-Latin content
heuristic). All generated labels switch accordingly — theorem/callout/proof
names via `envDisplay(name, lang)` and `CN_LABELS`, TOC/figure/intro/version via
`UI_LABELS` (`environments.ts`). **`lang` is part of the block cache key** in
`index.ts` (it changes the rendered label), so don't drop it.

### The two correctness invariants (do not break these)

- **Numbering is NOT in the cached HTML.** Cached block HTML carries a
  `NUM_PLACEHOLDER` sentinel; the actual number (e.g. `1.2`) is substituted
  during assembly. This keeps theorem/section numbers correct after edits while
  still serving the expensive render from cache. Per-family counters reset on
  each `\chapter`.
- **Math is substituted before caching.** Math tokens index into *the current
  parse's* spans array, so `renderBlockCore` resolves them to KaTeX HTML before
  the result is cached. Cached HTML is therefore token-free and self-contained.

Sentinels are private-use chars built via `String.fromCharCode` in `util.ts`
(`TOKEN_OPEN/CLOSE` = U+E000/E001, `NUM_PLACEHOLDER` = U+E002) — never type them
as literals (they are invisible and get lost).

### Worker + UI

- `src/worker/render.worker.ts` holds a long-lived cache and calls
  `renderDocument` per message. `src/worker/useRenderer.ts` is the React hook:
  debounced, discards stale responses by id, and **falls back to a synchronous
  main-thread render** if the worker can't start.
- `src/App.tsx` is the 15% sidebar + two-equal-column shell. `RenderedView`
  injects each block's HTML via `dangerouslySetInnerHTML` keyed by block id, so
  React skips DOM work for unchanged blocks (another layer of incrementality).
- Rendered output is styled by `src/styles/elegant.css`; the app chrome by
  `src/styles/index.css`. KaTeX CSS is imported once in `main.tsx` (the worker
  only emits class-tagged HTML, so the fonts must load on the main document).

## Workspace & UI state (`src/App.tsx`, `src/workspace.ts`)

The app is a multi-document workspace, not a static file list:

- **Model:** `Workspace = { docs: {id,name,content}[], activeId, chats: Record<id, ChatMessage[]> }`, persisted to `localStorage` (`elegantbook:workspace:v1`). On first load it seeds from `public/samples/`; thereafter the samples are normal editable docs.
- **The choke point:** every content mutation (typing, undo-restore, future AI edits) goes through `setDocContent(id, content, source)`. That one function takes the undo snapshot, and clearing the block-selection happens here too. Don't mutate `docs[].content` anywhere else.
- **Persistence is hydration-gated:** a `hydrated` ref guards the debounced save effect so the initial empty state can't clobber real saved data before the async seed/restore lands. A `beforeunload` handler flushes within the debounce window. `loadWorkspace` validates/prunes the payload (array chats only, no orphaned chat keys).
- **Undo/redo + history (`src/history.ts`):** **per-document** Photoshop-style history — `histories: Record<docId, {states, index}>`, capped at 6, seeded per doc on hydration/create. Pure transitions in `history.ts` (`commitHistory` truncates the future before pushing = branching; coalesces typing bursts); committed from the `setDocContent` choke point (computed OUTSIDE the `setHistories` updater — StrictMode double-invokes updaters). `undo`/`redo`/`goToState` move the index and restore via `source:'history'` (skips re-commit) and **reset the coalesce timer** so a post-time-travel edit starts a fresh state. Ctrl/Cmd+Z undo, Ctrl/Cmd+Y or Cmd+Shift+Z redo; intercepts globally incl. the source `<textarea>` (only the chat `<input>` keeps native undo — **don't exempt the textarea**). Note: this replaced the earlier *global* cross-doc undo stack — history is now per-document (the right model for "Photoshop-style").
- **Ctrl/Cmd+S:** immediate save + toast (`src/components/Toast.tsx`).
- **Chat isolation:** `chats` keyed by doc id; `<ChatPanel>` is controlled and keyed by `activeId` (remounts on switch). Appends bind to the **send-time** docId (captured in `ChatPanel.send`) and `appendMessages` ignores deleted docs — so an async reply can't land in the wrong/just-deleted document.
- **Doc CRUD:** create (capped at `MAX_DOCS = 5`), inline rename, delete-with-confirm — all in `Sidebar.tsx` + `App.tsx`.

## AI agent, PDF, view-switching

- **AI (`src/ai/`):** `providers.ts` has the model registry + browser-direct provider clients (OpenAI-compatible + Anthropic) and `extractLatex`; `keystore.ts` keeps API keys in **sessionStorage only**. Key entry is the inline `<ApiKeyBar>` above the chat log (rendered for any commercial vendor, keyed by provider): password-masked input, saved key shown as bullets+last-4, and a **two-step Save → Confirm** before `setKey` fires. Its ⚙ toggles `<ModelSettingsPanel>` — **per-model** generation parameters (`src/ai/settings.ts`: temperature/topP/maxTokens, clamped on load, persisted to localStorage `elegantbook:modelsettings:v1` — preferences, never keys) threaded into `callProvider` for both paths; Anthropic gets temperature clamped to 1 and a lowered top_p is sent *instead of* temperature (their guidance), while OpenAI-compatible payloads always carry temperature + max_tokens and add top_p only when lowered. In `App.tsx`, `respond()` is the orchestrator: local → the offline stub; commercial + a selected block → `[EDIT_SYSTEM] + [selected LaTeX] + [instruction]`, then the returned LaTeX replaces the block **via `setDocContent(id, …, 'ai')`** (undoable, auto re-render) — but only if `content.slice(srcStart,srcEnd)` still equals the captured original (guards against edits/switches during the await); commercial + **no selection** → `buildChatPrompt(entire .tex, instruction)` — the whole file goes as context, the reply is chat-only (nothing auto-applied). A failed `fetch` is reported as possible-CORS (Anthropic is the known-good direct path), distinct from a 401/403 auth error. **Never route the key through `saveWorkspace`/localStorage or `console`/error text.**
- **Bidirectional switch:** `SourceEditor` reports the caret via `onCursor`; `App.onViewRendered` maps that offset to the block whose `[srcStart,srcEnd)` contains it and sets a `NavTarget` with `align:'center'` → `RenderedView` does `scrollIntoView({block: navTarget.align})`.
- **PDF:** `App.exportPdf` switches to the rendered tab, `await document.fonts.ready`, then calls `window.print()`. A `@media print` block in `index.css` hides the app chrome and shows only `.rendered .page`, so the browser's print engine produces a vector PDF (real text/math/fonts/CJK). No html2canvas/WASM. (A true LaTeX→PDF compile would need a backend or a heavy in-browser TeX engine — deliberately not used.)

## Extension points

- **Server-side LaTeX compilation:** swap the engine call in `useRenderer.ts` for
  a backend fetch; the tabs, cache, and UI are unaffected.
- **Real chat model:** implement `AssistantBackend` in `src/chat/assistant.ts`
  (the shipped `LocalAssistant` is offline) and pass it to `<ChatPanel backend>`.
- **More sample docs:** add a `.tex` to `public/samples/` and an entry to
  `public/samples/manifest.json`.
