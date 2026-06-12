// Registry of the ElegantBook theorem-class / hint / conclusion environments.
//
// ElegantBook builds these on tcolorbox. We approximate the look with CSS:
//  - `theorem` kind  -> colored header bar + tinted body, numbered within chapter
//  - `callout` kind  -> light box, no number, starts with a bold label
//  - `proof`  kind   -> plain paragraph, italic label, ends with a QED mark
//
// `palette` selects the accent color (see styles/elegant.css for the variables).

export type EnvKind = 'theorem' | 'callout' | 'proof';
export type Palette = 'main' | 'second' | 'third' | 'example' | 'note' | 'gray';

export interface EnvSpec {
  display: string;
  kind: EnvKind;
  palette: Palette;
  numbered: boolean;
  /** Counter family; environments sharing a family share a counter. */
  family: string;
  /** Supports the `{title}{label}` or `[title]` argument form. */
  takesTitle: boolean;
}

const T = (
  display: string,
  palette: Palette,
  opts: Partial<EnvSpec> = {},
): EnvSpec => ({
  display,
  kind: 'theorem',
  palette,
  numbered: true,
  family: display.toLowerCase(),
  takesTitle: true,
  ...opts,
});

const C = (display: string, palette: Palette = 'gray'): EnvSpec => ({
  display,
  kind: 'callout',
  palette,
  numbered: false,
  family: display.toLowerCase(),
  takesTitle: false,
});

export const ENVIRONMENTS: Record<string, EnvSpec> = {
  // theorem-class (numbered, colored, accept a title)
  definition: T('Definition', 'main'),
  theorem: T('Theorem', 'second'),
  lemma: T('Lemma', 'second'),
  corollary: T('Corollary', 'second'),
  proposition: T('Proposition', 'third'),

  // example-class (numbered, no title argument by default)
  example: T('Example', 'example', { takesTitle: false }),
  exercise: T('Exercise', 'example', { takesTitle: false }),
  problem: T('Problem', 'example', { takesTitle: false }),

  // hint / conclusion (unnumbered callouts)
  note: C('Note', 'note'),
  remark: C('Remark', 'gray'),
  conclusion: C('Conclusion', 'second'),
  assumption: C('Assumption', 'gray'),
  property: C('Property', 'gray'),
  solution: C('Solution', 'example'),

  // proof gets its own kind (QED mark, italic label)
  proof: { display: 'Proof', kind: 'proof', palette: 'gray', numbered: false, family: 'proof', takesTitle: false },
};

export function lookupEnv(name: string): EnvSpec | undefined {
  return ENVIRONMENTS[name];
}

export type Lang = 'en' | 'cn';

// Chinese labels for the theorem-class / hint / proof environments, used when
// the document is `\documentclass[lang=cn]{elegantbook}` (or is detected to be
// Chinese). English falls back to each EnvSpec's `display`.
const CN_LABELS: Record<string, string> = {
  definition: '定义',
  theorem: '定理',
  lemma: '引理',
  corollary: '推论',
  proposition: '命题',
  example: '例',
  exercise: '练习',
  problem: '习题',
  note: '笔记',
  remark: '备注',
  conclusion: '结论',
  assumption: '假设',
  property: '性质',
  solution: '解',
  proof: '证明',
};

export function envDisplay(name: string, lang: Lang): string {
  if (lang === 'cn' && CN_LABELS[name]) return CN_LABELS[name];
  return ENVIRONMENTS[name]?.display ?? name;
}

// Generated UI strings (TOC title, figure caption prefix, …) per language.
export const UI_LABELS: Record<Lang, { contents: string; figure: string; introduction: string; version: string }> = {
  en: { contents: 'Contents', figure: 'Figure', introduction: 'Introduction', version: 'Version' },
  cn: { contents: '目录', figure: '图', introduction: '引言', version: '版本' },
};

// Environments that are math and must be handled by KaTeX, not the structural
// parser. Caught during the math-extraction pass.
export const MATH_ENVIRONMENTS = new Set([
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
  'displaymath',
  'math',
  'eqnarray',
  'eqnarray*',
]);

// List environments handled structurally.
export const LIST_ENVIRONMENTS = new Set(['itemize', 'enumerate', 'description']);

// Verbatim-like environments rendered as code blocks.
export const CODE_ENVIRONMENTS = new Set(['verbatim', 'lstlisting', 'minted']);

// Bare commands in the document body that carry no rendered content.
export const IGNORED_COMMANDS = new Set([
  'frontmatter',
  'mainmatter',
  'backmatter',
  'appendix',
  'newpage',
  'clearpage',
  'cleardoublepage',
  'bigskip',
  'medskip',
  'smallskip',
  'noindent',
  'centering',
  'printindex',
  'listoffigures',
  'listoftables',
  'printbibliography',
]);
