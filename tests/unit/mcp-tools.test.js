// tests/unit/mcp-tools.test.js
// Every widget MCP tool declared in the registry and manifests must exist in
// the MCP server, and the preload must expose the board RPC bridge that lets
// those tools reach the renderer.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tools } from '../../mcp-server.js';

const root = process.cwd();
const serverNames = new Set(tools.map((tool) => tool.name));

function manifestTools() {
  const names = new Set();
  const registryPath = join(root, 'registry', 'index.json');
  if (existsSync(registryPath)) {
    const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
    for (const widget of Object.values(registry.widgets || {})) {
      for (const name of widget.mcpTools || []) names.add(name);
    }
  }
  const widgetsDir = join(root, 'renderer', 'widgets');
  for (const entry of readdirSync(widgetsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(widgetsDir, entry.name, 'manifest.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const name of manifest.mcpTools || []) names.add(name);
  }
  return names;
}

describe('MCP tool catalogue', () => {
  it('lists every widget tool declared in the registry and manifests', () => {
    const missing = [...manifestTools()].filter((name) => !serverNames.has(name));
    expect(missing).toEqual([]);
  });

  it('does not list duplicate tool names', () => {
    expect(serverNames.size).toBe(tools.length);
  });

  it('accepts wire names for the board, note, frame, camera and agent tools', () => {
    for (const name of [
      'board_list', 'board_create', 'board_switch', 'board_duplicate',
      'widget_list', 'widget_create', 'widget_update', 'widget_delete',
      'note_create', 'note_update', 'note_delete',
      'frame_list', 'frame_create', 'frame_update', 'frame_delete',
      'camera_bookmarks_list', 'camera_goto', 'camera_bookmark_save',
      'gallery_search', 'gallery_install',
      'board_undo_run', 'board_list_agent_runs',
    ]) {
      expect(serverNames.has(name)).toBe(true);
    }
  });
});

describe('Board RPC bridge', () => {
  it('exposes onBoardRpc and respondBoardRpc in the native WKWebView shell', () => {
    const shell = readFileSync(join(root, 'native', 'macos', 'main.swift'), 'utf8');
    expect(shell).toContain('onBoardRpc:');
    expect(shell).toContain('respondBoardRpc:');
  });

  it('routes every MCP wire name from the renderer board RPC', () => {
    const app = readFileSync(join(root, 'renderer', 'board-react', 'engine.js'), 'utf8');
    for (const name of [
      'board_list', 'widget_update', 'note_update', 'frame_create',
      'camera_goto', 'gallery_search', 'board_undo_run',
    ]) {
      expect(app).toMatch(new RegExp('\\b' + name + ':'));
    }
  });
});
