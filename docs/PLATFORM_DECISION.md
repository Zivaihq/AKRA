# Platform decision — AKRA

Produced after the Phase A/B performance pass, using the measurements recorded in
`docs/PERF_LOG.md`. Scope: the macOS desktop shell (main process, board canvas,
widget iframe host, typing bar). React, shadcn and the design system are treated
as UI libraries that can run inside any of the options below; they are not a
shell replacement.

## Measured facts (this pass)

| Metric | Value | Target | Status |
|---|---|---|---|
| Cold start (shell ready) | 613 ms (before) → 742 ms (after) | < 1.2 s | pass |
| Interactive | 618 ms (before) → ~742 ms (after) | < 2.5 s | pass |
| Idle rAF gap (headless, 4 widgets) | 61.6 ms avg / 66.8 ms p95 | 60 fps | ~16 fps before, ~25 fps after |
| Pan avg / p95 | 28.3 / 33.4 ms | no frame > 50 ms | ~38 fps, max 33 ms after |
| `backdrop-filter` rules | 21 → 18 (removed from 3 large surfaces) | minimal on large surfaces | pass |
| Lint / typecheck | 0 errors each | zero | pass |
| Unit tests | 158/158 | green | pass |

## Option 1: Stay on Electron (current, recommended for now)

Pros:
- Existing architecture unchanged: main process (Express, MCP, agent, wallet),
  renderer with the 8,600-line `renderer/index.html` split into modules.
- WebKit/WebView is a mature engine for the embedded web widgets (HTML, Website,
  My Computer, UXDuck) and for the React typing bar.
- Native macOS integration already works: bundle id `com.argon.app`,
  Keychain, Dock, Spotlight-style typing bar via a fixed port `54321`.

Cons:
- Higher RSS than a Rust shell (target < 800 MB is close; measured ≈ 495 MB
  in headless ps, not authoritative for native windows).

Decision: **keep Electron** for the current phase. The Phase A/B changes (LOD
unload, visibility-aware timers, input batching, backdrop removal) already
removed the biggest lag sources without a rewrite.

## Option 2: Tauri 2 (Rust shell + system WebView)

- Reuses the same HTML/React UI; the board canvas and the embedded web widgets
  can stay.
- Pros: typically much smaller download and lower memory (Tauri's webview
  process is a system WebKit, not a bundled Chromium).
- Cons: WebView behavior differs between macOS versions; the Node-side
  services (Express server, MCP, agent with Node) need a sidecar; the
  typing bar is a separate page; more migration work; sandbox conflicts
  (macOS App Sandbox) with host control, virtual devices and child processes.

Decision: **not for Phase 1**. Estimate a migration for a later phase if
memory is the binding constraint; prototype only the riskiest piece (infinite
canvas with embedded web widgets) if it can be done in under a day.

## Option 3: Native macOS (Swift/SwiftUI/AppKit + WKWebView)

- Best performance and feel for the canvas, drawer and typing bar.
- Cons: Mac-only (AKRA is macOS-only anyway), a full rewrite of the 8,600-line
  renderer and all services; WKWebView still needs the embedded web widgets.
- Decision: **do not start**; estimate for a future rewrite phase only.

## Recommendation (simple terms)

React is a UI library, not a shell. A "normal application" is not possible
for AKRA without a rewrite: the app is an Electron shell with Node services
(port 54321, MCP server, agent, wallet, Express static serving). Options:

1. Stay on Electron and optimize (done for the biggest lag sources).
2. Move to Tauri 2 if memory/launch size becomes the blocker.
3. Native macOS only as a later full rewrite.

For now, "make it production ready" = finish the bug/design/CI work in the
remaining phases, ship a notarized build with auto-update, then revisit the
shell choice with measurements.
