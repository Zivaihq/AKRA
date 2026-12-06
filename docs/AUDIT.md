# Audit — AKRA (macOS Electron infinite canvas)

Branch: `production-ready` (from `premium-upgrade` @ `4ec824c`).  
Scope: `renderer/`, `main.js`, `services/`, `tests/`, `.github/workflows/`.  
Severity: P0 blocker, P1 high, P2 medium, P3 low.

## Findings

| # | Sev | Area | File:line | Repro / symptom | Fix applied |
|---|-----|------|-----------|-----------------|-------------|
| 1 | P0 | CI | `.github/workflows/ci.yml:22` | `npm run test tests/unit/mcp.test.js` references a file that does not exist → CI red on every push. | Removed the `mcp-tests` job and its `needs` entry; MCP coverage tracked as a Phase C task. |
| 2 | P0 | Scripts | `package.json` (`lint`, `typecheck`) | Both referenced config files that did not exist → `npm run lint`/`typecheck` could not run at all. | Added `.eslintrc.json` and `tsconfig.json`; fixed the one TS numeric-key error in `ui/src/tokens.ts`. |
| 3 | P0 | CI | `.github/workflows/ci.yml:47` | `sleep 15` before health check is racy on slow runners. | Replaced with a bounded 60s curl poll loop. |
| 4 | P1 | CI | `.github/workflows/ci.yml:3` | Triggers only `main`/`develop`; work branches never ran CI. | Added `production-ready` and `premium-upgrade`. |
| 5 | P1 | Perf | `renderer/index.html:21` (21 `backdrop-filter` rules) | 21 blur rules; `.panel`/`#cameraPanel`/`.orb-crop-panel` blurred large, near-opaque glass → GPU cost, no visible benefit. | Removed blur from those three surfaces; kept small-surface blur (drawer, typing bar). |
| 6 | P1 | Perf | `renderer/index.html` (15 `setInterval` pollers) | Every poller kept running while the window was hidden/occluded. | Global `setInterval` wrapper skips ticks while `document.visibilityState === 'hidden'`. |
| 7 | P1 | Perf | `renderer/index.html` `applyLodState` | LOD only toggled CSS `display:none` on iframes; their documents kept running timers/media/GPU layers. | `applyLodState` now points each `[data-w-frame]` at `about:blank`; `clearLodState` remounts via `mountWidgetFrame`. |
| 8 | P1 | Perf | `renderer/index.html` render() LOD toggle | Threshold flapping around 0.35 caused frames to tear down/rebuild on consecutive frames. | Added hysteresis: enter at 0.35, exit at 0.38. |
| 9 | P2 | Perf | `renderer/index.html` `drawMiniMap` | Minimap canvas redraw every frame even when the camera panel is closed. | Early-return when `camMap.offsetWidth === 0`. |
| 10 | P2 | Code quality | `services/agent-permissions.js:104` | Lexical declaration inside a `case` without braces. | Wrapped the `auto-safe` case in `{ }`. |
| 11 | P2 | Lint | `assets/react-runtime.js` | Vendored minified runtime trips `no-cond-assign`. | Added `assets/` to ESLint `ignorePatterns`. |
| 12 | P2 | Types | `ui/src/tokens.ts:22` | Numeric object keys (`0`, `1`, …) are invalid TS identifiers. | Quoted the keys. |
| 13 | P3 | Docs | repo root | No README / legal / i18n / audit / perf log. | `docs/AUDIT.md` + `docs/PERF_LOG.md` created; README/legal deferred to Phase F/G. |
| 14 | P3 | Perf | `renderer/index.html` startup | Interactive 618ms already under target; no change needed. | Baseline recorded in `docs/PERF_LOG.md`. |

## Out of scope for this pass (tracked)

- Signing/notarization: only `CSSMERR_TP_CERT_EXPIRED` identity available → user must supply Apple Developer ID cert + notarization creds.
- Cloud sync/auth (Supabase URL/anon key), billing (Whop keys), pricing/Mac App Store decision → user.
- MCP test coverage (`tests/unit/mcp.test.js` missing) → Phase C.
- Typing bar source vs. prebuilt bundle (`resources/typing-bar` is prebuilt) → Phase C tooling.
- Native window visual QA after perf changes → final step of this pass.

## Repro commands

- `npm run lint` (0 errors, 49 warnings)
- `npm run typecheck` (clean)
- `npm test` (158/158)
- Headless measurement: see `docs/PERF_LOG.md`.
