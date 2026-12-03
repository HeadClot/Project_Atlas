import { existsSync, mkdirSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { dirname, resolve } from 'node:path';
import { getCACertificates } from 'node:tls';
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
import { atlasWebHeader, registerWebApp } from './web-app.ts';

const serveWeb = process.argv.includes('--serve-web');
const reuseWeb = serveWeb && process.argv.includes('--reuse-web');
const config = hostConfig(process.env, serveWeb);
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
if (serveWeb && !existsSync(resolve(webDist, 'index.html'))) {
  throw new Error('Build the web client with corepack pnpm build before starting the Atlas host');
}

const databasePath = hostDatabasePath();
if (databasePath !== ':memory:') {
  mkdirSync(dirname(databasePath), { recursive: true });
}

function existingAtlasWeb(): Promise<boolean> {
  const url = new URL(config.playerUrl);
  const request = config.tls ? httpsRequest : httpRequest;
  return new Promise(resolve => {
    const probe = request({
      hostname: config.address,
      port: config.port,
      method: 'HEAD',
      path: '/',
      headers: { Host: url.host },
      servername: config.tls ? process.env.ATLAS_LAN_HOSTNAME?.toLowerCase() : undefined,
      ca: config.tls ? [...getCACertificates('default'), config.tls.cert] : undefined,
      signal: AbortSignal.timeout(1500),
      agent: false,
    }, response => {
      response.resume();
      resolve(response.statusCode === 200 && response.headers[atlasWebHeader] === '1');
    });
    probe.on('error', () => resolve(false));
    probe.end();
  });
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
    await app.close();
    if (reuseWeb && (error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      if (await existingAtlasWeb()) {
        console.log(`Atlas is already running at ${config.playerUrl} Open it with Open-Atlas-Browser.bat.`);
        process.exitCode = 10;
      } else {
        const alternatePort = config.port === 3002 ? 3003 : 3002;
        console.error(`Port ${config.port} on ${config.address} is already in use. If an Atlas development server is running, its web client uses the Vite URL printed in that terminal.`);
        console.error('To run the built app on another port, pass that port to both batch files, for example:');
        console.error(`  .\\Start-Atlas-Server.bat ${alternatePort}`);
        console.error(`  .\\Open-Atlas-Browser.bat ${alternatePort}`);
        process.exitCode = 1;
      }
    } else {
      reportError(error);
    }
  }
}

if (config.tls) await runHost(Fastify({ logger: true, https: config.tls }));
else await runHost(Fastify({ logger: true }));
