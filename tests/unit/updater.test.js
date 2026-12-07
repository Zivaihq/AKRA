// tests/unit/updater.test.js
// Rules behind the in-app "update from GitHub" button.

import { describe, expect, it } from 'vitest';
import updater from '../../services/updater.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

describe('checkout updater rules', () => {
  it('reads the tip of the tracked branch from git ls-remote', () => {
    expect(updater.parseLsRemote(`${A}\trefs/heads/production-ready\n`, 'production-ready')).toBe(A);
    expect(updater.parseLsRemote(`${A}\trefs/heads/premium-upgrade\n`, 'production-ready')).toBe(null);
    expect(updater.parseLsRemote('', 'production-ready')).toBe(null);
  });

  it('offers an update only when both commits are known and differ', () => {
    expect(updater.updateAvailable(A, B)).toBe(true);
    expect(updater.updateAvailable(A, A)).toBe(false);
    expect(updater.updateAvailable(null, B)).toBe(false);
    expect(updater.updateAvailable('not-a-sha', B)).toBe(false);
  });

  it('accepts only the AKRA GitHub remote', () => {
    expect(updater.repoUrlMatches('https://github.com/Zivaihq/AKRA.git')).toBe(true);
    expect(updater.repoUrlMatches('git@github.com:Zivaihq/AKRA.git')).toBe(true);
    expect(updater.repoUrlMatches('https://github.com/someone/AKRA.git')).toBe(false);
    expect(updater.repoUrlMatches('')).toBe(false);
  });

  it('prefers the branch the build came from', () => {
    expect(updater.branchFor(['production-ready', 'main'])).toBe('production-ready');
    expect(updater.branchFor(['HEAD', 'main'])).toBe('main');
    expect(updater.branchFor([])).toBe('production-ready');
  });

  it('looks in the likely checkouts without duplicates', () => {
    const list = updater.repoCandidates({
      buildRepoPath: '/repo',
      savedPath: '/repo',
      appPath: '/app',
      home: '/home/me',
    });
    expect(list[0]).toBe('/repo');
    expect(new Set(list).size).toBe(list.length);
    expect(list).toContain('/home/me/Downloads/WhiteboardApp');
  });
});
