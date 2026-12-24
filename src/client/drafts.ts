import { clearPendingTurn, readPendingTurn } from './pendingTurn';

// Unsent text per conversation, so opening another conversation does not discard it. Memory only: it ends with the page.
export const drafts = new Map<string | null, string>();

/** Text written in a conversation that no longer exists moves to the next new one: an unacknowledged message first, then the draft. */
export function rescueDrafts(id: string, storage?: Parameters<typeof readPendingTurn>[1]) {
  const pending = readPendingTurn(id, storage);
  const text = [...new Set([pending?.text, drafts.get(id), drafts.get(null)])].filter(Boolean).join('\n\n');
  if (text) drafts.set(null, text);
  drafts.delete(id);
  if (pending) clearPendingTurn(pending, storage);
}
