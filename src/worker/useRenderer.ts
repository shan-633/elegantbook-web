import { useEffect, useRef, useState } from 'react';
import { renderDocument, createCache } from '../latex';
import type { RenderResult } from '../latex';
import type { RenderResponse } from './render.worker';

interface RendererState {
  result: RenderResult | null;
  busy: boolean;
  offThread: boolean; // true when rendering happens in the Web Worker
}

/**
 * Renders `tex` to a RenderResult, debounced, off the main thread when possible.
 * Falls back to a synchronous main-thread render if the worker cannot start.
 * Stale responses (superseded by a newer edit) are discarded by request id.
 */
export function useRenderer(tex: string, debounceMs = 160): RendererState {
  const [result, setResult] = useState<RenderResult | null>(null);
  const [busy, setBusy] = useState(true);
  const workerRef = useRef<Worker | null>(null);
  const [offThread, setOffThread] = useState(false);
  const fallbackCache = useRef(createCache());
  const reqId = useRef(0);
  const lastHandled = useRef(0);

  useEffect(() => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./render.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (e: MessageEvent<RenderResponse>) => {
        const { id, result, error } = e.data;
        if (id < lastHandled.current) return; // stale
        lastHandled.current = id;
        if (error) {
          console.error('[render worker]', error);
        } else if (result) {
          setResult(result);
        }
        setBusy(false);
      };
      worker.onerror = () => {
        // Worker died — clear the spinner and fall back to the main thread.
        setBusy(false);
        worker?.terminate();
        workerRef.current = null;
        setOffThread(false);
      };
      workerRef.current = worker;
      setOffThread(true);
    } catch {
      workerRef.current = null;
      setOffThread(false);
    }
    return () => {
      worker?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const id = ++reqId.current;
    setBusy(true);
    const handle = window.setTimeout(() => {
      const w = workerRef.current;
      if (w) {
        w.postMessage({ id, tex });
      } else {
        const r = renderDocument(tex, fallbackCache.current);
        if (id >= lastHandled.current) {
          lastHandled.current = id;
          setResult(r);
        }
        setBusy(false);
      }
    }, debounceMs);
    return () => window.clearTimeout(handle);
  }, [tex, debounceMs]);

  return { result, busy, offThread };
}
