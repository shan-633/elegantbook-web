import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../chat/assistant';
import { getModel, getVendor, paramLimits } from '../ai/providers';
import type { ProviderId } from '../ai/providers';
import { ModelPicker } from './ModelPicker';
import { ApiKeyBar } from './ApiKeyBar';
import { ModelSettingsPanel } from './ModelSettingsPanel';
import type { ModelSettings } from '../ai/settings';
import { escapeHtml } from '../latex/util';

interface ChatPanelProps {
  docId: string;
  messages: ChatMessage[];
  onAppend: (docId: string, msgs: ChatMessage[]) => void;
  respond: (docId: string, userText: string, history: ChatMessage[], images: string[]) => Promise<string>;
  modelId: string;
  onModelChange: (id: string) => void;
  selectionActive: boolean;
  apiKeys: Record<string, string>;
  onSaveKey: (provider: ProviderId, key: string) => void;
  settings: ModelSettings;
  onChangeSettings: (s: ModelSettings) => void;
  onResetSettings: () => void;
}

// Minimal, safe inline formatting for assistant text.
function formatMessage(text: string): string {
  return escapeHtml(text)
    .replace(/```([\s\S]*?)```/g, (_m, c) => `<pre class="chat-code">${c.trim()}</pre>`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br/>');
}

const SUGGESTIONS = ['Show the outline', 'Summarize this file', 'How does rendering work?'];
const MAX_IMAGES = 6;

const readImage = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = () => reject(new Error('read failed'));
    fr.readAsDataURL(file);
  });

export function ChatPanel({
  docId,
  messages,
  onAppend,
  respond,
  modelId,
  onModelChange,
  selectionActive,
  apiKeys,
  onSaveKey,
  settings,
  onChangeSettings,
  onResetSettings,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const model = getModel(modelId);
  const isCommercial = model.provider !== 'local';
  const editing = isCommercial && selectionActive;
  const vision = !!model.vision;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  // Drop staged images if the active model can't accept them.
  useEffect(() => {
    if (!vision && images.length) setImages([]);
  }, [vision, images.length]);

  const addFiles = async (files: FileList | File[]) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const urls = await Promise.all(imgs.map(readImage));
    setImages((prev) => [...prev, ...urls].slice(0, MAX_IMAGES));
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (!vision) return;
    const files = [...e.clipboardData.items]
      .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter((f): f is File => !!f);
    if (files.length) {
      e.preventDefault();
      void addFiles(files);
    }
  };

  const send = async (text: string) => {
    const trimmed = text.trim();
    if ((!trimmed && images.length === 0) || thinking) return;
    const id = docId;
    const imgs = images;
    const userMsg: ChatMessage = {
      role: 'user',
      content: trimmed || '(image)',
      images: imgs.length ? imgs : undefined,
    };
    const history = [...messages, userMsg];
    onAppend(id, [userMsg]);
    setInput('');
    setImages([]);
    setThinking(true);
    let answer: string;
    try {
      answer = await respond(id, trimmed, history, imgs);
    } catch {
      answer = 'Something went wrong generating a reply.';
    }
    onAppend(id, [{ role: 'assistant', content: answer }]);
    setThinking(false);
  };

  const placeholder = editing
    ? 'Describe how to edit the selected block…'
    : isCommercial
      ? 'Ask the model — the whole file is sent as context…'
      : 'Ask about this document…';

  return (
    <section className="chat panel">
      <header className="panel-head">
        <div className="panel-title">
          <span className="chat-avatar" aria-hidden="true">
            ✦
          </span>
          Assistant
        </div>
        <ModelPicker selectedId={modelId} onSelect={onModelChange} />
      </header>

      {isCommercial && (
        <ApiKeyBar
          key={model.provider}
          vendorLabel={getVendor(model.provider).label}
          savedKey={apiKeys[model.provider] ?? ''}
          onSave={(k) => onSaveKey(model.provider, k)}
          settingsOpen={settingsOpen}
          onToggleSettings={() => setSettingsOpen((o) => !o)}
        />
      )}
      {isCommercial && settingsOpen && (
        <ModelSettingsPanel
          modelLabel={model.label}
          isAnthropic={model.provider === 'anthropic'}
          samplingLocked={!!model.noSampling}
          limits={paramLimits(model)}
          settings={settings}
          onChange={onChangeSettings}
          onReset={onResetSettings}
        />
      )}

      <div className="chat-scroll" ref={scrollRef} role="log" aria-live="polite" aria-label="Chat history">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === 'assistant' && (
              <div className="msg-avatar" aria-hidden="true">
                ✦
              </div>
            )}
            <div className="bubble">
              {m.images && m.images.length > 0 && (
                <div className="bubble-images">
                  {m.images.map((src, j) => (
                    <img key={j} src={src} alt="attachment" />
                  ))}
                </div>
              )}
              <span dangerouslySetInnerHTML={{ __html: formatMessage(m.content) }} />
            </div>
          </div>
        ))}
        {thinking && (
          <div className="msg assistant">
            <div className="msg-avatar" aria-hidden="true">
              ✦
            </div>
            <div className="bubble typing">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
      </div>

      {messages.length <= 1 && !editing && (
        <div className="suggestions">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="chip" onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      {editing && (
        <div className="edit-hint">
          ✎ Editing the selected block — your instruction rewrites its LaTeX and re-renders it.
        </div>
      )}

      {vision && images.length > 0 && (
        <div className="attach-strip">
          {images.map((src, i) => (
            <span className="attach-thumb" key={i}>
              <img src={src} alt="" />
              <button
                onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                aria-label="Remove image"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        {vision && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="attach-btn"
              title="Attach image (or paste with Ctrl+V)"
              aria-label="Attach image"
              onClick={() => fileRef.current?.click()}
            >
              📎
            </button>
          </>
        )}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={onPaste}
          placeholder={placeholder}
          aria-label="Message the assistant"
        />
        <button type="submit" disabled={(!input.trim() && images.length === 0) || thinking} aria-label="Send">
          ➤
        </button>
      </form>
    </section>
  );
}
