# Vault Setup Guide

## Overview
The AKRA vault provides secure storage for sensitive information using either:
1. **Local Keychain** (default) - Uses macOS Keychain via Electron's `safeStorage`
2. **Infisical** - External secrets management (cloud or self-hosted)

## Local Vault (Default)
- **No setup required** - Works out of the box
- **Encryption**: AES-256-GCM with key derived from machine ID
- **Storage**: Encrypted files in `<userData>/AKRA/vault/`
- **Keychain integration**: macOS Keychain protects the encryption key
- **Offline-first**: Works completely offline

## Infisical Integration

### Option 1: Infisical Cloud (Recommended)
1. Create account at https://infisical.com
2. Create a project and environment
3. Generate a Machine Identity:
   - Go to Project Settings → Machine Identities
   - Create new identity with "Secret Read/Write" permissions
   - Copy Client ID and Client Secret
4. In AKRA: Settings → Security → Vault → Configure Infisical
   - URL: `https://app.infisical.com` (or your custom domain)
   - Client ID: [from step 3]
   - Client Secret: [from step 3]
   - Project ID: [from project settings]
   - Environment: `dev` (or `prod`)

### Option 2: Self-Hosted Infisical
```bash
# Using Docker Compose
git clone https://github.com/Infisical/infisical.git
cd infisical
docker compose up -d
```
- Default: http://localhost:8080
- Follow cloud setup steps above with your self-hosted URL

## Migration Between Backends
AKRA supports seamless migration:
- **Local → Infisical**: All secrets uploaded, backend switched
- **Infisical → Local**: All secrets downloaded, backend switched
- Encryption maintained throughout

## Security Features
- **Touch ID/PIN gate** for Wallet widget
- **Auto-lock** after 15 minutes of inactivity
- **Reveal-on-hold** with 15s auto-hide
- **Clipboard auto-clear** after 30s
- **Audit logging** for all vault access
- **Agent access** requires per-use Touch ID approval

## Secret Types Stored
- API keys (OpenAI, Anthropic, Whop, etc.)
- OAuth refresh tokens
- Wallet credentials
- MCP bearer token
- Passwords and secure notes
- Cloud sync encryption keys

## Troubleshooting
| Issue | Solution |
|-------|----------|
| "Vault locked" | Click unlock in Settings → Security, authenticate with Touch ID |
| "Infisical auth failed" | Check Machine Identity credentials, ensure permissions |
| "Migration failed" | Ensure both backends accessible, check network |
| Secrets not syncing | Verify Infisical project/environment IDs match |

## Developer Notes
- Vault interface: `vault.get/set/delete/list(key, options)`
- Two backends implement same interface
- Encryption: `safeStorage.encryptString/decryptString` (Keychain-backed)
- Local key derivation: SHA-256(machine_id) → 256-bit key
- Infisical SDK: `@infisical/sdk` (not vendored, installed at runtime)