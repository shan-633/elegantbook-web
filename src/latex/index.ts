import { hashString } from './hash';
import { parsePreamble, extractMath, parseBlocks } from './parse';
import { renderBlockCore } from './render';
import { renderInline, toPlainText } from './inline';
import { lookupEnv, UI_LABELS } from './environments';
import type { Lang } from './environments';
import { escapeHtml, NUM_PLACEHOLDER, MATH_TOKEN_RE } from './util';
import type { RenderResult, RenderedSection, OutlineItem, DocMeta } from './types';

export type { RenderResult, RenderedSection, RenderedBlock, OutlineItem, DocMeta } from './types';

/** Cache of expensive per-block HTML, keyed by a hash of the block source. */
export type RenderCache = Map<string, string>;
export function createCache(): RenderCache {
  return new Map();
}

const ROMAN: Array<[number, string]> = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];
function toRoman(n: number): string {
  let out = '';
  let v = n;
  for (const [num, sym] of ROMAN) {
    while (v >= num) {
      out += sym;
      v -= num;
    }
  }
  return out || 'I';
}

function titleCardHtml(meta: DocMeta, lang: Lang): string {
  if (!meta.title && !meta.author) return '';
  const parts: string[] = ['<div class="title-card">'];
  if (meta.title) parts.push(`<h1 class="doc-title">${renderInline(meta.title)}</h1>`);
  if (meta.subtitle) parts.push(`<p class="doc-subtitle">${renderInline(meta.subtitle)}</p>`);
  if (meta.author) parts.push(`<p class="doc-author">${renderInline(meta.author)}</p>`);
  const sub: string[] = [];
  if (meta.institute) sub.push(renderInline(meta.institute));
  if (meta.date) sub.push(renderInline(meta.date));
  if (meta.version) sub.push(`${UI_LABELS[lang].version} ${renderInline(meta.version)}`);
  if (sub.length) parts.push(`<p class="doc-meta">${sub.join(' &middot; ')}</p>`);
  parts.push('</div>');
  return parts.join('');
}

function tocHtml(outline: OutlineItem[], lang: Lang): string {
  if (!outline.length) return '';
  const items = outline
    .map(
      (o) =>
        `<li class="toc-l${o.level}"><a href="#${o.id}"><span class="toc-num">${o.number}</span><span class="toc-text">${escapeHtml(
          o.title,
        )}</span></a></li>`,
    )
    .join('');
  return `<nav class="doc-toc"><div class="toc-title">${UI_LABELS[lang].contents}</div><ul>${items}</ul></nav>`;
}

/**
 * Full render pipeline:
 *  1. preamble + math extraction + structural parse
 *  2. expensive per-block render, served from `cache` when the block source is
 *     unchanged (this is the incremental optimization)
 *  3. cheap assembly: numbering, section grouping, outline, title card, TOC
 */
export function renderDocument(tex: string, cache: RenderCache): RenderResult {
  const t0 = performance.now();

  const { meta, body, bodyOffset, lang, titleRange } = parsePreamble(tex);
  const { text, spans, map } = extractMath(body);
  const blocks = parseBlocks(text);
  const hasChapters = blocks.some((b) => b.kind === 'heading' && b.cmd === 'chapter');

  // Map an offset in the extracted text back to an offset in the original .tex.
  const mapLen = map.length;
  const toSrc = (t: number): number =>
    bodyOffset + (t < mapLen ? map[t] : mapLen ? map[mapLen - 1] + 1 : 0);
  const srcRange = (b: { tStart?: number; tEnd?: number }): { srcStart?: number; srcEnd?: number } => {
    if (b.tStart == null || b.tEnd == null) return {};
    const last = Math.max(b.tStart, b.tEnd - 1);
    const srcEnd = last < mapLen ? bodyOffset + map[last] + 1 : toSrc(b.tEnd);
    return { srcStart: toSrc(b.tStart), srcEnd };
  };

  // --- Step 2: cached expensive render ---
  let renderedBlocks = 0;
  let cachedBlocks = 0;
  const cores: string[] = new Array(blocks.length).fill('');
  const fromCache: boolean[] = new Array(blocks.length).fill(false);
  blocks.forEach((b, idx) => {
    if (b.kind === 'maketitle' || b.kind === 'toc') return;
    // Expand math tokens to their actual TeX (length-prefixed, with the D/I
    // mode) so the key tracks math *content*, not just token position — an
    // in-place edit like `$x+1$`→`$x+2$` keeps the same token index but must
    // invalidate the cache.
    const keySource = b.source.replace(MATH_TOKEN_RE, (_m, kind: string, num: string) => {
      const t = spans[Number(num)]?.tex ?? '';
      return `${kind}${t.length}~${t}`;
    });
    // lang affects generated labels, so it must be part of the cache key.
    const key = hashString(`${b.kind}|${lang}|${keySource}`);
    const hit = cache.get(key);
    if (hit !== undefined) {
      cores[idx] = hit;
      fromCache[idx] = true;
      cachedBlocks++;
    } else {
      const html = renderBlockCore(b, spans, meta, lang);
      cache.set(key, html);
      cores[idx] = html;
      renderedBlocks++;
    }
  });

  // --- Step 3: cheap assembly ---
  const outline: OutlineItem[] = [];
  const sections: RenderedSection[] = [];
  let chapter = 0;
  let section = 0;
  let subsection = 0;
  let subsubsection = 0;
  let part = 0;
  let figureNo = 0;
  const family: Record<string, number> = {};
  const resetFamilies = (): void => {
    for (const k of Object.keys(family)) delete family[k];
  };

  const boundary = hasChapters ? 0 : 1;
  let current: RenderedSection = {
    id: 'sec-intro',
    level: -1,
    number: '',
    title: meta.title ? toPlainText(meta.title) : 'Document',
    blocks: [],
  };
  const finalize = (): void => {
    if (current.blocks.length) sections.push(current);
  };

  blocks.forEach((b, idx) => {
    const id = `block-${idx}`;
    let html = cores[idx];
    let number = '';

    if (b.kind === 'heading') {
      const cmd = b.cmd ?? 'section';
      if (!b.starred) {
        if (cmd === 'part') {
          part++;
          number = toRoman(part);
        } else if (cmd === 'chapter') {
          chapter++;
          section = 0;
          subsection = 0;
          subsubsection = 0;
          figureNo = 0;
          resetFamilies();
          number = `${chapter}`;
        } else if (cmd === 'section') {
          section++;
          subsection = 0;
          subsubsection = 0;
          number = hasChapters ? `${chapter}.${section}` : `${section}`;
        } else if (cmd === 'subsection') {
          subsection++;
          subsubsection = 0;
          number = hasChapters ? `${chapter}.${section}.${subsection}` : `${section}.${subsection}`;
        } else if (cmd === 'subsubsection') {
          subsubsection++;
          number = hasChapters
            ? `${chapter}.${section}.${subsection}.${subsubsection}`
            : `${section}.${subsection}.${subsubsection}`;
        }
        html = html.replaceAll(NUM_PLACEHOLDER, number);
      }

      const level = b.level ?? 0;
      if (level <= 2) outline.push({ id, level, title: toPlainText(b.title ?? ''), number });

      if (level <= boundary) {
        finalize();
        current = { id, level, number, title: toPlainText(b.title ?? ''), blocks: [] };
      }
    } else if (b.kind === 'maketitle') {
      html = titleCardHtml(meta, lang);
    } else if (b.kind === 'theorem' || b.kind === 'callout') {
      const spec = lookupEnv(b.env ?? '');
      if (spec?.numbered) {
        family[spec.family] = (family[spec.family] ?? 0) + 1;
        const c = family[spec.family];
        number = hasChapters && chapter > 0 ? `${chapter}.${c}` : `${c}`;
        html = html.replaceAll(NUM_PLACEHOLDER, number);
      }
    } else if (b.kind === 'figure') {
      figureNo++;
      const f = hasChapters && chapter > 0 ? `${chapter}.${figureNo}` : `${figureNo}`;
      html = html.replaceAll(NUM_PLACEHOLDER, f);
    }

    // The title card (\maketitle) maps to the preamble title-page commands,
    // not to the \maketitle token, so clicking it selects the real source.
    const range =
      b.kind === 'maketitle' && titleRange
        ? { srcStart: titleRange.start, srcEnd: titleRange.end }
        : srcRange(b);
    current.blocks.push({ id, kind: b.kind, html, fromCache: fromCache[idx], ...range });
  });
  finalize();

  // TOC blocks depend on the finished outline — fill them now.
  const toc = tocHtml(outline, lang);
  for (const s of sections) {
    for (const blk of s.blocks) {
      if (blk.kind === 'toc') blk.html = toc;
    }
  }

  const ms = performance.now() - t0;
  return {
    meta,
    outline,
    sections,
    stats: {
      totalBlocks: blocks.length,
      renderedBlocks,
      cachedBlocks,
      mathCount: spans.length,
      ms,
    },
  };
}
