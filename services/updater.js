// services/updater.js
// Pure rules for the GitHub checkout updater. Kept free of Electron imports so
// the decision to show the update button can be unit tested.

const path = require('path');

const REPO_OWNER = 'Zivaihq';
const REPO_NAME = 'AKRA';
const FALLBACK_BRANCH = 'production-ready';
const FULL_SHA = /^[0-9a-f]{40}$/i;
const REPO_DIRS = [
  'Downloads/WhiteboardApp',
  'Documents/WhiteboardApp',
  'Developer/WhiteboardApp',
  'Projects/WhiteboardApp',
  'code/WhiteboardApp',
  'AKRA',
];

function normalizeSha(value) {
  const candidate = String(value || '').trim().split(/\s+/)[0];
  return FULL_SHA.test(candidate) ? candidate.toLowerCase() : null;
}

function shortSha(value) {
  return String(value || '').trim().slice(0, 7);
}

// git ls-remote prints "<sha>\trefs/heads/<branch>"; only the tracked branch
// counts, so a tag or another branch never looks like an update.
function parseLsRemote(output, branch) {
  const ref = 'refs/heads/' + String(branch || '').trim();
  for (const line of String(output || '').split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length === 2 && parts[1] === ref) return normalizeSha(parts[0]);
  }
  return null;
}

function updateAvailable(localSha, remoteSha) {
  const local = normalizeSha(localSha);
  const remote = normalizeSha(remoteSha);
  return !!(local && remote && local !== remote);
}

function branchFor(candidates) {
  for (const candidate of candidates || []) {
    const branch = String(candidate || '').trim();
    if (branch && branch !== 'HEAD' && /^[A-Za-z0-9._/-]+$/.test(branch)) return branch;
  }
  return FALLBACK_BRANCH;
}

function repoUrlMatches(remoteUrl) {
  return /github\.com[:/]zivaihq\/akra(?:\.git)?\/?$/i.test(String(remoteUrl || '').trim());
}

function repoCandidates({ buildRepoPath, savedPath, appPath, home } = {}) {
  const found = [];
  const add = (candidate) => {
    if (!candidate) return;
    const resolved = String(candidate);
    if (!found.includes(resolved)) found.push(resolved);
  };
  add(buildRepoPath);
  add(savedPath);
  add(appPath);
  if (home) for (const dir of REPO_DIRS) add(path.join(home, dir));
  return found;
}

const RELEASE_FEED_URL = 'https://github.com/Zivaihq/AKRA/releases/latest/download/latest.json';

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '');
}

function compareVersions(left, right) {
  const a = normalizeVersion(left).split('.').map((part) => parseInt(part, 10) || 0);
  const b = normalizeVersion(right).split('.').map((part) => parseInt(part, 10) || 0);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function newerVersion(remote, current) {
  const remoteVersion = normalizeVersion(remote);
  const currentVersion = normalizeVersion(current);
  if (!/^\d+(?:\.\d+)*$/.test(remoteVersion) || !/^\d+(?:\.\d+)*$/.test(currentVersion)) return false;
  return compareVersions(remoteVersion, currentVersion) > 0;
}

function releaseFeedUrl(env) {
  return String((env && env.AKRA_UPDATE_FEED_URL) || RELEASE_FEED_URL);
}

module.exports = {
  REPO_OWNER,
  REPO_NAME,
  FALLBACK_BRANCH,
  RELEASE_FEED_URL,
  branchFor,
  compareVersions,
  normalizeSha,
  normalizeVersion,
  newerVersion,
  parseLsRemote,
  repoCandidates,
  repoUrlMatches,
  releaseFeedUrl,
  shortSha,
  updateAvailable,
};
