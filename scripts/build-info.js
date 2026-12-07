#!/usr/bin/env node
// scripts/build-info.js
// Stamps the commit, branch and checkout path into build-info.json so the
// running app can tell whether GitHub has moved past the build it is running.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

function git(args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

let commit = null;
let branch = null;
try {
  commit = git(['rev-parse', 'HEAD']);
} catch (_) {}
try {
  branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
} catch (_) {}

const info = {
  commit,
  branch,
  repoPath: root,
  builtAt: new Date().toISOString(),
};

fs.writeFileSync(path.join(root, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
console.log(`build-info: ${commit ? commit.slice(0, 7) : 'unknown'} on ${branch || 'unknown'} (${root})`);
