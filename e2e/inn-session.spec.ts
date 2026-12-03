import { expect, test } from '@playwright/test';

test('GM, Guide and display share a live inn and retain it on reload', async ({ page, browser, baseURL }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Play the inn' }).click();
  await page.getByRole('button', { name: 'Start inn session' }).click();
  await expect(page.getByText('Connected as GM.')).toBeVisible();
  await page.getByText('Manage seats', { exact: true }).click();
  await page.getByRole('button', { name: 'Invite Guide player' }).click();
  const guideLink = await page.getByRole('link', { name: 'Guide player invite link' }).getAttribute('href');
  await page.getByRole('button', { name: 'Invite Table display' }).click();
  const displayLink = await page.getByRole('link', { name: 'Table display invite link' }).getAttribute('href');
  expect(guideLink).toBeTruthy();
  expect(displayLink).toBeTruthy();

  const guide = await browser.newPage({ baseURL });
  const display = await browser.newPage({ baseURL });
  const guideMap = guide.getByRole('region', { name: 'Live inn' });
  try {
    await Promise.all([guide.goto(guideLink!), display.goto(displayLink!)]);
    await Promise.all([
      guide.getByRole('button', { name: 'Join session' }).click(),
      display.getByRole('button', { name: 'Join session' }).click(),
    ]);
    await expect(guide.getByText('Connected as Player.')).toBeVisible();
    await expect(display.getByText('Connected as Table display.')).toBeVisible();
    await expect(guide.getByLabel('Token')).toHaveValue('guide');
    await expect(guideMap.getByLabel('Floor')).toHaveValue('lower');
    await expect(display.getByRole('button', { name: 'Move token' })).toHaveCount(0);
    await expect(display.getByText('Storehouse Sentry')).toHaveCount(0);

    const memoryLegend = guideMap.getByText('Dimmed terrain was previously explored or revealed by the GM.');
    await page.getByText('Fog of war', { exact: true }).click();
    await page.getByLabel('Fog audience').selectOption('guide');
    await page.getByLabel('Fog mode').selectOption('reveal');
    await page.getByLabel('Fog cells').selectOption('store-back');
    await page.getByRole('button', { name: 'Apply fog' }).click();
    await expect(memoryLegend).toBeVisible();
    await expect(guide.getByText('Storehouse Sentry')).toHaveCount(0);
    await expect(guide.getByLabel('Destination').locator('option[value="store-back"]')).toHaveCount(0);
    await page.getByLabel('Fog mode').selectOption('automatic');
    await page.getByRole('button', { name: 'Apply fog' }).click();
    await expect(memoryLegend).toHaveCount(0);

    await page.getByRole('button', { name: 'Damage wall' }).click();
    await expect(page.getByText('Action applied.')).toBeVisible();
    await expect(display.getByText('Storehouse Sentry')).toBeVisible();

    await guide.getByLabel('Destination').selectOption('balcony-landing');
    await guide.getByRole('button', { name: 'Move token' }).click();
    await expect(guideMap.getByLabel('Floor')).toHaveValue('upper');
    await expect(guideMap.getByText('Guide', { exact: true })).toBeVisible();
    await display.getByLabel('Floor').selectOption('upper');
    await expect(display.getByText('Guide', { exact: true })).toBeVisible();
    await expect(display.getByText('Concealed Loft Keeper')).toHaveCount(0);

    const guideDice = guide.getByRole('region', { name: 'Dice log' });
    const displayDice = display.getByRole('region', { name: 'Dice log' });
    const gmDice = page.getByRole('region', { name: 'Dice log' });
    await guideDice.getByLabel('Dice expression').fill('2d6+3');
    await guideDice.getByRole('button', { name: 'Roll dice' }).click();
    await expect(guideDice).toContainText('Guide rolled 2d6+3');
    await expect(displayDice).toContainText('Guide rolled 2d6+3');
    await expect(displayDice.getByRole('button', { name: 'Roll dice' })).toHaveCount(0);

    await guideDice.getByLabel('Dice expression').fill('1d4');
    await guideDice.getByLabel('Share with').selectOption('gm');
    await guideDice.getByRole('button', { name: 'Roll dice' }).click();
    await expect(gmDice).toContainText('Guide rolled 1d4');
    await expect(displayDice).not.toContainText('Guide rolled 1d4');

    await guide.getByLabel('Destination').selectOption('balcony');
    await guide.getByRole('button', { name: 'Move token' }).click();
    await expect(memoryLegend).toBeVisible();

    await guide.reload();
    await expect(guideMap.getByLabel('Floor')).toHaveValue('upper');
    await expect(guideMap.getByText('Guide', { exact: true })).toBeVisible();
    await expect(guideDice).toContainText('Guide rolled 1d4');
    await guideMap.getByLabel('Floor').selectOption('lower');
    await expect(guideMap.getByText('None on this floor.')).toBeVisible();
    await expect(memoryLegend).toBeVisible();
    if (process.env.ATLAS_TEST_WEBGPU) {
      await guideMap.getByRole('button', { name: '3D' }).click();
      await expect(guideMap.getByText('Showing 3D.', { exact: true })).toBeVisible({ timeout: 15000 });
      await expect(guideMap.getByLabel('Floor')).toHaveValue('lower');
    }

    await page.reload();
    await page.getByText('Manage seats', { exact: true }).click();
    await page.getByRole('button', { name: 'Revoke Guide player' }).click();
    await expect(guide.getByText('This session link is unavailable.')).toBeVisible();
    await expect(guideMap.getByText('Guide', { exact: true })).toHaveCount(0);
    await expect(guide.getByRole('button', { name: 'Move token' })).toHaveCount(0);
  } finally {
    await Promise.all([guide.close(), display.close()]);
  }
});
