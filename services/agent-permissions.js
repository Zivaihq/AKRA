// services/agent-permissions.js
// Agent permission system with approval modes and tool toggles

const fs = require('fs/promises');
const path = require('path');
const { EventEmitter } = require('events');

const PERMISSIONS_KEY = 'wb:v1:agent-permissions';

class AgentPermissions extends EventEmitter {
  constructor() {
    super();
    this.permissions = {
      // Tool access toggles
      tools: {
        computer: { enabled: false, approval: 'ask' },
        virtualDevices: { enabled: false, approval: 'ask' },
        wallet: { enabled: false, approval: 'ask' },
        boardWrite: { enabled: true, approval: 'ask' },
        boardRead: { enabled: true, approval: 'auto' },
        vault: { enabled: false, approval: 'ask' },
        network: { enabled: true, approval: 'auto' },
      },
      // Global approval mode
      approvalMode: 'ask', // 'ask' | 'auto-safe' | 'full-auto'
      // Destructive actions that always require approval
      alwaysAsk: ['delete', 'wallet', 'host-control', 'vault', 'mass-rearrange'],
      // Per-tool approval override
      toolApprovals: {},
    };
    this.pendingApprovals = new Map();
  }

  async load() {
    try {
      const stored = localStorage.getItem(PERMISSIONS_KEY);
      if (stored) {
        this.permissions = { ...this.permissions, ...JSON.parse(stored) };
      }
    } catch (_) {}
  }

  async save() {
    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(this.permissions));
    this.emit('changed', this.permissions);
  }

  getPermissions() {
    return { ...this.permissions };
  }

  // Tool access
  isToolEnabled(tool) {
    return this.permissions.tools[tool]?.enabled ?? false;
  }

  setToolEnabled(tool, enabled) {
    if (this.permissions.tools[tool]) {
      this.permissions.tools[tool].enabled = enabled;
      this.save();
    }
  }

  getToolApproval(tool) {
    return this.permissions.tools[tool]?.approval ?? 'ask';
  }

  setToolApproval(tool, approval) {
    if (this.permissions.tools[tool]) {
      this.permissions.tools[tool].approval = approval;
      this.save();
    }
  }

  // Global approval mode
  getApprovalMode() {
    return this.permissions.approvalMode;
  }

  setApprovalMode(mode) {
    if (['ask', 'auto-safe', 'full-auto'].includes(mode)) {
      this.permissions.approvalMode = mode;
      this.save();
    }
  }

  // Check if action requires approval
  requiresApproval(action, tool) {
    // Always ask for destructive actions
    if (this.permissions.alwaysAsk.includes(action)) {
      return true;
    }
    
    // Check tool-specific override
    const override = this.permissions.toolApprovals[`${tool}:${action}`];
    if (override !== undefined) return override;
    
    // Check global mode
    switch (this.permissions.approvalMode) {
      case 'full-auto':
        return false;
      case 'auto-safe': {
        // Auto-approve safe actions (read-only, non-destructive)
        const safeActions = ['read', 'search', 'move', 'resize', 'create'];
        return !safeActions.includes(action);
      }
      case 'ask':
      default:
        return true;
    }
  }

  // Request approval for an action
  async requestApproval(action, tool, details = {}) {
    const requestId = 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    
    if (!this.requiresApproval(action, tool)) {
      return { approved: true, requestId };
    }
    
    return new Promise((resolve) => {
      const request = {
        id: requestId,
        action,
        tool,
        details,
        timestamp: Date.now(),
        resolve,
      };
      
      this.pendingApprovals.set(requestId, request);
      
      // Emit to renderer for UI prompt
      this.emit('approval-requested', request);
      
      // Timeout after 60 seconds
      setTimeout(() => {
        if (this.pendingApprovals.has(requestId)) {
          this.pendingApprovals.delete(requestId);
          resolve({ approved: false, requestId, timedOut: true });
        }
      }, 60000);
    });
  }

  // Respond to approval request (from renderer UI)
  respondApproval(requestId, approved) {
    const request = this.pendingApprovals.get(requestId);
    if (request) {
      this.pendingApprovals.delete(requestId);
      request.resolve({ approved, requestId });
      this.emit('approval-resolved', { requestId, approved });
    }
  }

  // Get pending approvals
  getPendingApprovals() {
    return Array.from(this.pendingApprovals.values());
  }

  // Per-tool approval override
  setToolActionApproval(tool, action, approval) {
    this.permissions.toolApprovals[`${tool}:${action}`] = approval;
    this.save();
  }

  getToolActionApproval(tool, action) {
    return this.permissions.toolApprovals[`${tool}:${action}`];
  }

  // Reset to defaults
  reset() {
    this.permissions = {
      tools: {
        computer: { enabled: false, approval: 'ask' },
        virtualDevices: { enabled: false, approval: 'ask' },
        wallet: { enabled: false, approval: 'ask' },
        boardWrite: { enabled: true, approval: 'ask' },
        boardRead: { enabled: true, approval: 'auto' },
        vault: { enabled: false, approval: 'ask' },
        network: { enabled: true, approval: 'auto' },
      },
      approvalMode: 'ask',
      alwaysAsk: ['delete', 'wallet', 'host-control', 'vault', 'mass-rearrange'],
      toolApprovals: {},
    };
    this.save();
  }
}

// Plan-based feature gating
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
    boards: -1, // unlimited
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

// Export for use in renderer
if (typeof window !== 'undefined') {
  window.agentPermissions = new AgentPermissions();
  window.planGating = { getPlanLimits, requirePlan, checkLimit, getUpgradeMessage };
}

module.exports = { AgentPermissions, getPlanLimits, requirePlan, checkLimit, getUpgradeMessage, PLANS };