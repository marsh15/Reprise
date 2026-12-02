import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { getRequestListener } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from './app';
import { loadConfig } from './config';
import { createClock } from './clock';
import { createLogger } from './log';
import { openDatabase } from './db/db';
import { createRepo } from './db/repo';
import { createLlm } from './llm/client';
import { createRunTurn } from './agent/runTurn';
import { createTurnService } from './turns/service';
import { createGuard, isApiPath } from './requestPolicy';

async function main() {
  const config = loadConfig();
  const clock = createClock(config.REPRISE_NOW);
  const log = createLogger(clock, config.LOG_LEVEL);
  const production = process.env.NODE_ENV === 'production';
  if (production && !existsSync('dist/index.html')) throw new Error('Build the client first: npm run build.');
  const store = openDatabase(config.REPRISE_DB_PATH);
  const repo = createRepo(store);
  const turns = createTurnService(repo, createRunTurn(createLlm(config), config, { now: clock.now }), clock, config.LLM_MODEL);
  const apiListener = getRequestListener(createApp(config, clock, { repo, turns }).fetch);
  const httpServer = createServer();
  // Runs before Hono and Vite so neither can be reached by a rejected request.
  const admitted = createGuard(config.PORT);
  let vite: import('vite').ViteDevServer | undefined;

  if (production) {
    const web = new Hono();
    web.use('*', serveStatic({ root: './dist' }));
    web.use('*', async (c, next) => {
      if (!c.req.header('accept')?.includes('text/html')) return c.notFound();
      await serveStatic({ path: './dist/index.html' })(c, next);
      return c.res;
    });
    const webListener = getRequestListener(web.fetch);
    httpServer.on('request', (req, res) => {
      res.setHeader('X-Frame-Options', 'DENY');
      // The hash allows the inline pre-paint theme script in client/index.html.
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'sha256-rk4AFdjg4Ma202m3nx7TR+Cx5OSDC6yRzXxBTIdMUuI='; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      if (!admitted(req, res)) return;
      if (isApi(req.url)) void apiListener(req, res);
      else void webListener(req, res);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
    });
    httpServer.on('request', (req, res) => {
      if (!admitted(req, res)) return;
      res.setHeader('X-Frame-Options', 'DENY');
      if (isApi(req.url)) void apiListener(req, res);
      else vite!.middlewares(req, res);
    });
  }

  httpServer.on('error', (error: NodeJS.ErrnoException) => {
    log('error', 'server.failed', {
      code: error.code,
      message: error.code === 'EADDRINUSE' ? `Port ${config.PORT} is in use. Stop the other server or change PORT in .env.` : 'HTTP server failed.',
    });
    void shutdown();
    process.exitCode = 1;
  });
  httpServer.listen(config.PORT, '127.0.0.1', () => {
    log('info', 'server.listening', { url: `http://localhost:${config.PORT}` });
    if (clock.isOverridden()) {
      log('warn', 'clock.overridden', { message: 'Test clock active. Unset REPRISE_NOW for real conversations.', now: clock.now().toISOString() });
    }
  });
  let shuttingDown = false;
  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    httpServer.close();
    await turns.shutdown();
    await vite?.close();
    store.close();
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { void shutdown(); });
  }
}

const isApi = (url = '/') => isApiPath(url.split('?')[0]);

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not start Reprise.');
  process.exitCode = 1;
});
