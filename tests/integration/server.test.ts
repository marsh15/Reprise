import { expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { startFakeProvider } from '../helpers/fakeProvider';
import { readEvents } from '../../src/client/api';
import type { TurnEvent } from '../../src/shared/types';

it('runs the real process, aborts on socket loss, persists across restart, and serves the SPA', async () => {
  const provider = await startFakeProvider({ holdSlowResponses: true });
  const dir = mkdtempSync(join(tmpdir(), 'reprise-server-'));
  const reserve = createServer(); await new Promise<void>(resolve => reserve.listen(0, '127.0.0.1', resolve));
  const address = reserve.address(); if (!address || typeof address === 'string') throw new Error('port');
  const port = address.port; await new Promise<void>(resolve => reserve.close(() => resolve()));
  const url = `http://127.0.0.1:${port}`;
  let child: ChildProcess | undefined;
  async function start() {
    child = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], { env: { ...process.env,
      LLM_API_KEY: 'fake', TAVILY_API_KEY: 'fake', LLM_BASE_URL: provider.url, PORT: String(port),
      LOG_LEVEL: 'info',
      REPRISE_DB_PATH: join(dir, 'reprise.db'), NODE_ENV: process.env.REPRISE_TEST_PRODUCTION ? 'production' : 'test', REPRISE_NOW: '2026-11-11T20:00:00Z' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const proc = child;
    await new Promise<void>((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => fail(new Error(`Server startup timed out: ${output}`)), 60_000);
      function cleanup() {
        clearTimeout(timeout);
        proc.stdout?.off('data', capture);
        proc.stderr?.off('data', capture);
        proc.off('exit', exited);
        proc.off('error', fail);
      }
      function fail(error: Error) { cleanup(); reject(error); }
      function exited(code: number | null) { fail(new Error(`Server exited ${code}: ${output}`)); }
      const capture = (data: Buffer) => {
        output += String(data);
        if (output.includes('server.listening')) { cleanup(); resolve(); }
      };
      proc.stdout?.on('data', capture); proc.stderr?.on('data', capture);
      proc.once('exit', exited);
      proc.once('error', fail);
    });
  }
  async function stop() {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    const exited = waitForExit(child);
    child.kill('SIGTERM'); await exited;
  }
  function request(path: string, options?: RequestInit) {
    return fetch(url + path, { ...options, signal: AbortSignal.timeout(30_000) });
  }
  async function post(text: string) {
    return request('/api/turns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientMessageId: randomUUID(), text, timezone: 'Asia/Kolkata' }) });
  }
  async function list() { return (await (await request('/api/conversations')).json()).conversations as { id: string }[]; }
  async function messages(id: string) { return (await (await request(`/api/conversations/${id}`)).json()).messages as { content: string; status: string }[]; }
  try {
    await start();
    const home = await request('/');
    const html = await home.text();
    expect(html).toContain('<div id="root">');
    const rejected = await request('/api/turns', { method: 'POST', body: 'plain text' });
    expect(rejected.status).toBe(415);
    for (const response of [home, await request('/api/health'), rejected]) {
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }
    if (process.env.REPRISE_TEST_PRODUCTION) {
      const themeScript = html.match(/<script>([\s\S]*?)<\/script>/)![1];
      const hash = createHash('sha256').update(themeScript).digest('base64');
      const policy = home.headers.get('content-security-policy');
      expect(policy).toContain(`'sha256-${hash}'`);
      expect(policy).toContain("frame-ancestors 'none'");
    }
    const oversized = await post('x'.repeat(64 * 1024));
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({ error: { code: 'body_too_large', retryable: false } });
    await readEvents((await post('normal')).body!, () => {});
    const slow = await post('slow answer'); let conversationId = '';
    // Cancel the actual response reader after receiving one provider delta.
    const reader = slow.body!.getReader(); const decoder = new TextDecoder(); let received = '';
    while (!received.includes('event: answer.delta')) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error('Turn stream closed before its first answer delta.');
      received += decoder.decode(chunk.value, { stream: true });
    }
    const started = received.match(/data: (\{[^\n]+\})/)!;
    conversationId = JSON.parse(started[1]).conversationId;
    await reader.cancel();
    await waitFor(async () => (await messages(conversationId)).some(m => m.status === 'interrupted'));
    expect((await messages(conversationId))[1].content).toContain('word0');
    await waitFor(async () => provider.disconnects() > 0);
    expect(await list()).toHaveLength(2);
    await stop(); await start();
    expect(await list()).toHaveLength(2);
    expect((await messages(conversationId))[1].status).toBe('interrupted');
    // Graceful shutdown also interrupts an active provider stream and drains persistence.
    const response = await post('slow shutdown'); const events: TurnEvent[] = [];
    const exiting = waitForExit(child!);
    let shutdownRequested = false;
    const reading = readEvents(response.body!, event => {
      events.push(event);
      if (event.type === 'answer.delta' && !shutdownRequested) {
        shutdownRequested = true;
        child!.kill('SIGTERM');
      }
    });
    const [, exitCode] = await Promise.all([reading, exiting]);
    expect(shutdownRequested).toBe(true);
    expect(exitCode).toBe(0);
    await start();
    const shutdownId = (events[0] as Extract<TurnEvent, { type: 'turn.started' }>).conversationId;
    expect((await messages(shutdownId))[1].status).toBe('interrupted');
  } finally {
    try { await stop(); }
    finally { await provider.close(); rmSync(dir, { recursive: true, force: true }); }
  }
}, 300_000);

async function waitForExit(child: ChildProcess) {
  const timeout = setTimeout(() => child.kill('SIGKILL'), 30_000);
  try {
    const [code, signal] = await once(child, 'exit');
    if (signal === 'SIGKILL') throw new Error('Server exceeded its shutdown deadline.');
    return code as number | null;
  } finally { clearTimeout(timeout); }
}

async function waitFor(check: () => Promise<boolean>) {
  const deadline = performance.now() + 15_000;
  while (performance.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for the server state.');
}
