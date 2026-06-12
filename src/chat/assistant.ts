import type { OutlineItem, RenderResult } from '../latex';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: string[]; // data URLs (user-attached images, vision models only)
}

export const WELCOME_MESSAGE: ChatMessage = {
  role: 'assistant',
  content:
    "Hi — I'm your ElegantBook reading assistant. I can outline the document, summarize what it contains, or explain how the preview renders.\n\nAsk me anything, or type **help**.",
};

/** Lightweight summary of the loaded document handed to the assistant. */
export interface DocContext {
  fileName: string;
  title?: string;
  author?: string;
  outline: OutlineItem[];
  counts: {
    headings: number;
    theorems: number;
    callouts: number;
    lists: number;
    figures: number;
    equations: number;
  };
  renderMs: number;
}

/**
 * A chat backend. The app ships with {@link LocalAssistant}, which answers from
 * the parsed document without any network access. To use a real model, provide
 * another implementation (e.g. one that calls the Claude Messages API through a
 * small server proxy) and pass it to <ChatPanel backend={...} />.
 */
export interface AssistantBackend {
  readonly name: string;
  reply(history: ChatMessage[], ctx: DocContext): Promise<string>;
}

export function buildDocContext(fileName: string, result: RenderResult): DocContext {
  let theorems = 0;
  let callouts = 0;
  let lists = 0;
  let figures = 0;
  let headings = 0;
  for (const s of result.sections) {
    for (const b of s.blocks) {
      if (b.kind === 'theorem') theorems++;
      else if (b.kind === 'callout') callouts++;
      else if (b.kind === 'list') lists++;
      else if (b.kind === 'figure') figures++;
      else if (b.kind === 'heading') headings++;
    }
  }
  return {
    fileName,
    title: result.meta.title,
    author: result.meta.author,
    outline: result.outline,
    counts: {
      headings,
      theorems,
      callouts,
      lists,
      figures,
      equations: result.stats.mathCount,
    },
    renderMs: result.stats.ms,
  };
}

const plain = (s?: string): string =>
  (s ?? '')
    .replace(/\\LaTeX\s*\{?\}?/g, 'LaTeX')
    .replace(/\\TeX\b/g, 'TeX')
    .replace(/[{}\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function outlineSketch(outline: OutlineItem[]): string {
  if (!outline.length) return 'This document has no sectioning commands yet.';
  return outline
    .slice(0, 18)
    .map((o) => `${'  '.repeat(o.level)}• ${o.number ? o.number + ' ' : ''}${o.title}`)
    .join('\n');
}

/**
 * Deterministic, offline assistant. Intent is matched by keywords; every answer
 * is grounded in the currently loaded document so the panel feels live.
 */
export class LocalAssistant implements AssistantBackend {
  readonly name = 'Local assistant (offline)';

  async reply(history: ChatMessage[], ctx: DocContext): Promise<string> {
    const last = [...history].reverse().find((m) => m.role === 'user');
    const q = (last?.content ?? '').toLowerCase();
    const c = ctx.counts;

    const has = (...words: string[]): boolean => words.some((w) => q.includes(w));

    if (!q || has('help', 'what can you', 'how do i', 'capab')) {
      return [
        `I'm a local assistant wired to **${ctx.fileName}**. I read the parsed ElegantBook document, so I can:`,
        '• outline its structure  ("show the outline")',
        '• summarize what it contains  ("what is in this file?")',
        '• explain ElegantBook environments  ("explain the theorem box")',
        '• describe how the preview renders  ("how does rendering work?")',
        '',
        'Try the Source tab on the right — edit the LaTeX and the preview re-renders incrementally.',
      ].join('\n');
    }

    if (has('outline', 'structure', 'sections', 'chapters', 'table of contents', 'toc', 'navigate')) {
      return `Outline of ${ctx.fileName}:\n\n${outlineSketch(ctx.outline)}\n\nClick any entry in the left sidebar to jump to it.`;
    }

    if (has('title', 'author', 'about', 'what is this', 'summary', 'summarize', 'overview', "what's in", 'what is in', 'contain')) {
      const lines = [
        ctx.title ? `“${plain(ctx.title)}”${ctx.author ? ` by ${plain(ctx.author)}` : ''}` : `File: ${ctx.fileName}`,
        '',
        `It currently has ${c.headings} headings, ${c.theorems} theorem-style boxes, ${c.callouts} callouts, ${c.lists} lists, ${c.figures} figures, and ${c.equations} math expressions.`,
      ];
      if (ctx.outline.length) lines.push('', 'Top-level sections:', outlineSketch(ctx.outline.filter((o) => o.level <= 1)));
      return lines.join('\n');
    }

    if (has('how many', 'count', 'number of', 'equations', 'theorem', 'definition', 'figure')) {
      return [
        `In ${ctx.fileName} I count:`,
        `• ${c.theorems} theorem-class boxes (definition / theorem / lemma / …)`,
        `• ${c.callouts} callouts (note / remark / proof / …)`,
        `• ${c.equations} math expressions rendered with KaTeX`,
        `• ${c.lists} lists and ${c.figures} figures`,
        `• ${c.headings} section headings`,
      ].join('\n');
    }

    if (has('render', 'katex', 'perform', 'fast', 'optim', 'worker', 'cache', 'speed', 'incremental')) {
      return [
        'Rendering pipeline:',
        '1. The LaTeX is parsed into sections and small blocks.',
        '2. Math spans are pulled out and rendered with KaTeX.',
        '3. Each block is rendered once and cached by a hash of its source.',
        '4. All of this runs in a Web Worker, so the UI never blocks.',
        '',
        `When you edit the Source tab, only the blocks whose text actually changed are re-rendered — the rest come straight from cache. The last render took ${ctx.renderMs.toFixed(1)} ms.`,
      ].join('\n');
    }

    if (has('elegantbook', 'environment', 'box', 'note', 'proof', 'callout', 'definition box')) {
      return [
        'ElegantBook builds its colored boxes on tcolorbox. This preview approximates them:',
        '• definition → green box, numbered within the chapter',
        '• theorem / lemma / corollary → blue box',
        '• proposition → violet box',
        '• example / exercise / problem → amber box',
        '• note / remark / conclusion → light callouts',
        '• proof → plain paragraph ending with a ∎',
        '',
        'Each box is `\\begin{theorem}{title}{label} … \\end{theorem}` in the source.',
      ].join('\n');
    }

    if (has('hello', 'hi', 'hey', 'thanks', 'thank you')) {
      return `Hi! I'm looking at ${ctx.fileName}. Ask me for its outline, a summary, or how the preview renders.`;
    }

    return [
      `I'm an offline assistant, so I can't answer that freely — but I can tell you about **${ctx.fileName}**.`,
      '',
      `It has ${c.theorems} theorem boxes, ${c.equations} equations and ${c.headings} headings. Ask me to “show the outline” or “summarize this file”.`,
    ].join('\n');
  }
}
