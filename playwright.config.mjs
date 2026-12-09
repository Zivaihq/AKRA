// playwright.config.js
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  timeout: 60000,
  expect: { timeout: 10000 },
  
  use: {
    baseURL: 'http://localhost:54321',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  
  projects: [
    {
      name: 'electron',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  
  webServer: {
    command: 'node scripts/e2e-server.cjs',
    url: 'http://127.0.0.1:54321/renderer/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
});