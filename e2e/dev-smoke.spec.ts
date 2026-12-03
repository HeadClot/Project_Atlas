import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

test('the built web client and SQLite API share the Atlas host', async ({ page, request }) => {
  const response = await page.goto('/');
  expect(response?.headers()['x-content-type-options']).toBe('nosniff');
  await expect(page.getByRole('heading', { name: 'Project Atlas' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Host connected. SQLite available.');

  expect((await request.get('/api/unknown')).status()).toBe(404);
  expect((await request.get('/assets/unknown.js')).status()).toBe(404);
  expect((await request.get('/api/health', { headers: { Host: 'atlas.invalid' } })).status()).toBe(403);
  expect((await request.post('/api/inn-sessions', {
    headers: { Origin: 'https://example.invalid' }, data: {},
  })).status()).toBe(403);
});

test('a second launcher recognizes the built Atlas server on the configured port', async ({ baseURL, request }) => {
  const port = new URL(baseURL!).port;
  const launch = spawnSync(process.execPath, ['apps/host/src/server.ts', '--serve-web', '--reuse-web'], {
    env: { ...process.env, ATLAS_DB_PATH: ':memory:', ATLAS_HOST_PORT: port },
    encoding: 'utf8',
    timeout: 10_000,
  });
  expect(launch.error).toBeUndefined();
  expect(launch.status, launch.stderr).toBe(10);
  expect(launch.stdout).toContain(`Atlas is already running at http://127.0.0.1:${port}/`);
  expect((await request.get('/api/health')).ok()).toBe(true);
});
