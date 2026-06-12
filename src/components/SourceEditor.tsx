import { useEffect, useMemo, useRef } from 'react';

export interface SourceHighlight {
  start: number;
  end: number;
  nonce: number;
}

interface SourceEditorProps {
  value: string;
  onChange: (value: string) => void;
  highlight?: SourceHighlight | null;
  onCursor?: (offset: number) => void;
}

export function SourceEditor({ value, onChange, highlight, onCursor }: SourceEditorProps) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLPreElement>(null);

  const lineNumbers = useMemo(() => {
    const n = value.split('\n').length;
    let s = '';
    for (let i = 1; i <= n; i++) s += i + '\n';
    return s;
  }, [value]);

  const syncScroll = () => {
    if (gutterRef.current && taRef.current) {
      gutterRef.current.scrollTop = taRef.current.scrollTop;
    }
  };

  // When a rendered block maps here, select its source range and scroll to it.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta || !highlight) return;
    const start = Math.min(highlight.start, value.length);
    const end = Math.min(highlight.end, value.length);
    ta.focus();
    ta.setSelectionRange(start, end);
    const line = value.slice(0, start).split('\n').length - 1;
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 21;
    ta.scrollTop = Math.max(0, line * lh - 80);
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
    onCursor?.(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight]);

  return (
    <div className="source">
      <pre className="gutter" ref={gutterRef} aria-hidden="true">
        {lineNumbers}
      </pre>
      <textarea
        ref={taRef}
        className="source-area"
        spellCheck={false}
        wrap="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        onSelect={(e) => onCursor?.(e.currentTarget.selectionStart)}
        aria-label="LaTeX source"
      />
    </div>
  );
}
