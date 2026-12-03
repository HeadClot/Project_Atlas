import { expect, test } from '@playwright/test';

test('a GM previews a UVTT file and opens a closed portal in the imported live session', async ({ page, browser, baseURL }) => {
  await page.goto('/inn');
  await page.getByText('Import a Universal VTT map').click();
  await page.getByLabel('UVTT file').setInputFiles({
    name: 'test.dd2vtt', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      format: 0.3,
      resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 4, y: 2 }, pixels_per_grid: 100 },
      line_of_sight: [[{ x: 2, y: 0 }, { x: 2, y: 1 }]],
      portals: [{ bounds: [{ x: 2, y: 1 }, { x: 2, y: 2 }], closed: true }],
      image: 'GM_ARTWORK',
    })),
  });
  const previewRequest = page.waitForRequest('**/api/inn-sessions/preview-map');
  await page.getByRole('button', { name: 'Preview map' }).click();
  expect((await previewRequest).postData()).not.toContain('GM_ARTWORK');
  const preview = page.getByRole('region', { name: 'Imported map preview' });
  await expect(preview.getByText('Showing 2D.', { exact: true })).toBeVisible();
  await page.getByLabel('Scout spawn').selectOption('tile-1-2');
  await page.getByRole('button', { name: 'Start imported session' }).click();
  const live = page.getByRole('region', { name: 'Live map' });
  await expect(live.getByText('Showing 2D.', { exact: true })).toBeVisible();
  if (process.env.ATLAS_TEST_WEBGPU) {
    await live.getByRole('button', { name: '3D' }).click();
    await expect(live.getByText('Showing 3D.', { exact: true })).toBeVisible();
  }
  await page.getByText('NPCs', { exact: true }).click();
  await page.getByLabel('NPC name').fill('Hall Patrol');
  await page.getByLabel('NPC spawn').selectOption('tile-1-1');
  await page.getByLabel('Hide from guests').check();
  await page.getByRole('button', { name: 'Place NPC' }).click();
  await expect(live.getByText('Hall Patrol', { exact: true })).toBeVisible();
  await page.getByText('Manage seats', { exact: true }).click();
  await page.getByRole('button', { name: 'Invite Scout player' }).click();
  const link = await page.getByRole('link', { name: 'Scout player invite link' }).getAttribute('href');
  expect(link).toBeTruthy();
  const scout = await browser.newPage({ baseURL });
  try {
    await scout.goto(link!);
    await scout.getByRole('button', { name: 'Join session' }).click();
    await expect(scout.getByRole('region', { name: 'Live map' })).toBeVisible();
    await expect(scout.getByText('Connected as Player.')).toBeVisible();
    await expect(scout.getByText('Hall Patrol', { exact: true })).toHaveCount(0);
    await expect(scout.getByText('NPCs', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Reveal Hall Patrol' }).click();
    await expect(scout.getByText('Hall Patrol', { exact: true })).toBeVisible();
    const destination = scout.getByLabel('Destination');
    const farTile = destination.locator('option[value="tile-3-2"]');
    await expect(farTile).toHaveCount(0);
    await page.locator('select').filter({ has: page.locator('option[value="portal-2"]') }).selectOption('portal-2');
    await page.getByRole('button', { name: 'Damage wall' }).click();
    await expect(farTile).toHaveCount(1);
    await destination.selectOption('tile-3-2');
    await scout.getByRole('button', { name: 'Move token' }).click();
    await expect(scout.getByText('Action applied.', { exact: true })).toBeVisible();
  } finally {
    await scout.close();
  }
});
