// tests/unit/widget-bridge.test.js

import { describe, it, expect, vi } from 'vitest';
import { isAllowedWidgetChannel, handleWidgetInvoke, WIDGET_CHANNELS } from '../../renderer/modules/widget-bridge.js';

describe('Widget IPC bridge', () => {
  it('allows the documented Hub channels', () => {
    expect(isAllowedWidgetChannel('cleaner:scan')).toBe(true);
    expect(isAllowedWidgetChannel('ai:chat')).toBe(true);
    expect(isAllowedWidgetChannel('feed:refresh')).toBe(true);
    expect(isAllowedWidgetChannel('inbox:send')).toBe(true);
    expect(isAllowedWidgetChannel('vault:get')).toBe(true);
    expect(isAllowedWidgetChannel('orbit:clipboard:copy')).toBe(true);
    expect(isAllowedWidgetChannel('orbit:open-external')).toBe(true);
    expect(isAllowedWidgetChannel('cloudpool:list')).toBe(true);
    expect(isAllowedWidgetChannel('cloudpool:setup-bot')).toBe(true);
    expect(isAllowedWidgetChannel('cloudpool:vision-scan')).toBe(true);
  });

  it('refuses privileged channels', () => {
    for (const channel of [
      'cleaner:scan-anything',
      'shell:exec',
      'node:spawn',
      'supabase:sign-out',
      'update:apply',
      'safe-storage:decrypt',
      'orbit:import',
      '',
      null,
    ]) {
      expect(isAllowedWidgetChannel(channel)).toBe(false);
    }
  });

  it('exposes a unique channel list', () => {
    expect(new Set(WIDGET_CHANNELS).size).toBe(WIDGET_CHANNELS.length);
    expect(WIDGET_CHANNELS.length).toBeGreaterThan(20);
  });

  it('forwards arguments in order', async () => {
    const invoke = vi.fn(async () => ({ ok: true, value: 42 }));
    const result = await handleWidgetInvoke({ channel: 'feed:items', args: [{ limit: 5 }, 'x'], invoke });
    expect(invoke).toHaveBeenCalledWith('feed:items', { limit: 5 }, 'x');
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it('treats missing args as an empty call', async () => {
    const invoke = vi.fn(async () => []);
    await handleWidgetInvoke({ channel: 'vault:list', invoke });
    expect(invoke).toHaveBeenCalledWith('vault:list');
  });

  it('rejects unknown channels without touching IPC', async () => {
    const invoke = vi.fn();
    await expect(handleWidgetInvoke({ channel: 'shell:exec', args: ['rm -rf /'], invoke }))
      .rejects.toThrow(/not available to widgets/i);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects when no bridge exists', async () => {
    await expect(handleWidgetInvoke({ channel: 'cleaner:scan' })).rejects.toThrow(/No IPC bridge/i);
  });
});
