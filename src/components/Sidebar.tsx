import { useState } from 'react';
import type { OutlineItem } from '../latex';
import type { Doc } from '../workspace';

interface SidebarProps {
  docs: Doc[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: () => void;
  outline: OutlineItem[];
  onNavigate: (id: string) => void;
}

export function Sidebar({
  docs,
  activeId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  outline,
  onNavigate,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const startRename = (d: Doc) => {
    setEditingId(d.id);
    setDraft(d.name);
  };
  const commitRename = () => {
    if (editingId) onRename(editingId, draft);
    setEditingId(null);
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">E</div>
        <div className="brand-text">
          <div className="brand-title">ElegantBook</div>
          <div className="brand-sub">Web Preview</div>
        </div>
      </div>

      <nav className="nav-group">
        <div className="nav-label-row">
          <span className="nav-label">Library</span>
          <button className="nav-add" title="New document" aria-label="New document" onClick={onCreate}>
            +
          </button>
        </div>
        <ul className="nav-list">
          {docs.map((d) => {
            const active = d.id === activeId;
            return (
              <li key={d.id}>
                <div className={`lib-item${active ? ' active' : ''}`}>
                  {editingId === d.id ? (
                    <input
                      className="rename-input"
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        else if (e.key === 'Escape') setEditingId(null);
                      }}
                      onBlur={commitRename}
                      aria-label="Rename document"
                    />
                  ) : (
                    <>
                      <button
                        className="lib-main"
                        onClick={() => onSelect(d.id)}
                        onDoubleClick={() => startRename(d)}
                        title={d.name}
                      >
                        <span className="nav-icon" aria-hidden="true">
                          &#128196;
                        </span>
                        <span className="nav-item-text">{d.name}</span>
                      </button>
                      {active && (
                        <span className="lib-actions">
                          <button className="lib-act" title="Rename" aria-label="Rename" onClick={() => startRename(d)}>
                            ✎
                          </button>
                          <button className="lib-act danger" title="Delete" aria-label="Delete" onClick={onDelete}>
                            ✕
                          </button>
                        </span>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      <nav className="nav-group nav-outline">
        <div className="nav-label">Outline</div>
        {outline.length === 0 ? (
          <div className="nav-empty">No sections</div>
        ) : (
          <ul className="nav-list">
            {outline.map((o) => (
              <li key={o.id}>
                <button className={`nav-item nav-outline-item lvl-${o.level}`} onClick={() => onNavigate(o.id)}>
                  {o.number && <span className="nav-num">{o.number}</span>}
                  <span className="nav-item-text">{o.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <div className="sidebar-foot">
        <span className="dot" /> {docs.length}/5 docs · ⌘S saves
      </div>
    </aside>
  );
}
