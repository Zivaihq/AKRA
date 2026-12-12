// playwright.config.js
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry locally absorbs rare load-related timeouts (the board page is
  // heavy and shares the machine with whatever else is running).
  retries: process.env.CI ? 2 : 1,
  // Each page loads the full typing-bar bundle, so a high worker count starves
  // the board scripts and makes first-run timing flaky.
  workers: process.env.CI ? 1 : 3,
  reporter: 'html',
  timeout: 60000,
  expect: { timeout: 10000 },
  
  use: {
    baseURL: 'http://localhost:54321',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Tests never need the network. Fail external hosts instantly instead of
    // letting a widget's remote iframe stall a page load for minutes.
    launchOptions: {
      args: ['--host-resolver-rules=MAP * 127.0.0.1:9, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    },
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