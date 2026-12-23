import type { Clock } from './clock';
import type { Config } from './config';

type Level = Config['LOG_LEVEL'];
const severity: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export type Log = (level: Level, event: string, fields?: Record<string, unknown>) => void;

// Identifies a failure without its message, which can quote stored text or a query.
export function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code;
  return error instanceof Error ? error.name : 'unknown';
}

// Callers supply operational metadata only, never credentials or raw messages.
export function createLogger(clock: Clock, minimumLevel: Level): Log {
  return (level, event, fields = {}) => {
    if (severity[level] < severity[minimumLevel]) return;
    console.log(JSON.stringify({ ...fields, ts: clock.now().toISOString(), level, event }));
  };
}
