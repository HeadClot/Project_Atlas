import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { innCommandResponse, innSessionLinks, innSessionView } from '@atlas/protocol';
import { openDatabase } from '@atlas/storage';
import Fastify from 'fastify';
import { expect, test } from 'vitest';
import { registerInnSessions } from './inn-sessions.ts';

function openHost(path: string) {
  const database = openDatabase(path);
  const app = Fastify();
  app.addHook('onClose', () => database.close());
  registerInnSessions(app, database);
  return app;
}

const authorization = (token: string) => ({ authorization: `Bearer ${token}` });

test('an inn command commits once, persists across reopen, and exposes only each seat’s projection', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-inn-'));
  const path = join(directory, 'atlas.sqlite');
  let app = openHost(path);
  try {
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', payload: {} });
    expect(started.statusCode).toBe(201);
    expect(started.headers['cache-control']).toBe('no-store');
    const links = innSessionLinks.parse(started.json());
    const read = async (token: string) => innSessionView.parse((await app.inject({
      url: '/api/inn-session', headers: authorization(token),
    })).json());
    const send = async (token: string, payload: object) => innCommandResponse.parse((await app.inject({
      method: 'POST', url: '/api/inn-session/commands', headers: authorization(token), payload,
    })).json()).result;

    expect((await app.inject({ url: '/api/inn-session' })).statusCode).toBe(401);
    const gm = await read(links.gm);
    const initial = await read(links.scout);
    const display = await read(links.display);
    expect(gm.scene.tokens.map(token => token.id)).toContain('loft-keeper');
    expect(initial.scene.tokens.map(token => token.id)).toEqual(['scout']);
    expect(initial.movableTokenIds).toEqual(['scout']);
    expect(display.movableTokenIds).toEqual([]);
    const damage = {
      type: 'damage-wall', wallId: 'stone-south', commandId: randomUUID(),
      viewVersion: gm.viewVersion, damage: 12,
    };
    expect(await send(links.display, { ...damage, viewVersion: display.viewVersion })).toBe('unavailable');
    expect(await send(links.scout, { ...damage, viewVersion: initial.viewVersion })).toBe('unavailable');
    expect(await send(links.scout, {
      type: 'move', commandId: randomUUID(), viewVersion: initial.viewVersion,
      actorId: 'scout', destinationId: 'concealed-loft',
    })).toBe('unavailable');
    const stale = { ...damage, commandId: randomUUID(), damage: 30 };
    expect(await send(links.gm, damage)).toBe('applied');
    expect(await send(links.gm, stale)).toBe('stale');
    expect((await read(links.scout)).viewVersion).toBe(initial.viewVersion);

    await app.close();
    app = openHost(path);
    expect(await send(links.gm, damage)).toBe('applied');
    expect(await send(links.gm, { ...damage, damage: 30 })).toBe('conflict');
    expect(await send(links.gm, {
      ...damage, commandId: randomUUID(), viewVersion: (await read(links.gm)).viewVersion, damage: 17,
    })).toBe('applied');
    expect((await read(links.scout)).scene.tokens.map(token => token.id)).toEqual(['scout']);
    expect(await send(links.gm, {
      ...damage, commandId: randomUUID(), viewVersion: (await read(links.gm)).viewVersion, damage: 5,
    })).toBe('applied');
    const breached = await read(links.scout);
    expect(breached.scene.tokens.map(token => token.id)).toEqual(['scout', 'sentry']);
    expect(breached.scene.walls.find(wall => wall.id === 'stone-south')?.stage).toBe('destroyed');
    expect(breached.scene.passages).toContainEqual({ from: 'hall', to: 'store', kind: 'walk' });
    expect(JSON.stringify(breached)).not.toMatch(/loft-keeper|concealed-loft|player-one|maxHp|revision/i);
  } finally {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
