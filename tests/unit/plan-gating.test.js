// tests/unit/plan-gating.test.js
// Unit tests for plan gating and feature limits

import { describe, it, expect, beforeEach } from 'vitest';

const PLANS = {
  free: {
    boards: 3,
    orbitStorageGb: 1,
    syncDevices: 1,
    syncEnabled: false,
    versionHistory: false,
    shareLinks: false,
    marketplacePublish: false,
    agentRunsPerDay: 50,
    collaboration: false,
  },
  ultra: {
    boards: -1,
    orbitStorageGb: 100,
    syncDevices: 10,
    syncEnabled: true,
    versionHistory: 30,
    shareLinks: true,
    marketplacePublish: true,
    agentRunsPerDay: -1,
    collaboration: 'cursors',
  },
};

function getPlanLimits(plan) {
  return PLANS[plan] || PLANS.free;
}

function requirePlan(userPlan, requiredFeature) {
  const limits = getPlanLimits(userPlan);
  
  switch (requiredFeature) {
    case 'cloud-sync':
      return limits.syncEnabled;
    case 'version-history':
      return limits.versionHistory !== false;
    case 'share-links':
      return limits.shareLinks;
    case 'marketplace-publish':
      return limits.marketplacePublish;
    case 'collaboration':
      return limits.collaboration !== false;
    case 'unlimited-boards':
      return limits.boards === -1;
    case 'extra-boards':
      return limits.boards === -1 || limits.boards > 3;
    default:
      return false;
  }
}

function checkLimit(userPlan, feature, currentUsage) {
  const limits = getPlanLimits(userPlan);
  const limit = limits[feature];
  
  if (limit === -1) return { allowed: true, remaining: Infinity };
  if (limit === false) return { allowed: false, remaining: 0 };
  
  return {
    allowed: currentUsage < limit,
    remaining: Math.max(0, limit - currentUsage),
    limit,
  };
}

function getUpgradeMessage(feature) {
  const messages = {
    'cloud-sync': 'Upgrade to ULTRA to sync boards across devices with end-to-end encryption.',
    'version-history': 'ULTRA includes 30 versions of history per board.',
    'share-links': 'Create read-only share links with ULTRA.',
    'marketplace-publish': 'Publish widgets to the marketplace with ULTRA.',
    'collaboration': 'Live collaboration cursors are an ULTRA feature.',
    'unlimited-boards': 'Free plan has a 3 board limit. ULTRA gives unlimited boards.',
    'extra-boards': 'You\'ve reached the 3 board limit. Upgrade to ULTRA for unlimited boards.',
  };
  return messages[feature] || 'This feature requires ULTRA.';
}

describe('Plan Gating', () => {
  describe('getPlanLimits', () => {
    it('should return free plan limits', () => {
      const limits = getPlanLimits('free');
      expect(limits.boards).toBe(3);
      expect(limits.syncEnabled).toBe(false);
      expect(limits.versionHistory).toBe(false);
      expect(limits.shareLinks).toBe(false);
      expect(limits.agentRunsPerDay).toBe(50);
    });

    it('should return ultra plan limits', () => {
      const limits = getPlanLimits('ultra');
      expect(limits.boards).toBe(-1);
      expect(limits.syncEnabled).toBe(true);
      expect(limits.versionHistory).toBe(30);
      expect(limits.shareLinks).toBe(true);
      expect(limits.agentRunsPerDay).toBe(-1);
    });

    it('should default to free for unknown plan', () => {
      const limits = getPlanLimits('unknown');
      expect(limits).toEqual(PLANS.free);
    });
  });

  describe('requirePlan', () => {
    it('should deny cloud-sync for free', () => {
      expect(requirePlan('free', 'cloud-sync')).toBe(false);
    });

    it('should allow cloud-sync for ultra', () => {
      expect(requirePlan('ultra', 'cloud-sync')).toBe(true);
    });

    it('should deny version-history for free', () => {
      expect(requirePlan('free', 'version-history')).toBe(false);
    });

    it('should allow version-history for ultra', () => {
      expect(requirePlan('ultra', 'version-history')).toBe(true);
    });

    it('should deny share-links for free', () => {
      expect(requirePlan('free', 'share-links')).toBe(false);
    });

    it('should allow share-links for ultra', () => {
      expect(requirePlan('ultra', 'share-links')).toBe(true);
    });

    it('should deny marketplace-publish for free', () => {
      expect(requirePlan('free', 'marketplace-publish')).toBe(false);
    });

    it('should allow marketplace-publish for ultra', () => {
      expect(requirePlan('ultra', 'marketplace-publish')).toBe(true);
    });

    it('should deny collaboration for free', () => {
      expect(requirePlan('free', 'collaboration')).toBe(false);
    });

    it('should allow collaboration for ultra', () => {
      expect(requirePlan('ultra', 'collaboration')).toBe(true);
    });

    it('should deny unlimited-boards for free', () => {
      expect(requirePlan('free', 'unlimited-boards')).toBe(false);
    });

    it('should allow unlimited-boards for ultra', () => {
      expect(requirePlan('ultra', 'unlimited-boards')).toBe(true);
    });

    it('should deny extra-boards for free', () => {
      expect(requirePlan('free', 'extra-boards')).toBe(false);
    });

    it('should allow extra-boards for ultra', () => {
      expect(requirePlan('ultra', 'extra-boards')).toBe(true);
    });
  });

  describe('checkLimit', () => {
    it('should allow unlimited for -1 limit', () => {
      const result = checkLimit('ultra', 'boards', 100);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(Infinity);
    });

    it('should deny for false limit', () => {
      const result = checkLimit('free', 'syncEnabled', 0);
      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
    });

    it('should allow within limit', () => {
      const result = checkLimit('free', 'boards', 2);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(1);
      expect(result.limit).toBe(3);
    });

    it('should deny at limit', () => {
      const result = checkLimit('free', 'boards', 3);
      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
    });

    it('should deny over limit', () => {
      const result = checkLimit('free', 'boards', 5);
      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
    });

    it('should allow agent runs within limit', () => {
      const result = checkLimit('free', 'agentRunsPerDay', 25);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(25);
    });

    it('should deny agent runs over limit', () => {
      const result = checkLimit('free', 'agentRunsPerDay', 60);
      expect(result.allowed).toBe(false);
    });

    it('should allow unlimited agent runs for ultra', () => {
      const result = checkLimit('ultra', 'agentRunsPerDay', 1000);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(Infinity);
    });
  });

  describe('getUpgradeMessage', () => {
    it('should return specific messages', () => {
      expect(getUpgradeMessage('cloud-sync')).toContain('ULTRA');
      expect(getUpgradeMessage('version-history')).toContain('30 versions');
      expect(getUpgradeMessage('share-links')).toContain('ULTRA');
      expect(getUpgradeMessage('marketplace-publish')).toContain('ULTRA');
      expect(getUpgradeMessage('collaboration')).toContain('ULTRA');
      expect(getUpgradeMessage('unlimited-boards')).toContain('3 board limit');
      expect(getUpgradeMessage('extra-boards')).toContain('3 board limit');
    });

    it('should return generic message for unknown feature', () => {
      expect(getUpgradeMessage('unknown')).toBe('This feature requires ULTRA.');
    });
  });
});