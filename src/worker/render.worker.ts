/// <reference lib="webworker" />
import { renderDocument, createCache } from '../latex';
import type { RenderResult } from '../latex';

export interface RenderRequest {
  id: number;
  tex: string;
}
export interface RenderResponse {
  id: number;
  result?: RenderResult;
  error?: string;
}

// The block cache lives for the worker's lifetime, so unchanged blocks across
// successive edits are served without re-running KaTeX.
const cache = createCache();
const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (e: MessageEvent<RenderRequest>): void => {
  const { id, tex } = e.data;
  try {
    const result: RenderResult = renderDocument(tex, cache);
    ctx.postMessage({ id, result } satisfies RenderResponse);
  } catch (err) {
    ctx.postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    } satisfies RenderResponse);
  }
};
