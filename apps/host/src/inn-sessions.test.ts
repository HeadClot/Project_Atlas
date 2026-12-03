import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { innCommandResponse, innGuestAccess, innInvite, innMovePreview, innSeatStatuses, innSessionStart, innSessionView } from '@atlas/protocol';
import { openDatabase } from '@atlas/storage';
import Fastify from 'fastify';
import { expect, test } from 'vitest';
import { registerInnSessions } from './inn-sessions.ts';
import { createInn } from '../../../packages/test-fixtures/src/inn.ts';

function openHost(path: string, now?: () => number) {
  const database = openDatabase(path);
  const app = Fastify();
  app.addHook('onClose', () => database.close());
  registerInnSessions(app, database, now);
  return app;
}

const authorization = (token: string) => ({ authorization: `Bearer ${token}` });
const proof = () => randomBytes(32).toString('hex');

async function issue(app: ReturnType<typeof openHost>, gm: string, seat: string) {
  const response = await app.inject({
    method: 'POST', url: `/api/inn-session/seats/${seat}/invite`, headers: authorization(gm),
  });
  expect(response.statusCode).toBe(201);
  return innInvite.parse(response.json());
}

function redeem(app: ReturnType<typeof openHost>, invite: string, redemptionProof: string) {
  return app.inject({
    method: 'POST', url: '/api/inn-session/join', payload: { invite, proof: redemptionProof },
  });
}

async function joinSeat(app: ReturnType<typeof openHost>, gm: string, seat: string) {
  const { invite } = await issue(app, gm, seat);
  return innGuestAccess.parse((await redeem(app, invite, proof())).json()).accessToken;
}

test('route previews respect seat visibility and moves spend one persisted allowance per turn', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-movement-'));
  const path = join(directory, 'atlas.sqlite');
  let app = openHost(path);
  try {
    const { gm } = innSessionStart.parse((await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} })).json());
    const guide = await joinSeat(app, gm, 'guide');
    const display = await joinSeat(app, gm, 'display');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const preview = async (token: string, destinationId: string) => app.inject({
      method: 'POST', url: '/api/inn-session/preview-move', headers: authorization(token),
      payload: { viewVersion: (await read(token)).viewVersion, actorId: 'guide', destinationId },
    });
    const send = async (token: string, intent: object, viewVersion?: string, commandId = randomUUID()) =>
      innCommandResponse.parse((await app.inject({
        method: 'POST', url: '/api/inn-session/commands', headers: authorization(token),
        payload: { ...intent, commandId, viewVersion: viewVersion ?? (await read(token)).viewVersion },
      })).json()).result;

    const hidden = await preview(guide, 'concealed-loft');
    const missing = await preview(guide, 'missing');
    expect(hidden.statusCode).toBe(422);
    expect(hidden.json()).toEqual(missing.json());
    expect((await preview(display, 'stairs')).statusCode).toBe(422);
    expect(await send(gm, {
      type: 'start-encounter', entries: [{ actorId: 'guide', mode: 'manual', score: 12 }],
    })).toBe('applied');

    const version = (await read(guide)).viewVersion;
    const toLanding = innMovePreview.parse((await preview(guide, 'balcony-landing')).json());
    expect(toLanding).toMatchObject({ route: ['cellar', 'stairs', 'balcony-landing'], cost: 20, remaining: 30 });
    const move = { type: 'move', actorId: 'guide', routeProof: toLanding.routeProof };
    expect(await send(guide, { ...move, destinationId: 'stairs' }, version)).toBe('stale');
    const commandId = randomUUID();
    expect(await send(guide, { ...move, destinationId: 'balcony-landing' }, version, commandId)).toBe('applied');

    await app.close();
    app = openHost(path);
    expect(await send(guide, { ...move, destinationId: 'balcony-landing' }, version, commandId)).toBe('applied');
    const back = innMovePreview.parse((await preview(guide, 'stairs')).json());
    expect(back).toMatchObject({ cost: 10, remaining: 10 });
    expect(await send(guide, { ...move, destinationId: 'stairs', routeProof: back.routeProof })).toBe('applied');
    const cellar = innMovePreview.parse((await preview(guide, 'cellar')).json());
    expect(cellar).toMatchObject({ cost: 10, remaining: 0 });
    expect(await send(guide, { type: 'move', actorId: 'guide', destinationId: 'cellar' })).toBe('unavailable');
    expect(await send(guide, { ...move, destinationId: 'cellar', routeProof: cellar.routeProof })).toBe('unavailable');
    expect(await send(guide, { type: 'advance-turn' })).toBe('applied');
    expect(innMovePreview.parse((await preview(guide, 'cellar')).json()).remaining).toBe(30);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an inn command commits once, persists across reopen, and exposes only each seat’s projection', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-inn-'));
  const path = join(directory, 'atlas.sqlite');
  let app = openHost(path);
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    expect(started.statusCode).toBe(201);
    expect(started.headers['cache-control']).toBe('no-store');
    const { gm: gmToken } = innSessionStart.parse(started.json());
    const scout = await joinSeat(app, gmToken, 'scout');
    const displayToken = await joinSeat(app, gmToken, 'display');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const send = async (token: string, payload: object) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token), payload,
    })).json()).result;

    expect((await app.inject({ url: '/api/inn-session' })).statusCode).toBe(401);
    const gm = await read(gmToken);
    const initial = await read(scout);
    const display = await read(displayToken);
    expect(gm.scene.tokens.map(token => token.id)).toContain('loft-keeper');
    expect(initial.scene.tokens.map(token => token.id)).toEqual(['scout']);
    expect(initial.movableTokenIds).toEqual(['scout']);
    expect(display.movableTokenIds).toEqual([]);
    const damage = {
      type: 'damage-wall', wallId: 'stone-south', commandId: randomUUID(),
      viewVersion: gm.viewVersion, damage: 12,
    };
    expect(await send(displayToken, { ...damage, viewVersion: display.viewVersion })).toBe('unavailable');
    expect(await send(scout, { ...damage, viewVersion: initial.viewVersion })).toBe('unavailable');
    expect(await send(scout, {
      type: 'move', commandId: randomUUID(), viewVersion: initial.viewVersion,
      actorId: 'scout', destinationId: 'concealed-loft',
    })).toBe('unavailable');
    const stale = { ...damage, commandId: randomUUID(), damage: 30 };
    expect(await send(gmToken, damage)).toBe('applied');
    expect(await send(gmToken, stale)).toBe('stale');
    expect((await read(scout)).viewVersion).toBe(initial.viewVersion);

    const receipt = async (token: string, commandId: string) => app.inject({
      url: `/api/inn-session/commands/${commandId}`, headers: authorization(token),
    });
    expect((await receipt(gmToken, randomUUID())).json()).toEqual({ status: 'missing' });
    expect((await receipt(scout, stale.commandId)).json()).toEqual({ status: 'missing' });
    expect((await receipt(scout, damage.commandId)).json()).toEqual({ status: 'recorded', result: 'unavailable' });
    expect((await receipt(proof(), damage.commandId)).statusCode).toBe(401);

    await app.close();
    app = openHost(path);
    const recovered = await receipt(gmToken, damage.commandId);
    expect(recovered.headers['cache-control']).toBe('no-store');
    expect(recovered.json()).toEqual({ status: 'recorded', result: 'applied' });
    expect((await receipt(gmToken, stale.commandId)).json()).toEqual({ status: 'recorded', result: 'stale' });
    expect(await send(gmToken, damage)).toBe('applied');
    expect(await send(gmToken, { ...damage, damage: 30 })).toBe('conflict');
    expect(await send(gmToken, {
      ...damage, commandId: randomUUID(), viewVersion: (await read(gmToken)).viewVersion, damage: 17,
    })).toBe('applied');
    expect((await read(scout)).scene.tokens.map(token => token.id)).toEqual(['scout']);
    expect(await send(gmToken, {
      ...damage, commandId: randomUUID(), viewVersion: (await read(gmToken)).viewVersion, damage: 5,
    })).toBe('applied');
    const breached = await read(scout);
    expect(breached.scene.tokens.map(token => token.id)).toEqual(['scout', 'sentry']);
    expect(breached.scene.walls.find(wall => wall.id === 'stone-south')?.stage).toBe('destroyed');
    expect(breached.scene.passages).toContainEqual({ from: 'hall', to: 'store', kind: 'walk' });
    expect(JSON.stringify(breached)).not.toMatch(/loft-keeper|concealed-loft|player-one|revision/i);
    expect(JSON.stringify(breached.scene)).not.toMatch(/maxHp/i);
    expect(breached.combat.combatants.find(actor => actor.id === 'sentry')?.hp).toBeUndefined();
    const profile = { maxHp: 16, armorClass: 15, attackBonus: 4, damageSides: 8, damageBonus: 3 };
    const edit = { type: 'edit-combat-profile', actorId: 'sentry', commandId: randomUUID(), profile, hp: 14 };
    expect(await send(scout, { ...edit, viewVersion: breached.viewVersion })).toBe('unavailable');
    expect(await send(gmToken, { ...edit, viewVersion: (await read(gmToken)).viewVersion })).toBe('applied');
    expect((await read(gmToken)).combat.combatants.find(actor => actor.id === 'sentry')).toMatchObject({ ...profile, hp: 14 });
    expect((await read(scout)).combat.combatants.find(actor => actor.id === 'sentry')).toEqual({
      id: 'sentry', label: 'Storehouse Sentry', down: false,
    });
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('seat invites expire, accept one claimant, and support replacement and revocation', async () => {
  let now = Date.UTC(2026, 11, 2);
  const app = openHost(':memory:', () => now);
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    const { gm } = innSessionStart.parse(started.json());
    const read = (token: string) => app.inject({ url: '/api/inn-session', headers: authorization(token) });
    const seatStatus = async () => innSeatStatuses.parse((await app.inject({
      url: '/api/inn-session/seats', headers: authorization(gm),
    })).json()).guide;

    const expired = await issue(app, gm, 'guide');
    expect(await seatStatus()).toEqual({ active: false, inviteExpiresAt: expired.expiresAt });
    now = expired.expiresAt;
    expect((await redeem(app, expired.invite, proof())).statusCode).toBe(404);
    expect(await seatStatus()).toEqual({ active: false, inviteExpiresAt: null });

    const superseded = await issue(app, gm, 'guide');
    const { invite } = await issue(app, gm, 'guide');
    expect((await redeem(app, superseded.invite, proof())).statusCode).toBe(404);
    expect((await read(invite)).statusCode).toBe(401);
    const claimants = [proof(), proof()];
    const attempts = await Promise.all(claimants.map(claim => redeem(app, invite, claim)));
    expect(attempts.map(attempt => attempt.statusCode).sort()).toEqual([200, 404]);
    const winner = attempts.findIndex(attempt => attempt.statusCode === 200);
    const first = innGuestAccess.parse(attempts[winner]?.json()).accessToken;
    expect(innGuestAccess.parse((await redeem(app, invite, claimants[winner]!)).json()).accessToken).toBe(first);
    expect(await seatStatus()).toEqual({ active: true, inviteExpiresAt: null });

    expect((await app.inject({
      method: 'POST', url: '/api/inn-session/seats/scout/invite', headers: authorization(first),
    })).statusCode).toBe(403);
    const replacement = await issue(app, gm, 'guide');
    expect((await read(first)).statusCode).toBe(200);
    const second = innGuestAccess.parse((await redeem(app, replacement.invite, proof())).json()).accessToken;
    expect((await read(first)).statusCode).toBe(401);
    const secondView = innSessionView.parse((await read(second)).json());
    expect(secondView.movableTokenIds).toEqual(['guide']);

    const pending = await issue(app, gm, 'guide');
    expect((await app.inject({
      method: 'DELETE', url: '/api/inn-session/seats/guide', headers: authorization(gm),
    })).statusCode).toBe(204);
    expect((await read(second)).statusCode).toBe(401);
    expect((await redeem(app, pending.invite, proof())).statusCode).toBe(404);
    expect((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(second),
      payload: {
        commandId: randomUUID(), viewVersion: secondView.viewVersion, type: 'move',
        actorId: 'guide', destinationId: 'balcony-landing',
      },
    })).statusCode).toBe(401);
    expect(await seatStatus()).toEqual({ active: false, inviteExpiresAt: null });
  } finally {
    await app.close();
  }
});

test('dice are rolled once and their full results reach only the selected audience', async () => {
  const app = openHost(':memory:');
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    const { gm } = innSessionStart.parse(started.json());
    const scout = await joinSeat(app, gm, 'scout');
    const guide = await joinSeat(app, gm, 'guide');
    const display = await joinSeat(app, gm, 'display');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const send = async (token: string, payload: object) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token), payload,
    })).json()).result;
    const ids = await Promise.all([gm, scout, guide, display].map(async token => (await read(token)).viewVersion));
    const roll = {
      type: 'roll-dice', commandId: randomUUID(), notation: '2d6+3', viewVersion: ids[1], audience: 'table',
    };
    expect(await Promise.all([send(scout, roll), send(scout, roll)])).toEqual(['applied', 'applied']);
    const [publicRoll] = (await read(display)).rolls;
    expect(publicRoll).toMatchObject({ notation: '2d6+3', roller: 'Scout', audience: 'table', modifier: 3 });
    expect(publicRoll!.faces).toHaveLength(2);
    expect(publicRoll!.faces.every(face => face >= 1 && face <= 6)).toBe(true);
    expect(publicRoll!.total).toBe(publicRoll!.faces.reduce((sum, face) => sum + face, 3));
    expect(await send(scout, { ...roll, notation: '1d20' })).toBe('conflict');
    expect(await send(scout, { ...roll, commandId: randomUUID(), notation: '101d6' })).toBe('unavailable');
    expect(await send(display, { ...roll, commandId: randomUUID(), viewVersion: ids[3] })).toBe('unavailable');
    expect(await send(scout, { ...roll, commandId: randomUUID(), notation: '1d4', audience: 'gm' })).toBe('applied');
    expect(await send(scout, { ...roll, commandId: randomUUID(), notation: '1d8', audience: 'self' })).toBe('applied');

    const [gmView, scoutView, guideView, displayView] = await Promise.all([gm, scout, guide, display].map(read));
    expect([gmView!.viewVersion, scoutView!.viewVersion, guideView!.viewVersion, displayView!.viewVersion]).toEqual(ids);
    expect(scoutView!.rolls.map(roll => roll.notation)).toEqual(['1d8', '1d4', '2d6+3']);
    expect(gmView!.rolls.map(roll => roll.notation)).toEqual(['1d4', '2d6+3']);
    expect(guideView!.rolls).toEqual([publicRoll]);
    expect(displayView!.rolls).toEqual([publicRoll]);
    const replacement = await joinSeat(app, gm, 'scout');
    expect((await read(replacement)).rolls).toEqual([publicRoll]);
  } finally {
    await app.close();
  }
});

test('initiative limits player commands to their active turn and keeps hidden participants out of projections', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-initiative-'));
  const path = join(directory, 'atlas.sqlite');
  let app = openHost(path);
  try {
    const created = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    const { gm } = innSessionStart.parse(created.json());
    const scout = await joinSeat(app, gm, 'scout');
    const guide = await joinSeat(app, gm, 'guide');
    const display = await joinSeat(app, gm, 'display');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const send = async (token: string, intent: object, commandId = randomUUID()) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token),
      payload: { ...intent, commandId, viewVersion: (await read(token)).viewVersion },
    })).json()).result;
    const start = {
      type: 'start-encounter', entries: [
        { actorId: 'loft-keeper', mode: 'manual', score: 50 },
        { actorId: 'guide', mode: 'manual', score: 12 },
        { actorId: 'scout', mode: 'manual', score: 12 },
      ],
    };
    expect(await send(guide, start)).toBe('unavailable');
    expect(await send(gm, { ...start, entries: [...start.entries, start.entries[0]] })).toBe('unavailable');
    expect(await send(gm, start)).toBe('applied');
    const gmView = (await read(gm)).encounter;
    expect(gmView?.entries.map(entry => entry.actorId)).toEqual(['loft-keeper', 'guide', 'scout']);
    expect((await read(display)).encounter).toEqual({
      round: 1, activeActorId: null, entries: [
        { actorId: 'guide', label: 'Guide', score: 12 }, { actorId: 'scout', label: 'Scout', score: 12 },
      ],
    });
    const move = { type: 'move', actorId: 'guide', destinationId: 'balcony-landing' };
    expect(await send(guide, move)).toBe('unavailable');
    expect(await send(gm, { type: 'advance-turn' })).toBe('applied');
    expect(await send(guide, move)).toBe('applied');
    expect(await send(scout, { type: 'advance-turn' })).toBe('unavailable');
    expect(await send(guide, { type: 'end-encounter' })).toBe('unavailable');
    const turnId = randomUUID();
    const advance = { type: 'advance-turn', commandId: turnId, viewVersion: (await read(guide)).viewVersion };
    const submitAdvance = async () => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(guide), payload: advance,
    })).json()).result;
    expect(await submitAdvance()).toBe('applied');

    await app.close();
    app = openHost(path);
    expect(await submitAdvance()).toBe('applied');
    expect((await read(gm)).encounter?.activeActorId).toBe('scout');
    expect(await send(scout, { type: 'advance-turn' })).toBe('applied');
    expect((await read(display)).encounter).toMatchObject({ round: 2, activeActorId: null });
    expect(await send(gm, { type: 'end-encounter' })).toBe('applied');
    expect((await read(guide)).encounter).toBeNull();
    expect(await send(guide, { type: 'move', actorId: 'guide', destinationId: 'balcony' })).toBe('applied');

    expect(await send(gm, {
      type: 'start-encounter', entries: [{ actorId: 'guide', mode: 'rolled', modifier: 5 }],
    })).toBe('applied');
    const [rolled] = (await read(gm)).encounter?.entries ?? [];
    expect(rolled?.roll).toMatchObject({ modifier: 5 });
    expect(rolled?.score).toBe(rolled!.roll!.face + 5);
    expect((await read(guide)).encounter?.entries[0]).not.toHaveProperty('roll');
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('only the GM can preview and apply a current map edit, and a preview leaves the live scene intact', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-map-history-'));
  const path = join(directory, 'atlas.sqlite');
  let app = openHost(path);
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    const { gm } = innSessionStart.parse(started.json());
    const guide = await joinSeat(app, gm, 'guide');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const preview = (token: string, viewVersion: string, edit: object) => app.inject({
      method: 'POST', url: '/api/inn-session/preview-edit', headers: authorization(token), payload: { viewVersion, edit },
    });
    const send = async (token: string, viewVersion: string, edit: object) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token),
      payload: { ...edit, viewVersion, commandId: randomUUID() },
    })).json()).result;
    const link = { from: 'cellar', to: 'stairs' };
    const edit = { type: 'remove-map-link', ...link };
    const gmView = await read(gm);
    const guideView = await read(guide);
    expect(guideView.editLinks).toBeUndefined();
    expect((await preview(guide, guideView.viewVersion, edit)).statusCode).toBe(403);
    expect(await send(guide, guideView.viewVersion, edit)).toBe('unavailable');
    const candidate = await preview(gm, gmView.viewVersion, edit);
    expect(candidate.statusCode).toBe(200);
    expect(candidate.json().passages).not.toContainEqual({ ...link, kind: 'stairs' });
    expect((await read(gm)).editLinks).toContainEqual({ ...link, kind: 'stairs' });

    expect(await send(gm, gmView.viewVersion, { type: 'damage-wall', wallId: 'stone-south', damage: 12 })).toBe('applied');
    expect((await preview(gm, gmView.viewVersion, edit)).statusCode).toBe(409);
    expect(await send(gm, gmView.viewVersion, edit)).toBe('stale');
    expect(await send(gm, (await read(gm)).viewVersion, edit)).toBe('applied');
    expect((await read(guide)).scene.passages).not.toContainEqual({ ...link, kind: 'stairs' });
    expect((await read(guide)).mapHistory).toBeUndefined();
    expect(await send(guide, (await read(guide)).viewVersion, { type: 'undo-map-edit' })).toBe('unavailable');
    await app.close();
    app = openHost(path);
    expect((await read(gm)).mapHistory).toEqual({ canUndo: true, canRedo: false });
    expect(await send(gm, (await read(gm)).viewVersion, { type: 'undo-map-edit' })).toBe('applied');
    expect((await read(guide)).scene.passages).toContainEqual({ ...link, kind: 'stairs' });
    expect((await read(gm)).mapHistory).toEqual({ canUndo: false, canRedo: true });
    expect(await send(gm, (await read(gm)).viewVersion, { type: 'redo-map-edit' })).toBe('applied');
    expect((await read(guide)).scene.passages).not.toContainEqual({ ...link, kind: 'stairs' });
    expect(await send(gm, (await read(gm)).viewVersion, { type: 'undo-map-edit' })).toBe('applied');
    expect(await send(guide, (await read(guide)).viewVersion, {
      type: 'move', actorId: 'guide', destinationId: 'stairs',
    })).toBe('applied');
    expect((await read(gm)).mapHistory).toEqual({ canUndo: false, canRedo: false });
    expect(await send(gm, (await read(gm)).viewVersion, { type: 'redo-map-edit' })).toBe('unavailable');

    using audit = openDatabase(path);
    const events = audit.prepare("SELECT json_extract(payload, '$.type') AS type FROM inn_map_event ORDER BY sequence").all();
    expect(events.map(event => event.type)).toEqual(['edit', 'undo', 'redo', 'undo']);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('exploration remembers terrain across restart while unseen walls and tokens stay out of the live view', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-explored-'));
  const path = join(directory, 'atlas.sqlite');
  let app = openHost(path);
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    const { gm } = innSessionStart.parse(started.json());
    const guide = await joinSeat(app, gm, 'guide');
    const scout = await joinSeat(app, gm, 'scout');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const send = async (token: string, payload: object) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token),
      payload: { ...payload, commandId: randomUUID(), viewVersion: (await read(token)).viewVersion },
    })).json()).result;
    const move = (destinationId: string) => send(guide, { type: 'move', actorId: 'guide', destinationId });
    expect(await move('stairs')).toBe('applied');
    expect((await read(guide)).scene.tokens.some(token => token.id === 'scout')).toBe(true);
    expect(await move('balcony-landing')).toBe('applied');
    expect(await move('balcony')).toBe('applied');
    await app.close();
    app = openHost(path);

    const before = await read(guide);
    expect(before.scene.tokens.map(token => token.id)).toEqual(['guide']);
    expect(before.scene.explored?.cells.map(cell => cell.id)).toContain('cellar');
    expect(before.scene.explored?.walls.find(wall => wall.id === 'stone-south')?.stage).toBe('intact');
    expect((await read(scout)).scene.explored?.cells.some(cell => cell.id === 'cellar') ?? false).toBe(false);
    expect(await move('hall')).toBe('unavailable');
    expect(await send(gm, { type: 'damage-wall', wallId: 'stone-south', damage: 30 })).toBe('applied');
    expect(await read(guide)).toEqual(before);
    expect(await move('balcony-landing')).toBe('applied');
    expect(await move('stairs')).toBe('applied');
    const revisited = (await read(guide)).scene;
    expect(revisited.walls.find(wall => wall.id === 'stone-south')?.stage).toBe('destroyed');
    expect(revisited.explored?.walls.some(wall => wall.id === 'stone-south') ?? false).toBe(false);
    expect(JSON.stringify(revisited)).not.toMatch(/concealed-loft|loft-keeper|ownerId|gmOnly/);

    expect(await move('balcony-landing')).toBe('applied');
    expect(await move('balcony')).toBe('applied');
    expect((await read(guide)).scene.explored?.cells.some(cell => cell.id === 'cellar')).toBe(true);
    expect(await send(gm, { type: 'reset-exploration', audience: 'guide' })).toBe('applied');
    expect((await read(guide)).scene.explored).toBeUndefined();
    expect((await read(guide)).scene.tokens.map(token => token.id)).toEqual(['guide']);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('manual fog scopes terrain to the chosen seat and never reveals hidden actors or destinations', async () => {
  const app = openHost(':memory:');
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    const { gm } = innSessionStart.parse(started.json());
    const scout = await joinSeat(app, gm, 'scout');
    const display = await joinSeat(app, gm, 'display');
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const send = async (token: string, payload: object) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token),
      payload: { ...payload, commandId: randomUUID(), viewVersion: (await read(token)).viewVersion },
    })).json()).result;
    const reveal = { type: 'set-fog', audience: 'scout', mode: 'reveal', cellIds: ['store-back'] };
    expect(await send(scout, reveal)).toBe('unavailable');
    expect(await send(gm, { ...reveal, cellIds: ['concealed-loft'] })).toBe('unavailable');
    expect(await send(gm, reveal)).toBe('applied');
    const seen = await read(scout);
    expect(seen.fog).toBeUndefined();
    expect(seen.fogCellIds).toBeUndefined();
    expect(seen.scene.explored?.cells.map(cell => cell.id)).toEqual(['store-back']);
    expect(seen.scene.tokens.map(token => token.id)).toEqual(['scout']);
    expect((await read(display)).scene.explored).toBeUndefined();
    expect(await send(scout, { type: 'move', actorId: 'scout', destinationId: 'store-back' })).toBe('unavailable');
    expect(await send(gm, { ...reveal, mode: 'automatic' })).toBe('applied');
    expect((await read(scout)).scene.explored).toBeUndefined();
    expect(await send(gm, { ...reveal, mode: 'conceal', cellIds: ['hall'] })).toBe('applied');
    const concealed = (await read(scout)).scene;
    expect(concealed.cells.some(cell => cell.id === 'hall')).toBe(false);
    expect(concealed.explored?.cells.some(cell => cell.id === 'hall') ?? false).toBe(false);
    expect(concealed.walls.some(wall => wall.id === 'stone-south')).toBe(false);
    expect(concealed.tokens).toEqual([]);
    expect((await read(display)).scene.tokens.some(token => token.id === 'scout')).toBe(true);
  } finally {
    await app.close();
  }
});

test('pre-invite databases keep their live seat credentials after the additive migration', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-seat-migration-'));
  const path = join(directory, 'atlas.sqlite');
  const gm = proof();
  const guide = proof();
  const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
  try {
    {
      using database = openDatabase(path);
      database.exec(`
        CREATE TABLE inn_session (id TEXT PRIMARY KEY, scene TEXT NOT NULL) STRICT;
        CREATE TABLE inn_seat (
          token_hash TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES inn_session(id),
          seat TEXT NOT NULL CHECK (seat IN ('gm', 'scout', 'guide', 'display')),
          UNIQUE (session_id, seat)
        ) STRICT;
      `);
      const session = randomUUID();
      database.prepare('INSERT INTO inn_session VALUES (?, ?)').run(session, JSON.stringify(createInn()));
      const insert = database.prepare('INSERT INTO inn_seat VALUES (?, ?, ?)');
      insert.run(tokenHash(gm), session, 'gm');
      insert.run(tokenHash(guide), session, 'guide');
      insert.run(tokenHash(proof()), session, 'scout');
      insert.run(tokenHash(proof()), session, 'display');
    }
    const app = openHost(path);
    try {
      const view = await app.inject({ url: '/api/inn-session', headers: authorization(guide) });
      expect(innSessionView.parse(view.json()).movableTokenIds).toEqual(['guide']);
      const statuses = await app.inject({ url: '/api/inn-session/seats', headers: authorization(gm) });
      expect(innSeatStatuses.parse(statuses.json()).guide).toEqual({ active: true, inviteExpiresAt: null });
    } finally {
      await app.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
