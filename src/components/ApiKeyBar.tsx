import { useEffect, useState } from 'react';

interface ApiKeyBarProps {
  vendorLabel: string;
  savedKey: string;
  onSave: (key: string) => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}

// Never render the key itself — bullets plus the last 4 chars at most.
const mask = (key: string): string => (key.length > 8 ? '••••••••' + key.slice(-4) : '••••••••');

/**
 * Inline API-key field shown above the chat dialogue whenever a commercial
 * vendor is selected. The input is password-masked, the saved key is shown
 * masked, and saving is a two-step Save → "Confirm save" so a key can't be
 * stored by accident. Storage is the sessionStorage-only keystore (per tab).
 */
export function ApiKeyBar({ vendorLabel, savedKey, onSave, settingsOpen, onToggleSettings }: ApiKeyBarProps) {
  const [editing, setEditing] = useState(!savedKey);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);

  // Keys hydrate from sessionStorage after mount — collapse to the masked
  // display when a saved key arrives and the user hasn't started typing.
  useEffect(() => {
    if (savedKey) {
      setEditing((was) => (draft || confirming ? was : false));
    }
  }, [savedKey]); // deliberately not re-run on draft/confirming changes

  const cancel = () => {
    setDraft('');
    setConfirming(false);
    setEditing(!savedKey);
  };

  const confirmSave = () => {
    const key = draft.trim();
    if (!key) return;
    onSave(key);
    setDraft('');
    setConfirming(false);
    setEditing(false);
  };

  return (
    <div className={`key-bar${editing ? ' editing' : ''}`} role="group" aria-label={`${vendorLabel} API key`}>
      <span className="key-label" title="Stored only in this tab's sessionStorage — never persisted, vanishes when the tab closes.">
        🔑 {vendorLabel}
      </span>
      {editing ? (
        <>
          <input
            className="key-input"
            type="password"
            placeholder={savedKey ? 'Paste a new API key…' : `Paste your ${vendorLabel} API key…`}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setConfirming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel();
              else if (e.key === 'Enter' && draft.trim()) {
                e.preventDefault();
                if (confirming) confirmSave();
                else setConfirming(true);
              }
            }}
            autoComplete="off"
            spellCheck={false}
            aria-label={`${vendorLabel} API key`}
          />
          {confirming ? (
            <button type="button" className="key-btn confirm" onClick={confirmSave}>
              Confirm save
            </button>
          ) : (
            <button type="button" className="key-btn primary" disabled={!draft.trim()} onClick={() => setConfirming(true)}>
              Save
            </button>
          )}
          {savedKey ? (
            <button type="button" className="key-btn ghost" onClick={cancel}>
              Cancel
            </button>
          ) : null}
        </>
      ) : (
        <>
          <span className="key-mask" title="Stored in this tab only (sessionStorage)">
            {mask(savedKey)}
          </span>
          <button type="button" className="key-btn ghost" onClick={() => setEditing(true)}>
            Change
          </button>
        </>
      )}
      <button
        type="button"
        className={`key-btn settings-toggle${settingsOpen ? ' on' : ''}`}
        onClick={onToggleSettings}
        title="Model parameters (temperature, top-p, max tokens)"
        aria-label="Model parameters"
        aria-expanded={settingsOpen}
      >
        ⚙
      </button>
    </div>
  );
}
