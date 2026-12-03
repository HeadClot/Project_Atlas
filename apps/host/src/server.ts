import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { healthResponse } from '@atlas/protocol';
import { openDatabase } from '@atlas/storage';
import Fastify from 'fastify';
import type { FastifyInstance, RawServerBase } from 'fastify';
import { hostDatabasePath } from './database-path.ts';
import { hostConfig } from './host-config.ts';
import { registerHostAccess } from './host-access.ts';
import { registerInnDemo } from './inn-demo.ts';
import { registerInnSessions } from './inn-sessions.ts';
import { registerWebApp } from './web-app.ts';

const serveWeb = process.argv.includes('--serve-web');
const config = hostConfig(process.env, serveWeb);
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
if (serveWeb && !existsSync(resolve(webDist, 'index.html'))) {
  throw new Error('Build the web client with corepack pnpm build before starting the Atlas host');
}

const databasePath = hostDatabasePath();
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
    registerHostAccess(app, config, serveWeb);
    if (serveWeb) {
      registerWebApp(app, webDist);
    }
    app.get('/api/health', async () => {
      database.prepare('SELECT 1').get();
      return healthResponse.parse({ status: 'ok', storage: 'sqlite' });
    });
    registerInnDemo(app);
    registerInnSessions(app, database, Date.now, config.publicUrl?.origin);
    await app.listen({ host: config.address, port: config.port });
    if (serveWeb) {
      app.log.info(`Open Atlas at ${config.playerUrl}`);
      if (config.publicUrl) app.log.info(`Guest links use ${config.publicUrl.origin}`);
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
