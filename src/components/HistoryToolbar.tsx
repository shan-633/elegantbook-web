import type { HistoryEntry } from '../history';

const ICON = {
  fill: 'none' as const,
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function SaveIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" {...ICON}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}
function UndoIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" {...ICON}>
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  );
}
function RedoIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" {...ICON}>
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  );
}

interface HistoryToolbarProps {
  states: HistoryEntry[];
  index: number;
  canUndo: boolean;
  canRedo: boolean;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onJump: (i: number) => void;
}

export function HistoryToolbar({
  states,
  index,
  canUndo,
  canRedo,
  onSave,
  onUndo,
  onRedo,
  onJump,
}: HistoryToolbarProps) {
  return (
    <div className="history-tb">
      <button className="icon-btn" onClick={onSave} title="Save (Ctrl+S)" aria-label="Save">
        <SaveIcon />
      </button>
      <div className="history-hover">
        <button
          className="icon-btn"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          <UndoIcon />
        </button>
        <button
          className="icon-btn"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
        >
          <RedoIcon />
        </button>
        <div className="hist-popover" role="menu" aria-label="History">
          <div className="hist-head">History · {states.length}/6</div>
          {states.map((s, i) => (
            <button
              key={i}
              className={`hist-item${i === index ? ' current' : ''}${i > index ? ' future' : ''}`}
              onClick={() => onJump(i)}
              role="menuitem"
              title={i > index ? 'Future state (inactive) — click to redo to it' : 'Click to roll back to this state'}
            >
              <span className="hist-dot" aria-hidden="true" />
              <span className="hist-label">{s.label}</span>
              {i === index && <span className="hist-now">current</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
