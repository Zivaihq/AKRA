# Release Process

This document describes the release process for AKRA.

## Prerequisites

- macOS machine with Xcode Command Line Tools
- Apple Developer Account (for code signing + notarization)
- Supabase project configured
- Whop account configured
- GitHub repo with secrets configured

## Version Bumping

```bash
# Patch release (bug fixes)
npm version patch

# Minor release (new features)
npm version minor

# Major release (breaking changes)
npm version major
```

This updates `package.json` and creates a git tag.

## Local Build Test

```bash
# Install dependencies
npm ci

# Run tests
npm test
npm run test:e2e

# Build for current platform
npm run build
```

## Release Workflow (Automated)

The release is handled by GitHub Actions on tag push:

1. Push a version tag: `git push origin v1.2.3`
2. GitHub Actions workflow `.github/workflows/release.yml` runs:
   - Runs all tests
   - Builds macOS app (ARM64 + x64)
   - Creates GitHub Release with DMG artifacts
   - Publishes to GitHub Releases

## Manual Release (if needed)

```bash
# Ensure clean working directory
git status

# Build
npm run build

# Find the built DMG
ls dist/*.dmg

# Create release manually via GitHub UI or CLI
gh release create v1.2.3 dist/*.dmg --title "AKRA 1.2.3" --notes-file CHANGELOG.md
```

## Post-Release

1. Verify the release on GitHub Releases page
2. Test the DMG on a clean machine
3. Update the download page / website
4. Announce in release channels

## Rollback

If a critical bug is found:

1. Revert the tag: `git tag -d v1.2.3 && git push origin :refs/tags/v1.2.3`
2. Fix the bug
3. Re-release with patch version: `npm version patch && git push origin main --tags`

## Checklist

- [ ] All tests pass
- [ ] Build succeeds on macOS (ARM64 + x64)
- [ ] DMG installs and runs on clean machine
- [ ] Auto-updater works (test with previous version)
- [ ] Supabase migrations applied
- [ ] Whop webhook configured for new version
- [ ] Changelog updated
- [ ] Release notes written