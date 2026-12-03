import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { innCommand, innCommandResponse, innSessionLinks, innSessionToken, innSessionView } from '@atlas/protocol';
import type { FastifyInstance } from 'fastify';
import type { Audience, Scene } from '../../../packages/domain/src/scene.ts';
import { projectScene } from '../../../packages/simulation/src/project.ts';
import { resolveScene } from '../../../packages/simulation/src/resolve.ts';
import { innSeats, openInnSessions } from '../../../packages/storage/src/inn-sessions.ts';
import type { InnSeat } from '../../../packages/storage/src/inn-sessions.ts';
import { createInn } from '../../../packages/test-fixtures/src/inn.ts';

const audiences: Record<InnSeat, Audience> = {
  gm: { role: 'gm' },
  scout: { role: 'player', userId: 'player-one' },
  guide: { role: 'player', userId: 'player-two' },
  display: { role: 'display' },
};

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function sessionView(scene: Scene, seat: InnSeat, key: string) {
  const audience = audiences[seat];
  const projection = projectScene(scene, audience);
  const movableTokenIds = projection.tokens.filter(token => {
    if (audience.role === 'gm') return true;
    return audience.role === 'player' && scene.tokens.some(item =>
      item.id === token.id && item.ownerId === audience.userId);
  }).map(token => token.id);
  const view = { role: audience.role, movableTokenIds, scene: projection };
  const versioned = audience.role === 'gm' ? { ...view, revision: scene.revision } : view;
  return innSessionView.parse({
    ...view,
    viewVersion: createHmac('sha256', key).update(JSON.stringify(versioned)).digest('hex'),
  });
}

function readToken(authorization: string | undefined) {
  if (!authorization?.startsWith('Bearer ')) return undefined;
  const parsed = innSessionToken.safeParse(authorization.slice(7));
  return parsed.data;
}

export function registerInnSessions(app: FastifyInstance, database: DatabaseSync) {
  const sessions = openInnSessions(database);
  app.register(async function innSessionRoutes(routes) {
    routes.addHook('onRequest', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
    });
    routes.post('/api/inn-sessions', { bodyLimit: 1024 }, async (request, reply) => {
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length > 0) {
        return reply.code(400).send({ message: 'Expected an empty JSON object' });
      }
      const links = innSessionLinks.parse(Object.fromEntries(innSeats.map(seat => [seat, randomBytes(32).toString('hex')])));
      sessions.create(randomUUID(), createInn(), {
        gm: hash(links.gm), scout: hash(links.scout), guide: hash(links.guide), display: hash(links.display),
      });
      return reply.code(201).send(links);
    });

    routes.get('/api/inn-session', async (request, reply) => {
      const token = readToken(request.headers.authorization);
      const session = token && sessions.view(hash(token));
      if (!session) return reply.code(401).send({ message: 'Session link unavailable' });
      return sessionView(session.scene, session.seat, token);
    });

    routes.post('/api/inn-session/commands', { bodyLimit: 2048 }, async (request, reply) => {
      const token = readToken(request.headers.authorization);
      if (!token) return reply.code(401).send({ message: 'Session link unavailable' });
      const command = innCommand.safeParse(request.body);
      if (!command.success) return reply.code(400).send({ message: 'Invalid inn command' });

      const { commandId, viewVersion, ...intent } = command.data;
      const result = sessions.command(hash(token), commandId, hash(JSON.stringify(command.data)), (seat, scene) => {
        const view = sessionView(scene, seat, token);
        if (view.viewVersion !== viewVersion) return { result: 'stale' };
        if (intent.type === 'move' && (!view.movableTokenIds.includes(intent.actorId) ||
            !view.scene.cells.some(cell => cell.id === intent.destinationId))) {
          return { result: 'unavailable' };
        }
        const resolved = resolveScene(scene, audiences[seat], { ...intent, expectedRevision: scene.revision });
        return resolved.ok ? { result: 'applied', scene: resolved.scene } : { result: resolved.reason };
      });
      if (!result) return reply.code(401).send({ message: 'Session link unavailable' });
      return innCommandResponse.parse({ result });
    });
  });
}
