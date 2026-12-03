import { defineConfig, devices } from '@playwright/test';

const hostPort = '13001';
const webPort = '15173';
const baseURL = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    trace: 'retain-on-failure',
    launchOptions: process.env.ATLAS_TEST_WEBGPU
      ? { args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'] }
      : undefined,
  },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: [
    {
      command: 'node apps/host/src/server.ts',
      url: `http://127.0.0.1:${hostPort}/api/health`,
      env: { ATLAS_DB_PATH: ':memory:', ATLAS_HOST_PORT: hostPort },
    },
    {
      command: 'corepack pnpm dev:web',
      url: baseURL,
      env: { ATLAS_WEB_PORT: webPort, ATLAS_HOST_PORT: hostPort },
    },
  ],
});
