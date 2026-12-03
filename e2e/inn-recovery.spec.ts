import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { innCommand } from '../packages/protocol/src/index.ts';

async function startInn(page: Page) {
  await page.goto('/inn');
  await page.getByRole('button', { name: 'Start inn session' }).click();
  await expect(page.getByText('Connected as GM.')).toBeVisible();
}

test('a lost acknowledgement is resolved after reload without resending the command', async ({ page }) => {
  await startInn(page);
  let receiptsAvailable = false;
  let commandsSent = 0;
  await page.route('**/api/inn-session/commands', async route => {
    commandsSent++;
    const response = await route.fetch();
    expect(await response.json()).toEqual({ result: 'applied' });
    await route.abort();
  });
  await page.route('**/api/inn-session/commands/*', route => receiptsAvailable ? route.continue() : route.abort());

  await page.getByLabel('Damage', { exact: true }).fill('12');
  await page.getByRole('button', { name: 'Damage wall' }).click();
  await expect(page.getByRole('button', { name: 'Check action outcome' })).toBeEnabled();
  receiptsAvailable = true;
  await page.reload();

  await expect(page.getByText('Action applied.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Damage wall' })).toBeEnabled();
  expect(commandsSent).toBe(1);
});

test('a missing receipt survives reload and waits for an explicit retry of the same command', async ({ page }) => {
  await startInn(page);
  const submissions: ReturnType<typeof innCommand.parse>[] = [];
  await page.route('**/api/inn-session/commands', async route => {
    submissions.push(innCommand.parse(route.request().postDataJSON()));
    if (submissions.length === 1) await route.abort();
    else await route.continue();
  });

  await page.getByRole('button', { name: 'Damage wall' }).click();
  await expect(page.getByRole('button', { name: 'Retry action' })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Retry action' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Damage wall' })).toBeDisabled();
  expect(submissions).toHaveLength(1);

  await page.getByRole('button', { name: 'Retry action' }).click();
  await expect(page.getByText('Action applied.', { exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Stone South · destroyed' })).toBeAttached();
  expect(submissions).toHaveLength(2);
  expect(submissions[1]).toEqual(submissions[0]);
});
