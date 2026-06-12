import { useEffect, useRef } from 'react';
import type { RenderedSection } from '../latex';

export interface NavTarget {
  id: string;
  nonce: number;
  align?: 'start' | 'center';
}

interface RenderedViewProps {
  sections: RenderedSection[];
  navTarget: NavTarget | null;
  selectedIds: string[];
  onSelectBlock: (id: string | null, shift: boolean) => void;
}

export function RenderedView({ sections, navTarget, selectedIds, onSelectBlock }: RenderedViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const selected = new Set(selectedIds);

  // Scroll to a block when the sidebar / TOC / cursor-anchor requests it.
  useEffect(() => {
    if (!navTarget) return;
    const el = ref.current?.querySelector<HTMLElement>(`#${CSS.escape(navTarget.id)}`);
    el?.scrollIntoView({ behavior: 'smooth', block: navTarget.align ?? 'start' });
  }, [navTarget]);

  const onClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;

    // In-document anchors (#block-N) smooth-scroll — EXCEPT inside the TOC,
    // where the entries fill the whole block: there a click falls through to
    // block selection so \tableofcontents is selectable like any other block
    // (section navigation stays available from the sidebar outline).
    const anchor = target.closest('a');
    const href = anchor?.getAttribute('href');
    if (href && href.startsWith('#')) {
      e.preventDefault();
      // A bare "#" (safeUrl's placeholder for a blocked scheme) has no target —
      // querySelector('#') would throw. Let it fall through to selection.
      if (href.length > 1 && !anchor?.closest('.doc-toc')) {
        ref.current
          ?.querySelector<HTMLElement>(`#${CSS.escape(href.slice(1))}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }

    const block = target.closest<HTMLElement>('.doc-block');

    // Shift-click → range selection (File-Explorer style). Clear any stray text
    // selection the shift-drag may have started so only the block overlay shows.
    if (e.shiftKey) {
      onSelectBlock(block?.id ?? null, true);
      window.getSelection()?.removeAllRanges();
      return;
    }

    // Plain click: don't hijack a text selection the user made to copy.
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;
    onSelectBlock(block?.id ?? null, false);
  };

  return (
    <div
      className="rendered elegant-doc"
      ref={ref}
      onClick={onClick}
      // Stop shift-mousedown from starting a native text selection.
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault();
      }}
    >
      <div className="page">
        {sections.map((s) => (
          <section className="doc-section" key={s.id} data-section={s.id}>
            {s.blocks.map((b) => (
              <div
                key={b.id}
                id={b.id}
                className={`doc-block${selected.has(b.id) ? ' selected' : ''}`}
                data-kind={b.kind}
                data-src-start={b.srcStart}
                data-src-end={b.srcEnd}
                dangerouslySetInnerHTML={{ __html: b.html }}
              />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
