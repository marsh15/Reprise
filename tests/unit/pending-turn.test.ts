import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { drafts, rescueDrafts } from '../../src/client/drafts';
import { clearPendingTurn, readPendingTurn, savePendingTurn } from '../../src/client/pendingTurn';

function browserStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
  };
}
const request = (text: string, conversationId?: string) => ({ text, conversationId, clientMessageId: randomUUID(), timezone: 'UTC' });

it('retains separate unacknowledged requests when switching between conversations and a new chat', () => {
  const storage = browserStorage();
  const a = request('First conversation', randomUUID());
  const b = request('Second conversation', randomUUID());
  const fresh = request('New conversation');
  for (const turn of [a, b, fresh]) savePendingTurn(turn, storage);
  clearPendingTurn(b, storage);
  expect(readPendingTurn(a.conversationId!, storage)).toEqual(a);
  expect(readPendingTurn(null, storage)).toEqual(fresh);
  expect(readPendingTurn(b.conversationId!, storage)).toBeUndefined();
});

it('recovers legacy storage and preserves newer drafts when an old acknowledgement arrives', () => {
  const storage = browserStorage();
  const old = request('Legacy pending request', randomUUID());
  storage.setItem('reprise.pending', JSON.stringify(old));
  expect(readPendingTurn(old.conversationId!, storage)).toEqual(old);
  const next = request('New pending request', old.conversationId);
  savePendingTurn(next, storage);
  clearPendingTurn(old, storage);
  expect(storage.getItem('reprise.pending')).toBeNull();
  expect(readPendingTurn(next.conversationId!, storage)).toEqual(next);
});

it('moves unsent text of a deleted conversation to the new conversation', () => {
  const storage = browserStorage(); const gone = randomUUID();
  savePendingTurn(request('Never confirmed', gone), storage);
  drafts.set(gone, 'Half a thought'); drafts.set(null, 'Existing draft');
  rescueDrafts(gone, storage);
  expect(drafts.get(null)).toBe('Never confirmed\n\nHalf a thought\n\nExisting draft');
  expect(drafts.has(gone)).toBe(false); expect(readPendingTurn(gone, storage)).toBeUndefined();
  drafts.clear();
  rescueDrafts(gone, storage); expect(drafts.has(null)).toBe(false);
});
