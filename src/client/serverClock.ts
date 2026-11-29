// The server may run on a frozen test clock. Provisional client times (a question not yet saved)
// follow the same clock, so its dateline does not jump when the saved record replaces it.
let offsetMs = 0;
export function syncServerClock(serverNow: string) {
  const parsed = Date.parse(serverNow);
  if (!Number.isNaN(parsed)) offsetMs = parsed - Date.now();
}
export const serverNow = () => new Date(Date.now() + offsetMs);
