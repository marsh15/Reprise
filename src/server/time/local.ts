import { TZDate } from '@date-fns/tz';

/**
 * The same instant with the calendar date of `timezone`: "2026-11-12T01:30:00.000+05:30". Storage stays UTC;
 * the model and the citation check use this form, so a retrieval date in an answer matches the one on screen.
 */
export function localInstant(instant: string, timezone: string): string {
  const time = Date.parse(instant);
  return Number.isNaN(time) ? instant : new TZDate(time, timezone).toISOString();
}
