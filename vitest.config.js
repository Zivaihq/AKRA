// vitest.config.js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/unit/**/*.test.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'tests/', 'renderer/', 'main.js', 'preload.js'],
    },
    setupFiles: ['tests/setup.js'],
    testTimeout: 10000,
  },
  resolve: {
    alias: {
      '@/renderer/modules': '/renderer/modules',
      '@/services': '/services',
    },
  },
});