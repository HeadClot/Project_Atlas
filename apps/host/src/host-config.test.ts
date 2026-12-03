import { expect, test } from 'vitest';
import { hostConfig } from './host-config.ts';

test('the built host binds to loopback by default', () => {
  const config = hostConfig({}, true);
  expect(config.address).toBe('127.0.0.1');
  expect(config.playerUrl).toBe('http://127.0.0.1:3001/');
  expect([...config.hosts]).toEqual(['127.0.0.1:3001', 'localhost:3001']);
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
