# AKRA Architecture Documentation

## Overview

AKRA is an infinite canvas application built with Electron, featuring a vanilla JS renderer with React islands for complex UI. The architecture follows a unidirectional data flow with a central action dispatcher, event bus, and modular plugin system.

## Core Modules

### 1. Renderer (`renderer/index.html`)

The main canvas renderer. Contains:
- **Infinite canvas** with world camera (pan/zoom)
- **Widget system** - iframes with Argon bridge protocol
- **Note system** - colored sticky notes
- **Drawing layer** - Canvas-based vector overlay
- **Frames** - Labeled containers for widgets
- **LOD system** - Level-of-detail suspension for performance
- **Camera bookmarks** - Save/restore view positions
- **Presentation mode** - Frame-by-frame navigation

### 2. Module System (`renderer/modules/`)

ES modules loaded via `<script type="module">`:

| Module | Purpose |
|--------|---------|
| `actions.js` | Central action dispatcher with undo/redo stack |
| `command-palette.js` | ⌘K fuzzy search across all board items |
| `frames.js` | Frame creation, collapse, presentation |
| `selection.js` | Multi-select, alignment, smart guides |
| `boards.js` | Multi-board management with templates |
| `camera-bookmarks.js` | Camera position bookmarks (1-9 keys) |
| `presentation.js` | Full-screen presentation mode |
| `drawing.js` | Vector drawing layer (pen, shapes, text) |
| `shortcuts.js` | Central shortcut registry (71 shortcuts) |
| `shortcuts-sheet.js` | Searchable keyboard shortcuts dialog |
| `agent-visual.js` | Live agent cursor, highlight, timeline |
| `agent-undo.js` | Agent run revert by runId |
| `voice-input.js` | Web Speech API + global hotkeys |
| `theme.js` | Light/Dark/System themes + canvas backgrounds |
| `sounds.js` | 35 signature sound patches |
| `spring.js` | Physics-based animation helper |
| `task-manager.js` | Per-widget CPU/memory monitoring |
| `wallet-installer.js` | Optional wallet add-on installer |
| `startup-perf.js` | Lazy loading & deferred initialization |

### 3. Widget System

Widgets run in sandboxed iframes with the **Argon Bridge Protocol**:

```javascript
// Widget side
window.argon = {
  state: null,
  setState: (v) => parent.postMessage({ type: 'argon-widget:set-state', state: v }, '*'),
  resize: (w, h) => parent.postMessage({ type: 'argon-widget:resize', w, h }, '*'),
  notify: (m) => parent.postMessage({ type: 'argon-widget:notify', message: m }, '*'),
  ask: (p) => parent.postMessage({ type: 'argon-widget:ask', prompt: p }, '*'),
  open: (u) => parent.postMessage({ type: 'argon-widget:open', url: u }, '*'),
};

// Board receives
window.addEventListener('message', e => {
  if (e.data.type === 'argon-widget:state') {
    widget.state = e.data.state;
  }
});
```

**Widget Manifest** (`akra-widget.json`):
```json
{
  "id": "unique-id",
  "name": "Display Name",
  "version": "1.0.0",
  "author": "Author",
  "description": "Description",
  "icon": "lucide-icon-name",
  "entry": "index.html",
  "defaultSize": { "w": 500, "h": 400 },
  "lodCard": { "title": "LOD", "description": "Desc", "icon": "icon", "color": "blue" },
  "permissions": ["network:api.example.com", "storage", "orbit:read"],
  "stateSchema": { "key": "type" },
  "mcpTools": ["tool_name"],
  "category": "productivity"
}
```

### 4. Main Process (`main.js`)

Electron main process responsibilities:
- **Window management** - Main window, tray, menu bar
- **Servers** - Typing bar (port 54321), OAuth callback (port 45871)
- **MCP Server** - Model Context Protocol for agent tools
- **Supabase Service** - Auth, board sync, storage
- **Vault Service** - Infisical + local Keychain
- **Process Manager** - Widget/agent/wallet supervision
- **IPC Bridge** - Validated communication with renderer

### 5. Services (`services/`)

| Service | Purpose |
|---------|---------|
| `supabase.js` | Auth, board sync (E2E encrypted), shares, devices |
| `vault.js` | Secrets management (Infisical + Keychain fallback) |
| `agent-permissions.js` | Tool toggles, approval modes, plan gating |
| `process-manager.js` | Child process supervision, metrics, health checks |
| `sounds.js` | Signature sound patches (35 sounds) |
| `spring.js` | Animation physics |

### 6. Action System (`actions.js`)

**Central dispatcher** - All board mutations go through `board.dispatch(action)`:

```javascript
board.dispatch({
  type: ActionType.MOVE,
  payload: { id, kind, previous: { x, y }, current: { x, y } },
  source: 'user', // or 'agent'
  runId: 'agent-run-uuid', // for agent batch undo
  description: 'Move Note',
  coalesce: true, // merge rapid drags
});
```

**Features:**
- Inverse operations for all action types
- Coalescing (150ms window for drags/typing)
- 200-step limit per board
- Source tracking (`user` | `agent`)
- `runId` for agent batch undo
- Toast notifications on undo

### 6. MCP Server (`mcp-server.js`)

Model Context Protocol server exposing tools to the agent:

| Category | Tools |
|----------|-------|
| Boards | `board_list`, `board_get`, `board_create`, `board_switch`, `board_duplicate` |
| Widgets | `widget_create`, `widget_update`, `widget_delete`, `widget_list` |
| Notes | `note_create`, `note_update`, `note_delete` |
| Frames | `frame_create`, `frame_update`, `frame_delete`, `frame_list` |
| Camera | `camera_bookmarks_list`, `camera_goto`, `camera_bookmark_save` |
| Calendar | `calendar_list`, `calendar_create_event`, `tasks_create`, `tasks_update` |
| Charts | `charts_set_data`, `charts_add_panel` |
| Kanban | `kanban_create_card`, `kanban_move_card`, `kanban_create_column` |
| Gallery | `gallery_search`, `gallery_install` |
| Agent | `board_undo_run` (user-only), `board_list_agent_runs` |

**Authentication:** Bearer token in `Authorization` header, validated against vault.

### 7. Data Flow

```
User Input → Renderer → Action Dispatch → State Update → Render
                ↓
         Action Stack (undo/redo)
                ↓
         Event Bus → MCP Server → Agent
                ↓
         Persistence (localStorage/Supabase)
```

### 8. Sync Architecture

**End-to-End Encrypted:**
- Board state encrypted with AES-256-GCM
- Key derived from user passphrase (stored in vault)
- Server only sees ciphertext
- Vector clocks for conflict detection
- Last-write-wins at object level

**Vector Clock Example:**
```javascript
{ "device-macbook": 5, "device-iphone": 2 }
```

**Conflict Resolution:**
1. Compare vector clocks
2. If one dominates → accept that version
3. If concurrent → merge at object level using per-object counters
4. If still conflict → user prompt (Keep mine / Keep theirs)

### 9. Security Model

- **Widget sandboxing** - CSP per manifest, no Node access
- **MCP token** - Stored in Keychain, rotated on demand
- **Vault** - Infisical or local Keychain, Touch ID for agent access
- **IPC validation** - Zod schemas for all channels
- **Electron fuses** - Hardened runtime, no Node in renderer
- **CSP** - Strict policies for widget iframes

### 10. Adding a Widget

1. Create `renderer/widgets/my-widget/`
2. Add `manifest.json` with permissions, entry point
3. Build `index.html` with Argon bridge
4. Test locally: `npm run dev`
5. Publish: Zip as `.akrawidget`, upload to GitHub Releases
6. Registry: Add to `registry/index.json` with SHA-256

**Example Widget Structure:**
```
my-widget/
├── manifest.json
├── index.html
├── icon.png
└── dist/ (if using bundler)
```

### 11. Testing

| Type | Tool | Location |
|------|------|----------|
| Unit | Vitest | `tests/unit/*.test.js` |
| MCP | Vitest | `tests/unit/mcp.test.js` |
| E2E | Playwright | `tests/e2e/*.spec.js` |

Run: `npm test` (unit), `npm run test:e2e` (E2E)

### 12. CI/CD

**GitHub Actions:**
- Lint + Typecheck
- Unit tests (Vitest)
- MCP tool tests
- E2E tests (Playwright on macOS)
- npm audit
- Build + Release workflow on tags

### 13. Performance Targets

| Metric | Target |
|--------|--------|
| Window visible | < 1.2s (M1) |
| Interactive | < 2.5s (M1) |
| Frame rate | 60fps during pan/zoom |
| LOD switch | < 50ms |
| Memory/widget | < 512MB (configurable) |

### 14. Key Files

```
├── renderer/
│   ├── index.html          # Main canvas (9767 lines)
│   ├── tokens.css          # Design tokens
│   └── modules/            # 17 ES modules
├── services/
│   ├── supabase.js         # Auth & sync
│   ├── vault.js            # Secrets
│   ├── agent-permissions.js
│   ├── process-manager.js
│   ├── sounds.js
│   └── spring.js
├── main.js                 # Electron main
├── preload.js              # IPC bridge (Zod validated)
├── mcp-server.js           # Agent tools
├── backend/
│   ├── supabase/migrations/
│   └── plans.json
├── tests/
│   ├── unit/               # 8 test files
│   └── e2e/                # 6 spec files
└── docs/
    ├── ARCHITECTURE.md
    └── VAULT.md
```

### 15. Extending the System

**Add a new action type:**
1. Add to `ActionType` enum in `actions.js`
2. Add inverse in `createInverse()`
3. Add dispatch helper `dispatchXxx()`
4. Handle in reducer/renderer

**Add a new MCP tool:**
1. Add to `tools` array in `mcp-server.js`
2. Handle in `CallToolRequestSchema` → forward via `boardRpc`
3. Add renderer handler for the method

**Add a widget:**
1. Follow widget structure above
2. Register in gallery manifest
3. Test sandbox + CSP

**Add a sound:**
1. Add patch function to `Patches` in `sounds.js`
2. Use `soundAPI.play('name')` in renderer
3. Tune to D-major pentatonic scale