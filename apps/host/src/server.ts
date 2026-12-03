import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { healthResponse } from '@atlas/protocol';
import { openDatabase } from '@atlas/storage';
import Fastify from 'fastify';
import type { FastifyInstance, RawServerBase } from 'fastify';
import { hostConfig } from './host-config.ts';
import { registerInnDemo } from './inn-demo.ts';
import { registerInnSessions } from './inn-sessions.ts';
import { registerWebApp } from './web-app.ts';

const serveWeb = process.argv.includes('--serve-web');
const config = hostConfig(process.env, serveWeb);
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
if (serveWeb && !existsSync(resolve(webDist, 'index.html'))) {
  throw new Error('Build the web client with corepack pnpm build before starting the Atlas host');
}

const defaultPath = fileURLToPath(new URL('../../../data/atlas-dev.sqlite', import.meta.url));
const configuredPath = process.env.ATLAS_DB_PATH ?? defaultPath;
const databasePath = configuredPath === ':memory:' ? configuredPath : resolve(configuredPath);
if (databasePath !== ':memory:') {
  mkdirSync(dirname(databasePath), { recursive: true });
}

async function runHost<Server extends RawServerBase>(app: FastifyInstance<Server>) {
  function reportError(error: unknown) {
    app.log.error(error);
    process.exitCode = 1;
  }

  try {
    const database = openDatabase(databasePath);
    app.addHook('onClose', () => database.close());
    if (serveWeb) {
      app.addHook('onRequest', async (request, reply) => {
        const host = request.headers.host?.toLowerCase();
        const origin = request.headers.origin;
        if (!host || !config.hosts.has(host)) {
          return reply.code(403).send({ message: 'Use the configured Atlas host address' });
        }
        if (origin && new URL(`${config.scheme}://${host}`).origin !== origin) {
          return reply.code(403).send({ message: 'Use the same origin as the Atlas web client' });
        }
        reply.header('Referrer-Policy', 'no-referrer');
        reply.header('X-Content-Type-Options', 'nosniff');
      });
      registerWebApp(app, webDist);
    }
    app.get('/api/health', async () => {
      database.prepare('SELECT 1').get();
      return healthResponse.parse({ status: 'ok', storage: 'sqlite' });
    });
    registerInnDemo(app);
    registerInnSessions(app, database);
    await app.listen({ host: config.address, port: config.port });
    if (serveWeb) {
      app.log.info(`Open Atlas at ${config.playerUrl}`);
      if (process.env.ATLAS_LAN_ADDRESS && !config.tls) {
        app.log.warn('Trusted LAN HTTP is enabled. Traffic is unencrypted and browsers may be limited to 2D.');
      }
    }
    function shutdown() {
      void app.close().catch(reportError);
    }
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    reportError(error);
    await app.close();
  }
}

if (config.tls) await runHost(Fastify({ logger: true, https: config.tls }));
else await runHost(Fastify({ logger: true }));
