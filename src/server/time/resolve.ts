import { TZDate } from '@date-fns/tz';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { startOfWeek } from 'date-fns/startOfWeek';
import { startOfMonth } from 'date-fns/startOfMonth';
import { endOfMonth } from 'date-fns/endOfMonth';
import { subMonths } from 'date-fns/subMonths';

export type DateCandidate = { from: string; to: string; label: string };
export type DateResolution = {
  phrase: string; kind: 'day' | 'range' | 'since' | 'last_mention';
  candidates: DateCandidate[]; ambiguous: boolean;
};
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthPattern = months.map(month => month === 'september' ? 'sep(?:t(?:ember)?)?' : month.slice(0, 3) + (month.length > 3 ? `(?:${month.slice(3)})?` : '')).join('|');
const weekdayPattern = weekdays.join('|');
// A year Reprise does not understand makes the date unknown; it must not quietly become the latest one.
const statedYear = `\\.?,?\\s+(?:of\\s+)?(?:\\d{4}|(?:last|this) year)`;
const unknownYear = `(?:\\.?,?\\s+(?:of\\s+)?(?:(?:next|that|the (?:previous|same|following)) year|the year before|(?:\\w+\\s+){1,3}years?\\s+ago|['’]\\d{2})|\\s*[(/–-]\\s*\\d{4})`;
// The year can also come first: "last year in October", "in 2025, on 3 November".
const noEarlierYear = `(?<!\\b(?:(?:last|next) year|years? ago|(?:in|year) \\d{4}),?\\s(?:on\\s|in\\s)?(?:the\\s)?)`;
const dayAndMonth = `(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${monthPattern})|(?:${monthPattern})\\s+\\d{1,2}(?:st|nd|rd|th)?(?!\\s+years?\\b))\\b`;
const namedDate = `(?:${dayAndMonth}${statedYear}|${noEarlierYear}${dayAndMonth}(?!${unknownYear}))`;
// A month without a day needs a preposition: "may" and "march" are also ordinary words. "October to December" is not one month.
const wholeMonth = `(?:${monthPattern})\\b(?:${statedYear}|(?!${unknownYear}|\\.?,?\\s+\\d|\\s*(?:and|or|to|through|until|[-–—/&,])\\s*(?:${monthPattern})\\b))`;
const isoDate = '(?<![\\w./-])\\d{4}-\\d{2}-\\d{2}(?![\\w/-])';
const counts = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const relative = `(?:day before yesterday|earlier today|this (?:morning|afternoon|evening)|today|tonight|yesterday|last night|(?:(?<!\\d[.,])\\d+|an?|${counts.join('|')})\\s+(?:days?|weeks?|months?) ago|${isoDate}|(?:this|last) (?:week|month)|(?:last\\s+|on\\s+)?(?:${weekdayPattern})|${namedDate}|(?:in|during)\\s+(?:${monthPattern})\\b${statedYear}|${noEarlierYear}(?:in|during)\\s+${wholeMonth})`;
const pattern = new RegExp(`\\b(?:last time (?:we talked|we discussed|I asked)|since we (?:last )?(?:talked|discussed|spoke)|(?:since\\s+)?${relative}|since\\s+${wholeMonth})\\b`, 'gi');
const monthWord = new RegExp(`\\b(?:${monthPattern})\\b`);
const dateKey = (date: Date) => format(date, 'yyyy-MM-dd');
function candidate(from: Date, to = from): DateCandidate {
  return { from: dateKey(from), to: dateKey(to), label: dateKey(from) === dateKey(to) ? format(from, 'EEE d MMM yyyy') : `${dateKey(from)} to ${dateKey(to)}` };
}

/** More distinct dates than recall will ever look up; the rest are skipped so pasted text cannot stall the server. */
const MAX_DISTINCT = 50;
type Resolved = Pick<DateResolution, 'kind' | 'candidates'>;

export function resolveDates(text: string, now: Date, tz: string): DateResolution[] {
  const local = new TZDate(now.getTime(), tz);
  const today = new TZDate(local.getFullYear(), local.getMonth(), local.getDate(), 12, 0, 0, tz);
  const resolutions: DateResolution[] = [];
  const known = new Map<string, Resolved | null>();
  for (const match of text.matchAll(pattern)) {
    const phrase = match[0];
    if (/^\.[a-z0-9]/i.test(text.slice(match.index + phrase.length, match.index + phrase.length + 2))) continue;
    const value = phrase.toLowerCase().replace(/\s+/g, ' ');
    if (/^(last time|since we)/.test(value)) {
      resolutions.push({ phrase, kind: 'last_mention', candidates: [], ambiguous: false });
      continue;
    }
    // Bare weekdays need a sentence position; avoid incidental names inside prose.
    const before = text.slice(0, match.index).trimEnd();
    if (weekdays.includes(value) && before && !/[.!?]$/.test(before)) continue;
    if (!known.has(value)) {
      if (known.size >= MAX_DISTINCT) continue;
      known.set(value, resolvePhrase(value, today, tz));
    }
    const resolved = known.get(value);
    if (resolved?.candidates.length) resolutions.push({ phrase, ...resolved, ambiguous: resolved.candidates.length > 1 });
  }
  return resolutions;
}

/** Calendar arithmetic uses TZDate, never elapsed 24-hour periods across DST. */
function resolvePhrase(phrase: string, today: TZDate, tz: string): Resolved | null {
  const since = phrase.startsWith('since ');
  const value = since ? phrase.slice(6) : phrase;
  const day = (candidates: DateCandidate[]) => finish('day', candidates);
  const range = (from: Date, to: Date) => finish('range', [candidate(from, to)]);
  function finish(kind: DateResolution['kind'], candidates: DateCandidate[]): Resolved {
    if (!since) return { kind, candidates };
    const end = dateKey(today);
    return { kind: 'since', candidates: candidates.filter(c => c.from <= end).map(c => ({ ...c, to: end, label: `${c.from} to ${end}` })) };
  }
  if (/^(today|earlier today|this morning|this afternoon|this evening|tonight)$/.test(value)) return day([candidate(today)]);
  if (value === 'yesterday' || value === 'last night') return day([candidate(addDays(today, -1))]);
  if (value === 'day before yesterday') return day([candidate(addDays(today, -2))]);
  if (/ ago$/.test(value)) {
    const amount = value.split(' ')[0];
    const count = /^an?$/.test(amount) ? 1 : counts.indexOf(amount) + 1 || Number.parseInt(amount, 10);
    if (count > (value.includes('month') ? 12000 : 365000)) return null;
    if (value.includes('week')) {
      const middle = addDays(today, -7 * count);
      return range(addDays(middle, -3), addDays(middle, 3));
    }
    if (value.includes('month')) {
      const month = subMonths(today, count);
      return range(startOfMonth(month), endOfMonth(month));
    }
    return day([candidate(addDays(today, -count))]);
  }
  if (value === 'this week' || value === 'last week') {
    const monday = startOfWeek(today, { weekStartsOn: 1 });
    return value === 'last week' ? range(addDays(monday, -7), addDays(monday, -1)) : range(monday, today);
  }
  if (value === 'this month') return range(startOfMonth(today), today);
  if (value === 'last month') return range(startOfMonth(subMonths(today, 1)), endOfMonth(subMonths(today, 1)));
  const weekday = weekdays.indexOf(value.split(' ').at(-1)!);
  if (weekday >= 0) {
    const past = addDays(today, -((today.getDay() - weekday + 7) % 7 || 7));
    return day(value.startsWith('last ') ? [candidate(past), candidate(addDays(past, -7))] : [candidate(past)]);
  }
  if (/^\d{4}-/.test(value)) {
    const [year, month, date] = value.split('-').map(Number);
    const exact = new TZDate(year, month - 1, date, 12, 0, 0, tz);
    return dateKey(exact) === value ? day([candidate(exact)]) : null;
  }
  const thisYear = today.getFullYear();
  const yearText = value.match(/(?:\d{4}|(?:last|this) year)$/)?.[0];
  const stated = yearText && (yearText === 'last year' ? thisYear - 1 : yearText === 'this year' ? thisYear : Number(yearText));
  const monthIndex = months.findIndex(month => month.startsWith(value.match(monthWord)![0].slice(0, 3)));
  const dayNumber = Number(value.slice(0, value.length - (yearText?.length ?? 0)).match(/\d{1,2}/)?.[0]);
  if (dayNumber) {
    let year = stated || thisYear;
    let date = new TZDate(year, monthIndex, dayNumber, 12, 0, 0, tz);
    if (!stated && dateKey(date) > dateKey(today)) date = new TZDate(--year, monthIndex, dayNumber, 12, 0, 0, tz);
    return date.getFullYear() === year && date.getMonth() === monthIndex && date.getDate() === dayNumber ? day([candidate(date)]) : null;
  }
  // Without a year a month means its latest occurrence, but in November "in December" is more likely the coming one.
  const ahead = monthIndex - today.getMonth();
  if (!stated && !since && ahead > 0 && ahead <= 2) return null;
  const month = new TZDate(stated || thisYear - (ahead > 0 ? 1 : 0), monthIndex, 1, 12, 0, 0, tz);
  return range(month, dateKey(month).slice(0, 7) === dateKey(today).slice(0, 7) ? today : endOfMonth(month));
}
