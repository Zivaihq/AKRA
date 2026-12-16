# FreeLLMAPI (vendored engine)

This folder contains the upstream FreeLLMAPI server bundle and dashboard,
embedded in AKRA so the router starts hidden with the app and needs no
separate desktop app or server install.

- Source: https://github.com/tashfeenahmed/freellmapi (MIT)
- Version: desktop 0.16.74
- Commit: a6b9bccb847de9ba40741923688bd72d0656da7c
- `server.mjs` is `desktop/build/server.mjs` from `node desktop/scripts/bundle-server.mjs`
- `client/` is `client/dist` from `npm run build -w client`

Native runtime dependency: `better-sqlite3` (already in AKRA's package.json).
`sharp` is optional upstream and only used for image features; it is omitted.

## Data sharing with the FreeLLMAPI desktop app

If the standalone FreeLLMAPI Mac app has run on this machine, its data lives in
`~/Library/Application Support/FreeLLMAPI` (`freeapi.db`, `.encryption-key`).
AKRA's embedded engine uses those files in place, so provider keys, routing
profiles, settings, API keys and usage history are shared live with that app
and survive AKRA updates and reinstalls. On first boot with an existing desktop
database, AKRA makes a safety copy under
`~/Library/Application Support/ARGON/freellmapi/legacy-backup`.
