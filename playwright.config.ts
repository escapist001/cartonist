import { defineConfig } from '@playwright/test'
const host = 'http://127.0.0.1:5203/'
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 100000,
  expect: { timeout: 15000 },
  use: {
    baseURL: process.env.APP_URL ?? host,
    channel: process.env.CI ? 'chromium' : 'chrome',
    locale: 'en-US',
    viewport: { width: 1376, height: 840 },
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: process.env.APP_URL
    ? undefined
    : { command: 'npm run preview -- --host 127.0.0.1 --port 5203 --strictPort', url: host },
})
