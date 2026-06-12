// Headless smoke test of the LaTeX engine: runs the real parser + KaTeX over the
// bundled samples, then exercises the incremental block cache. Bundled with
// esbuild and run under Node (see package.json "smoke").
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { renderDocument, createCache } from '../src/latex';
import { extractLatex } from '../src/ai/providers';
import { seedHistory, commitHistory, canUndo, canRedo, MAX_HISTORY } from '../src/history';

const here = dirname(fileURLToPath(import.meta.url));
const samplesDir = join(here, '..', 'public', 'samples');

const SAMPLES = ['elegant-intro.tex', 'linear-algebra.tex', 'real-analysis.tex'];

let failures = 0;
const check = (cond: boolean, msg: string): void => {
  if (!cond) {
    failures++;
    console.log(`  FAIL ${msg}`);
  } else {
    console.log(`  ok   ${msg}`);
  }
};

// Private-use sentinels that must never leak into the rendered HTML.
const sentinels = [0xe000, 0xe001, 0xe002].map((c) => String.fromCharCode(c));

for (const name of SAMPLES) {
  const tex = readFileSync(join(samplesDir, name), 'utf8');
  console.log(`\n=== ${name} ===`);

  const cache = createCache();
  const r1 = renderDocument(tex, cache);

  const allHtml = r1.sections.flatMap((s) => s.blocks.map((b) => b.html)).join('\n');
  const mathErrors = (allHtml.match(/math-error|katex-error/g) ?? []).length;

  check(r1.sections.length > 0, `produced ${r1.sections.length} sections`);
  check(r1.outline.length > 0, `outline has ${r1.outline.length} entries`);
  check(allHtml.includes('katex'), 'contains rendered KaTeX output');
  check(mathErrors === 0, `no math errors (found ${mathErrors})`);
  check(allHtml.includes('thm-head'), 'contains theorem boxes');
  check(
    sentinels.every((s) => !allHtml.includes(s)),
    'no leftover placeholder tokens (math / number sentinels)',
  );
  check(r1.meta.title !== undefined, `parsed title: ${r1.meta.title?.slice(0, 40) ?? '(none)'}`);
  console.log(
    `  stats: ${r1.stats.renderedBlocks} rendered, ${r1.stats.cachedBlocks} cached, ` +
      `${r1.stats.mathCount} eqns, ${r1.stats.ms.toFixed(1)} ms`,
  );

  // Incremental cache: an identical re-render should be a full cache hit.
  const r2 = renderDocument(tex, cache);
  check(r2.stats.renderedBlocks === 0, `re-render fully cached (rendered=${r2.stats.renderedBlocks})`);
  check(r2.stats.cachedBlocks > 0, `re-render reused ${r2.stats.cachedBlocks} cached blocks`);

  // Edit a few words: only the changed blocks re-render.
  const edited = tex
    .replace('right triangle', 'RIGHT triangle')
    .replace('eigenvalue of $A$', 'EIGENVALUE of $A$')
    .replace('converges to a limit', 'CONVERGES to a limit');
  if (edited !== tex) {
    const r3 = renderDocument(edited, cache);
    check(
      r3.stats.renderedBlocks >= 1 && r3.stats.renderedBlocks <= 3,
      `single edit re-rendered ${r3.stats.renderedBlocks} block(s), reused ${r3.stats.cachedBlocks}`,
    );
  }
}

// Source mapping: a rendered block's srcStart/srcEnd must point at the matching
// text in the ORIGINAL .tex.
console.log('\n=== source mapping (click → source) ===');
{
  const tex = readFileSync(join(samplesDir, 'elegant-intro.tex'), 'utf8');
  const r = renderDocument(tex, createCache());
  const all = r.sections.flatMap((s) => s.blocks);
  const para = all.find(
    (b) => b.srcStart != null && b.srcEnd != null && tex.slice(b.srcStart, b.srcEnd).includes('This preview renders'),
  );
  check(!!para, 'found the "This preview renders" paragraph via source map');
  if (para) {
    const slice = tex.slice(para.srcStart, para.srcEnd);
    check(slice.trimStart().startsWith('This preview renders'), 'mapped range starts at the paragraph');
    check(para.kind === 'paragraph', `block kind is paragraph (got ${para.kind})`);
  }
  const def = all.find(
    (b) => b.kind === 'theorem' && b.srcStart != null && tex.slice(b.srcStart, b.srcEnd).includes('\\begin{definition}'),
  );
  check(!!def, 'theorem box maps back to its \\begin{definition} source');
}

// The title card must map to the PREAMBLE title commands, not the \maketitle token.
console.log('\n=== title card → preamble source mapping ===');
{
  const tex = readFileSync(join(samplesDir, 'linear-algebra.tex'), 'utf8');
  const r = renderDocument(tex, createCache());
  const title = r.sections.flatMap((s) => s.blocks).find((b) => b.kind === 'maketitle');
  check(!!title && title.srcStart != null && title.srcEnd != null, 'title card has a source range');
  if (title && title.srcStart != null && title.srcEnd != null) {
    const slice = tex.slice(title.srcStart, title.srcEnd);
    check(slice.includes('\\title{Eigenvalues'), 'title-card range covers \\title{...}');
    check(slice.includes('\\version{1.0}'), 'title-card range reaches \\version{...}');
    check(!slice.includes('\\maketitle'), 'range is the preamble metadata, not the \\maketitle token');
  }
}

// Regression: editing math *in place* keeps the same positional token, so the
// cache key must depend on math content, not token position.
console.log('\n=== in-place math edit (cache invalidation) ===');
{
  const cache = createCache();
  const a = '\\section{Constant}\nThe value is $x + 1$ in this paragraph.\n';
  const b = '\\section{Constant}\nThe value is $x + 2$ in this paragraph.\n';
  renderDocument(a, cache);
  const r = renderDocument(b, cache);
  check(r.stats.renderedBlocks >= 1, `edited math re-rendered the block (rendered=${r.stats.renderedBlocks}, cached=${r.stats.cachedBlocks})`);
  check(r.stats.cachedBlocks >= 1, 'unchanged heading still served from cache');
}

// Regression: \begin/\end inside a verbatim block must not corrupt structure.
console.log('\n=== code block with structural delimiters ===');
{
  const tex =
    '\\begin{itemize}\n\\item before\n\\begin{verbatim}\n\\begin{itemize}\\end{itemize}\n\\end{verbatim}\n\\item after\n\\end{itemize}\n';
  const r = renderDocument(tex, createCache());
  const html = r.sections.flatMap((s) => s.blocks.map((x) => x.html)).join('\n');
  check(html.includes('before') && html.includes('after'), 'outer list survives verbatim delimiters');
  check(html.includes('\\begin{itemize}'), 'verbatim shows literal \\begin{itemize}');
}

// AI response → LaTeX extraction (must not leak a code-fence language tag).
console.log('\n=== AI extractLatex ===');
check(extractLatex('```latex\nA \\alpha B\n```') === 'A \\alpha B', 'extracts ```latex fence');
check(extractLatex('```\nplain text\n```') === 'plain text', 'extracts a bare ``` fence');
check(extractLatex('```python\nx = 1\n```') === 'x = 1', 'consumes a non-latex language tag (no leak)');
check(extractLatex('raw $x^2$ no fence') === 'raw $x^2$ no fence', 'passes unfenced text through');
check(extractLatex('   \n  ') === '', 'empty/whitespace response → empty string');

// Photoshop-style history: branching (gray-out → purge) and the 6-state cap.
console.log('\n=== history states ===');
{
  let h = seedHistory('A');
  h = commitHistory(h, 'AB', 'type', false);
  h = commitHistory(h, 'ABC', 'type', false);
  h = commitHistory(h, 'ABCD', 'type', false);
  check(h.states.length === 4 && h.index === 3, `linear commits build states (len=${h.states.length}, idx=${h.index})`);

  h = { ...h, index: 1 }; // jump back (undo to state 1)
  check(canUndo(h) && canRedo(h), 'parked mid-stack: can undo AND redo (future grayed)');

  const branched = commitHistory(h, 'XY', 'type', false); // new edit while parked
  check(branched.states.length === 3 && branched.index === 2, `new edit purges the future (len=${branched.states.length}, idx=${branched.index})`);
  check(branched.states[2].content === 'XY' && !canRedo(branched), 'branch becomes the new tip; redo gone after purge');

  let g = seedHistory('0');
  for (let i = 1; i <= 8; i++) g = commitHistory(g, String(i), 'type', false);
  check(g.states.length === MAX_HISTORY && g.index === MAX_HISTORY - 1, `history capped at ${MAX_HISTORY} (len=${g.states.length})`);
  check(g.states[g.states.length - 1].content === '8', 'newest state kept after cap');

  let c = seedHistory('');
  c = commitHistory(c, 'a', 'type', false);
  c = commitHistory(c, 'ab', 'type', true); // coalesce
  check(c.states.length === 2 && c.states[1].content === 'ab', 'typing burst coalesces into one state');
}

// Language detection: ElegantBook lang=cn must switch generated labels to Chinese.
console.log('\n=== language (cn vs en) ===');
{
  const cn =
    '\\documentclass[lang=cn]{elegantbook}\n\\begin{document}\n\\tableofcontents\n\\chapter{开始}\n\\begin{definition}{度量空间}{d}\n度量空间是一个二元组。\n\\end{definition}\n\\begin{proof}\n显然成立。\n\\end{proof}\n\\end{document}';
  const hcn = renderDocument(cn, createCache()).sections.flatMap((s) => s.blocks.map((b) => b.html)).join('\n');
  check(hcn.includes('定义') && !/>Definition</.test(hcn), 'lang=cn → 定义 (not "Definition")');
  check(hcn.includes('证明'), 'lang=cn → 证明 for proof');
  check(hcn.includes('目录'), 'lang=cn → 目录 for the table of contents');

  const en =
    '\\documentclass[lang=en]{elegantbook}\n\\begin{document}\n\\tableofcontents\n\\chapter{Start}\n\\begin{definition}{Metric}{d}\nA metric space.\n\\end{definition}\n\\end{document}';
  const hen = renderDocument(en, createCache()).sections.flatMap((s) => s.blocks.map((b) => b.html)).join('\n');
  check(hen.includes('Definition') && hen.includes('Contents'), 'lang=en → "Definition" / "Contents"');

  const auto =
    '\\documentclass{elegantbook}\n\\begin{document}\n\\begin{theorem}{勾股定理}{t}\n在直角三角形中，两条直角边的平方和等于斜边的平方，这是一条基本定理。\n\\end{theorem}\n\\end{document}';
  const hauto = renderDocument(auto, createCache()).sections.flatMap((s) => s.blocks.map((b) => b.html)).join('\n');
  check(hauto.includes('定理'), 'no lang option + CJK content → detected as cn (定理)');
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`);
process.exit(failures === 0 ? 0 : 1);
