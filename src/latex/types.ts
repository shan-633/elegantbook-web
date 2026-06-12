// Core data model shared by the parser, the renderer, the worker and the UI.

export interface DocMeta {
  title?: string;
  subtitle?: string;
  author?: string;
  institute?: string;
  date?: string;
  version?: string;
  cover?: string;
  logo?: string;
  bioinfo?: string;
}

export type BlockKind =
  | 'maketitle'
  | 'toc'
  | 'heading'
  | 'paragraph'
  | 'theorem' // colored, numbered tcolorbox-style environments
  | 'callout' // note / remark / conclusion / proof ...
  | 'list'
  | 'displaymath'
  | 'code'
  | 'figure'
  | 'quote';

/**
 * A structural unit produced by the parser. `source` is the verbatim slice it
 * was parsed from and is the *only* thing the expensive render depends on, so
 * it is used as the cache key. Numbering is applied later and cheaply, so it is
 * deliberately NOT part of the cached HTML.
 */
export interface ParsedBlock {
  kind: BlockKind;
  source: string;
  env?: string; // environment name when applicable
  level?: number; // heading: 0 chapter, 1 section, 2 subsection, 3 subsubsection
  title?: string; // raw title (heading text or theorem title argument)
  body?: string; // raw inner content
  ordered?: boolean; // list ordering
  items?: string[]; // raw list items
  starred?: boolean; // starred (unnumbered) sectioning command
  cmd?: string; // sectioning command name: chapter/section/subsection/...
  lang?: string; // code language hint
  caption?: string; // figure caption
  src?: string; // figure image path
  tStart?: number; // start offset of this block in the math-extracted text
  tEnd?: number; // end offset of this block in the math-extracted text
}

export interface OutlineItem {
  id: string;
  level: number;
  title: string; // plain text (no markup)
  number: string; // e.g. "1.2"
}

export interface RenderedBlock {
  id: string;
  kind: BlockKind;
  html: string;
  fromCache: boolean;
  // Character range of this block in the ORIGINAL .tex source (for click→source
  // mapping). Undefined for synthesized blocks like the title card / TOC.
  srcStart?: number;
  srcEnd?: number;
}

export interface RenderedSection {
  id: string;
  level: number; // heading level that opened the section (0/1)
  number: string;
  title: string; // plain text
  blocks: RenderedBlock[];
}

export interface RenderStats {
  totalBlocks: number;
  renderedBlocks: number; // cache misses (expensive)
  cachedBlocks: number; // cache hits (cheap)
  mathCount: number;
  ms: number;
}

export interface RenderResult {
  meta: DocMeta;
  outline: OutlineItem[];
  sections: RenderedSection[];
  stats: RenderStats;
}
