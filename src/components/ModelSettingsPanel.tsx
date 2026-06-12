import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS } from '../ai/settings';
import type { ModelSettings } from '../ai/settings';
import type { ParamLimits } from '../ai/providers';

interface ModelSettingsPanelProps {
  modelLabel: string;
  isAnthropic: boolean;
  // Model rejects temperature/top_p entirely (Claude Opus 4.8).
  samplingLocked: boolean;
  // Vendor-specific safe ranges — the send path clamps to these too.
  limits: ParamLimits;
  settings: ModelSettings;
  onChange: (s: ModelSettings) => void;
  onReset: () => void;
}

/**
 * Per-model generation parameters, opened from the ⚙ button in the provider
 * bar. Values apply only to the currently selected model and persist in
 * localStorage (they are preferences, not secrets).
 */
export function ModelSettingsPanel({
  modelLabel,
  isAnthropic,
  samplingLocked,
  limits,
  settings,
  onChange,
  onReset,
}: ModelSettingsPanelProps) {
  // The max-tokens field needs a local draft so clearing it mid-edit doesn't
  // desync the DOM from the committed (numeric) state.
  const [tokDraft, setTokDraft] = useState(String(settings.maxTokens));
  useEffect(() => {
    setTokDraft(String(settings.maxTokens));
  }, [settings.maxTokens]);

  const isDefault =
    settings.temperature === DEFAULT_SETTINGS.temperature &&
    settings.topP === DEFAULT_SETTINGS.topP &&
    settings.maxTokens === DEFAULT_SETTINGS.maxTokens;

  return (
    <div className="settings-panel" role="group" aria-label={`${modelLabel} parameters`}>
      <div className="settings-head">
        <span>{modelLabel} parameters</span>
        <button type="button" className="key-btn ghost" onClick={onReset} disabled={isDefault}>
          Reset
        </button>
      </div>

      <label className="settings-row">
        <span className="settings-name">Temperature</span>
        <input
          type="range"
          min={limits.tMin}
          max={limits.tMax}
          step={0.1}
          value={settings.temperature}
          disabled={samplingLocked}
          onChange={(e) => onChange({ ...settings, temperature: Number(e.target.value) })}
          aria-label="Temperature"
        />
        <span className="settings-val">{settings.temperature.toFixed(1)}</span>
      </label>

      <label className="settings-row">
        <span className="settings-name">Top P</span>
        <input
          type="range"
          min={0.05}
          max={1}
          step={0.05}
          value={settings.topP}
          disabled={samplingLocked}
          onChange={(e) => onChange({ ...settings, topP: Number(e.target.value) })}
          aria-label="Top P"
        />
        <span className="settings-val">{settings.topP.toFixed(2)}</span>
      </label>

      <label className="settings-row">
        <span className="settings-name">Max tokens</span>
        <input
          type="number"
          className="settings-num"
          min={1}
          max={limits.maxOut}
          value={tokDraft}
          onChange={(e) => {
            setTokDraft(e.target.value);
            const v = Math.round(Number(e.target.value));
            if (Number.isFinite(v) && v >= 1) {
              onChange({ ...settings, maxTokens: Math.min(limits.maxOut, v) });
            }
          }}
          onBlur={() => setTokDraft(String(settings.maxTokens))}
          aria-label="Max tokens"
        />
        <span className="settings-val">≤{limits.maxOut}</span>
      </label>

      <p className="settings-note">
        {samplingLocked
          ? `${modelLabel} manages sampling automatically — temperature and top-p are not sent.`
          : `Applies to ${modelLabel} only.${isAnthropic ? ' Claude sends Top P below 1 instead of temperature.' : ''}`}
      </p>
    </div>
  );
}
