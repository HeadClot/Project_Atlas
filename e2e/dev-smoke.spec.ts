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
