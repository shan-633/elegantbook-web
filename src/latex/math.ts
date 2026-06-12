import katex from 'katex';

export interface MathSpan {
  tex: string;
  display: boolean;
}

// KaTeX understands these environments directly (in display mode).
const KATEX_NATIVE_ENV = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'gather',
  'gather*',
  'alignat',
  'alignat*',
  'multline',
  'multline*',
  'flalign',
  'flalign*',
  'split',
  'CD',
]);

/**
 * Render one math span to an HTML string. `throwOnError: false` means a single
 * malformed equation renders as a red inline error instead of blanking the doc.
 */
export function renderMath(span: MathSpan): string {
  let tex = span.tex;
  let display = span.display;

  // Normalise the few environments KaTeX does not support natively.
  const envMatch = /^\s*\\begin\{([a-z*]+)\}([\s\S]*)\\end\{\1\}\s*$/i.exec(tex);
  if (envMatch) {
    const env = envMatch[1];
    const inner = envMatch[2];
    if (env === 'displaymath' || env === 'math') {
      tex = inner;
      display = env === 'displaymath';
    } else if (env === 'eqnarray' || env === 'eqnarray*') {
      tex = `\\begin{aligned}${inner.replace(/&\s*=\s*&/g, '&=&')}\\end{aligned}`;
      display = true;
    } else if (KATEX_NATIVE_ENV.has(env)) {
      display = true; // keep the full \begin..\end, KaTeX handles it
    }
  }

  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: false,
      // Only trust \href with a safe protocol; block javascript:/data: and all
      // other trust-gated commands (\includegraphics, \htmlData, …).
      trust: (ctx) =>
        ctx.command === '\\href' && /^(https?:|mailto:|tel:|\/|#)/i.test(ctx.url ?? ''),
      output: 'html',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `<span class="math-error" title="${msg.replace(/"/g, '&quot;')}">[math error]</span>`;
  }
}
