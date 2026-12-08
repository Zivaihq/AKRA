// tests/setup.js
// Vitest setup file

import { vi } from 'vitest';

// Mock Electron APIs
global.electronAPI = {
  invoke: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
};

// Mock safeStorage
global.safeStorage = {
  encryptString: vi.fn((str) => `encrypted:${str}`),
  decryptString: vi.fn((str) => str.replace('encrypted:', '')),
};

// Mock crypto (Node 24 exposes a getter-only global.crypto)
Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: {
  randomUUID: () => 'test-uuid-' + Math.random().toString(36).slice(2),
  getRandomValues: (arr) => {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return arr;
  },
  subtle: {
    digest: vi.fn(),
  },
} });

// Mock performance
Object.defineProperty(globalThis, 'performance', { configurable: true, writable: true, value: {
  now: () => Date.now(),
  mark: vi.fn(),
  measure: vi.fn(),
} });

// Mock localStorage
const localStorageMock = {
  store: {},
  getItem: vi.fn((key) => localStorageMock.store[key] || null),
  setItem: vi.fn((key, value) => { localStorageMock.store[key] = value; }),
  removeItem: vi.fn((key) => { delete localStorageMock.store[key]; }),
  clear: vi.fn(() => { localStorageMock.store = {}; }),
};
global.localStorage = localStorageMock;

// Mock fetch
global.fetch = vi.fn();

// Keep the environment's real URL. A hand-rolled stub with only `href` silently
// breaks every service that parses a URL (no protocol, no toString).
if (globalThis.URL) {
  Object.defineProperty(globalThis, 'URL', { configurable: true, writable: true, value: globalThis.URL });
}

// Mock CustomEvent
global.CustomEvent = class CustomEvent {
  constructor(type, options = {}) {
    this.type = type;
    this.detail = options.detail;
  }
};

// Mock dispatchEvent
global.dispatchEvent = vi.fn();

// Mock requestIdleCallback
global.requestIdleCallback = (cb) => setTimeout(() => cb({ timeRemaining: () => 50 }), 0);
global.cancelIdleCallback = vi.fn();

// Mock IntersectionObserver
global.IntersectionObserver = vi.fn().mockImplementation(() => ({
  observe: vi.fn(),
  unobserve: vi.fn(),
  disconnect: vi.fn(),
}));

// Mock MutationObserver
global.MutationObserver = vi.fn().mockImplementation(() => ({
  observe: vi.fn(),
  disconnect: vi.fn(),
}));

// Console suppression for cleaner test output
const originalConsole = console;
global.console = {
  ...originalConsole,
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  group: vi.fn(),
  groupEnd: vi.fn(),
};

// Reset mocks between tests
beforeEach(() => {
  vi.clearAllMocks();
  localStorageMock.store = {};
});

// Restore console for debugging if needed
afterAll(() => {
  global.console = originalConsole;
});