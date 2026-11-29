import type { CitationRecord } from '../../shared/research';
import type { CitationSource } from './sourceRegistry';

export const MARKERS = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g;
export function citationMarkers(text: string): number[] {
  return [...text.matchAll(MARKERS)].flatMap(match => match[1].split(',').map(Number));
}
const month = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const version = /v?(\d+(?:\.\d+){2,})(-[a-z0-9]+(?:[.-][a-z0-9]+)*)?/i;
const number = String.raw`\d[\d,]*(?:\.\d+)?`;
const sign = String.raw`(?:(?<![\w.])[+−-]\s*)?`;
const money = String.raw`${sign}[$€£₹]\s*(?:[+−-]\s*)?${number}|${sign}\b${number}\s*(?:USD|EUR|GBP|INR)\b`;
const pricePattern = new RegExp(money, 'i');
export const hasPrice = (text: string) => pricePattern.test(text);
const tokenPattern = new RegExp(`${money}|${sign}\\b${number}%|\\b${version.source}(?=\\b|LTS\\b)|\\b\\d{4}-\\d{2}-\\d{2}(?=T|\\b)|\\b\\d{1,2} ${month}(?: \\d{4})?\\b|\\b${month} \\d{1,2}(?:, \\d{4})?\\b|${sign}\\b${number}\\b`, 'gi');
const exactVersion = new RegExp(`^${version.source}$`, 'i');
const datedRole = new RegExp(`\\b(published|publication date|retrieved|retrieval date|captured|capture date):?\\s+(?:(?:on|is|was|of)\\s+)?(\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ${month}(?: \\d{4})?|${month} \\d{1,2}(?:, \\d{4})?)(?![\\w-])`, 'gi');
const dateField = (role: string) => /^pub/i.test(role) ? 'publishedAt' : 'retrievedAt';
type Token = { raw: string; normalized: string };
function tokens(text: string): Token[] {
  const clean = text.replace(MARKERS, '');
  return [...clean.matchAll(tokenPattern)].flatMap(({ 0: raw, index }) => {
    if (/^\d[\d,.]*$/.test(raw) && raw.replace(/[^1-9]/g, '').length < 2 && Number(raw.replaceAll(',', '')) < 10) return [];
    const release = raw.match(exactVersion);
    if (release) return [{ raw, normalized: 'version:' + release[1].split('.').map(Number).join('.') + (release[2]?.toLowerCase() ?? '') }];
    let normalized = raw.toLowerCase().replace(/\b(january|february|march|april|june|july|august|september|october|november|december)\b/g, m => m.slice(0, 3));
    normalized = normalized.replaceAll(',', '').replace(/\d+(?:\.\d+)?/g, n => String(Number(n))).replace(/\s+/g, ' ').trim();
    normalized = normalized.replace(/\b(usd|eur|gbp|inr)\b/g, currency => ({ usd: '$', eur: '€', gbp: '£', inr: '₹' })[currency]!);
    normalized = normalized.replaceAll('−', '-').replace(/^\+\s*/, '').replace(/^-\s*/, '-');
    // An ASCII hyphen between two figures separates a range.
    if (raw.startsWith('-') && /\d%?\s*$/.test(clean.slice(0, index))) normalized = normalized.slice(1);
    const amount = normalized.match(/^(-)?(?:([$€£₹])\s*([+-])?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*([$€£₹]))$/);
    if (amount) normalized = `${amount[1] || amount[3] === '-' ? '-' : ''}${amount[2] ?? amount[6]}${amount[4] ?? amount[5]}`;
    const date = normalized.match(/^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2}) ([a-z]{3})(?: (\d{4}))?|([a-z]{3}) (\d{1,2})(?: (\d{4}))?)$/);
    if (date) {
      const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const year = date[1] ?? date[6] ?? date[9];
      const monthNumber = date[2] ? Number(date[2]) : months.indexOf(date[5] ?? date[7]) + 1;
      const day = Number(date[3] ?? date[4] ?? date[8]);
      normalized = `date:${year ?? '*'}-${monthNumber}-${day}`;
    }
    // A bare number may match the numeric part of a money/date token too.
    return [{ raw, normalized }];
  });
}
function supported(token: Token, evidence: Token[]): boolean {
  if (evidence.some(t => t.normalized === token.normalized)) return true;
  if (token.normalized.startsWith('date:*-')) return evidence.some(t => t.normalized.startsWith('date:') && t.normalized.split('-').slice(1).join('-') === token.normalized.split('-').slice(1).join('-'));
  if (/^-?\d+(?:\.\d+)?$/.test(token.normalized)) {
    return evidence.some(t => {
      const negative = t.normalized.startsWith('-');
      return [...t.normalized.matchAll(/\d+(?:\.\d+)?/g)].some(([n]) => (negative ? '-' + n : n) === token.normalized);
    });
  }
  return false;
}
const severity = { unchecked: 0, verified: 1, unverified: 2, invalid: 3 };
export function checkCitations(text: string, registry: Map<number, CitationSource>): CitationRecord[] {
  const checked = new Map<number, CitationRecord>();
  const subjects = [...new Set([...registry.values()].flatMap(s => s.subject ? [s.subject] : []))];
  for (const sentence of citationStatements(text)) {
    const markers = [...new Set(citationMarkers(sentence))];
    if (!markers.length) continue;
    const plain = sentence.replace(/[*_`]/g, '');
    const roleDates = [...plain.matchAll(datedRole)];
    const required = tokens(plain.replace(datedRole, ' '));
    const evidence = markers.flatMap(n => tokens(registry.get(n)?.text ?? ''));
    const missing = required.filter(token => !supported(token, evidence));
    for (const [, role, date] of roleDates) {
      const field = dateField(role);
      const datedEvidence = markers.flatMap(n => {
        const source = registry.get(n);
        const metadata = source?.[field];
        if (metadata) return tokens(metadata);
        return [...(source?.text ?? '').matchAll(datedRole)].flatMap(([, excerptRole, excerptDate]) =>
          dateField(excerptRole) === field ? tokens(excerptDate) : []);
      });
      missing.push(...tokens(date).filter(token => !supported(token, datedEvidence)));
    }
    for (const marker of markers) {
      const source = registry.get(marker);
      const named = subjects.filter(subject => sentence.match(/\b[A-Z][a-zA-Z]+\b/g)?.some(word => word.toLowerCase() === subject.toLowerCase()));
      const mismatched = source?.identity && named.length > 0 && !named.some(subject => new RegExp(`\\b${subject}\\b`, 'i').test(source.identity!));
      const state = !source ? 'invalid' : mismatched ? 'unverified' : missing.length ? 'unverified' : required.length || roleDates.length ? 'verified' : 'unchecked';
      const record: CitationRecord = { marker, sourceId: source?.sourceId ?? null, state,
        detail: !source ? 'No matching source.' : mismatched ? `Cited observation does not name ${named.join(' or ')}; check attribution.` : missing.length ? `not found in cited excerpt: ${[...new Set(missing.map(t => t.raw))].join(', ')}` : null };
      if (!checked.has(marker) || severity[state] > severity[checked.get(marker)!.state]) checked.set(marker, record);
    }
  }
  return [...checked.values()];
}

export function citationStatements(text: string): string[] {
  // A marker after sentence punctuation still cites that sentence, not the next one.
  const attached = text.replace(/([.!?])([*_`]+)(?=\s|$)/g, '$2$1')
    .replace(/([.!?])[ \t]*((?:\[\d{1,3}(?:\s*,\s*\d{1,3})*\][ \t]*)+)/g, '$2$1 ');
  const rows = attached.split('\n').map(line => {
    const cells = line.trim().split(/(?<!\\)\|/);
    const leading = cells.length > 1 && cells[0] === '';
    const trailing = cells.length > 1 && cells.at(-1) === '';
    return { line, leading, hasPipe: cells.length > 1, cells: cells.slice(leading ? 1 : 0, trailing ? -1 : cells.length) };
  });
  let inTable = false;
  return rows.flatMap(({ line, leading, hasPipe, cells }, index) => {
    if (!line.trim()) inTable = false;
    const separator = rows[index + 1];
    if (hasPipe && separator?.cells.length === cells.length && separator.cells.every(cell => /^\s*:?-+:?\s*$/.test(cell))) inTable = true;
    // Table cells are independent claims; retain the row subject for attribution.
    const claims = leading || (inTable && hasPipe) ? cells : [line];
    return claims.flatMap((cell, index) => {
      const claim = claims.length > 1 && index > 0 ? `${claims[0]}: ${cell}` : cell;
      return claim.split(/(?<=\]);\s*|(?<=\]),\s*|(?<=\])\s+(?:and|while|versus)\s+|(?<=[.!?])\s+(?=[*_`]*[A-Z0-9"“(])/);
    });
  });
}
