import { expect, test } from '@playwright/test';

test('a GM previews and publishes stair edits that change a player’s route', async ({ page, browser, baseURL }) => {
  await page.goto('/inn');
  await page.getByRole('button', { name: 'Start inn session' }).click();
  await expect(page.getByText('Connected as GM.')).toBeVisible();
  await page.getByText('Manage seats', { exact: true }).click();
  await page.getByRole('button', { name: 'Invite Guide player' }).click();
  const link = await page.getByRole('link', { name: 'Guide player invite link' }).getAttribute('href');
  expect(link).toBeTruthy();

  const guide = await browser.newPage({ baseURL });
  try {
    await guide.goto(link!);
    await guide.getByRole('button', { name: 'Join session' }).click();
    await expect(guide.getByText('Connected as Player.')).toBeVisible();
    await expect(guide.getByText('Edit map', { exact: true })).toHaveCount(0);
    await page.getByText('Edit map', { exact: true }).click();
    await page.getByRole('combobox', { name: /^Edit/ }).selectOption('remove-map-link');
    await page.getByLabel('Link to remove').selectOption({ label: 'cellar ↔ stairs · stairs' });
    await page.getByRole('button', { name: 'Preview edit' }).click();
    await expect(page.getByRole('region', { name: 'Map edit preview' })).toBeVisible();
    await expect(guide.getByRole('region', { name: 'Map edit preview' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Apply map edit' }).click();
    await expect(page.getByText('Action applied.', { exact: true })).toBeVisible();

    await guide.reload();
    await expect(guide.getByText('Connected as Player.')).toBeVisible();
    await guide.getByLabel('Destination').selectOption('stairs');
    await expect(guide.getByText('No route available.', { exact: true })).toBeVisible();
    await expect(guide.getByRole('button', { name: 'Move token' })).toBeDisabled();
    await page.reload();
    await page.getByText('Edit map', { exact: true }).click();
    const undo = page.getByRole('button', { name: 'Undo map edit' });
    const redo = page.getByRole('button', { name: 'Redo map edit' });
    await undo.click();
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
    await page.getByRole('combobox', { name: /^Edit/ }).selectOption('add-map-link');
    await page.getByLabel('Link from').selectOption('cellar');
    await page.getByLabel('Link to').selectOption('stairs');
    await page.getByLabel('Link kind').selectOption('stairs');
    await page.getByRole('button', { name: 'Preview edit' }).click();
    const committed = page.waitForResponse(response => response.request().method() === 'POST' &&
      response.url().endsWith('/api/inn-session/commands'));
    await page.getByRole('button', { name: 'Apply map edit' }).click();
    expect(await (await committed).json()).toEqual({ result: 'applied' });
    await guide.reload();
    await expect(guide.getByText('Connected as Player.')).toBeVisible();
    await guide.getByLabel('Destination').selectOption('stairs');
    await guide.getByRole('button', { name: 'Move token' }).click();
    await expect(guide.getByText('Action applied.', { exact: true })).toBeVisible();
    await expect(guide.getByRole('region', { name: 'Live inn' }).getByLabel('Floor')).toHaveValue('ground');
  } finally {
    await guide.close();
  }
});
