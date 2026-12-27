import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 30000,
  expect: { timeout: 6000 },
  reporter: 'list',
  use: {
    channel: process.env.BO_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined),
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1366, height: 900 },
    offline: true,
    acceptDownloads: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
})
