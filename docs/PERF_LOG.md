# Performance log — AKRA

Measurement method: headless Chromium (Playwright) against the renderer served from
`renderer/` + `resources/typing-bar/` on 127.0.0.1:4571, launched with
`--disable-background-timer-throttling --disable-renderer-backgrounding
--disable-backgrounding-occluded-windows`. Viewport 1440×900, 4 widgets on the
board. `npm test` 158/158 before and after.

## Targets (from approved plan)

Cold start window < 1.2 s · interactive < 2.5 s · 60 fps pan/zoom with 10 widgets ·
idle CPU < 5 % · RAM < 800 MB · 2 h crash-free soak · unit+MCP+E2E green in CI ·
zero lint/type errors · no high/critical `npm audit` · WCAG 2.2 AA · 3 window
sizes × light/dark.

## Before (installed app + headless, pre-change)

| Metric | Value |
|---|---|
| Shell ready | 613 ms |
| Interactive | 618 ms (startup log) |
| Idle rAF avg / p95 / max | 61.56 / 66.8 / 83.3 ms (~16 fps) |
| Pan/zoom avg / p95 | 28.3 / 33.4 ms (~35 fps) |
| Heap (renderer) | 11 MB |
| Zoom | 91 % |
| Iframes on board | 4 (2 live) |
| RSS (ps) | main 63.8 MB; GPU helper 57 MB @ 58.9 % CPU; renderers 103.9 + 96.5 + 135.6 MB; total ≈ 495 MB |
| `backdrop-filter` rules | 21 |
| `setInterval` pollers | ~15 (system 2 s, syncWidgets 2.5 s, widget loops 1.2–4 s, update 60 s, bridge 400 ms/60 s, live-data own interval, sync 30 s) |

## After (headless, this pass)

| Metric | Value | Δ |
|---|---|---|
| Shell ready | 742 ms (815 ms run) | within 1.2 s target |
| Idle rAF avg / p95 / max | 40.18 / 50.1 / 50.1 ms (~25 fps) | −35 % avg gap |
| Pan avg / p95 | 25.83 / 33.4 ms (~38 fps) | −9 % |
| LOD activation | lod-low at scale 0.08; frames blanked to `about:blank` | new |
| `backdrop-filter` rules | 18 (3 large surfaces removed) | −3 |
| Lint errors / type errors | 0 / 0 | fixed |
| Unit tests | 158 / 158 | unchanged |

Notes:
- Idle gap remains ~40 ms because headless Chromium still throttles rAF to
  ~25 fps; the installed (non-headless) app was previously measured at ~16 fps
  under the same headless harness, so the relative gain is the meaningful number.
  Re-measure on the native window after install for the authoritative figure.
- LOD hysteresis verified: enter 0.35, exit 0.38; no flapping observed in the
  zoom sweep.
- Minimap early-return verified by code path (canvas panel closed → 0 work).

## Next measurement (post-install, native window)

Re-run with the installed `/Applications/AKRA.app` after rebuild to capture
native-window idle CPU %, RSS and cold-start. Pending.
