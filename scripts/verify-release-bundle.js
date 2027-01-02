#!/usr/bin/env node
// Verifies that a built AKRA.app contains AA's AKRA changes. A plain upstream
// OpenMausBot build must never be published as an AKRA release.
// Usage: node scripts/verify-release-bundle.js [dist/AKRA.app] [expected-version]
const fs = require('fs');
const path = require('path');

const appPath = path.resolve(process.argv[2] || 'dist/AKRA.app');
const expectedVersion = String(process.argv[3] || '').replace(/^v/i, '');
const res = path.join(appPath, 'Contents', 'Resources');
const app = path.join(res, 'app');
const failures = [];
let passed = 0;

function check(ok, label, detail) {
  if (ok) {
    passed += 1;
    console.log('  ok   ' + label);
  } else {
    failures.push(label + (detail ? ' (' + detail + ')' : ''));
    console.log('  FAIL ' + label + (detail ? ' (' + detail + ')' : ''));
  }
}

function read(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (_) { return null; }
}

function fileCheck(rel, label) {
  const full = path.join(app, rel);
  const ok = fs.existsSync(full);
  check(ok, label || ('file ' + rel), ok ? '' : 'missing ' + rel);
  return full;
}

function textCheck(rel, text, label) {
  const full = path.join(app, rel);
  const body = read(full);
  const ok = body !== null && body.includes(text);
  check(ok, label || (rel + ' has "' + text + '"'), ok ? '' : (body === null ? 'missing ' + rel : 'missing text "' + text + '" in ' + rel));
}

function countOf(body, text) {
  if (!body) return 0;
  return body.split(text).length - 1;
}

console.log('[verify-release-bundle] ' + appPath);
check(fs.existsSync(path.join(appPath, 'Contents', 'MacOS', 'AKRA')), 'native AKRA executable exists');
check(fs.existsSync(path.join(res, 'node')), 'bundled Node sidecar exists');

// Version stamped into Info.plist.
const plist = read(path.join(appPath, 'Contents', 'Info.plist')) || '';
const versionMatch = plist.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
const plistVersion = versionMatch ? versionMatch[1].trim() : '';
check(!!plistVersion, 'Info.plist has CFBundleShortVersionString');
if (expectedVersion) {
  check(plistVersion === expectedVersion, 'Info.plist version is ' + expectedVersion, 'found ' + (plistVersion || 'none'));
}

// 1. Desktop bridge: the board page talks to OpenMausBot through AKRA's host.
textCheck('renderer/board-react/native-widget-host.js', 'state.overlay.ogb', 'desktop bridge in native-widget-host.js');
textCheck('native/host-main.js', 'omb:pick-folder', 'desktop bridge channel omb:pick-folder');
textCheck('native/host-main.js', 'omb:export-diagnostics', 'desktop bridge channel omb:export-diagnostics');
textCheck('native/host-main.js', 'checkReleaseUpdate', 'GitHub Releases updater in host-main.js');

// 2. "This app" strings in the bundled OpenMausBot UI.
const assetsDir = path.join(app, 'vendor', 'openmausbot', 'dist', 'assets');
const assetFiles = fs.existsSync(assetsDir)
  ? fs.readdirSync(assetsDir).filter((name) => /\.(js|mjs)$/.test(name))
  : [];
let assetBody = '';
for (const name of assetFiles) assetBody += '\n' + (read(path.join(assetsDir, name)) || '');
check(assetFiles.length > 0, 'OpenMausBot UI assets are bundled', assetsDir);
check(assetBody.includes('Saved in this app'), 'OpenMausBot UI has "Saved in this app"');
check(assetBody.includes('This app'), 'OpenMausBot UI has "This app" strings');
check(assetBody.includes('Freebuff'), 'OpenMausBot UI has the Freebuff provider');

// 3. Freebuff provider and the t3 providers stack in the bundled server.
const server = read(path.join(app, 'vendor', 'openmausbot', 'dist-server', 'index.js'));
check(server !== null, 'OpenMausBot server bundle exists');
if (server !== null) {
  check(server.includes('Freebuff'), 'OpenMausBot server has the Freebuff provider');
  check(countOf(server, 'createProviderRoutes') >= 2, 'OpenMausBot server has the t3 provider routes', 'found ' + countOf(server, 'createProviderRoutes'));
  check(countOf(server, 'createCodingAgentRoutes') >= 2, 'OpenMausBot server has the t3 coding agent routes', 'found ' + countOf(server, 'createCodingAgentRoutes'));
  check(countOf(server, 'createCloudComputerRoutes') >= 2, 'OpenMausBot server has the t3 cloud computer routes', 'found ' + countOf(server, 'createCloudComputerRoutes'));
}
const freebuffAcp = path.join(app, 'vendor', 'openmausbot', 'dist-server', 'freebuff-acp');
check(fs.existsSync(freebuffAcp), 'Freebuff ACP bridge exists');

// 4. FreeLLMAPI router.
const freellm = fileCheck('vendor/freellmapi/server.mjs', 'FreeLLMAPI server exists');
check(fs.existsSync(path.join(app, 'vendor', 'freellmapi', 'client', 'index.html')), 'FreeLLMAPI client exists');
check(fs.existsSync(path.join(res, 'freellmapi-client', 'index.html')), 'FreeLLMAPI client is shipped in Resources');
const freellmService = fileCheck('services/freellmapi.js', 'FreeLLMAPI router service exists');
if (freellmService) {
  const body = read(freellmService) || '';
  check(body.includes('freellmapi') && /router/i.test(body), 'FreeLLMAPI router service has router code');
}
check(fs.existsSync(freellm), 'FreeLLMAPI server path is valid');

if (failures.length) {
  console.error('\n[verify-release-bundle] FAILED: ' + failures.length + ' check(s) failed. This bundle does not contain the AKRA changes:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\n[verify-release-bundle] OK: ' + passed + ' checks passed. Bundle contains the AKRA changes' + (expectedVersion ? ' (version ' + expectedVersion + ')' : '') + '.');
