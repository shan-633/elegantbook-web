# ElegantBook Web Preview

A browser app for previewing, inspecting, and AI-editing LaTeX **[ElegantBook](https://github.com/ElegantLaTeX/ElegantBook)** content — no TeX installation required. It solves a practical problem: compiling a LaTeX book just to see how an edit looks is slow and heavyweight. This app renders a practical subset of LaTeX — including ElegantBook's colored, numbered theorem/definition boxes, in both English and Chinese — to HTML in real time, with math typeset by [KaTeX](https://katex.org/). Rendering is **incremental** and runs in a **Web Worker**, so editing the source re-renders only the blocks that changed and never blocks the UI.

![three-pane layout: sidebar, chat, preview](docs/screenshot.png)

```
┌──────────┬───────────────────────┬───────────────────────┐
│ Sidebar  │  Chat (AI dialogue)   │  Preview / Source      │
│  15%     │       ~42.5%          │       ~42.5%           │
│ Library  │  • document-aware     │  [ Rendered | Source ] │
│ Outline  │    assistant          │  • live HTML preview   │
│          │  • BYO-key LLM agent  │  • editable LaTeX      │
└──────────┴───────────────────────┴───────────────────────┘
```

## Features

- **Live incremental preview** — edit the Source tab and only the changed blocks re-render, off the main thread; a footer shows `rendered` vs `cached` per pass so the optimization is visible.
- **Bidirectional source ↔ rendered navigation** — click any rendered block (the table of contents included) to select it and highlight its exact `.tex` range; from the Source tab, jump back centered on the block under your cursor.
- **Multi-select** — Shift-click selects a contiguous block range (File-Explorer style); `Ctrl/Cmd+A` selects the whole file including the preamble.
- **Bring-your-own-key AI agent** — a cascading vendor → model picker (OpenAI, Anthropic, DeepSeek, Alibaba Qwen, Baidu Ernie, Zhipu GLM, Moonshot Kimi). With a block selected, your instruction rewrites its LaTeX in place and hot-reloads it (undoable); with nothing selected, the **entire document** is sent as context for questions. Vision models accept image attachments (📎 or Ctrl+V).
- **Inline key bar & per-model settings** — API keys are entered in a masked field with a two-step Save → Confirm and live **only in `sessionStorage`**; a ⚙ panel tunes temperature / top-p / max tokens per model, with ranges adapted to each vendor's limits.
- **Vector PDF export** — prints the rendered document through the browser's print engine: real text, KaTeX math, fonts, and CJK intact.
- **Multi-document workspace** — create / rename / delete documents (up to 5), all persisted to `localStorage` and restored on refresh; `Ctrl/Cmd+S` saves on demand.
- **Undo / redo + Photoshop-style history** — per-document history of up to 6 states (typing bursts and AI edits alike) with a time-travel popover; `Ctrl/Cmd+Z` / `Ctrl/Cmd+Y`.
- **Per-document AI chat** — each document keeps its own assistant conversation.
- **Chinese & English ElegantBook** — `lang=cn` (or CJK content) switches all generated labels: 定义 / 定理 / 证明 / 目录, etc.

## Tech Stack

| Layer | Technology |
| --- | --- |
| UI framework | [React 18](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) (strict) |
| Build tool / dev server | [Vite 6](https://vite.dev/) |
| Math typesetting | [KaTeX](https://katex.org/) |
| LaTeX → HTML | Hand-written incremental converter (`src/latex/`) with content-hash block caching |
| Off-thread rendering | Web Worker (`src/worker/`), with a synchronous main-thread fallback |
| AI providers | Browser-direct REST clients (Anthropic Messages API + OpenAI-compatible endpoints) |
| Testing | Headless engine smoke tests (esbuild + Node), UI verification via puppeteer-core + Edge |

No backend required — the app is a fully static site.

## Getting Started / Installation

**Prerequisites:** [Node.js 18+](https://nodejs.org/) (developed on Node 24) and npm.

```cmd
:: 1. Clone the repository
git clone <your-repo-url>
cd elegantbook-web-preview

:: 2. Install dependencies
npm install

:: 3. Start the dev server
npm run dev
```

Open the URL Vite prints (http://localhost:5173). The app seeds itself with sample ElegantBook documents (English and Chinese) on first load.

To produce and inspect a production build:

```cmd
npm run build
npm run preview
```

The build output in `dist/` is a static site — deployable as-is to Vercel, Netlify, GitHub Pages, or any static host (see `DEPLOY.md`).

## Usage

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload. |
| `npm run build` | Type-check (`tsc`) and produce a production build in `dist/`. |
| `npm run preview` | Serve the production build locally. |
| `npm run typecheck` | Type-check only. |
| `npm run smoke` | Headless engine test: parses the samples, runs KaTeX, and verifies the incremental cache. |

Day-to-day flow:

1. Pick a document in the sidebar **Library** (or create one with **+**).
2. Edit LaTeX in the **Source** tab — the **Rendered** tab updates incrementally as you type.
3. Click rendered blocks to select them; **view source ↪** jumps to the matching LaTeX.
4. To use the AI agent, pick a model from the chat header, paste your own API key into the masked bar (Save → Confirm), select a block, and type an instruction — the returned LaTeX replaces the block (undo with `Ctrl+Z`). With no selection, your question is answered using the whole document as context.
5. **⬇ PDF** exports the rendered document via the browser print dialog ("Save as PDF").

### A note on API keys (security & CORS)

Keys are stored **only in the current tab's `sessionStorage`** — never in `localStorage`, never logged, sent only to the chosen provider's endpoint — and vanish when the tab closes. Because calls go browser → provider directly, they depend on the provider's CORS policy: **Anthropic is the known-good direct path**; other vendors may require a small proxy (a clear "may not allow browser calls" message distinguishes this from an auth error). A reply truncated by the max-tokens limit is reported as an error rather than silently applied to your document.

## Supported LaTeX subset

- Preamble metadata (`\title`, `\subtitle`, `\author`, `\institute`, `\date`, `\version`, `\bioinfo`), `\maketitle`, `\tableofcontents`.
- Sectioning `\part` … `\subsubsection` (incl. starred forms) with automatic numbering.
- ElegantBook theorem-class boxes (`definition`, `theorem`, `lemma`, `corollary`, `proposition`, `example`, `exercise`, `problem`) and callouts (`note`, `remark`, `conclusion`, `assumption`, `property`, `solution`, `proof` with ∎), numbered per family within each chapter.
- Lists (`itemize`/`enumerate`/`description`, nested), `introduction`/`problemset`, `quote`, `verbatim`/`lstlisting`, `figure` (captioned placeholder).
- Math: inline `$…$`/`\(…\)`, display `$$…$$`/`\[…\]`, and `equation`/`align`/`gather`/`multline`/… via KaTeX.
- Inline markup: `\textbf`, `\emph`, `\texttt`, `\underline`, `\textsc`, `\href`, `\url`, `\textcolor`, `\footnote`, with graceful degradation of unknown commands.

**Limitations:** this is a structural converter, not a TeX engine. Cross-references render as neutral markers, `\includegraphics` shows a placeholder, and custom macros / `tabular` / TikZ / bibliographies are not interpreted (unknown environments fall back to rendering their inner content).

## Extending

- **Server-side compilation** — swap the engine call in `src/worker/useRenderer.ts` for a backend fetch (e.g. `latexmk`); the UI, tabs, and cache layer are unaffected.
- **Another chat backend** — implement the `AssistantBackend` interface in `src/chat/assistant.ts`.
- **More sample documents** — drop a `.tex` into `public/samples/` and list it in `public/samples/manifest.json`.
