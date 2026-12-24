import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Message } from '../../src/client/components/Message';
import { ResearchStatus } from '../../src/client/components/ResearchStatus';
import { SourceLabels } from '../../src/client/components/SourceLabels';
import { chatReducer, initialState, type ChatState } from '../../src/client/state';
import type { SourceRecord, SearchRecord } from '../../src/shared/research';
import type { MessageDTO } from '../../src/shared/types';
const source: SourceRecord = { sourceId: randomUUID(), searchId: randomUUID(), n: 1, rank: 1, url: 'https://example.com/pricing', title: 'Price evidence', excerpt: 'Costs $90', publishedAt: null, retrievedAt: '2026-11-11T08:30:00Z', fixture: true };
const search: SearchRecord = { id: source.searchId, query: 'Example pricing', round: 1, freshness: 'any', startedAt: source.retrievedAt, durationMs: 1200, status: 'ok' };
const message: MessageDTO = { id: randomUUID(), role: 'assistant', content: 'Costs $90 [1]. Unknown [2]. `code [1]`\n\n| Price |\n|---|\n| $90 [1] |', status: 'complete', createdAt: '', localDate: '', seq: 2, replyTo: null,
  evidence: { searches: [search], sources: [source], citations: [{ marker: 1, sourceId: source.sourceId, state: 'verified', detail: null }, { marker: 2, sourceId: null, state: 'invalid', detail: 'No source' }] } };
it('renders citations in prose and table cells, leaves code alone, and explains limited verification', () => {
  const html = renderToStaticMarkup(createElement(Message, { message }));
  expect(html).toContain('Price evidence'); expect(html).toContain('Numbers and dates found; meaning not checked.');
  expect(html).toContain('[?]'); expect(html).toContain('<code>code [1]</code>'); expect(html).toContain('noopener noreferrer');
  expect(html).toContain('Demo fixture'); expect(html).toContain('1 search');
});
it('renders the saved failure reason and a fallback for older failed answers', () => {
  const failed = { ...message, status: 'failed' as const, content: '', evidence: undefined };
  const failureReason = 'The model provider rejected the API key. Check LLM_API_KEY, then retry.';
  expect(renderToStaticMarkup(createElement(Message, { message: { ...failed, failureReason } }))).toContain(failureReason);
  expect(renderToStaticMarkup(createElement(Message, { message: failed }))).toContain('This answer is incomplete.');
  expect(renderToStaticMarkup(createElement(Message, {
    message: { ...failed, failureReason }, showFailureReason: false,
  }))).not.toContain(failureReason);
});
it('shows a known observation as unchecked when an older table citation has no stored check', () => {
  const content = '| Plan | Price\n| --- | ---\n| Demo | $90 [1]\n\nUnknown [2].';
  const html = renderToStaticMarkup(createElement(Message, { message: { ...message, content, evidence: { searches: [search], sources: [source], citations: [] } } }));
  expect(html).toContain('href="https://example.com/pricing"');
  expect(html).toContain('No numbers or dates checked.');
  expect(html).toContain('Source 2: no matching source');
});
it('shows the full captured excerpt for a single historical observation', () => {
  const excerpt = 'Recorded text. '.repeat(20) + 'Last line of the source snapshot.';
  const html = renderToStaticMarkup(createElement(Message, { message: {
    ...message, evidence: { ...message.evidence!, searches: [], sources: [{ ...source, excerpt }] },
  } }));
  expect(html).toContain('Preserved from an earlier answer');
  expect(html).toContain('Excerpt: ' + excerpt);
});
it('blocks model-supplied executable URLs and never uses them for citation pills', () => {
  const html = renderToStaticMarkup(createElement(Message, { message: { ...message, content: '[bad](javascript:alert) [1]' } }));
  expect(html).not.toContain('javascript:'); expect(html).toContain('href="https://example.com/pricing"');
});
it('shows no research line for conversational turns and announces active queries politely', () => {
  expect(renderToStaticMarkup(createElement(ResearchStatus, { searches: [], sources: [], running: false }))).toBe('');
  expect(renderToStaticMarkup(createElement(ResearchStatus, { searches: [search], sources: [], running: true }))).toContain('aria-live="polite"');
});
it('does not sum parallel durations as elapsed research time', () => {
  const html = renderToStaticMarkup(createElement(ResearchStatus, { searches: [search, { ...search, id: randomUUID(), durationMs: 2000 }], sources: [], running: false }));
  expect(html).toContain('2.0 s'); expect(html).not.toContain('3.2 s');
});
it('keeps evidence across answer.reset and reconciles research events', () => {
  let state: ChatState = { ...initialState, assistantId: message.id, messages: [{ ...message, content: 'Draft', evidence: undefined }], busy: true };
  state = chatReducer(state, { type: 'event', event: { type: 'search.started', searches: [{ ...search, status: 'pending', durationMs: 0 }] } });
  state = chatReducer(state, { type: 'event', event: { type: 'search.finished', search, sources: [source] } });
  state = chatReducer(state, { type: 'event', event: { type: 'answer.reset' } });
  expect(state.messages[0].content).toBe(''); expect(state.messages[0].evidence?.sources).toEqual([source]);
  state = chatReducer(state, { type: 'event', event: { type: 'citations', citations: message.evidence!.citations } });
  expect(state.messages[0].evidence?.citations).toHaveLength(2);
});
it('keeps published calendar dates stable across timezones and counts URL identities once', async () => {
  const { sourceDateLabel } = await import('../../src/client/sourceLabels');
  const date = sourceDateLabel('2026-11-12', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
  expect(date).toContain('12'); expect(date).not.toContain('11/11');
  const html = renderToStaticMarkup(createElement(ResearchStatus, { searches: [search], sources: [source, { ...source, sourceId: randomUUID() }], running: false }));
  expect(html).toContain('1 source');
});
it.each(['Wed, 28 Oct 2026 00:00:00 GMT', 'Wed, 28 Oct 2026 21:11:59 GMT', '2026-10-28T23:30:00-08:00', '2026-10-28', 'October 28, 2026', 'Wed Oct 28 00:00:00 2026', '28 Oct 2026 GMT'])('shows the publication day the provider stated, in every timezone: %s', async value => {
  const { publishedDateLabel } = await import('../../src/client/sourceLabels');
  const original = process.env.TZ;
  try {
    for (const tz of ['America/Los_Angeles', 'UTC', 'Asia/Kolkata', 'Pacific/Kiritimati']) {
      process.env.TZ = tz;
      expect(publishedDateLabel(value, { day: 'numeric', month: 'numeric', year: 'numeric' })).toBe(new Date(2026, 9, 28).toLocaleDateString());
    }
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
  expect(publishedDateLabel(null, {})).toBe('Date unknown'); expect(publishedDateLabel('soon', {})).toBe('Date unknown');
});
it('keeps a publication month in its month and does not invent a year', async () => {
  const { publishedDateLabel } = await import('../../src/client/sourceLabels');
  expect(publishedDateLabel('2026-10', { month: 'numeric', year: 'numeric' })).toBe(new Date(2026, 9, 1).toLocaleDateString(undefined, { month: 'numeric', year: 'numeric' }));
});
it.each([
  [[{ status: 'timeout' }], 'Search did not complete'],
  [[{ status: 'ok' }, { status: 'error', error: 'network' }], '1 of 2 searches did not complete'],
  [[{ status: 'ok' }, { status: 'error', error: 'quota' }], 'Search unavailable (quota)'],
  [[{ status: 'ok' }, { status: 'error', error: 'duplicate' }], null],
  [[{ status: 'empty' }], null],
] as [Partial<SearchRecord>[], string | null][])('says in the collapsed summary when searches failed: %j', (records, warning) => {
  const searches = records.map(record => ({ ...search, id: randomUUID(), ...record }));
  const summary = renderToStaticMarkup(createElement(ResearchStatus, { searches, sources: [], running: false })).split('</summary>')[0];
  if (warning) expect(summary).toContain(warning); else expect(summary).not.toMatch(/did not complete|unavailable/);
});
it('shows retrieval times in the timezone the message was asked in', () => {
  const late = { ...source, retrievedAt: '2026-11-11T20:00:00.000Z' };
  const html = (timezone: string) => renderToStaticMarkup(createElement(Message, { message: { ...message, timezone, evidence: { ...message.evidence!, sources: [late] } } }));
  const label = (timeZone: string) => new Date(late.retrievedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone });
  expect(html('Asia/Kolkata')).toContain(label('Asia/Kolkata')); expect(html('Pacific/Honolulu')).toContain(label('Pacific/Honolulu'));
  const rail = renderToStaticMarkup(createElement(SourceLabels, { timezone: 'Asia/Kolkata', markers: [1], sources: [late], citations: [], searchIds: [search.id], active: null, onActive: () => {} }));
  expect(rail).toContain(label('Asia/Kolkata'));
});
it('counts only sources from this research turn, keeping remembered observations out of the fresh-search summary', () => {
  const historical = { ...source, sourceId: randomUUID(), searchId: randomUUID(), n: 2, title: 'Historical only' };
  const html = renderToStaticMarkup(createElement(ResearchStatus, { searches: [search], sources: [historical, source], running: false }));
  expect(html).toContain('1 source'); expect(html).not.toContain('2 sources'); expect(html).not.toContain('Historical only');
});
it('shows each dated observation without implying the canonical source date supports every claim', () => {
  const current = { ...source, sourceId: randomUUID(), searchId: randomUUID(), title: 'New observation', excerpt: 'Costs $95', retrievedAt: '2026-11-12T08:30:00Z', fixture: false };
  const html = renderToStaticMarkup(createElement(Message, { message: { ...message, evidence: {
    searches: [{ ...search, id: current.searchId }], sources: [current, source], citations: message.evidence!.citations,
  } } }));
  expect(html).toContain('2 dated observations of this URL');
  expect(html).toContain('does not identify which observation supports each claim');
  expect(html).toContain('Preserved from an earlier answer');
  expect(html).toContain('Searched for this answer');
  expect(html).toContain('Costs $95'); expect(html).toContain('Costs $90');
  expect(html).toContain('meaning and supporting date not checked');
  expect(html).not.toContain('Source deleted or unavailable');
});
it.each(['auth', 'quota'])('keeps %s failures visible in the collapsed research summary', error => {
  const html = renderToStaticMarkup(createElement(ResearchStatus, { searches: [{ ...search, status: 'error', error }], sources: [], running: false }));
  expect(html.split('</summary>')[0]).toContain(error === 'auth' ? 'Search unavailable (authentication)' : 'Search unavailable (quota)');
});
it('keeps active research feedback bounded while retaining the full query list after completion', () => {
  const searches = Array.from({ length: 5 }, (_, index) => ({ ...search, id: randomUUID(), status: 'pending' as const, query: `${index} ${'long '.repeat(50)}` }));
  const running = renderToStaticMarkup(createElement(ResearchStatus, { searches, sources: [], running: true }));
  expect(running).toContain('+3 more'); expect(running.length).toBeLessThan(450);
  const done = renderToStaticMarkup(createElement(ResearchStatus, { searches: searches.map(item => ({ ...item, status: 'empty' as const })), sources: [], running: false }));
  for (const item of searches) expect(done).toContain(item.query);
});
it('gives the source card a safe link and group semantics for touch and keyboard access', () => {
  const html = renderToStaticMarkup(createElement(Message, { message }));
  expect(html).toContain('role="group" aria-label="Source 1 details"');
  expect(html).toContain('<strong><a href="https://example.com/pricing" target="_blank" rel="noopener noreferrer">Price evidence</a></strong>');
  expect(html).not.toContain('role="tooltip"');
});
it('hangs a source label for every observation in a grouped marker', () => {
  const second = { ...source, sourceId: randomUUID(), n: 2, title: 'Second observation' };
  const html = renderToStaticMarkup(createElement(Message, { message: { ...message, content: 'Both agree [1, 2].', evidence: {
    searches: [search], sources: [source, second],
    citations: [source, second].map(({ n, sourceId }) => ({ marker: n, sourceId, state: 'unchecked' as const, detail: null })),
  } } }));
  expect(html).toContain('data-marker="1"'); expect(html).toContain('data-marker="2"');
});
it.each(['[mail](mailto:a@example.com)', '[local](/settings)', 'Note[^1]\n\n[^1]: Detail'])('renders a link it will not open as plain text: %s', content => {
  const html = renderToStaticMarkup(createElement(Message, { message: { ...message, content, evidence: undefined } }));
  expect(html).not.toContain('<a ');
});
