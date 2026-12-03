import { expect, test } from '@playwright/test';

test('the public inn projection reveals the sentry only after the wall breach', async ({ page }) => {
  await page.goto('/');
  const inn = page.getByRole('region', { name: 'Inn preview' });
  await expect(inn.getByText('Scout', { exact: true })).toBeVisible();
  await expect(inn.getByText('Storehouse Sentry')).toHaveCount(0);

  const response = page.waitForResponse('/api/demo/inn/breach');
  await inn.getByLabel('Scenario').selectOption('breach');
  const payload = await (await response).text();
  expect(payload).toContain('Storehouse Sentry');
  for (const secret of ['loft-keeper', 'concealed-loft', 'player-one', 'player-two', 'maxHp', 'gmOnly']) {
    expect(payload).not.toContain(secret);
  }
  await expect(inn.getByText('Storehouse Sentry')).toBeVisible();

  await inn.getByLabel('Scenario').selectOption('balcony');
  await expect(inn.getByLabel('Floor')).toHaveValue('upper');
  await expect(inn.getByText('Guide', { exact: true })).toBeVisible();
});

test('the display retains its floor and projection when WebGPU is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: undefined });
  });
  await page.goto('/');
  const inn = page.getByRole('region', { name: 'Inn preview' });
  await expect(inn.getByText('Showing 2D.', { exact: true })).toBeVisible();
  await inn.getByLabel('Floor').selectOption('lower');
  await expect(inn.getByText('Guide', { exact: true })).toBeVisible();
  await inn.getByRole('button', { name: '3D' }).click();
  await expect(inn.getByText('3D unavailable. Showing 2D.')).toBeVisible();
  await expect(inn.getByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true');
  await expect(inn.getByLabel('Floor')).toHaveValue('lower');
  await expect(inn.getByText('Guide', { exact: true })).toBeVisible();
  await expect(inn.locator('canvas')).toHaveCount(1);
});

test('switches renderers and recovers from WebGPU device loss on the same floor', async ({ page }) => {
  test.skip(!process.env.ATLAS_TEST_WEBGPU, 'Run on a Chromium configuration with WebGPU support');
  await page.addInitScript(() => {
    type Device = { destroy(): void };
    type Browser = typeof globalThis & {
      GPUAdapter: { prototype: { requestDevice(options?: unknown): Promise<Device> } };
      destroyInnTestDevice?: () => void;
    };
    const browser = globalThis as Browser;
    const adapter = browser.GPUAdapter.prototype;
    const requestDevice = adapter.requestDevice;
    adapter.requestDevice = async function (options) {
      const device = await requestDevice.call(this, options);
      browser.destroyInnTestDevice = () => device.destroy();
      return device;
    };
  });
  await page.goto('/');
  const inn = page.getByRole('region', { name: 'Inn preview' });
  await inn.getByLabel('Scenario').selectOption('balcony');
  await expect(inn.getByLabel('Floor')).toHaveValue('upper');
  await expect(inn.getByText('Showing 2D.', { exact: true })).toBeVisible();
  await inn.getByRole('button', { name: '3D' }).click();
  await expect(inn.getByText('Showing 3D.', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(inn.getByText('Guide', { exact: true })).toBeVisible();
  await expect(inn.locator('canvas')).toHaveCount(1);
  await inn.getByRole('button', { name: '2D' }).click();
  await expect(inn.getByText('Showing 2D.', { exact: true })).toBeVisible();
  await expect(inn.getByLabel('Floor')).toHaveValue('upper');
  await expect(inn.getByText('Guide', { exact: true })).toBeVisible();

  await inn.getByRole('button', { name: '3D' }).click();
  await expect(inn.getByText('Showing 3D.', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const browser = globalThis as typeof globalThis & { destroyInnTestDevice(): void };
    browser.destroyInnTestDevice();
  });
  await expect(inn.getByText('3D unavailable. Showing 2D.')).toBeVisible();
  await expect(inn.getByLabel('Floor')).toHaveValue('upper');
  await expect(inn.getByText('Guide', { exact: true })).toBeVisible();
});
