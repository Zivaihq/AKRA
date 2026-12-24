// renderer/widgets/sdk/index.js
// Widget SDK - Base classes and utilities for all widgets

export const WidgetSDK = {
  version: '1.0.0',
  
  // Widget lifecycle events
  events: {
    READY: 'widget:ready',
    STATE_CHANGE: 'widget:state-change',
    ERROR: 'widget:error',
    RESIZE: 'widget:resize',
    NOTIFY: 'widget:notify',
    ASK: 'widget:ask',
    OPEN: 'widget:open',
    TITLE_CHANGE: 'widget:title-change',
    LOD_CHANGE: 'widget:lod-change',
    PERMISSION_REQUEST: 'widget:permission-request',
  },

  // Post message to parent (board)
  send(type, payload = {}) {
    try {
      parent.postMessage({ type, payload }, '*');
    } catch (_) {}
  },

  // Ready signal
  ready(title = '') {
    this.send(this.events.READY, { title });
  },

  // State management
  state: {
    _cache: null,
    _listeners: new Set(),
    
    get() {
      return this._cache;
    },
    
    set(state) {
      this._cache = state;
      WidgetSDK.send('argon-widget:set-state', { state });
      this._listeners.forEach(fn => fn(state));
    },
    
    subscribe(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    },
  },

  // Resize widget
  resize(w, h) {
    this.send('argon-widget:resize', { w, h });
  },

  // Notify user
  notify(message) {
    this.send('argon-widget:notify', { message });
  },

  // Ask agent
  ask(prompt) {
    this.send('argon-widget:ask', { prompt });
  },

  // Open URL
  open(url) {
    this.send('argon-widget:open', { url });
  },

  // Request permission
  requestPermission(permission) {
    this.send(this.events.PERMISSION_REQUEST, { permission });
  },

  // LOD state
  setLOD(lod) {
    this.send(this.events.LOD_CHANGE, { lod });
  },

  // Bridge setup
  initBridge() {
    window.argon = {
      state: null,
      setState: (v) => this.send('argon-widget:set-state', { state: v }),
      resize: (w, h) => this.send('argon-widget:resize', { w, h }),
      notify: (m) => this.send('argon-widget:notify', { message: m }),
      ask: (p) => this.send('argon-widget:ask', { prompt: p }),
      open: (u) => this.send('argon-widget:open', { url: u }),
    };

    window.addEventListener('message', (e) => {
      const d = e.data || {};
      if (d.type !== 'argon-widget:state') return;
      this.state._cache = d.state;
      this._listeners.forEach(fn => fn(d.state));
      try {
        window.dispatchEvent(new CustomEvent('argon:state', { detail: d.state }));
      } catch (_) {}
    });

    this.send(this.events.READY, { title: document.title || '' });

    // Click handling for links
    document.addEventListener('click', (e) => {
      const a = e.target?.closest?.('a[href]');
      if (!a) return;
      const h = a.getAttribute('href') || '';
      if (!/^(https?:|mailto:)/i.test(h)) return;
      e.preventDefault();
      this.send('argon-widget:open', { url: a.href });
    }, true);

    // Title changes
    try {
      new MutationObserver(() => {
        this.send('argon-widget:title', { title: document.title || '' });
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) {}
  },
};

// Base Widget Class
export class BaseWidget {
  constructor(options = {}) {
    this.id = options.id;
    this.kind = options.kind;
    this.config = options.config || {};
    this.state = options.state || {};
    this.permissions = options.permissions || [];
    this.container = null;
    this.lod = false;
    this.destroyed = false;
  }

  async mount(container) {
    this.container = container;
    await this.onMount();
    this.setupLOD();
    this.setupErrorBoundary();
  }

  async onMount() {
    // Override in subclass
  }

  setupLOD() {
    window.addEventListener('message', (e) => {
      const d = e.data || {};
      if (d.type === 'argon-widget:lod') {
        this.lod = d.lod;
        this.onLODChange(d.lod);
      }
    });
  }

  onLODChange(lod) {
    // Override in subclass
  }

  setupErrorBoundary() {
    window.addEventListener('error', (e) => {
      if (e.target && e.target !== window && e.target.tagName && e.target.tagName !== 'SCRIPT') {
        return;
      }
      this.reportError(e.message || 'Script error', e.lineno, e.colno);
    }, true);

    window.addEventListener('unhandledrejection', (e) => {
      this.reportError('Unhandled promise rejection: ' + String(e.reason || ''), 0, 0);
    });
  }

  reportError(message, line = 0, column = 0) {
    WidgetSDK.send(WidgetSDK.events.ERROR, { message, line, column });
  }

  // State management
  getState() {
    return this.state;
  }

  setState(newState) {
    this.state = { ...this.state, ...newState };
    WidgetSDK.state.set(this.state);
    this.onStateChange(this.state);
  }

  onStateChange(state) {
    // Override in subclass
  }

  // Undo-safe state (for agent)
  getUndoableState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  restoreUndoableState(state) {
    this.state = state;
    WidgetSDK.state.set(this.state);
    this.onStateChange(this.state);
  }

  // LOD rendering
  renderLODCard() {
    return {
      title: this.config.name || this.kind,
      description: this.config.description || '',
      icon: this.config.icon,
      color: this.config.accent || 'blue',
      data: this.getLODData(),
    };
  }

  getLODData() {
    return {};
  }

  // Permissions
  async requestPermission(permission) {
    return new Promise((resolve) => {
      const handler = (e) => {
        const d = e.data || {};
        if (d.type === 'argon-widget:permission-response' && d.permission === permission) {
          window.removeEventListener('message', handler);
          resolve(d.granted);
        }
      };
      window.addEventListener('message', handler);
      WidgetSDK.requestPermission(permission);
      
      // Timeout after 30s
      setTimeout(() => {
        window.removeEventListener('message', handler);
        resolve(false);
      }, 30000);
    });
  }

  // Cleanup
  destroy() {
    this.destroyed = true;
    this.onDestroy();
  }

  onDestroy() {
    // Override in subclass
  }
}

// Widget Manifest Validator
export function validateManifest(manifest) {
  const required = ['id', 'name', 'version', 'author', 'description', 'icon', 'entry', 'defaultSize', 'lodCard', 'permissions', 'stateSchema'];
  const errors = [];
  
  for (const field of required) {
    if (!manifest[field]) {
      errors.push(`Missing required field: ${field}`);
    }
  }
  
  if (manifest.permissions && !Array.isArray(manifest.permissions)) {
    errors.push('permissions must be an array');
  }
  
  if (manifest.defaultSize && (!manifest.defaultSize.w || !manifest.defaultSize.h)) {
    errors.push('defaultSize must have w and h');
  }
  
  if (manifest.lodCard && (!manifest.lodCard.title || !manifest.lodCard.description)) {
    errors.push('lodCard must have title and description');
  }
  
  return {
    valid: errors.length === 0,
    errors,
  };
}

// Generate CSP from permissions
export function generateCSP(permissions) {
  const directives = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:', 'https:'],
    'connect-src': ["'self'"],
    'frame-src': ["'none'"],
    'media-src': ["'self'", 'blob:'],
  };
  
  for (const perm of permissions) {
    if (perm.startsWith('network:')) {
      const domain = perm.replace('network:', '');
      directives['connect-src'].push(domain);
      directives['img-src'].push(domain);
    }
  }
  
  return Object.entries(directives)
    .map(([key, values]) => `${key} ${values.join(' ')}`)
    .join('; ');
}

// Export for global use
if (typeof window !== 'undefined') {
  window.WidgetSDK = WidgetSDK;
  window.BaseWidget = BaseWidget;
  window.validateManifest = validateManifest;
  window.generateCSP = generateCSP;
}