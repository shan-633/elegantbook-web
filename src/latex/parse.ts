import type { DocMeta, ParsedBlock } from './types';
import type { MathSpan } from './math';
import {
  readGroup,
  readArg,
  readOptional,
  mathToken,
  isLoneDisplayMath,
  CODE_BEGIN,
  CODE_END,
} from './util';
import {
  MATH_ENVIRONMENTS,
  CODE_ENVIRONMENTS,
  LIST_ENVIRONMENTS,
  lookupEnv,
} from './environments';
import type { Lang } from './environments';

const BEGIN = '\\begin{';

// ---------------------------------------------------------------------------
// Pass 1: pull every math span out of the body, replacing it with an opaque
// token, and strip comments. Verbatim/code environments are copied through
// untouched so their `$`, `%`, braces etc. survive literally.
// ---------------------------------------------------------------------------
export function extractMath(src: string): { text: string; spans: MathSpan[]; map: number[] } {
  const spans: MathSpan[] = [];
  let out = '';
  // map[k] = index in `src` of the source char that produced out-char k.
  const map: number[] = [];
  let i = 0;
  const n = src.length;

  const emit = (s: string, srcIdx: number): void => {
    out += s;
    for (let k = 0; k < s.length; k++) map.push(srcIdx);
  };
  const emitRange = (a: number, b: number): void => {
    for (let k = a; k < b; k++) {
      out += src[k];
      map.push(k);
    }
  };
  const pushMath = (tex: string, display: boolean, srcStart: number): void => {
    emit(mathToken(spans.length, display), srcStart);
    spans.push({ tex: tex.trim(), display });
  };

  while (i < n) {
    const c = src[i];

    if (c === '\\') {
      const next = src[i + 1];

      if (next === '(') {
        const end = src.indexOf('\\)', i + 2);
        const stop = end === -1 ? n : end;
        pushMath(src.slice(i + 2, stop), false, i);
        i = end === -1 ? n : end + 2;
        continue;
      }
      if (next === '[') {
        const end = src.indexOf('\\]', i + 2);
        const stop = end === -1 ? n : end;
        pushMath(src.slice(i + 2, stop), true, i);
        i = end === -1 ? n : end + 2;
        continue;
      }
      if (src.startsWith(BEGIN, i)) {
        const braceEnd = src.indexOf('}', i + BEGIN.length);
        if (braceEnd !== -1) {
          const env = src.slice(i + BEGIN.length, braceEnd);
          const endTok = `\\end{${env}}`;
          const end = src.indexOf(endTok, braceEnd);
          const stop = end === -1 ? n : end + endTok.length;
          if (MATH_ENVIRONMENTS.has(env)) {
            pushMath(src.slice(i, stop), true, i);
            i = stop;
            continue;
          }
          if (CODE_ENVIRONMENTS.has(env)) {
            // Copy raw (no comment/math processing), but neutralize any literal
            // \begin / \end inside the code so they cannot be mistaken for
            // structural environment delimiters by the next pass. Done char-by-
            // char so the position map stays exact.
            const innerStart = braceEnd + 1;
            const innerEnd = end === -1 ? n : end;
            emitRange(i, innerStart); // '\begin{env}'
            let k = innerStart;
            while (k < innerEnd) {
              if (src.startsWith('\\begin', k)) {
                emit(CODE_BEGIN, k);
                k += 6;
              } else if (src.startsWith('\\end', k)) {
                emit(CODE_END, k);
                k += 4;
              } else {
                emit(src[k], k);
                k++;
              }
            }
            if (end !== -1) emit(endTok, end);
            i = stop;
            continue;
          }
        }
        emit('\\begin', i);
        i += 6;
        continue;
      }
      // Any other escaped char/command: copy `\X` verbatim and continue. This
      // preserves \%, \$, \{ … as well as command names for the next pass.
      emitRange(i, Math.min(i + 2, n));
      i += 2;
      continue;
    }

    if (c === '$') {
      if (src[i + 1] === '$') {
        const end = src.indexOf('$$', i + 2);
        const stop = end === -1 ? n : end;
        pushMath(src.slice(i + 2, stop), true, i);
        i = end === -1 ? n : end + 2;
        continue;
      }
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '$') break;
        j++;
      }
      pushMath(src.slice(i + 1, j), false, i);
      i = j + 1;
      continue;
    }

    if (c === '%') {
      // Comment: drop to end of line, keep the newline.
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      i = j;
      continue;
    }

    emit(c, i);
    i++;
  }

  return { text: out, spans, map };
}

// ---------------------------------------------------------------------------
// Preamble metadata + body extraction.
// ---------------------------------------------------------------------------
function detectLang(preamble: string, body: string): Lang {
  // Prefer the explicit \documentclass option: lang=cn / lang=en (or a bare cn/en).
  const m = /\\documentclass\s*\[([^\]]*)\]/.exec(preamble);
  const opts = m ? m[1] : '';
  if (/\blang\s*=\s*cn\b/i.test(opts) || /(^|,)\s*cn\s*(,|$)/i.test(opts)) return 'cn';
  if (/\blang\s*=\s*en\b/i.test(opts) || /(^|,)\s*en\s*(,|$)/i.test(opts)) return 'en';
  // No explicit option → infer from content (more CJK than Latin letters → cn).
  const cjk = (body.match(/[一-鿿]/g) ?? []).length;
  const latin = (body.match(/[A-Za-z]/g) ?? []).length;
  return cjk > latin ? 'cn' : 'en';
}

export function parsePreamble(tex: string): {
  meta: DocMeta;
  body: string;
  bodyOffset: number;
  lang: Lang;
  titleRange: { start: number; end: number } | null;
} {
  const beginDoc = tex.indexOf('\\begin{document}');
  const preamble = beginDoc === -1 ? tex : tex.slice(0, beginDoc);
  const bodyOffset = beginDoc === -1 ? 0 : beginDoc + '\\begin{document}'.length;
  let body = tex.slice(bodyOffset);
  const endDoc = body.indexOf('\\end{document}');
  if (endDoc !== -1) body = body.slice(0, endDoc);
  const lang = detectLang(preamble, body);

  // Track the source span of the title-page commands (in original-tex offsets;
  // the preamble starts at offset 0) so the rendered title card maps back to it.
  let titleStart = Infinity;
  let titleEnd = -1;

  const grab = (cmd: string, track = true): string | undefined => {
    const m = new RegExp(`\\\\${cmd}\\s*\\{`).exec(preamble);
    if (!m) return undefined;
    const open = m.index + m[0].length - 1;
    const g = readGroup(preamble, open);
    if (track) {
      titleStart = Math.min(titleStart, m.index);
      titleEnd = Math.max(titleEnd, g.end);
    }
    const content = g.content.trim();
    return content || undefined;
  };

  const meta: DocMeta = {
    title: grab('title'),
    subtitle: grab('subtitle'),
    author: grab('author'),
    institute: grab('institute'),
    date: grab('date'),
    version: grab('version'),
    cover: grab('cover', false),
    logo: grab('logo', false),
  };

  const bio = new RegExp(`\\\\bioinfo\\s*\\{`).exec(preamble);
  if (bio) {
    const g1 = readGroup(preamble, bio.index + bio[0].length - 1);
    const g2 = readArg(preamble, g1.end);
    titleStart = Math.min(titleStart, bio.index);
    titleEnd = Math.max(titleEnd, g2 ? g2.end : g1.end);
    meta.bioinfo = [g1.content.trim(), g2?.content.trim()].filter(Boolean).join(': ');
  }

  const titleRange = titleEnd > titleStart ? { start: titleStart, end: titleEnd } : null;

  return { meta, body, bodyOffset, lang, titleRange };
}

// ---------------------------------------------------------------------------
// Pass 2: structural parse of the (math-tokenised) body into blocks.
// ---------------------------------------------------------------------------
const SECTION_CMDS = ['chapter', 'section', 'subsection', 'subsubsection', 'part'] as const;
const SECTION_LEVEL: Record<string, number> = {
  part: 0,
  chapter: 0,
  section: 1,
  subsection: 2,
  subsubsection: 3,
};

const MARKERS = [
  ...SECTION_CMDS.map((c) => `\\${c}`),
  '\\maketitle',
  '\\tableofcontents',
  BEGIN,
];

function findEnvEnd(text: string, from: number, env: string): number {
  const beginTok = `\\begin{${env}}`;
  const endTok = `\\end{${env}}`;
  let depth = 1;
  let k = from;
  while (k < text.length) {
    const nb = text.indexOf(beginTok, k);
    const ne = text.indexOf(endTok, k);
    if (ne === -1) return -1;
    if (nb !== -1 && nb < ne) {
      depth++;
      k = nb + beginTok.length;
    } else {
      depth--;
      if (depth === 0) return ne;
      k = ne + endTok.length;
    }
  }
  return -1;
}

// Split a list environment body into raw `\item` chunks.
function splitItems(body: string): string[] {
  const items: string[] = [];
  const re = /\\item\b/g;
  let m = re.exec(body);
  if (!m) return [];
  let last = m.index + m[0].length;
  while ((m = re.exec(body)) !== null) {
    items.push(body.slice(last, m.index).trim());
    last = m.index + m[0].length;
  }
  items.push(body.slice(last).trim());
  return items.filter((s) => s.length > 0);
}

// Pull the leading {title}{label} or [title] off a theorem-class body.
function parseTheoremArgs(
  inner: string,
  takesTitle: boolean,
): { title: string; body: string } {
  let k = 0;
  while (k < inner.length && /\s/.test(inner[k])) k++;

  const opt = readOptional(inner, k);
  if (opt) return { title: opt.content, body: inner.slice(opt.end) };

  if (takesTitle && inner[k] === '{') {
    const g1 = readGroup(inner, k);
    let k2 = g1.end;
    while (k2 < inner.length && /\s/.test(inner[k2])) k2++;
    if (inner[k2] === '{') {
      const g2 = readGroup(inner, k2);
      return { title: g1.content, body: inner.slice(g2.end) };
    }
  }
  return { title: '', body: inner };
}

function parseFigure(inner: string, source: string): ParsedBlock {
  let caption = '';
  let imgSrc = '';
  const capM = /\\caption\s*\{/.exec(inner);
  if (capM) caption = readGroup(inner, capM.index + capM[0].length - 1).content;
  const incM = /\\includegraphics\s*(?:\[[^\]]*\])?\s*\{/.exec(inner);
  if (incM) imgSrc = readGroup(inner, incM.index + incM[0].length - 1).content;
  return { kind: 'figure', source, caption, src: imgSrc };
}

export function parseBlocks(text: string, depth = 0, baseOffset = 0): ParsedBlock[] {
  const blocks: ParsedBlock[] = [];
  const n = text.length;
  let i = 0;

  const nextMarker = (from: number): { index: number; marker: string } | null => {
    let best = -1;
    let marker = '';
    for (const mk of MARKERS) {
      const idx = text.indexOf(mk, from);
      if (idx !== -1 && (best === -1 || idx < best)) {
        best = idx;
        marker = mk;
      }
    }
    return best === -1 ? null : { index: best, marker };
  };

  // Split a text chunk (starting at local index `chunkStart`) into paragraphs,
  // recording each one's absolute offset range for source mapping.
  const emitText = (chunk: string, chunkStart: number): void => {
    const re = /\n[ \t]*\n/g;
    let last = 0;
    let m: RegExpExecArray | null;
    const segs: Array<[number, number]> = [];
    while ((m = re.exec(chunk)) !== null) {
      segs.push([last, m.index]);
      last = m.index + m[0].length;
    }
    segs.push([last, chunk.length]);
    for (const [a, b] of segs) {
      const raw = chunk.slice(a, b);
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const lead = raw.length - raw.trimStart().length;
      const tStart = baseOffset + chunkStart + a + lead;
      const tEnd = tStart + trimmed.length;
      if (isLoneDisplayMath(trimmed)) {
        blocks.push({ kind: 'displaymath', source: trimmed, tStart, tEnd });
      } else {
        blocks.push({ kind: 'paragraph', source: trimmed, body: trimmed, tStart, tEnd });
      }
    }
  };

  while (i < n) {
    const mk = nextMarker(i);
    if (!mk) {
      emitText(text.slice(i), i);
      break;
    }
    if (mk.index > i) emitText(text.slice(i, mk.index), i);
    i = mk.index;
    const blockStart = i;

    if (mk.marker === '\\maketitle') {
      const len = '\\maketitle'.length;
      blocks.push({ kind: 'maketitle', source: '\\maketitle', tStart: baseOffset + blockStart, tEnd: baseOffset + blockStart + len });
      i += len;
      continue;
    }
    if (mk.marker === '\\tableofcontents') {
      const len = '\\tableofcontents'.length;
      blocks.push({ kind: 'toc', source: '\\tableofcontents', tStart: baseOffset + blockStart, tEnd: baseOffset + blockStart + len });
      i += len;
      continue;
    }

    if (mk.marker === BEGIN) {
      const m = /^\\begin\{([a-zA-Z*]+)\}/.exec(text.slice(i));
      if (!m) {
        i += BEGIN.length;
        continue;
      }
      const env = m[1];
      const contentStart = i + m[0].length;
      const endIdx = findEnvEnd(text, contentStart, env);
      const inner = endIdx === -1 ? text.slice(contentStart) : text.slice(contentStart, endIdx);
      const blockEnd = endIdx === -1 ? n : endIdx + `\\end{${env}}`.length;
      const source = text.slice(i, blockEnd);
      const tStart = baseOffset + blockStart;
      const tEnd = baseOffset + blockEnd;
      i = blockEnd;

      if (LIST_ENVIRONMENTS.has(env)) {
        blocks.push({ kind: 'list', source, env, ordered: env === 'enumerate', items: splitItems(inner), tStart, tEnd });
      } else if (CODE_ENVIRONMENTS.has(env)) {
        blocks.push({ kind: 'code', source, env, body: inner.replace(/^\n/, '').replace(/\n$/, ''), tStart, tEnd });
      } else if (env === 'figure' || env === 'figure*') {
        const fig = parseFigure(inner, source);
        fig.tStart = tStart;
        fig.tEnd = tEnd;
        blocks.push(fig);
      } else if (env === 'quote' || env === 'quotation' || env === 'verse') {
        blocks.push({ kind: 'quote', source, body: inner, tStart, tEnd });
      } else if (env === 'introduction' || env === 'problemset') {
        blocks.push({ kind: 'list', source, env, ordered: env === 'problemset', items: splitItems(inner), tStart, tEnd });
      } else {
        const spec = lookupEnv(env);
        if (spec) {
          const { title, body } = parseTheoremArgs(inner, spec.takesTitle);
          blocks.push({ kind: spec.kind === 'theorem' ? 'theorem' : 'callout', source, env, title, body, tStart, tEnd });
        } else if (depth < 24) {
          // Unknown container (center, abstract, minipage, …): render contents.
          for (const b of parseBlocks(inner, depth + 1, baseOffset + contentStart)) blocks.push(b);
        } else {
          // Pathologically deep nesting — stop recursing, keep the text.
          emitText(inner, contentStart);
        }
      }
      continue;
    }

    // Sectioning command.
    const head = /^\\(chapter|section|subsection|subsubsection|part)(\*)?/.exec(text.slice(i));
    if (!head) {
      i += 1;
      continue;
    }
    let j = i + head[0].length;
    const optTitle = readOptional(text, j);
    if (optTitle) j = optTitle.end;
    const arg = readArg(text, j);
    if (!arg) {
      i = j;
      continue;
    }
    blocks.push({
      kind: 'heading',
      source: text.slice(i, arg.end),
      level: SECTION_LEVEL[head[1]],
      title: arg.content,
      cmd: head[1],
      starred: !!head[2],
      tStart: baseOffset + blockStart,
      tEnd: baseOffset + arg.end,
    });
    i = arg.end;
  }

  return blocks;
}
