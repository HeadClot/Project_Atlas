import { execFile } from 'node:child_process';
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
  test.setTimeout(45_000);
  const port = new URL(baseURL!).port;
  const launch = await new Promise<{ code: number | string | null | undefined; stdout: string; stderr: string }>(resolve => {
    execFile(process.execPath, ['apps/host/src/server.ts', '--serve-web', '--reuse-web'], {
      env: { ...process.env, ATLAS_DB_PATH: ':memory:', ATLAS_HOST_PORT: port },
      timeout: 30_000,
    }, (error, stdout, stderr) => resolve({ code: error?.code, stdout, stderr }));
  });
  expect(launch.code, launch.stderr).toBe(10);
  expect(launch.stdout).toContain(`Atlas is already running at http://127.0.0.1:${port}/`);
  expect((await request.get('/api/health')).ok()).toBe(true);
});
