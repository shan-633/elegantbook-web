// Small shared helpers.

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

// Control characters (incl. tab/newline/CR) that browsers strip out of a URL
// scheme — must be removed before scheme validation. Built via a constructor so
// no literal control characters live in this source file.
const CONTROL_CHARS = new RegExp('[\\u0000-\\u001f\\u007f]', 'g');

// Allow only safe URL schemes in links; neutralize javascript:, data:, etc.
// (the rendered HTML is injected with dangerouslySetInnerHTML).
export function safeUrl(url: string): string {
  const u = url.replace(CONTROL_CHARS, '');
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u; // explicit safe scheme
  if (/^[/#.?]/.test(u)) return u; // relative path or anchor
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '#'; // any other explicit scheme → block
  if (/:(?![/?#])/.test(u)) return '#'; // stray colon (obfuscated scheme) → block
  return u; // schemeless (e.g. example.com/page)
}

// Allow only well-formed CSS color values in a style attribute, so a
// \textcolor argument cannot inject extra CSS declarations (position:fixed,
// background:url(...), …).
export function safeColor(color: string): string {
  const c = color.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(c)) return c;
  if (/^(rgb|rgba|hsl|hsla)\([0-9.,%/\s]+\)$/i.test(c)) return c;
  if (/^[a-z]+$/i.test(c)) return c; // named color
  return 'inherit';
}

// Sentinels that neutralize \begin / \end *inside* verbatim-style code so their
// literal text cannot confuse the structural environment matcher. Restored to
// real text when the code block is rendered.
export const CODE_BEGIN = String.fromCharCode(0xe005);
export const CODE_END = String.fromCharCode(0xe006);

// --- Math placeholder tokens -------------------------------------------------
// A math span is replaced by `OPEN <D|I> <index> CLOSE` before structural
// parsing (D = display, I = inline), then swapped for KaTeX output once a block
// is rendered. Private-use delimiters guarantee no collision with document text
// and are built via fromCharCode so no invisible characters live in the source.
export const TOKEN_OPEN = String.fromCharCode(0xe000);
export const TOKEN_CLOSE = String.fromCharCode(0xe001);

// Placeholder for a theorem/heading number, filled cheaply during assembly so
// the expensive (cached) render stays numbering-independent.
export const NUM_PLACEHOLDER = String.fromCharCode(0xe002);

export function mathToken(index: number, display: boolean): string {
  return `${TOKEN_OPEN}${display ? 'D' : 'I'}${index}${TOKEN_CLOSE}`;
}

export const MATH_TOKEN_RE = new RegExp(`${TOKEN_OPEN}([DI])(\\d+)${TOKEN_CLOSE}`, 'g');

// True when `s` (trimmed) is exactly one display-math token.
export function isLoneDisplayMath(s: string): boolean {
  const re = new RegExp(`^${TOKEN_OPEN}D(\\d+)${TOKEN_CLOSE}$`);
  return re.test(s.trim());
}

// --- Brace / argument reading ------------------------------------------------

// Read a balanced { ... } group; `open` must point at '{'. Returns the inner
// content and the index just past the closing '}'.
export function readGroup(s: string, open: number): { content: string; end: number } {
  let depth = 0;
  let i = open;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return { content: s.slice(open + 1, i), end: i + 1 };
    }
  }
  return { content: s.slice(open + 1), end: s.length };
}

// Read a `{...}` argument at/after `i` (skipping whitespace). null if absent.
export function readArg(s: string, i: number): { content: string; end: number } | null {
  let j = i;
  while (j < s.length && /\s/.test(s[j])) j++;
  if (s[j] !== '{') return null;
  return readGroup(s, j);
}

// Read a `[...]` optional argument at/after `i`. null if absent.
export function readOptional(s: string, i: number): { content: string; end: number } | null {
  let j = i;
  while (j < s.length && /\s/.test(s[j])) j++;
  if (s[j] !== '[') return null;
  const close = s.indexOf(']', j);
  if (close === -1) return null;
  return { content: s.slice(j + 1, close), end: close + 1 };
}
