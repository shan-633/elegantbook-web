import type { RenderResult } from '../latex';
import { RenderedView } from './RenderedView';
import type { NavTarget } from './RenderedView';
import { SourceEditor } from './SourceEditor';
import type { SourceHighlight } from './SourceEditor';
import { HistoryToolbar } from './HistoryToolbar';
import type { HistoryEntry } from '../history';

export type PreviewTab = 'rendered' | 'source';

export interface HistoryProps {
  states: HistoryEntry[];
  index: number;
  canUndo: boolean;
  canRedo: boolean;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onJump: (i: number) => void;
}

interface PreviewPanelProps {
  activeName: string;
  tex: string;
  onChangeTex: (value: string) => void;
  result: RenderResult | null;
  busy: boolean;
  offThread: boolean;
  activeTab: PreviewTab;
  onTabChange: (tab: PreviewTab) => void;
  navTarget: NavTarget | null;
  // Block selection / source mapping
  selectedIds: string[];
  onSelectBlock: (id: string | null, shift: boolean) => void;
  canShowSource: boolean;
  onShowInSource: () => void;
  onViewRendered: () => void;
  sourceHighlight: SourceHighlight | null;
  onCursor: (offset: number) => void;
  onExportPdf: () => void;
  exporting: boolean;
  history: HistoryProps;
}

export function PreviewPanel({
  activeName,
  tex,
  onChangeTex,
  result,
  busy,
  offThread,
  activeTab,
  onTabChange,
  navTarget,
  selectedIds,
  onSelectBlock,
  canShowSource,
  onShowInSource,
  onViewRendered,
  sourceHighlight,
  onCursor,
  onExportPdf,
  exporting,
  history,
}: PreviewPanelProps) {
  const stats = result?.stats;

  return (
    <section className="preview panel">
      <header className="panel-head preview-head">
        <div className="file-select">
          <span className="file-select-label">File</span>
          <span className="file-name" title={activeName}>
            {activeName}
          </span>
        </div>

        <div className="head-actions">
          <HistoryToolbar {...history} />
          <button
            className="pdf-btn"
            onClick={onExportPdf}
            disabled={exporting}
            title="Download the rendered document as a PDF"
          >
            {exporting ? '…exporting' : '⬇ PDF'}
          </button>
          <div className="tabs" role="tablist">
            <button
              role="tab"
              id="tab-rendered"
            aria-controls="preview-panel"
            aria-selected={activeTab === 'rendered'}
            className={`tab${activeTab === 'rendered' ? ' active' : ''}`}
            onClick={() => onTabChange('rendered')}
          >
            Rendered
          </button>
          <button
            role="tab"
            id="tab-source"
            aria-controls="preview-panel"
            aria-selected={activeTab === 'source'}
            className={`tab${activeTab === 'source' ? ' active' : ''}`}
            onClick={() => onTabChange('source')}
          >
            Source
          </button>
          </div>
        </div>
      </header>

      <div
        className="preview-body"
        role="tabpanel"
        id="preview-panel"
        aria-labelledby={activeTab === 'rendered' ? 'tab-rendered' : 'tab-source'}
      >
        {activeTab === 'rendered' ? (
          result ? (
            <RenderedView
              sections={result.sections}
              navTarget={navTarget}
              selectedIds={selectedIds}
              onSelectBlock={onSelectBlock}
            />
          ) : (
            <div className="empty-state">Rendering…</div>
          )
        ) : (
          <SourceEditor value={tex} onChange={onChangeTex} highlight={sourceHighlight} onCursor={onCursor} />
        )}
      </div>

      <footer className="perf-bar">
        {activeTab === 'source' && result && (
          <button
            className="view-toggle"
            onClick={onViewRendered}
            title="Back to the rendered view, centered on the cursor's block"
          >
            view rendered ↩
          </button>
        )}
        {activeTab === 'rendered' && selectedIds.length > 0 && (
          <span className="sel-bar">
            <span className="sel-dot" aria-hidden="true" />
            {selectedIds.length === 1 ? 'Block selected' : `${selectedIds.length} blocks selected`}
            {canShowSource && (
              <button className="sel-link" onClick={onShowInSource} title="Highlight the matching LaTeX">
                view source ↪
              </button>
            )}
            <button className="sel-clear" onClick={() => onSelectBlock(null, false)} aria-label="Clear selection">
              ✕
            </button>
          </span>
        )}
        {stats ? (
          <>
            <span className={`perf-pill ${busy ? 'busy' : 'idle'}`}>
              {busy ? 'rendering…' : 'up to date'}
            </span>
            <span className="perf-item" title="Blocks rendered fresh this pass (cache misses)">
              <b>{stats.renderedBlocks}</b> rendered
            </span>
            <span className="perf-item" title="Blocks served from the block cache (unchanged)">
              <b>{stats.cachedBlocks}</b> cached
            </span>
            <span className="perf-item">
              <b>{stats.mathCount}</b> eqns
            </span>
            <span className="perf-item">
              <b>{stats.ms.toFixed(1)}</b> ms
            </span>
            <span className="perf-spacer" />
            <span className="perf-thread" title="Where rendering runs">
              {offThread ? '⚙ Web Worker' : '⚙ main thread'}
            </span>
          </>
        ) : (
          <span className="perf-item">starting…</span>
        )}
      </footer>
    </section>
  );
}
