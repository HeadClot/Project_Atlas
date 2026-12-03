import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  importedSessionRequest, innCommand, innCommandId, innCommandResponse, innCommandStatusResponse,
  innGuestAccess, innGuestSeat, innInvite, innInviteRedemption, innMapEditPreview, innMovePreview, innMovePreviewRequest,
  innSeatStatuses, innSessionStart, innSessionToken, innSessionView, innSnapshot, uvttMapRequest, uvttPreviewResponse,
} from '@atlas/protocol';
import type { FastifyInstance, RawServerBase } from 'fastify';
import type { Audience, Scene, TerrainProjection } from '../../../packages/domain/src/scene.ts';
import { combatProfile, currentHp } from '../../../packages/domain/src/combat.ts';
import { fogSeats } from '../../../packages/domain/src/fog.ts';
import { editMap } from '../../../packages/map-authoring/src/edit.ts';
import { recordMapEdit, replayMapEdit } from '../../../packages/map-authoring/src/history.ts';
import { compileUvtt, MapImportError } from '../../../packages/map-authoring/src/uvtt.ts';
import { rollInitiative } from '../../../packages/rules-5e/src/initiative.ts';
import { rollStrike } from '../../../packages/rules-5e/src/strike.ts';
import { parseDice, rollDice } from '../../../packages/rules-sdk/src/dice.ts';
import { projectEncounter, resolveEncounter } from '../../../packages/simulation/src/encounter.ts';
import { projectCombat, resolveStrike } from '../../../packages/simulation/src/combat.ts';
import { npcTools, resolveNpc } from '../../../packages/simulation/src/npc.ts';
import { projectScene } from '../../../packages/simulation/src/project.ts';
import { changeFog, showRevealedTerrain } from '../../../packages/simulation/src/fog.ts';
import { planMove, resolveScene } from '../../../packages/simulation/src/resolve.ts';
import { openInnSessions } from '../../../packages/storage/src/inn-sessions.ts';
import type { InnSeat } from '../../../packages/storage/src/inn-sessions.ts';
import { createInn } from '../../../packages/test-fixtures/src/inn.ts';

const audiences: Record<InnSeat, Audience> = {
  gm: { role: 'gm' },
  scout: { role: 'player', userId: 'player-one' },
  guide: { role: 'player', userId: 'player-two' },
  display: { role: 'display' },
};
const inviteLifetimeMs = 15 * 60 * 1000;
const mapBodyLimit = 256 * 1024;
const rollerLabels = { gm: 'GM', scout: 'Scout', guide: 'Guide' } as const;
const wallId = () => `authored-${randomUUID()}`;

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function routeProof(token: string, version: string, actorId: string, route: readonly string[], cost: number) {
  return createHmac('sha256', token).update(JSON.stringify(['atlas-move', version, actorId, route, cost])).digest('hex');
}

function rememberTerrain(scene: Scene, seat: Exclude<InnSeat, 'gm'>, memory?: TerrainProjection): TerrainProjection {
  const view = projectScene(scene, audiences[seat], memory, scene.fog?.[seat]);
  return {
    cells: [...view.explored?.cells ?? [], ...view.cells],
    walls: [...view.explored?.walls ?? [], ...view.walls.filter(wall => wall.stage !== 'destroyed')].slice(-512),
  };
}

function prepareExploration(scene: Scene, previous?: Scene): Scene {
  if (previous?.exploration && scene.cells === previous.cells && scene.walls === previous.walls &&
      scene.slabs === previous.slabs && scene.tokens === previous.tokens && scene.fog === previous.fog &&
      scene.exploration === previous.exploration) return scene;
  const exploration = Object.fromEntries(fogSeats.map(seat => {
    const memory = scene.exploration?.[seat] ?? (previous && rememberTerrain(previous, seat));
    return [seat, rememberTerrain(scene, seat, memory)];
  }));
  return { ...scene, exploration };
}

function sceneView(scene: Scene, seat: InnSeat, key: string) {
  const audience = audiences[seat];
  const fog = seat === 'gm' ? undefined : scene.fog?.[seat];
  const projection = showRevealedTerrain(scene, projectScene(scene, audience, scene.exploration?.[seat], fog), fog);
  const movableTokenIds = projection.tokens.filter(token => {
    if (audience.role === 'gm') return true;
    return audience.role === 'player' && scene.tokens.some(item =>
      item.id === token.id && item.ownerId === audience.userId);
  }).map(token => token.id);
  const view = {
    role: audience.role, movableTokenIds, scene: projection,
    encounter: projectEncounter(scene, projection, audience),
    combat: projectCombat(scene, audience, projection, movableTokenIds),
    ...(audience.role === 'gm' && {
      fog: scene.fog ?? {},
      npcTools: npcTools(scene),
      fogCellIds: scene.cells.filter(cell => !cell.gmOnly).map(cell => cell.id),
      editLinks: scene.passages.map(({ from, to, kind }) => ({ from, to, kind })),
      mapHistory: { canUndo: Boolean(scene.mapHistory?.undo.length), canRedo: Boolean(scene.mapHistory?.redo.length) },
    }),
  };
  const versioned = audience.role === 'gm' ? { ...view, revision: scene.revision } : view;
  return {
    ...view,
    viewVersion: createHmac('sha256', key).update(JSON.stringify(versioned)).digest('hex'),
  };
}

function readToken(authorization: string | undefined) {
  if (!authorization?.startsWith('Bearer ')) return undefined;
  const parsed = innSessionToken.safeParse(authorization.slice(7));
  return parsed.data;
}

function readTokenHash(authorization: string | undefined) {
  const token = readToken(authorization);
  return token && hash(token);
}

export function registerInnSessions<Server extends RawServerBase>(
  app: FastifyInstance<Server>, database: DatabaseSync, now = Date.now, inviteOrigin?: string,
) {
  const sessions = openInnSessions(database, prepareExploration);
  app.register(async function innSessionRoutes(routes) {
    routes.addHook('onRequest', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
    });
    routes.post('/api/inn-sessions/preview-map', { bodyLimit: mapBodyLimit }, async (request, reply) => {
      const parsed = uvttMapRequest.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ message: 'Invalid or unsupported UVTT geometry' });
      try {
        const { scene, spawnCells } = compileUvtt(parsed.data);
        return uvttPreviewResponse.parse({ scene: projectScene(scene, { role: 'gm' }), spawnCells });
      } catch (error) {
        if (!(error instanceof MapImportError)) throw error;
        return reply.code(400).send({ message: error.message });
      }
    });

    routes.post('/api/inn-sessions', { bodyLimit: mapBodyLimit }, async (request, reply) => {
      const body = request.body;
      let scene: Scene;
      if (body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0) {
        scene = createInn();
      } else {
        const imported = importedSessionRequest.safeParse(body);
        if (!imported.success) return reply.code(400).send({ message: 'Invalid map or spawn selection' });
        try {
          scene = compileUvtt(imported.data, imported.data.spawns).scene;
        } catch (error) {
          if (!(error instanceof MapImportError)) throw error;
          return reply.code(400).send({ message: error.message });
        }
      }
      const gm = randomBytes(32).toString('hex');
      sessions.create(randomUUID(), scene, hash(gm));
      return reply.code(201).send(innSessionStart.parse({ gm }));
    });

    routes.get('/api/inn-session/seats', async (request, reply) => {
      const gmTokenHash = readTokenHash(request.headers.authorization);
      const seats = gmTokenHash && sessions.guestStatuses(gmTokenHash, now());
      if (!seats) return reply.code(403).send({ message: 'Seat management requires GM access' });
      return innSeatStatuses.parse(seats);
    });

    routes.post('/api/inn-session/seats/:seat/invite', async (request, reply) => {
      const gmTokenHash = readTokenHash(request.headers.authorization);
      const seat = innGuestSeat.safeParse((request.params as { seat: string }).seat);
      if (!seat.success) return reply.code(404).send({ message: 'Unknown guest seat' });
      const invite = randomBytes(32).toString('hex');
      const expiresAt = now() + inviteLifetimeMs;
      if (!gmTokenHash || !sessions.issueInvite(gmTokenHash, seat.data, hash(invite), expiresAt)) {
        return reply.code(403).send({ message: 'Seat management requires GM access' });
      }
      return reply.code(201).send(innInvite.parse({ invite, expiresAt, origin: inviteOrigin }));
    });

    routes.delete('/api/inn-session/seats/:seat', async (request, reply) => {
      const gmTokenHash = readTokenHash(request.headers.authorization);
      const seat = innGuestSeat.safeParse((request.params as { seat: string }).seat);
      if (!seat.success) return reply.code(404).send({ message: 'Unknown guest seat' });
      if (!gmTokenHash || !sessions.revokeSeat(gmTokenHash, seat.data)) {
        return reply.code(403).send({ message: 'Seat management requires GM access' });
      }
      return reply.code(204).send();
    });

    routes.post('/api/inn-session/join', { bodyLimit: 1024 }, async (request, reply) => {
      const redemption = innInviteRedemption.safeParse(request.body);
      if (!redemption.success) return reply.code(400).send({ message: 'Invalid invite redemption' });
      const { invite, proof } = redemption.data;
      const accessToken = createHmac('sha256', invite).update(`atlas-inn-seat-v1:${proof}`).digest('hex');
      if (!sessions.redeemInvite(hash(invite), hash(accessToken), now())) {
        return reply.code(404).send({ message: 'This invite is unavailable' });
      }
      return innGuestAccess.parse({ accessToken });
    });

    routes.get('/api/inn-session', async (request, reply) => {
      const token = readToken(request.headers.authorization);
      if (!token) return reply.code(401).send({ message: 'Session link unavailable' });
      const tokenHash = hash(token);
      const session = sessions.view(tokenHash);
      if (!session) return reply.code(401).send({ message: 'Session link unavailable' });
      const rolls = sessions.rolls(session.sessionId, session.seat, tokenHash).map(({ seat, ...roll }) =>
        ({ ...roll, roller: rollerLabels[seat] }));
      return innSessionView.parse({ ...sceneView(session.scene, session.seat, token), rolls });
    });

    routes.get<{ Params: { commandId: string } }>('/api/inn-session/commands/:commandId', async (request, reply) => {
      const tokenHash = readTokenHash(request.headers.authorization);
      const commandId = innCommandId.safeParse(request.params.commandId);
      if (!commandId.success) return reply.code(400).send({ message: 'Invalid command ID' });
      const status = tokenHash && sessions.commandStatus(tokenHash, commandId.data);
      if (!status) return reply.code(401).send({ message: 'Session link unavailable' });
      return innCommandStatusResponse.parse(status.result === null
        ? { status: 'missing' }
        : { status: 'recorded', result: status.result });
    });

    routes.post('/api/inn-session/preview-edit', { bodyLimit: 2048 }, async (request, reply) => {
      const token = readToken(request.headers.authorization);
      const session = token && sessions.view(hash(token));
      if (!token || !session || session.seat !== 'gm') {
        return reply.code(403).send({ message: 'Map editing requires GM access.' });
      }
      const parsed = innMapEditPreview.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ message: 'Check the selected cells or wall measurements.' });
      if (sceneView(session.scene, session.seat, token).viewVersion !== parsed.data.viewVersion) {
        return reply.code(409).send({ message: 'The map changed. Preview your edit again.' });
      }
      const candidate = editMap(session.scene, parsed.data.edit, wallId);
      if (!candidate.ok) return reply.code(400).send({ message: candidate.message });
      return innSnapshot.parse(projectScene(candidate.scene, { role: 'gm' }));
    });

    routes.post('/api/inn-session/preview-move', { bodyLimit: 1024 }, async (request, reply) => {
      const token = readToken(request.headers.authorization);
      const session = token && sessions.view(hash(token));
      if (!token || !session) return reply.code(401).send({ message: 'Session link unavailable' });
      const parsed = innMovePreviewRequest.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ message: 'Invalid route request' });
      const view = sceneView(session.scene, session.seat, token);
      if (view.viewVersion !== parsed.data.viewVersion) return reply.code(409).send({ message: 'The table changed' });
      const move = view.movableTokenIds.includes(parsed.data.actorId) && planMove(
        session.scene, audiences[session.seat], parsed.data, new Set(view.scene.cells.map(cell => cell.id)),
      );
      if (!move) return reply.code(422).send({ message: 'No route available' });
      return innMovePreview.parse({
        ...move,
        routeProof: routeProof(token, view.viewVersion, parsed.data.actorId, move.route, move.cost),
      });
    });

    routes.post('/api/inn-session/commands', { bodyLimit: 2048 }, async (request, reply) => {
      const token = readToken(request.headers.authorization);
      if (!token) return reply.code(401).send({ message: 'Session link unavailable' });
      const command = innCommand.safeParse(request.body);
      if (!command.success) return reply.code(400).send({ message: 'Invalid inn command' });

      const { commandId, viewVersion, ...intent } = command.data;
      const result = sessions.command(hash(token), commandId, hash(JSON.stringify(command.data)), (seat, scene, readEdit) => {
        if (intent.type === 'roll-dice') {
          const expression = parseDice(intent.notation);
          if (!expression) return { result: 'unavailable' };
          return {
            result: 'applied',
            roll: {
              id: randomUUID(), audience: intent.audience, rolledAt: now(),
              breakdown: rollDice(expression, sides => randomInt(1, sides + 1)),
            },
          };
        }
        const view = sceneView(scene, seat, token);
        if (view.viewVersion !== viewVersion) return { result: 'stale' };
        if (intent.type === 'add-npc' || intent.type === 'set-npc-hidden' || intent.type === 'remove-npc') {
          const updated = seat === 'gm' && resolveNpc(scene, intent, () => `npc-${randomUUID()}`);
          return updated ? { result: 'applied', scene: updated } : { result: 'unavailable' };
        }
        if (intent.type === 'strike') {
          const updated = resolveStrike(scene, audiences[seat], view.scene, intent.targetId,
            (attacker, armorClass) => rollStrike(sides => randomInt(1, sides + 1), attacker, armorClass));
          return updated ? { result: 'applied', scene: updated } : { result: 'unavailable' };
        }
        if (intent.type === 'restore-actor-hp' || intent.type === 'edit-combat-profile') {
          const { actorId } = intent;
          if (seat !== 'gm' || !scene.tokens.some(actor => actor.id === actorId)) return { result: 'unavailable' };
          const profile = intent.type === 'edit-combat-profile' ? intent.profile : combatProfile(scene, actorId);
          const hp = intent.type === 'edit-combat-profile' ? intent.hp : profile.maxHp;
          if (hp > profile.maxHp || (intent.type === 'restore-actor-hp' && currentHp(scene, actorId) === hp)) {
            return { result: 'unavailable' };
          }
          return { result: 'applied', scene: {
            ...scene, revision: scene.revision + 1, hitPoints: { ...scene.hitPoints, [actorId]: hp },
            combatProfiles: { ...scene.combatProfiles, [actorId]: profile },
          } };
        }
        if (intent.type === 'set-fog' || intent.type === 'reset-exploration') {
          const updated = seat === 'gm' && changeFog(scene, intent);
          return updated ? { result: 'applied', scene: updated } : { result: 'unavailable' };
        }
        if (intent.type === 'undo-map-edit' || intent.type === 'redo-map-edit') {
          if (seat !== 'gm') return { result: 'unavailable' };
          const updated = replayMapEdit(scene, intent.type === 'undo-map-edit' ? 'undo' : 'redo', readEdit);
          return updated ? { result: 'applied', ...updated } : { result: 'unavailable' };
        }
        if (intent.type === 'add-map-wall' || intent.type === 'remove-map-wall' ||
            intent.type === 'add-map-link' || intent.type === 'remove-map-link') {
          if (seat !== 'gm') return { result: 'unavailable' };
          const edited = editMap(scene, intent, wallId);
          return edited.ok ? { result: 'applied', ...recordMapEdit(scene, edited.scene, intent, commandId) } :
            { result: 'unavailable' };
        }
        if (intent.type === 'start-encounter' || intent.type === 'advance-turn' || intent.type === 'end-encounter') {
          const updated = resolveEncounter(scene, audiences[seat], intent,
            modifier => rollInitiative(modifier, () => randomInt(1, 21)));
          return updated ? { result: 'applied', scene: updated } : { result: 'unavailable' };
        }
        if (intent.type === 'move' && (!view.movableTokenIds.includes(intent.actorId) ||
            !view.scene.cells.some(cell => cell.id === intent.destinationId))) {
          return { result: 'unavailable' };
        }
        const resolved = resolveScene(scene, audiences[seat], { ...intent, expectedRevision: scene.revision },
          intent.type === 'move' ? new Set(view.scene.cells.map(cell => cell.id)) : undefined);
        if (intent.type === 'move' && intent.routeProof && resolved.ok && (!resolved.route || resolved.cost === undefined ||
            intent.routeProof !== routeProof(token, viewVersion, intent.actorId, resolved.route, resolved.cost))) {
          return { result: 'stale' };
        }
        return resolved.ok ? { result: 'applied', scene: resolved.scene } : { result: resolved.reason };
      });
      if (!result) return reply.code(401).send({ message: 'Session link unavailable' });
      return innCommandResponse.parse({ result });
    });
  });
}
