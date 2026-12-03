import { randomBytes } from 'node:crypto';
import { innGuestAccess, innInvite, innSessionStart, innSessionView } from '@atlas/protocol';
import { openDatabase } from '@atlas/storage';
import Fastify from 'fastify';
import { expect, test } from 'vitest';
import { registerHostAccess } from './host-access.ts';
import { hostConfig } from './host-config.ts';
import { registerInnSessions } from './inn-sessions.ts';

test('the built host binds to loopback by default', () => {
  const config = hostConfig({}, true);
  expect(config.address).toBe('127.0.0.1');
  expect(config.playerUrl).toBe('http://127.0.0.1:3001/');
  expect([...config.hosts]).toEqual(['127.0.0.1:3001', 'localhost:3001']);
});

test('reverse proxy mode validates a single HTTPS origin and keeps the backend on loopback', () => {
  for (const invalid of ['http://atlas.example', 'https://atlas.example/path', 'https://name@atlas.example',
    'https://192.168.1.2', 'https://localhost', 'https://atlas.example?']) {
    expect(() => hostConfig({ ATLAS_PUBLIC_ORIGIN: invalid }, true)).toThrow('HTTPS origin');
  }
  const env = { ATLAS_PUBLIC_ORIGIN: 'https://atlas.example:8443/' };
  expect(() => hostConfig(env, false)).toThrow('built web host');
  expect(() => hostConfig({ ...env, ATLAS_LAN_ADDRESS: '192.168.1.23' }, true)).toThrow('loopback-only');
  const config = hostConfig(env, true);
  expect(config.address).toBe('127.0.0.1');
  expect(config.playerUrl).toBe('http://127.0.0.1:3001/');
  expect(config.publicUrl?.origin).toBe('https://atlas.example:8443');
});

test('the HTTPS proxy accepts a guest invite while session creation and import stay on loopback', async () => {
  const config = hostConfig({ ATLAS_PUBLIC_ORIGIN: 'https://atlas.example' }, true);
  using database = openDatabase(':memory:');
  const app = Fastify();
  registerHostAccess(app, config, true);
  registerInnSessions(app, database, Date.now, config.publicUrl?.origin);
  const local = { host: '127.0.0.1:3001' };
  const edge = { host: 'atlas.example', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'atlas.example' };
  const origin = 'https://atlas.example';
  try {
    expect((await app.inject({ url: '/api/host-info', headers: local })).json()).toEqual({ canStartSession: true });
    expect((await app.inject({ url: '/api/host-info', headers: edge })).json()).toEqual({ canStartSession: false });
    expect((await app.inject({ url: '/api/host-info', headers: { host: edge.host } })).statusCode).toBe(403);
    expect((await app.inject({
      url: '/api/host-info', headers: edge, remoteAddress: '192.168.1.10',
    })).statusCode).toBe(403);
    expect((await app.inject({
      url: '/api/host-info', headers: { ...local, 'x-forwarded-proto': 'https' },
    })).statusCode).toBe(403);
    for (const url of ['/api/inn-sessions', '/api/inn-sessions/preview-map']) {
      expect((await app.inject({ method: 'POST', url, headers: { ...edge, origin }, payload: {} })).statusCode).toBe(403);
    }
    const started = await app.inject({ method: 'POST', url: '/api/inn-sessions', headers: local, payload: {} });
    expect(started.statusCode).toBe(201);
    const { gm } = innSessionStart.parse(started.json());
    const inviteResponse = await app.inject({
      method: 'POST', url: '/api/inn-session/seats/scout/invite', headers: { ...local, authorization: `Bearer ${gm}` },
    });
    const invite = innInvite.parse(inviteResponse.json());
    expect(invite.origin).toBe(origin);
    const payload = { invite: invite.invite, proof: randomBytes(32).toString('hex') };
    expect((await app.inject({
      method: 'POST', url: '/api/inn-session/join', headers: { ...edge, origin: 'https://other.example' }, payload,
    })).statusCode).toBe(403);
    const claimed = await app.inject({
      method: 'POST', url: '/api/inn-session/join', headers: { ...edge, origin }, payload,
    });
    const { accessToken } = innGuestAccess.parse(claimed.json());
    const view = await app.inject({ url: '/api/inn-session', headers: { ...edge, authorization: `Bearer ${accessToken}` } });
    expect(innSessionView.parse(view.json()).movableTokenIds).toEqual(['scout']);
  } finally {
    await app.close();
  }
});

test('trusted LAN HTTP is opt-in and scoped to the selected private address', () => {
  const env = { ATLAS_LAN_ADDRESS: '192.168.1.23' };
  expect(() => hostConfig(env, true)).toThrow('LAN hosting requires TLS');
  const enabled = { ...env, ATLAS_ALLOW_INSECURE_LAN: '1', ATLAS_LAN_HOSTNAME: 'atlas.home', ATLAS_HOST_PORT: '80' };
  expect(() => hostConfig(enabled, false)).toThrow('built web host');
  const config = hostConfig(enabled, true);
  expect(config.address).toBe(env.ATLAS_LAN_ADDRESS);
  expect(config.playerUrl).toBe('http://atlas.home:80/');
  expect([...config.hosts]).toEqual(['192.168.1.23', '192.168.1.23:80', 'atlas.home', 'atlas.home:80']);

  for (const address of ['0.0.0.0', '127.0.0.1', '172.32.0.2', '8.8.8.8']) {
    expect(() => hostConfig({ ...enabled, ATLAS_LAN_ADDRESS: address }, true)).toThrow('private IPv4 address');
  }
  expect(() => hostConfig({ ...enabled, ATLAS_TLS_CERT: 'cert.pem' }, true)).toThrow('ATLAS_TLS_KEY');
});
