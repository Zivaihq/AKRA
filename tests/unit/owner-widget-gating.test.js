// tests/unit/owner-widget-gating.test.js
// Access & Billing is for the owner account (aamas1577@gmail.com) only.

import { describe, it, expect, beforeEach } from 'vitest';
import { isWidgetAllowedForCurrentUser, installWidget } from '../../renderer/widgets/registry.js';

const OWNER_EMAIL = 'aamas1577@gmail.com';

function signIn(account) {
  localStorage.setItem('argon:account:v1', JSON.stringify(account));
}

describe('owner-only widget gating', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('allows other widgets for every account', () => {
    signIn({ identifier: 'sam@example.com', role: 'member' });
    expect(isWidgetAllowedForCurrentUser('argon')).toBe(true);
    expect(isWidgetAllowedForCurrentUser('unified')).toBe(true);
  });

  it('allows Access & Billing for the owner email', () => {
    signIn({ email: OWNER_EMAIL, identifier: OWNER_EMAIL, role: 'owner' });
    expect(isWidgetAllowedForCurrentUser('access-control')).toBe(true);
  });

  it('hides Access & Billing for other signed-in accounts', () => {
    signIn({ email: 'rohil@klinhq.com', identifier: 'rohil@klinhq.com', role: 'member' });
    expect(isWidgetAllowedForCurrentUser('access-control')).toBe(false);
  });

  it('hides Access & Billing when no account is signed in', () => {
    expect(isWidgetAllowedForCurrentUser('access-control')).toBe(false);
  });

  it('rejects a stale owner role on a different email', () => {
    signIn({ email: 'rohil@klinhq.com', identifier: 'rohil@klinhq.com', role: 'owner' });
    expect(isWidgetAllowedForCurrentUser('access-control')).toBe(false);
  });

  it('rejects the owner email without the owner role', () => {
    signIn({ email: OWNER_EMAIL, identifier: OWNER_EMAIL, role: 'member' });
    expect(isWidgetAllowedForCurrentUser('access-control')).toBe(false);
  });

  it('refuses to install Access & Billing for another account', async () => {
    signIn({ identifier: 'sam@example.com', role: 'member' });
    await expect(installWidget({
      id: 'access-control',
      name: 'Access & Billing',
      version: '1.0.0',
      author: 'AKRA',
      entry: '/renderer/widgets/access-control/index.html',
      permissions: [],
    })).rejects.toThrow(/owner account/i);
  });
});
