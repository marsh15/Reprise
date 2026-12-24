export function safeSourceUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}
/** Providers state a publication day, often as midnight GMT. Show that day everywhere, as the answer and its check do. */
export function publishedDateLabel(value: string | null, options: Intl.DateTimeFormatOptions): string {
  const day = value?.replace(/[T\s]+\d{1,2}:\d{2}.*$|\s+(?:GMT|UTC)$/, '');
  return sourceDateLabel(day && /\d{4}/.test(day) ? day : value, options);
}
export function sourceDateLabel(value: string | null, options: Intl.DateTimeFormatOptions): string {
  if (!value) return 'Date unknown';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unknown';
  // A published calendar date is not a UTC instant: never shift it to yesterday.
  const format = /^\d{4}(?:-\d{2}){0,2}$/.test(value) ? { ...options, timeZone: 'UTC' } : options;
  try {
    return date.toLocaleString(undefined, format);
  } catch (error) {
    if (!(error instanceof RangeError) || !format.timeZone) throw error;
    // Older browsers may lack a timezone identifier that Node accepted when saving the message.
    return date.toLocaleString(undefined, { ...format, timeZone: 'UTC', timeZoneName: 'short' });
  }
}
