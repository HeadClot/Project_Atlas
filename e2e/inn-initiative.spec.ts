import { expect, test } from '@playwright/test';

test('the GM starts initiative and a player ends their turn across live views', async ({ page, browser, baseURL }) => {
  await page.goto('/inn');
  await page.getByRole('button', { name: 'Start inn session' }).click();
  await expect(page.getByText('Connected as GM.')).toBeVisible();
  await page.getByText('Manage seats', { exact: true }).click();
  await page.getByRole('button', { name: 'Invite Guide player' }).click();
  const guideLink = await page.getByRole('link', { name: 'Guide player invite link' }).getAttribute('href');
  expect(guideLink).toBeTruthy();

  const guide = await browser.newPage({ baseURL });
  try {
    await guide.goto(guideLink!);
    await guide.getByRole('button', { name: 'Join session' }).click();
    await expect(guide.getByText('Connected as Player.')).toBeVisible();
    const gm = page.getByRole('region', { name: 'Initiative' });
    const initiative = guide.getByRole('region', { name: 'Initiative' });
    await gm.getByLabel('Initiative method').selectOption('manual');
    await gm.getByRole('checkbox', { name: 'Guide', exact: true }).check();
    await gm.getByRole('checkbox', { name: 'Concealed Loft Keeper', exact: true }).check();
    await gm.getByRole('spinbutton', { name: 'Concealed Loft Keeper score' }).fill('20');
    await gm.getByRole('button', { name: 'Start encounter' }).click();
    await expect(initiative).toContainText('Round 1 · Unrevealed turn');
    await expect(initiative).not.toContainText('Concealed Loft Keeper');
    await expect(guide.getByRole('button', { name: 'Move token' })).toBeDisabled();
    await gm.getByRole('button', { name: 'Next turn' }).click();
    await expect(initiative).toContainText('Guide’s turn');
    await guide.getByLabel('Destination').selectOption('balcony-landing');
    await expect(guide.getByText('Cellar → Stairs → Balcony Landing · 20 ft · 30 ft remaining this turn')).toBeVisible();
    await expect(guide.getByRole('button', { name: 'Move token' })).toBeEnabled();
    await guide.getByRole('button', { name: 'Move token' }).click();
    await expect(guide.getByText('10 ft remaining this turn', { exact: false })).toBeVisible();
    await initiative.getByRole('button', { name: 'End my turn' }).click();
    await expect(initiative).toContainText('Round 2 · Unrevealed turn');

    await guide.reload();
    await expect(initiative).toContainText('Round 2 · Unrevealed turn');
    // The GM polls independently from the Guide and needs the new command version.
    await expect(gm).toContainText('Round 2 · Concealed Loft Keeper’s turn');
    const ended = page.waitForResponse(response => response.request().method() === 'POST' &&
      response.url().endsWith('/api/inn-session/commands'));
    await gm.getByRole('button', { name: 'End encounter' }).click();
    expect(await (await ended).json()).toEqual({ result: 'applied' });
    await expect(initiative).toHaveCount(0);
    await expect(guide.getByRole('button', { name: 'Move token' })).toBeEnabled();
  } finally {
    await guide.close();
  }
});
