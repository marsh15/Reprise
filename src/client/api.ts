import { z } from 'zod';
import { conversationSchema, conversationPageSchema, errorSchema, turnEventSchema } from '../shared/types';
import type { TurnEvent, TurnRequest } from '../shared/types';

export class ApiError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

async function checked(response: Response) {
  if (response.ok) return response;
  const parsed = errorSchema.safeParse(await response.json().catch(() => null));
  if (parsed.success) throw new ApiError(parsed.data.error.message, parsed.data.error.retryable);
  throw new Error(`Request failed (${response.status}). Please try again.`);
}
export const listConversations = async () => z.object({ conversations: z.array(conversationSchema) }).parse(await (await checked(await fetch('/api/conversations'))).json()).conversations;
export type HistoryPosition = { before?: number; around?: string };
export async function getConversation(id: string, position: HistoryPosition = {}, signal = AbortSignal.timeout(10_000)) {
  const query = new URLSearchParams();
  if (position.before !== undefined) query.set('before', String(position.before));
  if (position.around) query.set('around', position.around);
  const url = `/api/conversations/${id}${query.size ? '?' + query : ''}`;
  return conversationPageSchema.parse(await (await checked(await fetch(url, { signal }))).json());
}
// 404 means it is already gone (deleted in another tab, or the reply to an earlier delete was lost).
export const deleteConversation = async (id: string) => {
  const response = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
  if (response.status !== 404) await checked(response);
};
export const cancelTurn = async (id: string) => {
  const response = await fetch(`/api/conversations/${id}/cancel`, { method: 'POST' });
  if (response.status !== 404) await checked(response);
};

// POST needs fetch rather than EventSource. Frames and UTF-8 characters can span reads.
export async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: TurnEvent) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let data: string[] = [];
  let terminal = false;
  function line(value: string) {
    if (!value) {
      if (data.length) {
        let parsed: TurnEvent;
        try { parsed = turnEventSchema.parse({ ...JSON.parse(data.join('\n')), type: event }); }
        catch { throw new Error('The response could not be read. Retry your saved message.'); }
        onEvent(parsed);
        terminal = parsed.type === 'turn.completed' || parsed.type === 'turn.error';
      }
      event = ''; data = [];
    } else if (value.startsWith('event:')) event = value.slice(6).trim();
    else if (value.startsWith('data:')) data.push(value.slice(5).replace(/^ /, ''));
  }
  try {
    while (!terminal) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try { chunk = await reader.read(); } catch { throw new Error('Connection lost. Retry your saved message.'); }
      const { done, value } = chunk;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        line(buffer.slice(0, newline).replace(/\r$/, ''));
        buffer = buffer.slice(newline + 1);
        if (terminal) break;
      }
      if (done) break;
    }
    if (!terminal) throw new Error('Connection lost before completion was confirmed. Retry your saved message.');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function sendTurn(input: TurnRequest, signal: AbortSignal, onEvent: (event: TurnEvent) => void) {
  let response: Response;
  try { response = await fetch('/api/turns', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal,
  }); } catch { throw new Error('Connection lost. Retry your saved message.'); }
  await checked(response);
  if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) throw new Error('The server could not start the answer. Retry your saved message.');
  await readEvents(response.body, onEvent);
}
