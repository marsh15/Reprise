import { turnRequestSchema, type TurnRequest } from '../shared/types';

type PendingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const legacyKey = 'reprise.pending';
const keyFor = (id?: string | null) => `${legacyKey}.${id ?? 'new'}`;

function read(storage: PendingStorage, key: string): TurnRequest | undefined {
  try {
    const parsed = turnRequestSchema.safeParse(JSON.parse(storage.getItem(key) ?? 'null'));
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}

export function readPendingTurn(id: string | null, storage?: PendingStorage) {
  try {
    const store = storage ?? sessionStorage;
    return [keyFor(id), legacyKey].map(key => read(store, key)).find(request =>
      request && (request.conversationId ?? null) === id);
  } catch { return undefined; }
}

export function savePendingTurn(request: TurnRequest, storage?: PendingStorage) {
  try {
    const store = storage ?? sessionStorage;
    store.setItem(keyFor(request.conversationId), JSON.stringify(request));
  } catch { /* Sending still works when browser storage is unavailable. */ }
}

export function clearPendingTurn(request: TurnRequest, storage?: PendingStorage) {
  try {
    const store = storage ?? sessionStorage;
    for (const key of [keyFor(request.conversationId), legacyKey]) {
      if (read(store, key)?.clientMessageId === request.clientMessageId) store.removeItem(key);
    }
  } catch { /* Acknowledged messages are in SQLite. */ }
}
