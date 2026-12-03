import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { healthResponse } from '@atlas/protocol';
import { openDatabase } from '@atlas/storage';
import Fastify from 'fastify';
import { registerInnDemo } from './inn-demo.ts';
import { registerInnSessions } from './inn-sessions.ts';

const defaultPath = fileURLToPath(new URL('../../../data/atlas-dev.sqlite', import.meta.url));
const configuredPath = process.env.ATLAS_DB_PATH ?? defaultPath;
const databasePath = configuredPath === ':memory:' ? configuredPath : resolve(configuredPath);
if (databasePath !== ':memory:') {
  mkdirSync(dirname(databasePath), { recursive: true });
}

const database = openDatabase(databasePath);
const app = Fastify({ logger: true });
app.addHook('onClose', () => database.close());
app.get('/api/health', async () => {
  database.prepare('SELECT 1').get();
  return healthResponse.parse({ status: 'ok', storage: 'sqlite' });
});
registerInnDemo(app);
registerInnSessions(app, database);

try {
  await app.listen({ host: '127.0.0.1', port: Number(process.env.ATLAS_HOST_PORT ?? 3001) });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
