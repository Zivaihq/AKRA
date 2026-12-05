# Third-Party Licenses

This document tracks all third-party code vendored or bundled with AKRA, including licenses and attribution requirements.

## Bundled Runtimes

### Node.js (Agent Runtime)
- **Version**: 24.x (bundled in `resources/agent/`)
- **License**: MIT
- **Source**: https://nodejs.org/
- **Usage**: Bundled Node 24 runtime for agent execution via `ELECTRON_RUN_AS_NODE=1`
- **Attribution**: Node.js is a trademark of Joyent, Inc.

### JRE 17 (Wallet Add-on)
- **Version**: 17 (jlink-trimmed)
- **License**: GPL v2 with Classpath Exception
- **Source**: Eclipse Temurin / Adoptium
- **Usage**: Bundled in wallet add-on package (~150MB download)
- **Attribution**: OpenJDK is a trademark of Oracle

## Embedded Databases (Wallet)

### H2 Database (Wallet Profile)
- **Version**: 2.x
- **License**: MPL 2.0 / EPL 1.0
- **Source**: https://h2database.com/
- **Usage**: Embedded SQL database for wallet (replaces PostgreSQL)
- **Attribution**: H2 Database Engine

### Zonky Embedded Postgres (Alternative)
- **Version**: Latest
- **License**: BSD-3-Clause
- **Source**: https://github.com/zonkyio/embedded-postgres-binaries
- **Usage**: Optional embedded PostgreSQL for wallet if H2 profile not used

## Vendored Agent Code

### OpenMausBot
- **Repository**: https://github.com/.../OpenMausBot
- **License**: MIT (verify before vendoring)
- **Source**: Git subtree at `resources/agent/openmausbot/`
- **Usage**: Agent capabilities for web automation
- **Build**: Production dependencies installed at build time (`npm ci --production`)

## Frontend Libraries (CDN/Loaded)

### Monaco Editor
- **Version**: 0.45.0 (CDN)
- **License**: MIT
- **Source**: https://microsoft.github.io/monaco-editor/
- **Usage**: Terminal editor widget
- **CDN**: `https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs/loader.js`

### xterm.js
- **Version**: 5.3.0 (CDN)
- **License**: MIT
- **Source**: https://xtermjs.org/
- **Usage**: Terminal widget
- **CDN**: `https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.js`

### PDF.js
- **Version**: Latest (CDN)
- **License**: Apache-2.0
- **Source**: https://mozilla.github.io/pdf.js/
- **Usage**: PDF Reader widget annotations

### Readability (Mozilla)
- **Version**: Latest
- **License**: Apache-2.0
- **Source**: https://github.com/mozilla/readability
- **Usage**: Web Clipper widget article extraction

## Electron Ecosystem

### Electron
- **Version**: ^45.0.0
- **License**: MIT
- **Source**: https://electronjs.org/

### @modelcontextprotocol/sdk
- **Version**: ^1.32.2
- **License**: MIT
- **Source**: https://github.com/modelcontextprotocol/typescript-sdk

### express
- **Version**: ^4.21.2
- **License**: MIT
- **Source**: https://expressjs.com/

### preact
- **Version**: ^11.2.0
- **License**: MIT
- **Source**: https://preactjs.com/

### zod
- **Version**: ^4.6.7
- **License**: MIT
- **Source**: https://zod.dev/

## Development Dependencies

| Package | License | Purpose |
|---------|---------|---------|
| electron-builder | MIT | App packaging |
| vitest | MIT | Unit testing |
| @vitest/coverage-v8 | MIT | Code coverage |
| @playwright/test | Apache-2.0 | E2E testing |
| eslint | MIT | Linting |
| prettier | MIT | Formatting |
| typescript | Apache-2.0 | Type checking |

## License Compliance Checklist

- [ ] All MIT/BSD/Apache licenses include copyright notices in distributed app
- [ ] GPL-licensed code (H2) not statically linked with proprietary code
- [ ] LGPL/MPL libraries (if any) dynamically linked
- [ ] No AGPL code included
- [ ] All CDN resources loaded from trusted origins with SRI where possible
- [ ] Vendored agent code license verified compatible with app distribution
- [ ] Electron fuses enabled for hardened runtime

## Attribution in App

The following attribution is shown in Settings → About → Licenses:

```
AKRA includes software developed by:
- Node.js contributors (MIT)
- Electron contributors (MIT)
- Microsoft (Monaco Editor, MIT)
- xterm.js contributors (MIT)
- Mozilla (PDF.js, Readability - Apache-2.0)
- H2 Database (MPL 2.0 / EPL 1.0)
- OpenMausBot contributors (MIT)
- And many others listed in package.json dependencies

Full license texts available at: https://github.com/akra-org/app/blob/main/LICENSES.md
```

## Verification

Run `npm run license-check` to verify all dependencies have acceptable licenses:

```bash
npx license-checker --summary --onlyAllow 'MIT;Apache-2.0;BSD-3-Clause;BSD-2-Clause;MPL-2.0;EPL-1.0;ISC'
```

Any dependencies with other licenses must be reviewed and documented here.