import { expect, test } from '@playwright/test';

test('the browser connects to the local host and its SQLite database', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Project Atlas' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Host connected. SQLite available.');
});
