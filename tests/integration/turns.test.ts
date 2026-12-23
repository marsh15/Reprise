import { afterEach, beforeEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '../../src/server/db/db';
import { createRepo } from '../../src/server/db/repo';
import { createTurnService } from '../../src/server/turns/service';
import { createRunTurn } from '../../src/server/agent/runTurn';
import { createClock } from '../../src/server/clock';
import { parseConfig } from '../../src/server/config';
import { createApp } from '../../src/server/app';
import { fakeLlm } from '../helpers/fakeLlm';
import { readEvents } from '../../src/client/api';
import { conversationPageSchema } from '../../src/shared/types';
import type { Log } from '../../src/server/log';
import type { TurnEvent, TurnRequest } from '../../src/shared/types';

const clock = createClock('2026-11-11T20:00:00Z');
const config = parseConfig({ LLM_API_KEY: 'fake', TAVILY_API_KEY: 'fake' });
let store: ReturnType<typeof openDatabase>;
let repo: ReturnType<typeof createRepo>;
let turns: ReturnType<typeof createTurnService>;
let app: ReturnType<typeof createApp>;
let fake: ReturnType<typeof fakeLlm>;
beforeEach(() => {
  store = openDatabase(':memory:'); repo = createRepo(store); fake = fakeLlm({ delay: 5 });
  turns = createTurnService(repo, createRunTurn(fake.llm, config), clock, config.LLM_MODEL);
  app = createApp(config, clock, { repo, turns });
});
afterEach(async () => { await turns.shutdown(); store.close(); });
const input = (): TurnRequest => ({ clientMessageId: randomUUID(), text: 'Hello', timezone: 'Asia/Kolkata' });
async function post(body: unknown) { return app.request('/api/turns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
async function collect(response: Response) { const events: TurnEvent[] = []; await readEvents(response.body!, event => events.push(event)); return events; }

it('serves CRUD and SSE, with final event emitted only after persistence', async () => {
  const events = await collect(await post(input()));
  expect(events.map(e => e.type)).toEqual(['turn.started', 'recall', 'answer.delta', 'answer.delta', 'citations', 'turn.completed']);
  const conversation = repo.listConversations()[0];
  const detail = await (await app.request(`/api/conversations/${conversation.id}`)).json();
  expect(detail.messages.map((m: { content: string }) => m.content)).toEqual(['Hello', 'Hello world']);
  expect(detail.messages[0].localDate).toBe('2026-11-12');
  expect((await app.request('/api/conversations')).status).toBe(200);
  expect((await app.request(`/api/conversations/${conversation.id}`, { method: 'DELETE' })).status).toBe(204);
  expect((await app.request(`/api/conversations/${conversation.id}`)).status).toBe(404);
});
it('returns bounded, disjoint history pages and can jump directly to a recalled message', async () => {
  const first = repo.startConversation({ ...input(), now: clock.now() });
  const path = `/api/conversations/${first.conversationId}`;
  for (let i = 2; i <= 85; i++) repo.insertUserMessage({ ...input(), text: `Question ${i}`, conversationId: first.conversationId, now: clock.now() });
  const get = async (query = '') => conversationPageSchema.parse(await (await app.request(path + query)).json());
  const latest = await get();
  expect(latest.messages.map(m => m.seq)).toEqual(Array.from({ length: 40 }, (_, i) => 46 + i));
  expect(latest).toMatchObject({ olderBefore: 46, hasNewer: false, retryableUser: { content: 'Question 85' } });
  const older = await get(`?before=${latest.olderBefore}`);
  expect(older.messages.map(m => m.seq)).toEqual(Array.from({ length: 40 }, (_, i) => 6 + i));
  expect(older).toMatchObject({ olderBefore: 6, hasNewer: true, retryableUser: null });
  expect((await get('?before=6')).messages.map(m => m.seq)).toEqual([1, 2, 3, 4, 5]);
  const recalled = await get(`?around=${first.id}`);
  expect(recalled.messages.map(m => m.seq)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  expect(recalled).toMatchObject({ olderBefore: null, hasNewer: true });
  expect((await app.request(`${path}?around=${randomUUID()}`)).status).toBe(404);
  expect((await app.request(`${path}?before=46&around=${first.id}`)).status).toBe(400);
  expect((await app.request(path + '?before=9007199254740992')).status).toBe(400);
});

it('can retry the latest question when previous attempts fill the entire latest page', async () => {
  const latest = repo.startConversation({ ...input(), now: clock.now() });
  for (let i = 0; i < 41; i++) repo.insertAssistantTurn({
    id: randomUUID(), user: latest, text: `Attempt ${i + 1}`, status: 'failed', now: clock.now(), model: 'fake',
    stats: { searches: 0, sources: 0, latencyMs: 0, ttftMs: null, inputTokens: 0, outputTokens: 0 },
  });
  const response = await app.request(`/api/conversations/${latest.conversationId}`);
  const page = conversationPageSchema.parse(await response.json());
  expect(page.messages[0].content).toBe('Attempt 2');
  expect(page.retryableUser?.id).toBe(latest.id);
  const events = await collect(await post({ ...input(), conversationId: latest.conversationId, retryOfUserMessageId: latest.id }));
  expect(events.at(-1)?.type).toBe('turn.completed');
});
it('replays completed duplicate ids without creating rows, conversations, or model requests', async () => {
  const request = input(); const first = await collect(await post(request));
  const replay = await collect(await post(request));
  expect(replay.map(e => e.type)).toEqual(['turn.started', 'turn.completed']);
  expect(replay[0]).toMatchObject({ ...first[0], traceId: expect.any(String) });
  expect(repo.listConversations()).toHaveLength(1);
  expect(repo.getConversationMessages(repo.listConversations()[0].id)).toHaveLength(2);
  expect(fake.requests).toHaveLength(1);
});
it('rejects an active duplicate and a second request in the same conversation', async () => {
  const request = input(); const prepared = turns.prepare(request);
  const running = await post(request);
  expect(running.status).toBe(409);
  expect(await running.json()).toMatchObject({ error: { code: 'turn_in_progress', retryable: true } });
  expect((await post({ ...input(), conversationId: prepared.conversationId })).status).toBe(409);
  await prepared.run(async () => {});
  expect(repo.getConversationMessages(prepared.conversationId)).toHaveLength(2);
});
it('allows independent conversations to stream concurrently', async () => {
  const first = turns.prepare(input()); const second = turns.prepare(input());
  await Promise.all([first.run(async () => {}), second.run(async () => {})]);
  expect(repo.listConversations()).toHaveLength(2);
  expect(repo.getConversationMessages(first.conversationId).map(m => m.seq)).toEqual([1, 2]);
  expect(repo.getConversationMessages(second.conversationId).map(m => m.seq)).toEqual([1, 2]);
});
it('cancels via endpoint, persists partial text, and retries without another user row', async () => {
  const request = input(); const events: TurnEvent[] = [];
  const response = await post(request);
  await readEvents(response.body!, event => {
    events.push(event);
    if (event.type === 'answer.delta') turns.cancel(repo.listConversations()[0].id);
  });
  const conversationId = repo.listConversations()[0].id;
  const messages = repo.getConversationMessages(conversationId);
  expect(messages[1]).toMatchObject({ content: 'Hello', status: 'interrupted' });
  expect(events.at(-1)).toMatchObject({ type: 'turn.error', code: 'cancelled' });
  expect((await collect(await post(request))).at(-1)).toMatchObject({ type: 'turn.error', code: 'cancelled' });
  const retry = { ...request, conversationId, retryOfUserMessageId: messages[0].id };
  expect((await collect(await post(retry))).at(-1)?.type).toBe('turn.completed');
  expect(repo.getConversationMessages(conversationId).map(m => m.role)).toEqual(['user', 'assistant', 'assistant']);
  const context = fake.requests[1].body.messages as { role: string; content: string }[];
  expect(context.filter(m => m.role === 'user')).toHaveLength(1);
  expect(context.at(-1)?.role).toBe('user');
  expect((await post({ ...retry, clientMessageId: randomUUID() })).status).toBe(409);
});
it('propagates a broken transport to the provider and releases the lock after persistence', async () => {
  const prepared = turns.prepare(input());
  await prepared.run(async event => { if (event.type === 'answer.delta') throw new Error('connection lost'); });
  const messages = repo.getConversationMessages(prepared.conversationId);
  expect(messages[1]).toMatchObject({ content: 'Hello', status: 'interrupted' });
  expect(fake.requests[0].signal!.aborted).toBe(true);
  expect(turns.cancel(prepared.conversationId)).toBe(false);
});
it('returns internal on failed assistant write and permits retry of the saved user', async () => {
  const prepared = turns.prepare(input()); const events: TurnEvent[] = [];
  store.db.exec("CREATE TRIGGER reject_assistant BEFORE INSERT ON messages WHEN new.role='assistant' BEGIN SELECT RAISE(ABORT,'forced'); END");
  await prepared.run(async event => { events.push(event); });
  expect(events.at(-1)).toMatchObject({ type: 'turn.error', code: 'internal' });
  expect(repo.getConversationMessages(prepared.conversationId)).toHaveLength(1);
  expect(turns.cancel(prepared.conversationId)).toBe(false);
  store.db.exec('DROP TRIGGER reject_assistant');
  const user = repo.getConversationMessages(prepared.conversationId)[0];
  await collect(await post({ ...input(), conversationId: prepared.conversationId, retryOfUserMessageId: user.id }));
  expect(repo.getConversationMessages(prepared.conversationId)).toHaveLength(2);
});
it('rejects stale retries and mismatched duplicate ids', async () => {
  const request = input(); await collect(await post(request));
  const conversationId = repo.listConversations()[0].id;
  expect((await post({ ...request, text: 'Different' })).status).toBe(409);
  expect((await post({ ...request, retryOfUserMessageId: randomUUID() })).status).toBe(409);
  const user = repo.getConversationMessages(conversationId)[0];
  await collect(await post({ ...input(), conversationId }));
  const stale = await post({ ...input(), conversationId, retryOfUserMessageId: user.id });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: { code: 'invalid_retry', retryable: false } });
  expect((await post({ ...request, conversationId: randomUUID() })).status).toBe(409);
});
it.each([
  { ...input(), timezone: 'Mars/Nowhere' }, { ...input(), text: ' ' },
  { ...input(), text: 'x'.repeat(8001) }, { ...input(), conversationId: 'bad' }, {},
])('rejects invalid request %j', async request => { expect((await post(request)).status).toBe(400); expect(repo.listConversations()).toEqual([]); });
it('returns 404 for nonexistent conversations and inactive cancellation', async () => {
  expect((await post({ ...input(), conversationId: randomUUID() })).status).toBe(404);
  expect((await app.request(`/api/conversations/${randomUUID()}/cancel`, { method: 'POST' })).status).toBe(404);
});
it('shutdown aborts active turns, waits for persistence, and rejects new work', async () => {
  const prepared = turns.prepare(input());
  const running = prepared.run(async () => {});
  await turns.shutdown(); await running;
  expect(repo.getConversationMessages(prepared.conversationId)[1].status).toBe('interrupted');
  expect(() => turns.prepare(input())).toThrow('shutting down');
});
it('recovers the identity of an orphaned user after a crash without making another model request', async () => {
  const request = input();
  const user = repo.startConversation({ ...request, now: clock.now() });
  const events = await collect(await post(request));
  expect(events[0]).toMatchObject({ type: 'turn.started', conversationId: user.conversationId, userMessageId: user.id });
  expect(events.at(-1)).toMatchObject({ type: 'turn.error', code: 'cancelled' });
  expect(fake.requests).toHaveLength(0);
  await collect(await post({ ...request, conversationId: user.conversationId, retryOfUserMessageId: user.id }));
  expect(repo.getConversationMessages(user.conversationId)).toHaveLength(2);
});
it('keeps a model refusal in the saved conversation and replays its reason', async () => {
  const failing = fakeLlm({ fail: 401 });
  const logged: Parameters<Log>[] = [];
  turns = createTurnService(repo, createRunTurn(failing.llm, config), clock, config.LLM_MODEL, (...entry) => { logged.push(entry); });
  app = createApp(config, clock, { repo, turns });
  const request = input();
  const events = await collect(await post(request));
  const started = events[0];
  if (started.type !== 'turn.started') throw new Error('Expected turn.started');
  const { conversationId } = started;
  const refusal = {
    type: 'turn.error', code: 'llm_unavailable', retryable: true,
    message: 'The model provider rejected the API key. Check LLM_API_KEY, then retry.',
  };
  expect(events.at(-1)).toEqual(refusal);
  expect(logged).toEqual([['warn', 'turn.failed', expect.objectContaining({ conversationId, error: 'llm_http_401' })]]);
  const response = await app.request(`/api/conversations/${conversationId}`);
  const page = conversationPageSchema.parse(await response.json());
  expect(page.messages[1]).toMatchObject({ status: 'failed', failureReason: refusal.message });
  expect((await collect(await post(request))).at(-1)).toEqual(refusal);
  expect(failing.requests).toHaveLength(1);
});
it('cancels through the HTTP endpoint and rejects new work during deletion', async () => {
  const prepared = turns.prepare(input());
  let cancelled: Response | undefined;
  const running = prepared.run(async event => {
    if (event.type === 'answer.delta') cancelled = await app.request(`/api/conversations/${prepared.conversationId}/cancel`, { method: 'POST' });
  });
  await running;
  expect(cancelled!.status).toBe(202);
  const next = turns.prepare({ ...input(), conversationId: prepared.conversationId });
  const nextRunning = next.run(async () => {});
  const deletion = turns.deleteConversation(prepared.conversationId);
  expect(() => turns.prepare({ ...input(), conversationId: prepared.conversationId })).toThrow('deleted');
  await Promise.all([deletion, nextRunning]);
  expect(repo.getConversation(prepared.conversationId)).toBeUndefined();
  expect(repo.getConversationMessages(prepared.conversationId)).toEqual([]);
});
it.each(['complete', 'interrupted'] as const)('replays a lost retry acknowledgement with its saved %s attempt', async status => {
  const first = turns.prepare(input());
  first.abort(); await first.run(async () => {});
  const user = repo.getConversationMessages(first.conversationId)[0];
  const retry = { ...input(), conversationId: first.conversationId, retryOfUserMessageId: user.id };
  const attempt = turns.prepare(retry);
  const duplicate = await post(retry);
  // The retry id cannot be claimed by a concurrent new conversation before its attempt is saved.
  const collision = await post({ ...input(), clientMessageId: retry.clientMessageId });
  await collision.text();
  if (status === 'interrupted') attempt.abort();
  await attempt.run(async () => {}); // The client never received this attempt's acknowledgement.
  expect(duplicate.status).toBe(409);
  expect(collision.status).toBe(409);
  const saved = repo.getReply(user.id)!;
  const requests = fake.requests.length;
  const events = await collect(await post(retry));
  expect(events[0]).toMatchObject({ assistantMessageId: saved.id, userMessageId: user.id });
  expect(events.at(-1)?.type).toBe(status === 'complete' ? 'turn.completed' : 'turn.error');
  expect(fake.requests).toHaveLength(requests);
  expect(repo.getConversationMessages(first.conversationId)).toHaveLength(3);
  expect((await post({ ...retry, text: 'Different' })).status).toBe(409);
  expect((await post({ ...retry, retryOfUserMessageId: randomUUID() })).status).toBe(409);
  if (status === 'interrupted') {
    await collect(await post({ ...retry, clientMessageId: randomUUID() }));
    expect(repo.getReply(user.id)?.status).toBe('complete');
    expect((await collect(await post(retry))).at(-1)?.type).toBe('turn.error');
  }
});
it('leaves blank failed attempts out of the next model request', async () => {
  const failing = createTurnService(repo, createRunTurn(fakeLlm({ fail: true }).llm, config), clock, config.LLM_MODEL);
  const failed = failing.prepare(input()); await failed.run(async () => {});
  expect(repo.getConversationMessages(failed.conversationId)[1]).toMatchObject({ status: 'failed', content: '' });
  await collect(await post({ ...input(), text: 'Next question', conversationId: failed.conversationId }));
  const sent = fake.requests[0].body.messages as { role: string; content: string }[];
  expect(sent.map(m => m.role)).toEqual(['system', 'user', 'user']);
  expect(sent.every(m => m.content.trim())).toBe(true);
});
it('logs internal failures without message text', async () => {
  const logged: Parameters<Log>[] = [];
  const log: Log = (...entry) => { logged.push(entry); };
  turns = createTurnService(repo, createRunTurn(fake.llm, config), clock, config.LLM_MODEL, log);
  app = createApp(config, clock, { repo, turns }, log);
  const prepared = turns.prepare({ ...input(), text: 'private words' });
  store.db.exec("CREATE TRIGGER reject_assistant BEFORE INSERT ON messages WHEN new.role='assistant' BEGIN SELECT RAISE(ABORT,'forced'); END");
  await prepared.run(async () => {});
  expect(logged).toEqual([['error', 'turn.internal_error', expect.objectContaining({ conversationId: prepared.conversationId, error: 'ERR_SQLITE_ERROR' })]]);
  store.db.exec('ALTER TABLE conversations RENAME TO hidden');
  expect((await app.request('/api/conversations')).status).toBe(500);
  expect(logged[1]).toEqual(['error', 'request.failed', { method: 'GET', path: '/api/conversations', error: 'ERR_SQLITE_ERROR' }]);
  store.db.exec('ALTER TABLE hidden RENAME TO conversations');
  expect(JSON.stringify(logged)).not.toContain('private words');
});
