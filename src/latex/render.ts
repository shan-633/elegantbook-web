import type { ParsedBlock, DocMeta } from './types';
import type { MathSpan } from './math';
import { renderMath } from './math';
import { renderInline } from './inline';
import { parseBlocks } from './parse';
import { lookupEnv, envDisplay, UI_LABELS } from './environments';
import type { Lang } from './environments';
import { escapeHtml, NUM_PLACEHOLDER, MATH_TOKEN_RE, CODE_BEGIN, CODE_END } from './util';

// Replace every math placeholder token with its rendered KaTeX HTML. Done once,
// at the end of a block's expensive render, so cached HTML is token-free and
// independent of the spans array of any later parse.
export function substituteMath(html: string, spans: MathSpan[]): string {
  return html.replace(MATH_TOKEN_RE, (_full, _kind, num) => {
    const span = spans[Number(num)];
    return span ? renderMath(span) : '';
  });
}

const HEADING_TAG = ['h1', 'h2', 'h3', 'h4', 'h5'];

// Render the contents of an environment body (paragraphs, nested lists, math,
// nested boxes…) to token-carrying HTML. Tokens are resolved by the caller.
function renderFragment(text: string, meta: DocMeta, lang: Lang): string {
  return parseBlocks(text)
    .map((b) => blockToHtml(b, meta, true, lang))
    .join('');
}

function renderListItem(raw: string, meta: DocMeta, lang: Lang): string {
  // Description-style item: \item[term] description
  const m = /^\s*\[([\s\S]*?)\]/.exec(raw);
  if (m) {
    const term = renderInline(m[1]);
    const rest = renderFragment(raw.slice(m.index + m[0].length), meta, lang);
    return `<dt>${term}</dt><dd>${rest}</dd>`;
  }
  return `<li>${renderFragment(raw, meta, lang)}</li>`;
}

/**
 * Render one parsed block to HTML that still contains math tokens and a
 * NUM_PLACEHOLDER where a number will later be injected. `nested` suppresses
 * numbering for blocks rendered inside another block's body. `lang` selects the
 * generated label language (English vs Chinese ElegantBook).
 */
export function blockToHtml(block: ParsedBlock, meta: DocMeta, nested: boolean, lang: Lang): string {
  switch (block.kind) {
    case 'maketitle':
    case 'toc':
      return ''; // produced during assembly

    case 'heading': {
      const level = block.level ?? 1;
      const tag = HEADING_TAG[Math.min(level, HEADING_TAG.length - 1)];
      const showNum = !nested && !block.starred;
      const num = showNum ? `<span class="sec-num">${NUM_PLACEHOLDER}</span> ` : '';
      return `<${tag} class="doc-h doc-h${level}">${num}${renderInline(block.title ?? '')}</${tag}>`;
    }

    case 'paragraph':
      return `<p>${renderInline(block.body ?? '')}</p>`;

    case 'displaymath':
      return `<div class="math-display">${block.source}</div>`;

    case 'code': {
      // Restore \begin / \end that were neutralized during extraction.
      const code = (block.body ?? '').replaceAll(CODE_BEGIN, '\\begin').replaceAll(CODE_END, '\\end');
      return `<pre class="code"><code>${escapeHtml(code)}</code></pre>`;
    }

    case 'quote':
      return `<blockquote class="doc-quote">${renderFragment(block.body ?? '', meta, lang)}</blockquote>`;

    case 'figure': {
      const label = block.src ? escapeHtml(block.src) : 'image';
      const caption = block.caption
        ? `<figcaption><span class="fig-label">${UI_LABELS[lang].figure} ${NUM_PLACEHOLDER}.</span> ${renderInline(block.caption)}</figcaption>`
        : '';
      return `<figure class="doc-figure"><div class="img-placeholder"><span class="img-icon">&#128247;</span><span class="img-name">${label}</span></div>${caption}</figure>`;
    }

    case 'list': {
      const items = block.items ?? [];
      if (block.env === 'description') {
        return `<dl class="doc-dl">${items.map((it) => renderListItem(it, meta, lang)).join('')}</dl>`;
      }
      if (block.env === 'introduction') {
        return `<div class="intro-box"><div class="intro-head">${UI_LABELS[lang].introduction}</div><ul>${items
          .map((it) => `<li>${renderFragment(it, meta, lang)}</li>`)
          .join('')}</ul></div>`;
      }
      const tag = block.ordered ? 'ol' : 'ul';
      const cls = block.env === 'problemset' ? ' class="problemset"' : '';
      return `<${tag}${cls}>${items.map((it) => `<li>${renderFragment(it, meta, lang)}</li>`).join('')}</${tag}>`;
    }

    case 'theorem': {
      const spec = lookupEnv(block.env ?? '');
      if (!spec) return `<div class="thm">${renderFragment(block.body ?? '', meta, lang)}</div>`;
      const numbered = spec.numbered && !nested;
      const numHtml = numbered ? ` <span class="thm-num">${NUM_PLACEHOLDER}</span>` : '';
      const titleHtml = block.title
        ? ` <span class="thm-title">(${renderInline(block.title)})</span>`
        : '';
      return (
        `<div class="thm thm-${spec.palette}">` +
        `<div class="thm-head"><span class="thm-name">${envDisplay(block.env ?? '', lang)}</span>${numHtml}${titleHtml}</div>` +
        `<div class="thm-body">${renderFragment(block.body ?? '', meta, lang)}</div>` +
        `</div>`
      );
    }

    case 'callout': {
      const spec = lookupEnv(block.env ?? '');
      const display = block.env ? envDisplay(block.env, lang) : 'Note';
      const palette = spec?.palette ?? 'gray';
      if (spec?.kind === 'proof') {
        const bodyHtml = renderFragment(block.body ?? '', meta, lang);
        const qed = '<span class="qed" aria-hidden="true">&#8718;</span>';
        // Place the QED mark at the end of the last paragraph (on the last
        // line), so it doesn't float onto the following block.
        const body = bodyHtml.endsWith('</p>') ? `${bodyHtml.slice(0, -4)} ${qed}</p>` : `${bodyHtml} ${qed}`;
        return `<div class="proof"><span class="proof-label">${display}.</span> ${body}</div>`;
      }
      return (
        `<div class="callout callout-${palette}">` +
        `<div class="callout-head">${display}</div>` +
        `<div class="callout-body">${renderFragment(block.body ?? '', meta, lang)}</div>` +
        `</div>`
      );
    }

    default:
      return '';
  }
}

// The cacheable unit: full expensive render of a block (math resolved), still
// carrying NUM_PLACEHOLDER for cheap numbering during assembly.
export function renderBlockCore(block: ParsedBlock, spans: MathSpan[], meta: DocMeta, lang: Lang): string {
  return substituteMath(blockToHtml(block, meta, false, lang), spans);
}
