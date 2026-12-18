# OpenWhispr (embedded client)

This directory vendors the built renderer of [OpenWhispr](https://github.com/OpenWhispr/openwhispr)
for AKRA's ARGON sidebar tab.

- Upstream: https://github.com/OpenWhispr/openwhispr
- Version: 1.12.7
- Commit: 493a8e32a8f8648bce5f501271eea65597931497
- License: MIT (see `LICENSE`)

`client/` is the unmodified Vite production build (`src/dist`) from the upstream tag.
`shim.js` is AKRA's browser bridge that provides a local `window.electronAPI`
implementation (notes, folders, spaces, settings) so the Control Panel runs in
an iframe without Electron's preload or a companion native process. It stores
notes in the iframe origin's `localStorage` and answers the cloud auth session
check locally.
