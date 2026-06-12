import {
  escapeHtml,
  escapeAttr,
  safeUrl,
  safeColor,
  readGroup,
  readArg,
  readOptional,
  TOKEN_OPEN,
  TOKEN_CLOSE,
} from './util';

// Single-argument commands that map to a simple wrapper tag.
const WRAPPERS: Record<string, [string, string]> = {
  textbf: ['<strong>', '</strong>'],
  textit: ['<em>', '</em>'],
  textsl: ['<em>', '</em>'],
  emph: ['<em>', '</em>'],
  texttt: ['<code>', '</code>'],
  textsf: ['<span class="sf">', '</span>'],
  textrm: ['<span class="rm">', '</span>'],
  underline: ['<u>', '</u>'],
  uline: ['<u>', '</u>'],
  sout: ['<s>', '</s>'],
  textsc: ['<span class="sc">', '</span>'],
  textsuperscript: ['<sup>', '</sup>'],
  textsubscript: ['<sub>', '</sub>'],
  superscript: ['<sup>', '</sup>'],
  subscript: ['<sub>', '</sub>'],
};

// No-argument symbol commands.
const SYMBOLS: Record<string, string> = {
  LaTeX: 'L<span class="latex-a">a</span>T<span class="latex-e">e</span>X',
  LaTeXe: 'LaTeX 2&#x3b5;',
  TeX: 'T<span class="latex-e">e</span>X',
  dots: '&hellip;',
  ldots: '&hellip;',
  cdots: '&middot;&middot;&middot;',
  textellipsis: '&hellip;',
  S: '&sect;',
  P: '&para;',
  copyright: '&copy;',
  pounds: '&pound;',
  dag: '&dagger;',
  ddag: '&Dagger;',
  textbackslash: '\\',
  textasciitilde: '~',
  textasciicircum: '^',
  today: '',
};

const ESCAPABLE = new Set(['%', '&', '_', '#', '$', '{', '}', ' ', ',', ';', ':', '!']);

/**
 * Render inline LaTeX (no block structure) to an HTML string. Math placeholder
 * tokens are passed through verbatim — they are swapped for KaTeX output later.
 */
export function renderInline(input: string): string {
  let out = '';
  let i = 0;
  const n = input.length;

  while (i < n) {
    const c = input[i];

    if (c === TOKEN_OPEN) {
      const end = input.indexOf(TOKEN_CLOSE, i);
      if (end === -1) {
        i++;
        continue;
      }
      out += input.slice(i, end + 1);
      i = end + 1;
      continue;
    }

    if (c === '\\') {
      // Escaped special character: \%  \&  \_  \#  \$  \{  \}  \  (space) etc.
      const next = input[i + 1];
      if (next === '\\') {
        out += '<br/>';
        i += 2;
        continue;
      }
      if (next !== undefined && ESCAPABLE.has(next) && !/[a-zA-Z]/.test(next)) {
        out += escapeHtml(next === ' ' ? ' ' : next);
        i += 2;
        continue;
      }

      const m = /^\\([a-zA-Z]+)\*?/.exec(input.slice(i));
      if (!m) {
        i += 1; // stray backslash, drop
        continue;
      }
      const name = m[1];
      let j = i + m[0].length;

      if (name === 'href') {
        const url = readArg(input, j);
        const text = url ? readArg(input, url.end) : null;
        if (url && text) {
          out += `<a href="${escapeAttr(safeUrl(url.content))}" target="_blank" rel="noopener">${renderInline(text.content)}</a>`;
          i = text.end;
          continue;
        }
      } else if (name === 'url') {
        const url = readArg(input, j);
        if (url) {
          out += `<a href="${escapeAttr(safeUrl(url.content))}" target="_blank" rel="noopener">${escapeHtml(url.content)}</a>`;
          i = url.end;
          continue;
        }
      } else if (name === 'textcolor') {
        const color = readArg(input, j);
        const text = color ? readArg(input, color.end) : null;
        if (color && text) {
          out += `<span style="color:${escapeAttr(safeColor(color.content))}">${renderInline(text.content)}</span>`;
          i = text.end;
          continue;
        }
      } else if (name === 'footnote') {
        const arg = readArg(input, j);
        if (arg) {
          out += `<sup class="footnote" title="${escapeAttr(arg.content.replace(/\s+/g, ' ').trim())}">&dagger;</sup>`;
          i = arg.end;
          continue;
        }
      } else if (name === 'label' || name === 'index') {
        const arg = readArg(input, j);
        if (arg) {
          i = arg.end;
          continue;
        }
      } else if (name === 'ref' || name === 'eqref' || name === 'pageref' || name === 'cref' || name === 'autoref' || name === 'Cref') {
        const arg = readArg(input, j);
        if (arg) {
          out += `<span class="xref" title="cross-reference to ${escapeAttr(arg.content)}">[ref]</span>`;
          i = arg.end;
          continue;
        }
      } else if (name === 'cite' || name === 'citep' || name === 'citet') {
        const opt = readOptional(input, j);
        if (opt) j = opt.end;
        const arg = readArg(input, j);
        if (arg) {
          out += `<span class="cite" title="${escapeAttr(arg.content)}">[cite]</span>`;
          i = arg.end;
          continue;
        }
      } else if (WRAPPERS[name]) {
        const arg = readArg(input, j);
        if (arg) {
          const [openTag, closeTag] = WRAPPERS[name];
          out += `${openTag}${renderInline(arg.content)}${closeTag}`;
          i = arg.end;
          continue;
        }
      } else if (SYMBOLS[name] !== undefined) {
        out += SYMBOLS[name];
        i = j;
        continue;
      }

      // Unknown command: drop the command, render any following group inline.
      const arg = readArg(input, j);
      if (arg) {
        out += renderInline(arg.content);
        i = arg.end;
      } else {
        i = j;
      }
      continue;
    }

    if (c === '{') {
      const grp = readGroup(input, i);
      out += renderInline(grp.content);
      i = grp.end;
      continue;
    }
    if (c === '}') {
      i++;
      continue;
    }
    if (c === '~') {
      out += '&nbsp;';
      i++;
      continue;
    }
    if (c === '`') {
      // LaTeX opening quotes: `` -> “, ` -> ‘
      if (input[i + 1] === '`') {
        out += '&ldquo;';
        i += 2;
      } else {
        out += '&lsquo;';
        i += 1;
      }
      continue;
    }
    if (c === "'") {
      if (input[i + 1] === "'") {
        out += '&rdquo;';
        i += 2;
      } else {
        out += '&rsquo;';
        i += 1;
      }
      continue;
    }
    if (c === '-') {
      if (input.slice(i, i + 3) === '---') {
        out += '&mdash;';
        i += 3;
        continue;
      }
      if (input.slice(i, i + 2) === '--') {
        out += '&ndash;';
        i += 2;
        continue;
      }
      out += '-';
      i++;
      continue;
    }

    // Literal run until the next character that needs handling.
    let j = i;
    while (
      j < n &&
      input[j] !== '\\' &&
      input[j] !== '{' &&
      input[j] !== '}' &&
      input[j] !== '~' &&
      input[j] !== '`' &&
      input[j] !== "'" &&
      input[j] !== '-' &&
      input[j] !== TOKEN_OPEN
    ) {
      j++;
    }
    out += escapeHtml(input.slice(i, j));
    i = j;
  }

  return out;
}

// Strip all markup to plain text (used for outline / nav titles).
export function toPlainText(input: string): string {
  const html = renderInline(input);
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&hellip;/g, '…')
    .replace(/&[a-z]+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
