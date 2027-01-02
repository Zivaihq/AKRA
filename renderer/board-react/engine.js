// React bundle board engine: camera, canvas, widget mounting and native host wiring.
export function initBoardEngine() {
  'use strict';

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  /* ============================================================
     TYPING BAR (exact build served on a dynamic local port)
     ============================================================ */
  const tbParams = new URLSearchParams(window.location.search);
  const tbPort = tbParams.get('tbport') || '54321';
  const tbWrap = document.getElementById('typing-bar-wrap');
  const tbFrame = tbWrap;
  // The typing bar runs in this same window, so messages go straight to window.
  function tbPost(message) {
    try { window.postMessage(message, '*'); } catch (_) {}
  }

  /* ============================================================
     SETTINGS (UI lives in the typing bar drawer, state kept here)
     ============================================================ */
  const SETTINGS_KEY = 'wb:v1:settings';
  const DEFAULT_SETTINGS = { sound: true, amber: true, model: 'flash' };

  let settings = { ...DEFAULT_SETTINGS };
  try {
    settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch (_) {}

  function persistSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {}
  }

  function sendConfig() {
        try {
      tbPost({
        type: 'tb-config',
        sound: !!settings.sound,
        amberCaret: !!settings.amber,
        model: settings.model || 'flash',
      }, '*');
    } catch (_) {}
  }

  // The drawer's controls post changes back here, so preferences survive a frame reload.
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'tb-settings') return;
    if (typeof d.sound === 'boolean') settings.sound = d.sound;
    if (typeof d.amberCaret === 'boolean') settings.amber = d.amberCaret;
    if (typeof d.model === 'string' && ['flash', 'pro', 'claude'].includes(d.model)) settings.model = d.model;
    persistSettings();
  });

  function bootBarLink() {
    sendConfig();
  }
  if (document.readyState === 'complete') setTimeout(bootBarLink, 0);
  else window.addEventListener('load', () => setTimeout(bootBarLink, 0));

  /* ============================================================
     INFINITE CANVAS + WORLD CAMERA
     ============================================================ */
  const CONFIG = {
    background: '#ffffff',
    dotColor: 'rgba(0, 0, 0, 0.14)',
    gridBase: 30,
    minScale: 0.08,
    maxScale: 24,
    lodThreshold: 0.35,
    pinchSens: 0.01,
  };

  const camera = {
    scale: 1,
    x: 0,
    y: 0,
    screenToWorld(sx, sy) { return { x: (sx - this.x) / this.scale, y: (sy - this.y) / this.scale }; },
    worldToScreen(wx, wy) { return { x: wx * this.scale + this.x, y: wy * this.scale + this.y }; },
    zoomAt(sx, sy, factor) {
      const target = clamp(this.scale * factor, CONFIG.minScale, CONFIG.maxScale);
      const applied = target / this.scale;
      if (applied === 1) return false;
      this.x = sx - (sx - this.x) * applied;
      this.y = sy - (sy - this.y) * applied;
      this.scale = target;
      return true;
    },
    getState() {
      return { x: this.x, y: this.y, scale: this.scale };
    },
    setState(next) {
      if (!next) return;
      if (Number.isFinite(next.scale)) this.scale = clamp(next.scale, CONFIG.minScale, CONFIG.maxScale);
      if (Number.isFinite(next.x)) this.x = next.x;
      if (Number.isFinite(next.y)) this.y = next.y;
      syncZoomTarget();
      requestRender();
      saveCamera();
    },
    // Centre a world point on screen at the requested scale.
    centerOn(wx, wy, scale) {
      const s = clamp(Number(scale) || this.scale, CONFIG.minScale, CONFIG.maxScale);
      this.scale = s;
      this.x = view.w / 2 - wx * s;
      this.y = view.h / 2 - wy * s;
      syncZoomTarget();
      requestRender();
      saveCamera();
    },
    // Animated camera move. Used by bookmarks, presentation and palette jumps.
    flyTo(wx, wy, scale, duration = 420) {
      const targetScale = clamp(Number(scale) || this.scale, CONFIG.minScale, CONFIG.maxScale);
      const targetX = view.w / 2 - wx * targetScale;
      const targetY = view.h / 2 - wy * targetScale;
      if (REDUCED_MOTION || !Number.isFinite(duration) || duration <= 0) {
        this.centerOn(wx, wy, targetScale);
        return;
      }
      const from = { x: this.x, y: this.y, scale: this.scale };
      const start = performance.now();
      const token = (this._flyToken = (this._flyToken || 0) + 1);
      cancelZoomEase();
      const step = (now) => {
        if (token !== this._flyToken) return;
        const p = Math.min(1, (now - start) / duration);
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        this.scale = from.scale + (targetScale - from.scale) * e;
        this.x = from.x + (targetX - from.x) * e;
        this.y = from.y + (targetY - from.y) * e;
        requestRender();
        if (p < 1) requestAnimationFrame(step);
        else { this.scale = targetScale; this.x = targetX; this.y = targetY; syncZoomTarget(); requestRender(); saveCamera(); }
      };
      requestAnimationFrame(step);
    },
    zoomTo(sx, sy, newScale) {
      const target = clamp(newScale, CONFIG.minScale, CONFIG.maxScale);
      return this.zoomAt(sx, sy, target / this.scale);
    },
    panBy(dx, dy) { this.x += dx; this.y += dy; },
  };

  const canvas = document.getElementById('board');
  const ctx = canvas.getContext('2d');

  // The canvas is opaque by default, which would hide a canvas background that
  // the theme paints in CSS (gradients, glass). Follow the theme: fill with the
  // theme colour for flat backgrounds, clear to transparent when CSS paints one.
  let boardFill = CONFIG.background;
  function refreshBoardFill() {
    try {
      const computed = getComputedStyle(canvas);
      const cssPaints = computed.backgroundImage && computed.backgroundImage !== 'none';
      const base = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      boardFill = cssPaints ? 'transparent' : base || CONFIG.background;
    } catch (_) {
      boardFill = CONFIG.background;
    }
    requestRender();
  }
  window.addEventListener('akra:theme-changed', () => setTimeout(refreshBoardFill, 0));
  const world = document.getElementById('world');
  const zoomPct = document.getElementById('zoomPct');
  const tlTip = document.getElementById('tlTip');

  const view = { w: 0, h: 0, dpr: 1, left: 0, top: 0 };
  let initialized = false;

  const CAMERA_KEY = 'wb:v1:camera';
  let hasSavedCamera = false;
  try {
    const c = JSON.parse(localStorage.getItem(CAMERA_KEY) || 'null');
    if (c && Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.scale)) {
      camera.x = c.x;
      camera.y = c.y;
      camera.scale = clamp(c.scale, CONFIG.minScale, CONFIG.maxScale);
      hasSavedCamera = true;
    }
  } catch (_) {}

  let cameraSaveTimer = 0;
  function saveCamera() {
    clearTimeout(cameraSaveTimer);
    cameraSaveTimer = setTimeout(() => {
      try {
        localStorage.setItem(CAMERA_KEY, JSON.stringify({ x: camera.x, y: camera.y, scale: camera.scale }));
      } catch (_) {}
    }, 180);
  }

  /* Eased zoom. Gestures move a *target* camera; each frame the real camera eases
     toward it, so zooming glides instead of stepping once per wheel event. */
  const REDUCED_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const ZOOM_EASE_MS = 80;      // approach time constant
  const ZOOM_SETTLE = 0.0015;   // settle when within 0.15% of the target

  const zoomTarget = { scale: camera.scale, x: camera.x, y: camera.y };
  const zoomEase = { ax: view.w / 2, ay: view.h / 2, raf: 0, last: 0, active: false };

  // The target camera changed outside the gesture path (fit, focus, minimap, drag):
  // adopt it as the new resting state.
  function syncZoomTarget() {
    zoomTarget.scale = camera.scale;
    zoomTarget.x = camera.x;
    zoomTarget.y = camera.y;
  }

  function cancelZoomEase() {
    if (zoomEase.raf) cancelAnimationFrame(zoomEase.raf);
    zoomEase.raf = 0;
    zoomEase.last = 0;
    zoomEase.active = false;
    syncZoomTarget();
  }

  function zoomEaseStep(now) {
    zoomEase.raf = 0;
    const dt = zoomEase.last ? Math.min(64, now - zoomEase.last) : 16;
    zoomEase.last = now;

    const k = 1 - Math.exp(-dt / ZOOM_EASE_MS);
    let next = camera.scale + (zoomTarget.scale - camera.scale) * k;
    if (Math.abs(zoomTarget.scale - next) <= zoomTarget.scale * ZOOM_SETTLE) next = zoomTarget.scale;

    // Keep the screen point the gesture is centred on fixed. Its world point comes
    // from the target camera, so the settled frame matches an instant zoom exactly.
    const wx = (zoomEase.ax - zoomTarget.x) / zoomTarget.scale;
    const wy = (zoomEase.ay - zoomTarget.y) / zoomTarget.scale;
    camera.scale = next;
    camera.x = zoomEase.ax - wx * next;
    camera.y = zoomEase.ay - wy * next;

    requestRender();
    saveCamera();

    if (next === zoomTarget.scale) {
      zoomEase.active = false;
      zoomEase.last = 0;
      return;
    }
    zoomEase.raf = requestAnimationFrame(zoomEaseStep);
  }

  // Zoom to an absolute scale, keeping the world point under (sx, sy) in place.
  function smoothZoomTo(scale, sx, sy) {
    if (!zoomEase.active) syncZoomTarget();
    const from = zoomTarget.scale;
    const next = clamp(scale, CONFIG.minScale, CONFIG.maxScale);
    zoomEase.ax = sx;
    zoomEase.ay = sy;
    if (next === from) return;
    zoomTarget.x = sx - (sx - zoomTarget.x) * (next / from);
    zoomTarget.y = sy - (sy - zoomTarget.y) * (next / from);
    zoomTarget.scale = next;

    if (REDUCED_MOTION) {
      camera.scale = zoomTarget.scale;
      camera.x = zoomTarget.x;
      camera.y = zoomTarget.y;
      requestRender();
      saveCamera();
      return;
    }
    if (!zoomEase.active) {
      zoomEase.active = true;
      zoomEase.last = 0;
      zoomEase.raf = requestAnimationFrame(zoomEaseStep);
    }
  }

  function smoothZoomBy(factor, sx, sy) {
    smoothZoomTo(zoomTarget.scale * factor, sx, sy);
  }

  function resize() {
    view.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    view.w = window.innerWidth;
    view.h = window.innerHeight;

    canvas.width = Math.max(1, Math.round(view.w * view.dpr));
    canvas.height = Math.max(1, Math.round(view.h * view.dpr));
    canvas.style.width = view.w + 'px';
    canvas.style.height = view.h + 'px';

    const r = canvas.getBoundingClientRect();
    view.left = r.left;
    view.top = r.top;

    if (!initialized) {
      initialized = true;
      if (!hasSavedCamera) {
        camera.x = view.w / 2;
        camera.y = view.h / 2;
      }
    }
    requestRender();
  }

  const screenPos = (e) => ({ x: e.clientX - view.left, y: e.clientY - view.top });

  let renderQueued = false;
  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  }

  function hideTip() {
    tlTip.style.display = 'none';
  }

  function render() {
    const dpr = view.dpr;
    const s = camera.scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (boardFill !== 'transparent') {
      ctx.fillStyle = boardFill;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    world.style.transform = 'translate(' + camera.x + 'px, ' + camera.y + 'px) scale(' + s + ')';
    try { window.dispatchEvent(new CustomEvent('akra:camera-changed')); } catch (_) {}
    // LOD cards keep their type readable at low zoom: size them in inverse
    // camera units, capped so a 5% view does not draw a huge card.
    if (lodActive) world.style.setProperty('--lod-k', String(Math.max(1, Math.min(1 / s, 4))));
    zoomPct.textContent = Math.round(s * 100) + '%';
    drawMiniMap();
    syncNameBadges();
    hideTip();

    // LOD: below the threshold, widgets render as static cards and their live
    // content is unloaded. Hysteresis (enter 35%, exit 38%) stops a camera that
    // is easing around the threshold from tearing frames down and rebuilding
    // them on consecutive frames.
    const lodEnter = CONFIG.lodThreshold || 0.35;
    const lodExit = lodEnter + 0.03;
    if (!lodActive && s < lodEnter) {
      lodActive = true;
      world.classList.add('lod-low');
      applyLodState();
    } else if (lodActive && s >= lodExit) {
      lodActive = false;
      world.classList.remove('lod-low');
      clearLodState();
    }
  }

  /* ============================================================
     WORLD OBJECTS: drag, resize, persistence
     ============================================================ */
  const OBJECT_KEY = 'wb:v1:objects';
  const GRID = CONFIG.gridBase;
  const snapGrid = (v) => Math.round(v / GRID) * GRID;
  // One universal floor: every widget can be resized to any practical size.
  // Contents adapt (reflow / scroll / hide secondary chrome) instead of the
  // board refusing the resize.
  const MIN_W = 64;
  const MIN_H = 48;
  const clampSize = (w, h) => [Math.max(MIN_W, w), Math.max(MIN_H, h)];

  const SUGGESTION_ICONS = {
    sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15z"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    refresh: '<path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  };

  const SUGGESTIONS = [
    { title: 'Summarize', tag: 'Quick', desc: 'Extract key takeaways & action items', accent: 'amber', icon: 'sparkles', prompt: 'Summarize key points from my open notes and active workspace' },
    { title: 'Review Code', tag: 'Dev', desc: 'Analyze types & complexity', accent: 'sky', icon: 'code', prompt: 'Audit current TypeScript component for performance and edge cases' },
    { title: 'Draft Memo', tag: 'Write', desc: 'Polite & crisp brief', accent: 'emerald', icon: 'chat', prompt: 'Draft an executive briefing on this week’s product sprint goals' },
    { title: 'Deep Research', tag: 'Explore', desc: 'Web sources & references', accent: 'violet', icon: 'compass', prompt: 'Research best practices for zero-latency glassmorphic UI architecture' },
    { title: 'Explain Schema', tag: 'Code', desc: 'System logic breakdown', accent: 'blue', icon: 'code', prompt: 'Walk through the state machine and data flow of this application' },
    { title: 'Refine Tone', tag: 'Text', desc: 'Elevate style & brevity', accent: 'rose', icon: 'sparkles', prompt: 'Rewrite the following text to sound punchy, professional, and clear' },
    { title: 'Standup Notes', tag: 'Voice', desc: 'Quick 60-second recap', accent: 'teal', icon: 'mic', prompt: 'Generate bulleted status talking points for daily standup meeting' },
    { title: 'Security Audit', tag: 'Check', desc: 'Inspect credentials & risk', accent: 'amber', icon: 'shield', prompt: 'Check codebase for exposed tokens or unsafe runtime evaluations' },
    { title: 'Refactor', tag: 'Code', desc: 'Improve component structure', accent: 'emerald', icon: 'code', prompt: 'Propose refactoring for better readability in this file' },
    { title: 'Debug', tag: 'Fix', desc: 'Build analysis', accent: 'rose', icon: 'refresh', prompt: 'Analyze recent build logs and identify potential bottlenecks' },
    { title: 'Docstring', tag: 'Docs', desc: 'Add documentation', accent: 'sky', icon: 'chat', prompt: 'Add JSDoc comments to all exported functions in this file' },
    { title: 'Analyze UI', tag: 'Style', desc: 'Accessibility check', accent: 'violet', icon: 'sparkles', prompt: 'Suggest color palette adjustments for better contrast and accessibility' },
  ];

  const DEFAULTS = [
    
    { id: 'rakazo', x: 1600, y: 800, w: 1000, h: 760, minW: 600, minH: 460 },
  ];

  const suggGrid = document.getElementById('suggGrid');
  if (suggGrid) {
    SUGGESTIONS.forEach((item) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'sugg';
      el.dataset.accent = item.accent;
      el.dataset.prompt = item.prompt;
      el.setAttribute('aria-label', item.title + ' — ' + item.desc);
      el.innerHTML =
        '<span class="sugg-inner">' +
          '<span class="sugg-top">' +
            '<span class="sugg-ico"><svg class="icon" viewBox="0 0 24 24">' + SUGGESTION_ICONS[item.icon] + '</svg></span>' +
            '<span class="sugg-tag">' + item.tag + '</span>' +
          '</span>' +
          '<span class="sugg-title">' + item.title + '</span>' +
          '<span class="sugg-desc">' + item.desc + '</span>' +
        '</span>';
      el.addEventListener('click', () => triggerSuggestion(el));
      suggGrid.appendChild(el);
    });
  }

  const byId = {};
  const state = {};
  DEFAULTS.forEach((d, i) => {
    byId[d.id] = d;
    state[d.id] = { x: d.x, y: d.y, w: d.w, h: d.h, z: i + 1 };
  });

  // Bumping this drops stale geometry from older layouts (suggestions used to be
  // individual canvas tiles, so their saved positions no longer apply) and
  // refits once so a newly added panel is on screen.
  const LAYOUT_VERSION_KEY = 'wb:v1:layoutVersion';
  const LAYOUT_VERSION = '4';
  let savedLayoutVersion = '';
  try { savedLayoutVersion = localStorage.getItem(LAYOUT_VERSION_KEY) || ''; } catch (_) {}

  let needsInitialFit = false;
  let savedGeometry = {};
  try {
    const saved = JSON.parse(localStorage.getItem(OBJECT_KEY) || '{}');
    savedGeometry = saved && typeof saved === 'object' ? saved : {};
    const staleLayout = savedLayoutVersion !== LAYOUT_VERSION;
    needsInitialFit = staleLayout || !saved.system || !saved.suggestions;
    Object.keys(state).forEach((id) => {
      const s = saved[id];
      if (!s) return;
      if (staleLayout && id === 'suggestions') return;
      if (Number.isFinite(s.x)) state[id].x = snapGrid(s.x);
      if (Number.isFinite(s.y)) state[id].y = snapGrid(s.y);
      if (Number.isFinite(s.w)) state[id].w = Math.max(MIN_W, snapGrid(s.w));
      if (Number.isFinite(s.h)) state[id].h = Math.max(MIN_H, snapGrid(s.h));
      if (Number.isFinite(s.z)) state[id].z = s.z;
    });
  } catch (_) { needsInitialFit = true; }
  try { localStorage.setItem(LAYOUT_VERSION_KEY, LAYOUT_VERSION); } catch (_) {}

  let boardSaveTimer = 0;
  function saveBoard() {
    clearTimeout(boardSaveTimer);
    boardSaveTimer = setTimeout(() => {
      try { localStorage.setItem(OBJECT_KEY, JSON.stringify(state)); } catch (_) {}
    }, 180);
  }

  let zTop = 1;
  Object.keys(state).forEach((id) => { zTop = Math.max(zTop, state[id].z); });

  // Only top-level canvas widgets participate in geometry/drag handling.
  // Nested panels (e.g. the orbit catalog) are positioned by their parent.
  const objectEls = Array.from(document.querySelectorAll('#world > .obj'));
  const measureEl = document.getElementById('measure');
  let selectedEl = null;

  function applyObject(target) {
    const el = typeof target === 'string' ? document.getElementById(target) : target;
    if (!el) return;
    const id = el.dataset.id;
    const s = state[id];
    if (!s) return;
    el.style.left = s.x + 'px';
    el.style.top = s.y + 'px';
    el.style.width = s.w + 'px';
    el.style.height = s.h + 'px';
    el.style.zIndex = String(s.z);
    positionNameBadge(el);
  }

  // Recreate a note/widget from a history payload without emitting a new action.
  function restoreHistorical(p) {
    if (!p || !p.id) return false;
    const kind = p.kind;
    const data = p.data || {};
    if (kind === 'note') {
      if (notes[p.id]) return true;
      const note = data.note || data;
      return !!createNote(note.text, note.color, {
        id: p.id,
        title: note.title,
        x: p.x ?? p.previousState?.x ?? note.x,
        y: p.y ?? p.previousState?.y ?? note.y,
        w: p.w ?? p.previousState?.w ?? note.w,
        h: p.h ?? p.previousState?.h ?? note.h,
        skipAction: true,
      });
    }
    if (kind === 'widget') {
      if (widgets[p.id]) return true;
      const w = data.widget || data;
      return !!createWidget({
        id: p.id,
        kind: w.kind,
        name: w.name,
        url: w.url,
        html: w.html,
        pageId: w.pageId,
        widgetId: w.widgetId,
        accent: w.accent,
        native: w.native,
        x: p.x ?? p.previousState?.x ?? w.x,
        y: p.y ?? p.previousState?.y ?? w.y,
        w: p.w ?? p.previousState?.w ?? w.w,
        h: p.h ?? p.previousState?.h ?? w.h,
        skipAction: true,
      });
    }
    if (kind === 'frame') {
      return !!(window.framesModule && window.framesModule.restoreFrame && window.framesModule.restoreFrame(data.frame || data));
    }
    if (kind === 'hidden') {
      return restoreObject(p.id);
    }
    return false;
  }

  function removeHistorical(p) {
    if (!p || !p.id) return false;
    if (notes[p.id]) return deleteNote(p.id, { skipAction: true });
    if (widgets[p.id]) return deleteWidget(p.id, { skipAction: true });
    if (p.kind === 'hidden' || (window.AKRA && window.AKRA.getHiddenIds && window.AKRA.getHiddenIds().includes(p.id))) {
      return removeObject(p.id, { skipAction: true });
    }
    if (window.framesModule && window.framesModule.getFrame && window.framesModule.getFrame(p.id)) {
      return window.framesModule.removeFrameSilent(p.id);
    }
    return false;
  }

  // Apply silently — used when a history entry moves an object.
  function setHistoryGeometry(id, next) {
    if (state[id]) {
      const s = state[id];
      if (Number.isFinite(next.x)) s.x = snapGrid(next.x);
      if (Number.isFinite(next.y)) s.y = snapGrid(next.y);
      if (Number.isFinite(next.w)) s.w = Math.max(MIN_W, snapGrid(next.w));
      if (Number.isFinite(next.h)) s.h = Math.max(MIN_H, snapGrid(next.h));
      applyObject(id);
      return true;
    }
    if (window.framesModule && window.framesModule.getFrame && window.framesModule.getFrame(id)) {
      window.framesModule.applyFrameGeometry(id, next);
      return true;
    }
    return false;
  }

  // Apply a history entry (or its inverse) to the live board. The action
  // stack records intent; this is the single place that mutates state.
  function applyHistoryAction(action) {
    if (!action || !action.payload) return;
    const p = action.payload;
    const type = action.type;
    const id = p.id || p.frameId;

    // Drawing actions carry their own payloads and are restored by the drawing
    // module, including the CREATE/DELETE inverses of shapes and strokes.
    if ((type === 'create' || type === 'delete') && p.kind === 'drawing') {
      window.drawingModule?.applyHistory?.(action);
      return;
    }
    if (String(type).startsWith('draw-')) {
      window.drawingModule?.applyHistory?.(action);
      return;
    }

    if (type === 'move' || type === 'resize' || type === 'frame-change') {
      const next = p.current || p.previous;
      if (id && next && setHistoryGeometry(id, next)) {
        saveBoard();
        drawMiniMap();
      }
      return;
    }

    if (type === 'create') {
      restoreHistorical(p);
      saveBoard();
      drawMiniMap();
      return;
    }

    if (type === 'delete') {
      removeHistorical(p);
      saveBoard();
      drawMiniMap();
      return;
    }

    if (type === 'note-edit' || type === 'note-color') {
      const note = notes[id];
      if (!note) return;
      const current = p.current;
      if (type === 'note-edit' && typeof current === 'string') {
        note.text = current;
        const holder = document.getElementById(id)?.querySelector('.note-body');
        if (holder) holder.innerHTML = noteBodyHtml(note.text, note.color);
      } else if (type === 'note-color' && typeof current === 'string' && NOTE_COLORS[current]) {
        note.color = current;
        const holder = document.getElementById(id)?.querySelector('.note-body');
        if (holder) holder.innerHTML = noteBodyHtml(note.text, note.color);
      }
      saveNotes();
      saveBoard();
      return;
    }

    if (type === 'rename' || type === 'widget-update') {
      const current = p.current;
      if (notes[id] && typeof current === 'string') {
        notes[id].title = current;
        const node = document.getElementById(id)?.querySelector('.panel-title');
        if (node) node.textContent = current;
        saveNotes();
      } else if (widgets[id] && current && typeof current === 'object') {
        Object.assign(widgets[id], current);
        saveWidgets();
      }
      return;
    }

    if (type === 'group' || type === 'ungroup') {
      window.selectionModule?.applyHistory?.(action);
      return;
    }

    if (type === 'frame-create' || type === 'frame-update' || type === 'frame-delete' || type === 'frame-collapse') {
      window.framesModule?.applyHistory?.(action);
      saveBoard();
      drawMiniMap();
      return;
    }

    if (type === 'z-order') {
      const next = p.current || p.previous;
      if (state[id] && next && Number.isFinite(next.z)) {
        state[id].z = next.z;
        applyObject(id);
        saveBoard();
      }
      return;
    }
  }
  window.AKRA_APPLY_HISTORY = applyHistoryAction;

  // Keeps one widget's name label glued to its top edge while it moves or resizes.
  function positionNameBadge(el) {
    const id = el.dataset.id;
    const s = state[id];
    if (!s) return;
    const badge = nameBadgeFor(el);
    const label = badge.querySelector('.obj-name-text');
    if (label) label.textContent = objectTitle(id);
    badge.style.left = s.x + 'px';
    badge.style.top = (s.y - 8) + 'px';
    // Share the widget's stacking level instead of floating every label above
    // the whole board, so one widget's name can never draw over another widget.
    badge.style.zIndex = String(s.z || 0);
  }

  // Every widget keeps its name visible. The label lives in world space, so it
  // pans, zooms and reflows with the board instead of floating over the canvas.
  const nameBadges = new Map();
  // Declared before the first badge sync: name badges read it to decide
  // whether a widget is a user-created widget.
  const widgets = {};
  const worldEl = document.getElementById('world');

  function nameBadgeFor(el) {
    const id = el.dataset.id;
    let badge = nameBadges.get(id);
    if (badge) return badge;
    badge = document.createElement('div');
    badge.className = 'obj-name';
    badge.dataset.for = id;
    const label = document.createElement('span');
    label.className = 'obj-name-text';
    badge.appendChild(label);
    // Every widget keeps its controls beside its name: reload and close live
    // here for all widgets, and native service widgets also hand over their
    // Start/Stop/status controls through template[data-w-actions].
    const source = el.querySelector('template[data-w-actions]');
    const objectId = el.dataset.id;
    const isUserWidget = !!widgets[objectId];
    const isBuiltin = objectId === 'rakazo';
    const isNote = el.classList.contains('panel-note');
    const canReload = isUserWidget || isBuiltin;
    const canClose = isUserWidget || isBuiltin || isNote;
    const canPopout = isUserWidget || isBuiltin;
    if (source || canReload || canClose || canPopout) {
      const actions = document.createElement('span');
      actions.className = 'obj-name-actions';
      if (source) actions.appendChild(source.content.cloneNode(true));
      if (canPopout) {
        const popout = document.createElement('button');
        popout.type = 'button';
        popout.className = 'n-icon';
        popout.dataset.wPopout = '';
        popout.title = 'Open as separate app';
        popout.setAttribute('aria-label', 'Open ' + (isBuiltin ? 'ARGON' : objectTitle(objectId)) + ' as a separate app');
        popout.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>';
        actions.appendChild(popout);
      }
      if (canReload) {
        const reload = document.createElement('button');
        reload.type = 'button';
        reload.className = 'n-icon';
        reload.dataset.wReload = '';
        reload.title = 'Reload';
        reload.setAttribute('aria-label', 'Reload ' + objectTitle(objectId));
        reload.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
        actions.appendChild(reload);
      }
      if (canClose) {
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'n-icon';
        close.dataset.wClose = '';
        close.title = 'Close';
        close.setAttribute('aria-label', 'Close ' + objectTitle(objectId));
        close.textContent = '✕';
        actions.appendChild(close);
      }
      badge.classList.add('has-actions');
      for (const type of ['pointerdown', 'click', 'dblclick']) {
        actions.addEventListener(type, (e) => e.stopPropagation());
      }
      badge.appendChild(actions);
    }
    badge.addEventListener('pointerenter', () => el.classList.add('name-hover'));
    badge.addEventListener('pointerleave', () => el.classList.remove('name-hover'));

    // Clicking a widget's name moves that widget. A 3 px threshold keeps a
    // plain click as a selection, and the layout lock leaves everything put.
    let dragPointer = null;
    let dragX = 0;
    let dragY = 0;
    let dragOrigin = null;
    let dragMoved = false;

    badge.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      selectObject(el);
      bringToFront(el);
      if (layoutLocked) return;
      const s = state[id];
      if (!s) return;
      dragPointer = e.pointerId;
      dragX = e.clientX;
      dragY = e.clientY;
      dragOrigin = { x: s.x, y: s.y };
      dragMoved = false;
      try { badge.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });

    badge.addEventListener('pointermove', (e) => {
      if (dragPointer === null || e.pointerId !== dragPointer || !dragOrigin) return;
      const dx = e.clientX - dragX;
      const dy = e.clientY - dragY;
      if (!dragMoved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      dragMoved = true;
      badge.classList.add('dragging');
      const s = state[id];
      if (!s) return;
      s.x = snapGrid(dragOrigin.x + dx / camera.scale);
      s.y = snapGrid(dragOrigin.y + dy / camera.scale);
      el.style.left = s.x + 'px';
      el.style.top = s.y + 'px';
      positionNameBadge(el);
      showMeasure(el);
      drawMiniMap();
      e.preventDefault();
      e.stopPropagation();
    });

    function endBadgeDrag(e) {
      if (dragPointer === null || e.pointerId !== dragPointer) return;
      dragPointer = null;
      dragOrigin = null;
      badge.classList.remove('dragging');
      try { badge.releasePointerCapture(e.pointerId); } catch (_) {}
      if (dragMoved) saveBoard();
      dragMoved = false;
      e.preventDefault();
      e.stopPropagation();
    }

    badge.addEventListener('pointerup', endBadgeDrag);
    badge.addEventListener('pointercancel', endBadgeDrag);
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      selectObject(el);
      bringToFront(el);
    });
    worldEl.appendChild(badge);
    nameBadges.set(id, badge);
    return badge;
  }

  function positionMeasure(el) {
    syncNameBadges();
  }

  function showMeasure(el) {
    if (!el) return;
    syncNameBadges();
  }

  function hideMeasure() {
    measureEl.classList.remove('on');
  }

  function syncNameBadges() {
    const live = new Set();
    objectEls.forEach((el) => {
      const id = el.dataset.id;
      const s = state[id];
      if (!el.isConnected || !s) return;
      live.add(id);
      positionNameBadge(el);
    });
    nameBadges.forEach((badge, id) => {
      if (live.has(id)) return;
      badge.remove();
      nameBadges.delete(id);
    });
  }

  function selectObject(el, additive = false) {
    if (!el) return;
    selectedEl = el;
    objectEls.forEach((o) => {
      const badge = nameBadges.get(o.dataset.id);
      if (badge) badge.classList.toggle('current', o === el);
    });
    if (window.selectionModule && el.dataset && el.dataset.id) {
      if (additive) window.selectionModule.toggleSelection(el.dataset.id);
      else window.selectionModule.selectObject(el.dataset.id);
    } else {
      objectEls.forEach((o) => o.classList.toggle('selected', o === el));
    }
    showMeasure(el);
    drawMiniMap();
  }
  function clearSelection() {
    selectedEl = null;
    objectEls.forEach((o) => {
      o.classList.remove('selected');
      const badge = nameBadges.get(o.dataset.id);
      if (badge) badge.classList.remove('current');
    });
    if (window.selectionModule) window.selectionModule.clearSelection();
    hideMeasure();
    drawMiniMap();
  }

  function bringToFront(el) {
    const s = state[el.dataset.id];
    if (!s) return;
    const previousZ = s.z;
    zTop += 1;
    s.z = zTop;
    el.style.zIndex = String(zTop);
    if (window.actionsModule && previousZ !== zTop) {
      window.actionsModule.dispatch({
        type: window.actionsModule.ActionType.Z_ORDER,
        payload: { id: el.dataset.id, previous: { z: previousZ }, current: { z: zTop } },
        source: 'user',
        description: 'Bring to front',
      });
    }
    saveBoard();
  }

  function triggerCard(el) {
    const prompt = el.getAttribute('data-prompt');
    try {
      if (prompt) triggerSuggestion(el);
    } catch (_) {}
    try {
      if (window.electronAPI && window.electronAPI.send) {
        window.electronAPI.send('suggestion-clicked', prompt);
      }
    } catch (_) {}
    console.log('Suggestion:', prompt);
  }

  function triggerSuggestion(el) {
    const prompt = el.getAttribute('data-prompt');
    if (!prompt) return;
    try {
      {
        tbPost({ type: 'tb-prompt', prompt }, '*');
      }
    } catch (_) {}
  }

  objectEls.forEach((el) => applyObject(el));

  /* ============================================================
     LAYOUT LOCK: move widgets vs. locked layout
     ============================================================ */
  const LAYOUT_LOCK_KEY = 'wb:v1:layoutLocked';
  const layoutBtn = document.getElementById('layoutBtn');
  const layoutLabel = document.getElementById('layoutLabel');
  let layoutLocked = false;
  try { layoutLocked = localStorage.getItem(LAYOUT_LOCK_KEY) === '1'; } catch (_) {}

  function renderLayoutLock() {
    document.body.classList.toggle('layout-locked', layoutLocked);
    layoutBtn.classList.toggle('locked', layoutLocked);
    layoutBtn.setAttribute('aria-pressed', layoutLocked ? 'true' : 'false');
    layoutLabel.textContent = layoutLocked ? 'Locked' : 'Move widgets';
    layoutBtn.title = layoutLocked ? 'Layout locked — click to move widgets' : 'Lock widget positions';
  }

  layoutBtn.addEventListener('click', () => {
    layoutLocked = !layoutLocked;
    try { localStorage.setItem(LAYOUT_LOCK_KEY, layoutLocked ? '1' : '0'); } catch (_) {}
    if (layoutLocked) clearSelection();
    renderLayoutLock();
  });

  // Draw lives in the typing-bar drawer now. The board only mirrors the
  // drawing state to the bar and toggles drawing when the bar asks.
  function renderDrawBtn(enabled) {
        try {
      tbPost({ type: 'tb-draw-state', enabled: !!enabled }, '*');
    } catch (_) {}
  }
  window.addEventListener('akra:drawing-toggle', (e) => {
    renderDrawBtn(!!(e.detail && e.detail.enabled));
  });

  function bindObject(el) {
    if (el.dataset.bound === '1') return;
    el.dataset.bound = '1';
    const id = el.dataset.id;

    let mode = null;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let origin = null;
    let originals = null;
    let moved = false;

    // With the layout locked, card clicks still fire their prompt but nothing moves.
    el.addEventListener('click', () => {
      if (layoutLocked && el.dataset.kind === 'card') triggerCard(el);
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (layoutLocked) {
        // A locked layout stops cards moving, but clicking a bot-chat card
        // still tells the typing bar which bot to talk to.
        if (isBotChatObject(el)) selectObject(el, e.shiftKey);
        return;
      }
      if (e.target.closest('#callToggle') || e.target.closest('#callMute') || e.target.closest('.tl-col')) {
        selectObject(el, e.shiftKey);
        bringToFront(el);
        return;
      }
      const isRz = !!e.target.closest('[data-rz]');
      const isDragArea = el.dataset.kind !== 'panel' || !!e.target.closest('[data-drag]') || isRz;
      if (!isDragArea) {
        selectObject(el, e.shiftKey);
        bringToFront(el);
        return;
      }
      if (e.target.closest('[data-no-drag]') && !isRz) return;

      mode = isRz ? 'resize' : 'drag';
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      origin = { x: state[id].x, y: state[id].y, w: state[id].w, h: state[id].h };
      // Snapshot every selected object so a multi-select drag moves together.
      originals = new Map();
      const selectedIds = (window.selectionModule && window.selectionModule.getSelection()) || [];
      if (mode === 'drag' && selectedIds.length > 1 && selectedIds.includes(id)) {
        selectedIds.forEach((sid) => {
          if (state[sid]) originals.set(sid, { x: state[sid].x, y: state[sid].y });
        });
      }
      if (!originals.size) originals.set(id, { x: origin.x, y: origin.y });
      moved = false;

      selectObject(el, e.shiftKey);
      bringToFront(el);

      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      el.classList.add('dragging');
      if (mode === 'resize') el.classList.add('resizing');
      e.preventDefault();
      e.stopPropagation();
    });

    el.addEventListener('pointermove', (e) => {
      if (!mode || e.pointerId !== pointerId) return;
      const dx = (e.clientX - startX) / camera.scale;
      const dy = (e.clientY - startY) / camera.scale;
      if (Math.abs(e.clientX - startX) > 3 || Math.abs(e.clientY - startY) > 3) moved = true;

      const s = state[id];
      if (!s) return;
      if (mode === 'drag') {
        let nextX = snapGrid(origin.x + dx);
        let nextY = snapGrid(origin.y + dy);
        // Snap to other objects and show guides while dragging.
        if (window.selectionModule && originals.size === 1) {
          const snapped = window.selectionModule.updateSmartGuides(id, { x: nextX, y: nextY, w: s.w, h: s.h });
          if (snapped) {
            nextX = snapGrid(nextX + (snapped.dx || 0));
            nextY = snapGrid(nextY + (snapped.dy || 0));
          }
        }
        const deltaX = nextX - origin.x;
        const deltaY = nextY - origin.y;
        originals.forEach((base, sid) => {
          const target = state[sid];
          if (!target) return;
          target.x = base.x + deltaX;
          target.y = base.y + deltaY;
          applyObject(sid);
        });
      } else {
        s.w = Math.max(MIN_W, snapGrid(origin.w + dx));
        s.h = Math.max(MIN_H, snapGrid(origin.h + dy));
        applyObject(el);
      }
      showMeasure(el);
      drawMiniMap();
      e.preventDefault();
      e.stopPropagation();
    });

    function endPointer(e) {
      if (!mode || e.pointerId !== pointerId) return;
      const wasMode = mode;
      mode = null;
      pointerId = null;
      el.classList.remove('dragging', 'resizing');
      try { el.releasePointerCapture(e.pointerId); } catch (_) {}
      if (window.selectionModule) window.selectionModule.clearSmartGuides();
      if (moved && window.actionsModule) {
        const runId = 'drag-' + Date.now().toString(36);
        if (wasMode === 'drag') {
          originals.forEach((base, sid) => {
            const s = state[sid];
            if (!s || (s.x === base.x && s.y === base.y)) return;
            window.actionsModule.dispatch({
              type: window.actionsModule.ActionType.MOVE,
              payload: {
                id: sid,
                kind: (document.getElementById(sid)?.dataset.kind) || 'object',
                previous: { x: base.x, y: base.y },
                current: { x: s.x, y: s.y },
              },
              source: 'user',
              runId,
              description: 'Move ' + (el.dataset.title || 'widget'),
            });
          });
        } else if (wasMode === 'resize') {
          window.actionsModule.dispatch({
            type: window.actionsModule.ActionType.RESIZE,
            payload: {
              id,
              kind: el.dataset.kind || 'object',
              previous: { w: origin.w, h: origin.h },
              current: { w: state[id].w, h: state[id].h },
            },
            source: 'user',
            description: 'Resize ' + (el.dataset.title || 'widget'),
          });
        }
      }
      saveBoard();
      if (wasMode === 'drag' && !moved) {
        if (el.dataset.kind === 'card') triggerCard(el);
        else if (el.dataset.kind === 'sugg') triggerSuggestion(el);
      }
      e.preventDefault();
      e.stopPropagation();
    }

    el.addEventListener('pointerup', endPointer);
    el.addEventListener('pointercancel', endPointer);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  objectEls.forEach(bindObject);

  /* ============================================================
     HIDDEN OBJECTS (removed from the board, restorable)
     ============================================================ */
  const HIDDEN_KEY = 'wb:v1:hidden';
  let hiddenObjects = {};
  try {
    const h = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '{}');
    if (h && typeof h === 'object' && !Array.isArray(h)) hiddenObjects = h;
  } catch (_) {}
  const detachedEls = new Map();

  function saveHidden() {
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(hiddenObjects)); } catch (_) {}
  }

  function removeObject(id, opts) {
    const options = opts || {};
    const el = document.getElementById(id);
    if (!el || !state[id]) return false;
    hiddenObjects[id] = { x: state[id].x, y: state[id].y, w: state[id].w, h: state[id].h };
    const snapshot = { ...hiddenObjects[id] };
    saveHidden();
    detachedEls.set(id, el);
    el.remove();
    const idx = objectEls.indexOf(el);
    if (idx >= 0) objectEls.splice(idx, 1);
    if (selectedEl === el) clearSelection();
    delete state[id];
    saveBoard();
    drawMiniMap();
    syncNameBadges();
    window.selectionModule?.onObjectDeleted?.(id);
    if (!options.skipAction && window.actionsModule) {
      window.actionsModule.dispatch({
        type: window.actionsModule.ActionType.DELETE,
        payload: { id, kind: 'hidden', data: { id }, previousState: snapshot },
        source: options.source || 'user',
        description: 'Hide object',
      });
    }
    return true;
  }

  function restoreObject(id) {
    const el = detachedEls.get(id) || document.getElementById(id);
    if (!el) return false;
    if (!el.parentNode) world.appendChild(el);
    if (!objectEls.includes(el)) objectEls.push(el);
    const geom = hiddenObjects[id];
    const def = byId[id] || DEFAULTS.find((d) => d.id === id);
    if (!def) return false;
    byId[id] = byId[id] || def;
    zTop += 1;
    state[id] = geom
      ? { x: geom.x, y: geom.y, w: geom.w, h: geom.h, z: zTop }
      : { x: def.x, y: def.y, w: def.w, h: def.h, z: zTop };
    applyObject(el);
    bindObject(el);
    delete hiddenObjects[id];
    saveHidden();
    saveBoard();
    drawMiniMap();
    syncNameBadges();
    return true;
  }

  function restoreAllObjects() {
    let restored = 0;
    Object.keys(hiddenObjects).forEach((id) => {
      if (restoreObject(id)) restored += 1;
    });
    return restored;
  }

  // Apply saved removals after the static board has been bound.
  Object.keys(hiddenObjects).forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    detachedEls.set(id, el);
    el.remove();
    const idx = objectEls.indexOf(el);
    if (idx >= 0) objectEls.splice(idx, 1);
    delete state[id];
  });

  /* ============================================================
     TIMELINE PANEL
     ============================================================ */
  const sampleMessages = [
    { sender: 'user', text: 'Initialize voice agent with live transcription' },
    { sender: 'ai', text: 'Voice pipeline active. Ambient filter engaged.' },
    { sender: 'user', text: 'Switch background theme to macOS aurora glass' },
    { sender: 'ai', text: 'Applied macOS aurora gradient with 50px blur.' },
    { sender: 'user', text: 'Check timeline checkpoints and system status' },
    { sender: 'ai', text: '34 operational checkpoints indexed and verified.' },
    { sender: 'user', text: 'Run audio energy analysis on microphone stream' },
    { sender: 'ai', text: 'Microphone RMS peak stable at -18dB.' },
    { sender: 'user', text: 'Review token context window and parameters' },
    { sender: 'ai', text: 'Context utilization at 14.2% across active session.' },
    { sender: 'user', text: 'Refine spotlight bar typography and layout' },
    { sender: 'ai', text: 'Updated drawer actions to vertical stack without separators.' },
    { sender: 'user', text: 'Test voice call session with animated robot head' },
    { sender: 'ai', text: 'Live voice session connected with synchronized mouth energy.' },
    { sender: 'user', text: 'Inspect checkpoint timeline history' },
    { sender: 'ai', text: 'Timeline history scrubber rendered with hover previews.' },
    { sender: 'user', text: 'Optimize hover card size and reduce clutter' },
    { sender: 'ai', text: 'Hover card streamlined to show date, time, and message.' },
  ];

  function generateTimelineData() {
    const days = 34;
    const today = new Date();
    const out = [];
    for (let i = 0; i < days; i += 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - (days - 1 - i));
      const iso = date.toISOString().slice(0, 10);
      const isToday = i === days - 1;
      let status = 'success';
      let timeRange;
      let message;

      if (i === 10) {
        status = 'degraded';
        timeRange = '09:00 AM – 07:15 PM (10h 15m)';
        message = { sender: 'ai', text: 'Session checkpoint: VoiceBeam calibrated and active.' };
      } else if (i === 22) {
        status = 'degraded';
        timeRange = '08:45 AM – 05:45 PM (9h 00m)';
        message = { sender: 'user', text: 'Synced telemetry checkpoint and reviewed token metrics.' };
      } else {
        const startH = 8 + (i % 3);
        const endH = 17 + (i % 3);
        timeRange = isToday
          ? '08:30 AM – Present (Active Session)'
          : String(startH).padStart(2, '0') + ':00 – ' + String(endH).padStart(2, '0') + ':30 (' + (endH - startH) + 'h 30m)';
        message = sampleMessages[i % sampleMessages.length];
      }

      out.push({ day: iso, displayDate: date, timeRange, status, message });
    }
    return out;
  }

  const timelineData = generateTimelineData();
  const tlTrack = document.getElementById('tlTrack');
  let pinnedCol = null;

  function showTip(item, col) {
    const r = col.getBoundingClientRect();
    tlTip.querySelector('.tip-date').textContent = item.displayDate.toLocaleDateString(undefined, {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    });
    tlTip.querySelector('.tip-time').textContent = item.timeRange;
    const sender = tlTip.querySelector('.tip-sender');
    sender.className = 'tip-sender ' + item.message.sender;
    sender.textContent = item.message.sender === 'ai' ? 'AI' : 'User';
    tlTip.querySelector('.tip-text').textContent = item.message.text;

    tlTip.style.display = 'block';
    const tw = tlTip.offsetWidth;
    const th = tlTip.offsetHeight;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(10, Math.min(left, window.innerWidth - tw - 10));
    let top = r.top - th - 10;
    if (top < 10) top = r.bottom + 10;
    tlTip.style.left = left + 'px';
    tlTip.style.top = top + 'px';
  }

  if (tlTrack) timelineData.forEach((item, index) => {
    const col = document.createElement('div');
    col.className = 'tl-col' + (item.status === 'degraded' ? ' degraded' : '');
    col.setAttribute('role', 'button');
    col.setAttribute('tabindex', '0');
    col.setAttribute('aria-label', 'Day ' + (index + 1) + ': ' + item.displayDate.toDateString());
    const inner = document.createElement('i');
    col.appendChild(inner);

    col.addEventListener('pointerenter', () => {
      if (pinnedCol && pinnedCol !== col) return;
      col.classList.add('active');
      showTip(item, col);
    });
    col.addEventListener('pointerleave', () => {
      if (pinnedCol === col) return;
      col.classList.remove('active');
      hideTip();
    });
    col.addEventListener('click', (e) => {
      e.stopPropagation();
      if (pinnedCol === col) {
        pinnedCol = null;
        col.classList.remove('active');
        hideTip();
      } else {
        if (pinnedCol) pinnedCol.classList.remove('active');
        pinnedCol = col;
        col.classList.add('active');
        showTip(item, col);
      }
    });
    col.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); col.click(); }
    });
    tlTrack.appendChild(col);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!pinnedCol) return;
    if (e.target.closest('.tl-col')) return;
    pinnedCol.classList.remove('active');
    pinnedCol = null;
    hideTip();
  });

  /* ============================================================
     CALL PANEL
     ============================================================ */
  const callPanel = document.getElementById('call');
  const callStatus = document.getElementById('callStatus');
  const callState = document.getElementById('callState');
  const callSub = document.getElementById('callSub');
  const callToggle = document.getElementById('callToggle');
  const callMute = document.getElementById('callMute');
  const ovVoice = document.getElementById('ovVoice');

  let callActive = false;
  let callMuted = false;
  let callStartedAt = 0;
  let callTimer = null;

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  const MIC_ON = '<svg class="icon" viewBox="0 0 24 24"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
  const MIC_OFF = '<svg class="icon" viewBox="0 0 24 24"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';

  function renderCall() {
    if (!callPanel || !callStatus || !callState || !callSub || !callToggle || !callMute) return;
    callPanel.classList.toggle('active', callActive);
    callStatus.textContent = callActive ? formatDuration(Math.floor((Date.now() - callStartedAt) / 1000)) : 'Idle';
    callStatus.classList.toggle('sky', callActive);
    callStatus.classList.toggle('ok', !callActive);
    callState.textContent = callActive ? 'Live Audio Call' : 'Ready to talk';
    callSub.textContent = callActive ? 'Speak with Assistant • Low latency' : 'Start a live voice session with Assistant';
    callToggle.textContent = callActive ? 'End Call' : 'Start Call';
    callToggle.classList.toggle('primary', !callActive);
    callToggle.classList.toggle('danger', callActive);
    callMute.hidden = !callActive;
    callMute.classList.toggle('on', callMuted);
    callMute.innerHTML = callMuted ? MIC_OFF : MIC_ON;
    callMute.setAttribute('aria-label', callMuted ? 'Unmute microphone' : 'Mute microphone');
    callPanel.classList.toggle('on', callActive);
    if (ovVoice) ovVoice.textContent = callActive ? 'Live Stream' : 'Voice Standby';
    // The typing bar's call button follows this state.
    {
      try { tbPost({ type: 'orbit-call', active: callActive }, '*'); } catch (_) {}
    }
  }

  // One entry point for the panel button and the typing bar button.
  function setLiveCall(active) {
    if (active === callActive) return;
    if (active) {
      callActive = true;
      callMuted = false;
      callStartedAt = Date.now();
      clearInterval(callTimer);
      callTimer = setInterval(tickCall, 500);
    } else {
      callActive = false;
      clearInterval(callTimer);
      callTimer = null;
    }
    renderCall();
  }

  function tickCall() {
    if (!callActive) return;
    callStatus.textContent = formatDuration(Math.floor((Date.now() - callStartedAt) / 1000));
  }

  if (callToggle) callToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    setLiveCall(!callActive);
  });

  if (callMute) callMute.addEventListener('click', (e) => {
    e.stopPropagation();
    callMuted = !callMuted;
    renderCall();
  });

  /* ============================================================
     ZOOM CONTROLS
     ============================================================ */
  const ZOOM_LOCK_KEY = 'wb:v1:zoomLock';
  const zoomBar = document.getElementById('zoom');
  const zoomLockBtn = document.getElementById('zoomLock');
  let zoomLocked = false;
  try { zoomLocked = localStorage.getItem(ZOOM_LOCK_KEY) === '1'; } catch (_) {}

  function renderZoomLock() {
    zoomLockBtn.classList.toggle('active', zoomLocked);
    zoomBar.classList.toggle('locked', zoomLocked);
    const panelEl = document.getElementById('cameraPanel');
    if (panelEl) panelEl.classList.toggle('locked', zoomLocked);
    zoomLockBtn.setAttribute('aria-pressed', zoomLocked ? 'true' : 'false');
    zoomLockBtn.title = zoomLocked ? 'Zoom locked — click to unlock' : 'Lock zoom';
  }

  zoomLockBtn.addEventListener('click', () => {
    zoomLocked = !zoomLocked;
    try { localStorage.setItem(ZOOM_LOCK_KEY, zoomLocked ? '1' : '0'); } catch (_) {}
    renderZoomLock();
  });
  renderZoomLock();

  document.getElementById('zoomIn').addEventListener('click', () => {
    if (zoomLocked) return;
    smoothZoomBy(1.25, view.w / 2, view.h / 2);
  });
  document.getElementById('zoomOut').addEventListener('click', () => {
    if (zoomLocked) return;
    smoothZoomBy(1 / 1.25, view.w / 2, view.h / 2);
  });
  zoomPct.addEventListener('click', () => {
    if (zoomLocked) return;
    smoothZoomTo(1, view.w / 2, view.h / 2);
  });
  zoomPct.title = 'Reset to 100%';
  function fitAll(only) {
    const ids = only && only.length ? only : Object.keys(state);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach((id) => {
      const s = state[id];
      if (!s) return;
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.w);
      maxY = Math.max(maxY, s.y + s.h);
    });
    if (!isFinite(minX)) return;
    const padX = 56;
    const padTop = 56;
    const padBottom = 150;
    const availW = Math.max(1, view.w - padX * 2);
    const availH = Math.max(1, view.h - padTop - padBottom);
    const sx = availW / Math.max(1, maxX - minX);
    const sy = availH / Math.max(1, maxY - minY);
    const next = clamp(Math.max(0.45, Math.min(sx, sy)), CONFIG.minScale, CONFIG.maxScale);
    camera.scale = next;
    camera.x = padX + availW / 2 - ((minX + maxX) / 2) * next;
    camera.y = padTop + availH / 2 - ((minY + maxY) / 2) * next;
    cancelZoomEase();
    requestRender();
    saveCamera();
  }

  document.getElementById('zoomFit').addEventListener('click', () => {
    if (zoomLocked) return;
    fitAll();
  });

  /* ============================================================
     CAMERA WINDOW MANAGER (minimap, bottom right)
     ============================================================ */
  const camPanel = document.getElementById('cameraPanel');
  const camMap = document.getElementById('camMap');
  const camZoom = document.getElementById('camZoom');
  const miniCanvas = document.getElementById('miniMap');
  const miniCtx = miniCanvas.getContext('2d');
  const MINI_PAD = 9;
  const mini = { w: 0, h: 0, scale: 1, ox: 0, oy: 0, dragging: false, frozen: false, pointerId: null };

  function miniResize() {
    if (!camMap) return;
    const r = camMap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    mini.w = Math.max(1, Math.round(r.width));
    mini.h = Math.max(1, Math.round(r.height));
    miniCanvas.width = Math.round(mini.w * dpr);
    miniCanvas.height = Math.round(mini.h * dpr);
    miniCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMiniMap();
  }

  // The map frames every widget and the camera's own view, so the outline always stays on the card.
  function miniBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    Object.keys(state).forEach((id) => {
      const s = state[id];
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.w);
      maxY = Math.max(maxY, s.y + s.h);
    });
    if (!Number.isFinite(minX)) {
      const tl = camera.screenToWorld(0, 0);
      const br = camera.screenToWorld(view.w, view.h);
      minX = tl.x; minY = tl.y; maxX = br.x; maxY = br.y;
    }
    const tl = camera.screenToWorld(0, 0);
    const br = camera.screenToWorld(view.w, view.h);
    return {
      minX: Math.min(minX, tl.x),
      minY: Math.min(minY, tl.y),
      maxX: Math.max(maxX, br.x),
      maxY: Math.max(maxY, br.y),
    };
  }

  function miniPoint(wx, wy) {
    return { x: wx * mini.scale + mini.ox, y: wy * mini.scale + mini.oy };
  }

  function miniRoundRect(x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    miniCtx.beginPath();
    miniCtx.moveTo(x + rad, y);
    miniCtx.arcTo(x + w, y, x + w, y + h, rad);
    miniCtx.arcTo(x + w, y + h, x, y + h, rad);
    miniCtx.arcTo(x, y + h, x, y, rad);
    miniCtx.arcTo(x, y, x + w, y, rad);
    miniCtx.closePath();
  }

  function drawMiniMap() {
    if (!mini.w || !mini.h) return;
    // The camera panel is closed most of the time; skip its canvas work unless
    // it is actually on screen.
    if (!camMap.offsetWidth) return;
    if (!mini.frozen) {
      const b = miniBounds();
      const bw = Math.max(1, b.maxX - b.minX);
      const bh = Math.max(1, b.maxY - b.minY);
      const availW = Math.max(1, mini.w - MINI_PAD * 2);
      const availH = Math.max(1, mini.h - MINI_PAD * 2);
      mini.scale = Math.min(availW / bw, availH / bh);
      mini.ox = (mini.w - bw * mini.scale) / 2 - b.minX * mini.scale;
      mini.oy = (mini.h - bh * mini.scale) / 2 - b.minY * mini.scale;
    }

    miniCtx.clearRect(0, 0, mini.w, mini.h);

    const selectedId = selectedEl ? selectedEl.dataset.id : null;
    Object.keys(state)
      .sort((a, c) => state[a].z - state[c].z)
      .forEach((id) => {
        const s = state[id];
        const p = miniPoint(s.x, s.y);
        const w = Math.max(3, s.w * mini.scale);
        const h = Math.max(3, s.h * mini.scale);
        miniRoundRect(p.x, p.y, w, h, 3);
        miniCtx.fillStyle = id === selectedId ? '#f5c542' : 'rgba(255, 255, 255, 0.32)';
        miniCtx.fill();
      });

    // The camera itself: a white outline over the world the screen is showing.
    const tl = camera.screenToWorld(0, 0);
    const br = camera.screenToWorld(view.w, view.h);
    const vp = miniPoint(tl.x, tl.y);
    miniRoundRect(vp.x, vp.y, (br.x - tl.x) * mini.scale, (br.y - tl.y) * mini.scale, 4);
    miniCtx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    miniCtx.lineWidth = 1.5;
    miniCtx.stroke();

    if (camZoom) camZoom.textContent = Math.round(camera.scale * 100) + '%';
  }

  function miniWorldAt(clientX, clientY) {
    const r = camMap.getBoundingClientRect();
    return {
      x: (clientX - r.left - mini.ox) / mini.scale,
      y: (clientY - r.top - mini.oy) / mini.scale,
    };
  }

  function miniViewportRect() {
    const tl = camera.screenToWorld(0, 0);
    const br = camera.screenToWorld(view.w, view.h);
    const p = miniPoint(tl.x, tl.y);
    return { x: p.x, y: p.y, w: (br.x - tl.x) * mini.scale, h: (br.y - tl.y) * mini.scale };
  }

  function centerCameraOn(wx, wy) {
    camera.x = view.w / 2 - wx * camera.scale;
    camera.y = view.h / 2 - wy * camera.scale;
    cancelZoomEase();
    requestRender();
    saveCamera();
  }

  camMap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // A press outside the outline jumps there first; either way the press then drags the camera.
    const vp = miniViewportRect();
    const r = camMap.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const inside = mx >= vp.x && mx <= vp.x + vp.w && my >= vp.y && my <= vp.y + vp.h;
    if (!inside) {
      const w = miniWorldAt(e.clientX, e.clientY);
      centerCameraOn(w.x, w.y);
    }
    mini.dragging = true;
    mini.frozen = true;
    mini.pointerId = e.pointerId;
    camMap.classList.add('dragging');
    try { camMap.setPointerCapture(e.pointerId); } catch (_) {}
  });

  camMap.addEventListener('pointermove', (e) => {
    if (!mini.dragging || e.pointerId !== mini.pointerId) return;
    const w = miniWorldAt(e.clientX, e.clientY);
    centerCameraOn(w.x, w.y);
    e.preventDefault();
    e.stopPropagation();
  });

  function endMiniDrag(e) {
    if (!mini.dragging || e.pointerId !== mini.pointerId) return;
    mini.dragging = false;
    mini.frozen = false;
    mini.pointerId = null;
    camMap.classList.remove('dragging');
    drawMiniMap();
    try { camMap.releasePointerCapture(e.pointerId); } catch (_) {}
    saveCamera();
  }

  camMap.addEventListener('pointerup', endMiniDrag);
  camMap.addEventListener('pointercancel', endMiniDrag);

  document.getElementById('camFit').addEventListener('click', () => {
    if (!zoomLocked) fitAll();
  });

  window.addEventListener('resize', miniResize);
  // Let ResizeObserver perform the initial size read after layout instead of
  // forcing a synchronous reflow during board startup.
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(miniResize).observe(camMap);
  } else {
    requestAnimationFrame(miniResize);
  }

  /* ============================================================
     PAN / ZOOM INPUT
     ============================================================ */
  const input = { pointerId: null, dragging: false, lastX: 0, lastY: 0 };

  canvas.addEventListener('pointerdown', (e) => {
    if (input.pointerId !== null) return;
    cancelZoomEase();
    // Shift + drag on empty canvas draws a marquee instead of panning.
    if (e.shiftKey && window.selectionModule?.startMarquee) {
      if (!e.metaKey && !e.ctrlKey) {
        window.selectionModule.startMarquee(e.clientX, e.clientY, true);
        e.preventDefault();
        return;
      }
    }
    input.pointerId = e.pointerId;
    input.dragging = true;
    input.lastX = e.clientX;
    input.lastY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    canvas.classList.add('grabbing');
    clearSelection();
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!input.dragging || e.pointerId !== input.pointerId) return;
    camera.panBy(e.clientX - input.lastX, e.clientY - input.lastY);
    input.lastX = e.clientX;
    input.lastY = e.clientY;
    requestRender();
  });

  function endDrag(e) {
    if (e.pointerId !== input.pointerId) return;
    input.dragging = false;
    input.pointerId = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    canvas.classList.remove('grabbing');
    saveCamera();
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('wheel', (e) => {
    if (e.target.closest && (e.target.closest('#typing-bar-wrap') || e.target.closest('#cameraPanel') || e.target.closest('#zoom') || e.target.closest('#layoutBtn') || e.target.closest('.rk-pane'))) return;
    e.preventDefault();
    let dx = e.deltaX;
    let dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 16; dy *= 16; }
    else if (e.deltaMode === 2) { dx *= view.w; dy *= view.h; }
    if (!dx && !dy) return;

    if (zoomLocked) {
      cancelZoomEase();
      camera.panBy(-dx, -dy);
      requestRender();
      saveCamera();
      return;
    }

    // macOS trackpad pinch is reported as wheel + ctrlKey: zoom smoothly,
    // anchored under the pointer. Clamp one event's step so a coarse mouse
    // wheel notch can't leap several zoom levels at once.
    if (e.ctrlKey) {
      const factor = clamp(Math.exp(-dy * CONFIG.pinchSens), 0.75, 1.33);
      smoothZoomBy(factor, screenPos(e).x, screenPos(e).y);
      return;
    }

    // Plain two-finger scroll pans the canvas.
    cancelZoomEase();
    camera.panBy(-dx, -dy);
    requestRender();
    saveCamera();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (zoomLocked && ['+', '=', '-', '_', '0'].includes(e.key)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      hideTip();
      if (pinnedCol) { pinnedCol.classList.remove('active'); pinnedCol = null; }
      clearSelection();
      return;
    }
    if (e.key === '+' || e.key === '=') {
      smoothZoomBy(1.25, view.w / 2, view.h / 2);
      e.preventDefault();
    } else if (e.key === '-' || e.key === '_') {
      smoothZoomBy(1 / 1.25, view.w / 2, view.h / 2);
      e.preventDefault();
    } else if (e.key === '0') {
      smoothZoomTo(1, view.w / 2, view.h / 2);
      e.preventDefault();
    } else {
      return;
    }
    requestRender();
    saveCamera();
  });

  let initialFitPending = needsInitialFit;
  let initialFitTimer = 0;
  function scheduleInitialFit() {
    if (!initialFitPending) return;
    clearTimeout(initialFitTimer);
    // The window animates open on launch; keep re-framing briefly so the
    // opening view ends up sized to the final window, not an intermediate one.
    initialFitTimer = setTimeout(() => {
      fitAll();
    }, 120);
  }
  if (needsInitialFit) setTimeout(() => { initialFitPending = false; }, 1500);
  window.addEventListener('resize', () => {
    resize();
    scheduleInitialFit();
  });

  /* ============================================================
     SYSTEM MONITOR (real hardware data via main process)
     ============================================================ */
  const sysEls = {
    sub: document.getElementById('sysSub'),
    cpuVal: document.getElementById('sysCpuVal'),
    cpuBar: document.getElementById('sysCpuBar'),
    gpuVal: document.getElementById('sysGpuVal'),
    gpuBar: document.getElementById('sysGpuBar'),
    memVal: document.getElementById('sysMemVal'),
    memBar: document.getElementById('sysMemBar'),
    batVal: document.getElementById('sysBatVal'),
    batBar: document.getElementById('sysBatBar'),
    power: document.getElementById('sysPower'),
    uptime: document.getElementById('sysUptime'),
  };

  function setGauge(valueEl, barEl, percent, text) {
    if (!valueEl || !barEl) return;
    const safe = Math.max(0, Math.min(100, Number(percent) || 0));
    valueEl.textContent = text;
    barEl.style.width = safe + '%';
  }

  function formatUptime(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    if (days > 0) return days + 'd ' + hours + 'h';
    return hours + 'h ' + minutes + 'm';
  }

  let systemBusy = false;
  async function refreshSystem() {
    if (!sysEls.sub) return;
    if (systemBusy) return;
    if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') return;
    systemBusy = true;
    try {
      const s = await window.electronAPI.invoke('get-system-stats');
      if (!s) return;

      setGauge(sysEls.cpuVal, sysEls.cpuBar, s.cpu.percent, s.cpu.percent + '%');
      sysEls.cpuVal.title = 'Load average ' + s.cpu.load;

      const gpuPct = s.gpu.percent;
      setGauge(sysEls.gpuVal, sysEls.gpuBar, gpuPct, gpuPct == null ? '—' : gpuPct + '%');
      sysEls.gpuVal.title = s.gpu.model || 'GPU';

      const usedGb = (s.memory.used / 1073741824).toFixed(1);
      const totalGb = (s.memory.total / 1073741824).toFixed(1);
      setGauge(sysEls.memVal, sysEls.memBar, s.memory.percent, s.memory.percent + '%');
      sysEls.memVal.title = usedGb + ' GB / ' + totalGb + ' GB';

      const bat = s.battery;
      const batPct = bat.present ? bat.percent : null;
      setGauge(sysEls.batVal, sysEls.batBar, batPct, batPct == null ? '—' : batPct + '%');
      sysEls.batVal.title = bat.timeRemaining ? bat.timeRemaining + ' remaining' : '';

      sysEls.sub.textContent = s.cpu.model + ' · ' + s.cpu.cores + ' cores';
      if (bat.present) {
        const bits = [bat.powerSource || 'Battery'];
        if (bat.state) bits.push(bat.state);
        sysEls.power.textContent = bits.join(' · ');
      } else {
        sysEls.power.textContent = 'No battery';
      }
      sysEls.uptime.textContent = 'Uptime ' + formatUptime(s.uptimeSeconds);
    } catch (_) {
    } finally {
      systemBusy = false;
    }
  }

  refreshSystem();
  setInterval(() => { if (!document.hidden) refreshSystem(); }, 5000);
  document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('is-hidden', document.hidden);
    // Widget UIs pause while the board is hidden (minimized or in the
    // background) and pick up again when it is shown.
    try {
      const host = window.NF && window.NF.NativeWidgetHost;
      if (host) { if (document.hidden) host.pauseAll(); else host.resumeAll(); }
    } catch (_) {}
    if (!document.hidden) refreshSystem();
  });

  /* ============================================================
     ORBIT (files, notes, bookmarks & social posts in one place)
     ============================================================ */
  const ORBIT_KEY = 'wb:v1:orbit';
  const orbEl = document.getElementById('orbit');
  const orbGrid = document.getElementById('orbGrid');
  const orbCountEl = document.getElementById('orbCount');
  const orbInspector = document.getElementById('orbInspector');
  const orbFilters = document.getElementById('orbFilters');
  const orbSearchInput = document.getElementById('orbSearch');
  const orbScroll = document.getElementById('orbScroll');
  const orbMenu = document.getElementById('orbMenu');
  const orbToastEl = document.getElementById('orbToast');
  const orbEmptyTitle = document.getElementById('orbEmptyTitle');
  const orbEmptyText = document.getElementById('orbEmptyText');
  const orbAddBtn = document.getElementById('orbAddBtn');
  const orbSheetSave = document.getElementById('orbSheetSave');
  const orbInTitle = document.getElementById('orbInTitle');
  const orbInUrl = document.getElementById('orbInUrl');
  const orbInPlatform = document.getElementById('orbInPlatform');
  const orbInAuthor = document.getElementById('orbInAuthor');
  const orbInBody = document.getElementById('orbInBody');
  const orbFieldTitle = document.getElementById('orbFieldTitle');
  const orbFieldUrl = document.getElementById('orbFieldUrl');
  const orbFieldPlatform = document.getElementById('orbFieldPlatform');
  const orbFieldAuthor = document.getElementById('orbFieldAuthor');
  const orbFieldBody = document.getElementById('orbFieldBody');
  const orbInBodyLabel = document.getElementById('orbInBodyLabel');
  const orbSheetTitle = document.getElementById('orbSheetTitle');
  const orbGridBtn = document.getElementById('orbGridBtn');
  const orbListBtn = document.getElementById('orbListBtn');
  const orbSortEl = document.getElementById('orbSort');
  const orbViewer = document.getElementById('orbViewer');
  const orbViewerStage = document.getElementById('orbViewerStage');
  const orbViewerTitle = document.getElementById('orbViewerTitle');
  const orbViewerOpen = document.getElementById('orbViewerOpen');
  const orbViewerClose = document.getElementById('orbViewerClose');

  const ORB_VIEW_KEY = 'wb:v1:orbitView';
  const ORB_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'starred', label: 'Starred' },
    { id: 'clipboard', label: 'Clipboard' },
    { id: 'image', label: 'Images' },
    { id: 'video', label: 'Video' },
    { id: 'audio', label: 'Audio' },
    { id: 'pdf', label: 'PDFs' },
    { id: 'text', label: 'Notes' },
    { id: 'link', label: 'Bookmarks' },
    { id: 'post', label: 'Posts' },
  ];
  const ORB_TYPE = { image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF', text: 'Text', link: 'Link', post: 'Post', file: 'File', clipboard: 'Clip' };
  const ORB_SVG = {
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="9" r="1.6"/><path d="M21 15l-5-5L5 21"/>',
    video: '<rect x="2" y="5" width="14" height="14" rx="3"/><polygon points="17 10 22 7 22 17 17 14"/>',
    audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    text: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    post: '<path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.9 8.9 0 0 1-3.7-.8L3 21l1.9-5.3a8.3 8.3 0 0 1-.9-3.7A8.4 8.4 0 0 1 12.5 3a8.4 8.4 0 0 1 8.5 8.5z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  };

  let orbItems = [];
  let orbSelected = null;
  let orbFilter = 'all';
  let orbTag = '';
  let orbQuery = '';
  let orbDraft = null;
  let orbToastTimer = 0;
  let orbSaveTimer = 0;
  let orbSort = 'new';
  let orbView = 'grid';
  let orbViewing = null;
  let orbClipItems = [];
  let orbClipLoaded = false;
  let orbClipLoading = false;
  try {
    // Pre-Orbit builds stored view prefs under "wb:v1:libraryView".
    const raw = localStorage.getItem(ORB_VIEW_KEY) || localStorage.getItem('wb:v1:libraryView');
    const view = JSON.parse(raw || 'null');
    if (view) {
      if (view.sort) orbSort = view.sort;
      if (view.mode === 'list') orbView = 'list';
    }
  } catch (_) {}

  function orbIcon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ORB_SVG[name] || ORB_SVG.file;
    return svg;
  }

  function orbUid() {
    try { return crypto.randomUUID(); } catch (_) { return 'orb-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  }

  function orbHasBridge() {
    return !!(window.electronAPI && typeof window.electronAPI.invoke === 'function');
  }

  async function orbInvoke(channel, ...args) {
    if (!orbHasBridge()) return null;
    try { return await window.electronAPI.invoke(channel, ...args); } catch (_) { return null; }
  }

  function orbBytes(n) {
    const bytes = Number(n) || 0;
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
    return (bytes / 1073741824).toFixed(1) + ' GB';
  }

  function orbHost(href) {
    try { return new URL(String(href)).hostname.replace(/^www\./, ''); } catch (_) { return ''; }
  }

  function orbToast(message, actionLabel, action) {
    if (!orbToastEl) return;
    orbToastEl.textContent = '';
    const text = document.createElement('span');
    text.textContent = message;
    orbToastEl.appendChild(text);
    if (actionLabel && typeof action === 'function') {
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'undo';
      undo.textContent = actionLabel;
      undo.addEventListener('click', (e) => {
        e.stopPropagation();
        orbToastEl.classList.remove('on');
        action();
      });
      orbToastEl.appendChild(undo);
    }
    orbToastEl.classList.add('on');
    clearTimeout(orbToastTimer);
    orbToastTimer = setTimeout(() => orbToastEl.classList.remove('on'), actionLabel ? 5200 : 2200);
  }

  function orbLoad() {
    let saved = null;
    let migrated = false;
    try {
      saved = JSON.parse(localStorage.getItem(ORBIT_KEY) || 'null');
    } catch (_) { saved = null; }
    if (!saved || !Array.isArray(saved.items)) {
      // Pre-Orbit builds saved everything under "wb:v1:library".
      try {
        saved = JSON.parse(localStorage.getItem('wb:v1:library') || 'null');
      } catch (_) { saved = null; }
      if (saved && Array.isArray(saved.items)) {
        migrated = true;
        // File URLs pointed at the old "library" folder; point them at "orbit".
        saved.items.forEach((item) => {
          if (!item) return;
          ['url', 'image'].forEach((field) => {
            const value = item[field];
            if (typeof value === 'string' && value.startsWith('file://') && value.includes('/library/')) {
              item[field] = value.replace('/library/', '/orbit/');
            }
          });
        });
      }
    }
    if (saved && Array.isArray(saved.items)) {
      orbItems = saved.items.filter((item) => item && item.id && item.kind);
    }
    orbItems.forEach((item) => { if (!Array.isArray(item.tags)) item.tags = []; });
    // Persist the migrated payload under the new key right away.
    if (migrated) orbSave();
  }

  function orbSave() {
    try { localStorage.setItem(ORBIT_KEY, JSON.stringify({ items: orbItems })); } catch (_) {}
  }

  function orbSaveSoon() {
    clearTimeout(orbSaveTimer);
    orbSaveTimer = setTimeout(orbSave, 220);
  }

  function orbFiltered() {
    const q = orbQuery.trim().toLowerCase();
    const items = orbItems.filter((item) => {
      if (orbFilter === 'starred') {
        if (!item.starred) return false;
      } else if (orbFilter !== 'all' && item.kind !== orbFilter) {
        return false;
      }
      if (orbTag && !(item.tags || []).some((tag) => tag.toLowerCase() === orbTag.toLowerCase())) return false;
      if (!q) return true;
      return [item.title, item.name, item.body, item.note, item.url, item.platform, item.author, (item.tags || []).join(' ')]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    const label = (item) => String(item.title || item.name || '').toLowerCase();
    if (orbSort === 'old') items.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    else if (orbSort === 'title') items.sort((a, b) => label(a).localeCompare(label(b)));
    else if (orbSort === 'size') items.sort((a, b) => (b.size || 0) - (a.size || 0));
    else items.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    return items;
  }

  function orbThumbFallback(kind) {
    const box = document.createElement('div');
    box.className = 'orb-thumb-fallback';
    box.appendChild(orbIcon(kind));
    return box;
  }

  function orbBadge(kind) {
    const badge = document.createElement('span');
    badge.className = 'orb-badge';
    badge.append(orbIcon(kind), document.createTextNode(ORB_TYPE[kind] || 'File'));
    return badge;
  }

  function orbFileTile(item) {
    const wrap = document.createElement('div');
    wrap.className = 'orb-file';
    const ic = document.createElement('div');
    ic.className = 'ic' + (item.kind === 'video' ? ' video' : item.kind === 'audio' ? ' audio' : item.kind === 'file' ? ' generic' : '');
    ic.appendChild(orbIcon(item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : item.kind === 'pdf' ? 'pdf' : 'file'));
    const nm = document.createElement('div');
    nm.className = 'nm';
    const name = document.createElement('div');
    name.className = 't';
    name.textContent = item.title || item.name || 'Untitled';
    const meta = document.createElement('div');
    meta.className = 's';
    meta.textContent = [(item.ext || '').toUpperCase(), item.size ? orbBytes(item.size) : ''].filter(Boolean).join(' · ');
    nm.append(name, meta);
    wrap.append(ic, nm);
    return wrap;
  }

  function orbCardTile(item) {
    const wrap = document.createElement('div');
    wrap.className = 'orb-card-body';
    const kicker = document.createElement('div');
    kicker.className = 'orb-card-kicker';
    const kickerText = document.createElement('span');
    if (item.kind === 'link') kickerText.textContent = orbHost(item.url) || 'Bookmark';
    else if (item.kind === 'post') kickerText.textContent = [item.platform || 'Post', item.author].filter(Boolean).join(' · ');
    else kickerText.textContent = 'Note';
    kicker.append(orbIcon(item.kind), kickerText);
    wrap.appendChild(kicker);

    const title = item.title || item.name || '';
    if (title) {
      const el = document.createElement('div');
      el.className = 'orb-card-title';
      el.textContent = title;
      wrap.appendChild(el);
    }
    const body = item.body || (item.kind === 'link' ? item.url : '');
    if (body && body !== title) {
      const el = document.createElement('div');
      el.className = 'orb-card-text';
      el.textContent = body;
      wrap.appendChild(el);
    }
    return wrap;
  }

  function orbStarButton(item) {
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'orb-star-btn' + (item.starred ? ' on' : '');
    star.setAttribute('aria-label', item.starred ? 'Remove star' : 'Star item');
    star.title = item.starred ? 'Starred' : 'Star';
    star.appendChild(orbIcon('star'));
    star.addEventListener('click', (e) => {
      e.stopPropagation();
      item.starred = !item.starred;
      orbSave();
      orbRender();
    });
    return star;
  }

  function orbTagRow(item) {
    if (!item.tags || !item.tags.length) return null;
    const row = document.createElement('div');
    row.className = 'orb-tags-row';
    item.tags.slice(0, 4).forEach((tag) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'orb-tag-chip';
      chip.textContent = tag;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        orbTag = tag;
        orbFilter = 'all';
        orbRenderFilters();
        orbRender();
      });
      row.appendChild(chip);
    });
    return row;
  }

  function orbMediaMeta(item) {
    const wrap = document.createElement('div');
    wrap.className = 'orb-media-meta';
    const name = document.createElement('div');
    name.className = 'orb-media-name';
    name.textContent = item.title || item.name || (item.kind === 'video' ? 'Video' : 'Image');
    wrap.appendChild(name);
    const bits = [];
    if (item.ext) bits.push(String(item.ext).toUpperCase());
    if (item.size) bits.push(orbBytes(item.size));
    if (item.width && item.height) bits.push(item.width + ' × ' + item.height);
    if (bits.length) {
      const size = document.createElement('div');
      size.className = 'orb-media-size';
      size.textContent = bits.join(' · ');
      wrap.appendChild(size);
    }
    return wrap;
  }

  function orbTile(item) {
    const tile = document.createElement('div');
    tile.className = 'orb-tile';
    tile.dataset.id = item.id;
    tile.tabIndex = 0;
    tile.setAttribute('role', 'button');
    const label = item.title || item.name || ORB_TYPE[item.kind] || 'Saved item';
    tile.setAttribute('aria-label', label);

    if (item.kind === 'image' || item.kind === 'video') {
      if (item.url) {
        const media = document.createElement(item.kind === 'image' ? 'img' : 'video');
        media.draggable = false;
        if (item.kind === 'image') {
          media.loading = 'lazy';
          media.alt = '';
          media.src = orbMediaUrl(item.url);
        } else {
          media.src = orbMediaUrl(item.url) + '#t=0.1';
          media.muted = true;
          media.playsInline = true;
          media.preload = 'metadata';
        }
        media.addEventListener(item.kind === 'image' ? 'load' : 'loadedmetadata', () => {
          const w = item.kind === 'image' ? media.naturalWidth : media.videoWidth;
          const h = item.kind === 'image' ? media.naturalHeight : media.videoHeight;
          if (w && h && (item.width !== w || item.height !== h)) {
            item.width = w;
            item.height = h;
            orbSaveSoon();
            const active = document.activeElement;
            if (!active || !orbInspector.contains(active)) orbRenderInspector();
          }
        });
        media.addEventListener('error', () => { media.replaceWith(orbThumbFallback(item.kind)); });
        tile.appendChild(media);
      } else {
        tile.appendChild(orbThumbFallback(item.kind));
      }
      if (item.kind === 'video') tile.appendChild(orbBadge('video'));
      tile.appendChild(orbMediaMeta(item));
    } else if (item.kind === 'pdf' || item.kind === 'file' || item.kind === 'audio') {
      tile.appendChild(orbFileTile(item));
    } else {
      if (item.image) {
        const thumb = document.createElement('img');
        thumb.className = 'orb-thumb-link';
        thumb.loading = 'lazy';
        thumb.alt = '';
        thumb.src = orbMediaUrl(item.image);
        thumb.addEventListener('error', () => thumb.remove());
        tile.appendChild(thumb);
      }
      const body = orbCardTile(item);
      const tags = orbTagRow(item);
      if (tags) body.appendChild(tags);
      tile.appendChild(body);
    }

    tile.appendChild(orbStarButton(item));

    tile.addEventListener('click', () => orbSelect(item.id));
    tile.addEventListener('dblclick', () => orbOpenItem(item));
    tile.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); orbOpenItem(item); }
    });
    return tile;
  }

  function orbRenderSelection() {
    orbGrid.querySelectorAll('.orb-tile').forEach((tile) => {
      tile.classList.toggle('sel', tile.dataset.id === orbSelected);
    });
  }

  function orbSelect(id) {
    orbSelected = id;
    orbRenderSelection();
    orbRenderInspector();
  }

  function orbMediaUrl(value) {
    if (typeof value !== 'string') return value;
    if (!value.startsWith('file://')) return value;
    const idx = value.indexOf('/orbit/');
    return idx === -1 ? value : value.slice(idx);
  }

  function orbOpenExternal(href) {
    if (!href) return;
    if (orbHasBridge()) { orbInvoke('orbit:open-external', href); return; }
    try { window.open(href, '_blank', 'noopener'); } catch (_) {}
  }

  function orbOpenItem(item) {
    if (!item) return;
    if (item.kind === 'image' || item.kind === 'video' || item.kind === 'audio' || item.kind === 'pdf' || item.kind === 'text') {
      orbOpenViewer(item);
      return;
    }
    if (item.file) {
      orbInvoke('orbit:open', item.file).then((ok) => { if (ok === false) orbToast('Could not open that file'); });
      return;
    }
    if (item.url) orbOpenExternal(item.url);
    else orbSelect(item.id);
  }

  function orbOpenViewer(item) {
    if (!item) return;
    orbViewing = item;
    orbEl.classList.add('viewing');
    orbViewerTitle.textContent = item.title || item.name || 'Preview';
    orbViewerOpen.style.display = item.file || item.url ? '' : 'none';
    orbViewerStage.textContent = '';
    if ((item.kind === 'image' || item.kind === 'video') && item.url) {
      const media = document.createElement(item.kind === 'image' ? 'img' : 'video');
      media.src = orbMediaUrl(item.url);
      if (item.kind === 'video') {
        media.controls = true;
        media.autoplay = true;
        media.playsInline = true;
      }
      orbViewerStage.appendChild(media);
    } else if (item.kind === 'audio' && item.url) {
      const audio = document.createElement('audio');
      audio.src = orbMediaUrl(item.url);
      audio.controls = true;
      audio.autoplay = true;
      orbViewerStage.appendChild(audio);
    } else if (item.kind === 'pdf' && item.url) {
      const card = document.createElement('div');
      card.className = 'viewer-note';
      const mediaUrl = orbMediaUrl(item.url);
      const title = document.createElement('div');
      title.textContent = item.title || item.name || 'PDF document';
      const note = document.createElement('div');
      note.textContent = 'PDFs open in your default viewer.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'orb-cta dark';
      btn.textContent = 'Open PDF';
      btn.addEventListener('click', () => orbOpenExternal(mediaUrl));
      card.appendChild(title);
      card.appendChild(note);
      card.appendChild(btn);
      orbViewerStage.appendChild(card);
    } else {
      const note = document.createElement('div');
      note.className = 'viewer-note';
      note.textContent = item.body || item.note || item.url || 'Nothing to preview';
      orbViewerStage.appendChild(note);
    }
  }

  function orbCloseViewer() {
    orbViewing = null;
    orbEl.classList.remove('viewing');
    orbViewerStage.textContent = '';
  }

  function orbCopy(text) {
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => orbToast('Copied link'), () => orbCopyFallback(text));
        return;
      }
    } catch (_) {}
    orbCopyFallback(text);
  }

  function orbCopyFallback(text) {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      orbToast('Copied link');
    } catch (_) {
      orbToast('Could not copy');
    }
  }

  function orbDelete(item) {
    const index = orbItems.findIndex((entry) => entry.id === item.id);
    if (index < 0) return;
    const hadFile = !!item.file;
    orbItems.splice(index, 1);
    if (hadFile) orbInvoke('orbit:remove', item.file);
    if (orbSelected === item.id) orbSelected = null;
    if (orbViewing && orbViewing.id === item.id) orbCloseViewer();
    orbSave();
    orbRender();
    if (hadFile) {
      orbToast('Removed from Orbit');
    } else {
      orbToast('Removed from Orbit', 'Undo', () => {
        orbItems.splice(index, 0, item);
        orbSave();
        orbRender();
        orbSelect(item.id);
      });
    }
  }

  function orbRenderInspector() {
    const item = orbItems.find((entry) => entry.id === orbSelected) || null;
    orbEl.classList.toggle('has-sel', !!item);
    orbInspector.textContent = '';
    if (!item) return;

    const head = document.createElement('div');
    head.className = 'orb-insp-head';
    const titles = document.createElement('div');
    titles.style.flex = '1';
    titles.style.minWidth = '0';
    const title = document.createElement('div');
    title.className = 'tt';
    title.textContent = item.title || item.name || 'Untitled';
    const kind = document.createElement('div');
    kind.className = 'orb-insp-kind';
    kind.append(orbIcon(item.kind), document.createTextNode(ORB_TYPE[item.kind] || 'Item'));
    titles.append(title, kind);
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'orb-btn' + (item.starred ? ' on' : '');
    star.title = item.starred ? 'Remove star' : 'Star';
    star.setAttribute('aria-label', item.starred ? 'Remove star' : 'Star item');
    star.appendChild(orbIcon('star'));
    star.addEventListener('click', () => {
      item.starred = !item.starred;
      orbSave();
      orbRender();
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'orb-btn';
    close.setAttribute('aria-label', 'Close details');
    close.appendChild(orbIcon('close'));
    close.addEventListener('click', () => orbSelect(null));
    head.append(titles, star, close);
    orbInspector.appendChild(head);

    if (item.image) {
      const thumb = document.createElement('img');
      thumb.className = 'orb-insp-thumb';
      thumb.src = orbMediaUrl(item.image);
      thumb.alt = '';
      thumb.addEventListener('error', () => thumb.remove());
      orbInspector.appendChild(thumb);
    }

    const titleLabel = document.createElement('div');
    titleLabel.className = 'orb-field-lbl';
    titleLabel.textContent = 'Title';
    const titleInput = document.createElement('input');
    titleInput.className = 'orb-tags';
    titleInput.value = item.title || item.name || '';
    titleInput.placeholder = 'Untitled';
    titleInput.addEventListener('input', () => {
      item.title = titleInput.value;
      const tileTitle = orbGrid.querySelector('.orb-tile[data-id="' + item.id + '"] .orb-card-title');
      if (tileTitle) tileTitle.textContent = item.title;
      orbSaveSoon();
    });
    orbInspector.append(titleLabel, titleInput);

    if ((item.kind === 'link' || item.kind === 'post') && item.url) {
      const link = document.createElement('div');
      link.className = 'orb-linkrow';
      link.textContent = item.url;
      link.title = item.url;
      link.addEventListener('click', () => orbOpenExternal(item.url));
      orbInspector.appendChild(link);
    }

    if (item.kind === 'text' || item.kind === 'post') {
      const bodyLabel = document.createElement('div');
      bodyLabel.className = 'orb-field-lbl';
      bodyLabel.textContent = item.kind === 'text' ? 'Text' : 'Post text';
      const body = document.createElement('textarea');
      body.className = 'orb-note';
      body.rows = item.kind === 'text' ? 6 : 3;
      body.placeholder = item.kind === 'text' ? 'Write your note' : 'Post text';
      body.value = item.body || '';
      body.addEventListener('input', () => {
        item.body = body.value;
        const tileText = orbGrid.querySelector('.orb-tile[data-id="' + item.id + '"] .orb-card-text');
        if (tileText) tileText.textContent = item.body;
        orbSaveSoon();
      });
      orbInspector.append(bodyLabel, body);
    }

    const noteLabel = document.createElement('div');
    noteLabel.className = 'orb-field-lbl';
    noteLabel.textContent = 'Note';
    const note = document.createElement('textarea');
    note.className = 'orb-note';
    note.rows = 3;
    note.placeholder = 'Add a note';
    note.value = item.note || '';
    note.addEventListener('input', () => { item.note = note.value; orbSaveSoon(); });

    const tagsLabel = document.createElement('div');
    tagsLabel.className = 'orb-field-lbl';
    tagsLabel.textContent = 'Tags';
    const tags = document.createElement('input');
    tags.className = 'orb-tags';
    tags.placeholder = 'Add tags';
    tags.value = (item.tags || []).join(', ');
    tags.addEventListener('input', () => {
      item.tags = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
      orbSaveSoon();
    });
    tags.addEventListener('change', () => {
      item.tags = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
      orbSave();
      orbRenderFilters();
      orbRenderSelection();
      orbRenderInspector();
    });
    orbInspector.append(noteLabel, note, tagsLabel, tags);

    const detailsLabel = document.createElement('div');
    detailsLabel.className = 'orb-field-lbl';
    detailsLabel.textContent = 'Details';
    orbInspector.appendChild(detailsLabel);

    const rows = [['Type', ORB_TYPE[item.kind] || 'Item']];
    if (item.file) rows.push(['File', item.name || item.file]);
    if (item.size) rows.push(['Size', orbBytes(item.size)]);
    if (item.width && item.height) rows.push(['Dimensions', item.width + ' × ' + item.height]);
    if (item.kind === 'link' && item.url) rows.push(['Source', orbHost(item.url)]);
    if (item.kind === 'post' && item.platform) rows.push(['Platform', item.platform]);
    rows.push(['Added', new Date(item.addedAt || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })]);
    rows.forEach(([key, value]) => {
      const row = document.createElement('div');
      row.className = 'orb-detail';
      const k = document.createElement('span');
      k.className = 'k';
      k.textContent = key;
      const v = document.createElement('span');
      v.className = 'v';
      v.textContent = value;
      v.title = value;
      row.append(k, v);
      orbInspector.appendChild(row);
    });

    const actions = document.createElement('div');
    actions.className = 'orb-actions';
    const canPreview = item.kind === 'image' || item.kind === 'video' || item.kind === 'audio' || item.kind === 'pdf' || item.kind === 'text';
    if (canPreview) {
      const preview = document.createElement('button');
      preview.type = 'button';
      preview.className = 'orb-act';
      preview.append(orbIcon('eye'), document.createTextNode('Preview'));
      preview.addEventListener('click', () => orbOpenViewer(item));
      actions.appendChild(preview);
    }
    if (item.file || item.url) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'orb-act';
      open.append(orbIcon('external'), document.createTextNode('Open'));
      open.addEventListener('click', () => {
        if (item.file) orbInvoke('orbit:open', item.file).then((ok) => { if (ok === false) orbToast('Could not open that file'); });
        else if (item.url) orbOpenExternal(item.url);
      });
      actions.appendChild(open);
    }
    if (item.url) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'orb-act';
      copy.append(orbIcon('copy'), document.createTextNode('Copy link'));
      copy.addEventListener('click', () => orbCopy(item.url));
      actions.appendChild(copy);
    }
    if (item.url && (item.kind === 'link' || item.kind === 'post')) {
      const refresh = document.createElement('button');
      refresh.type = 'button';
      refresh.className = 'orb-act';
      refresh.append(orbIcon('refresh'), document.createTextNode('Refresh'));
      refresh.title = 'Re-fetch title, description and preview image';
      refresh.addEventListener('click', () => orbFetchLinkMeta(item, true));
      actions.appendChild(refresh);
    }
    if (item.file) {
      const reveal = document.createElement('button');
      reveal.type = 'button';
      reveal.className = 'orb-act';
      reveal.append(orbIcon('folder'), document.createTextNode('Reveal'));
      reveal.addEventListener('click', async () => {
        const ok = await orbInvoke('orbit:reveal', item.file);
        if (ok === false) orbToast('File is no longer on disk');
      });
      actions.appendChild(reveal);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'orb-act danger';
    remove.append(orbIcon('trash'), document.createTextNode('Delete'));
    remove.addEventListener('click', () => orbDelete(item));
    actions.appendChild(remove);
    orbInspector.appendChild(actions);
  }

  function orbClipFiltered() {
    const q = orbQuery.trim().toLowerCase();
    if (!q) return orbClipItems;
    return orbClipItems.filter((clip) => String(clip.text || '').toLowerCase().includes(q));
  }

  async function orbLoadClipboard(force) {
    if (orbClipLoading) return;
    if (!orbHasBridge()) { orbClipLoaded = true; orbRender(); return; }
    if (orbClipLoaded && !force) return;
    orbClipLoading = true;
    const items = await orbInvoke('orbit:clipboard:list');
    orbClipLoading = false;
    if (Array.isArray(items)) {
      orbClipItems = items;
      orbClipLoaded = true;
    }
    if (orbFilter === 'clipboard') orbRender();
  }

  function orbClipTile(clip) {
    const tile = document.createElement('div');
    tile.className = 'orb-tile';
    tile.dataset.id = clip.id;
    tile.tabIndex = 0;
    tile.setAttribute('role', 'button');
    tile.setAttribute('aria-label', 'Copy clipboard item');

    const body = document.createElement('div');
    body.className = 'orb-card-body';
    const kicker = document.createElement('div');
    kicker.className = 'orb-card-kicker';
    kicker.append(orbIcon('clipboard'), document.createTextNode(clip.pinned ? 'Clipboard · pinned' : 'Clipboard'));
    const text = document.createElement('div');
    text.className = 'orb-card-text orb-clip-text';
    text.textContent = clip.text || '';
    text.title = clip.text || '';
    body.append(kicker, text);

    const actions = document.createElement('div');
    actions.className = 'orb-clip-actions';
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'orb-clip-btn' + (clip.pinned ? ' on' : '');
    pin.textContent = clip.pinned ? 'Unpin' : 'Pin';
    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      orbInvoke('orbit:clipboard:pin', clip.id, !clip.pinned).then(() => orbLoadClipboard(true));
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'orb-clip-btn danger';
    remove.textContent = 'Remove';
    remove.addEventListener('click', (e) => {
      e.stopPropagation();
      orbInvoke('orbit:clipboard:remove', clip.id).then(() => orbLoadClipboard(true));
    });
    actions.append(pin, remove);
    body.appendChild(actions);
    tile.appendChild(body);

    const copy = () => {
      orbInvoke('orbit:clipboard:copy', clip.id).then((ok) => {
        if (ok === false) orbToast('Could not copy that item');
        else orbToast('Copied to clipboard');
      });
    };
    tile.addEventListener('click', copy);
    tile.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        copy();
      }
    });
    return tile;
  }

  function orbRenderClipboard() {
    orbRenderFilters();
    const items = orbClipFiltered();
    orbCountEl.textContent = String(orbClipItems.length);
    orbEl.classList.toggle('empty', items.length === 0);
    orbEmptyTitle.textContent = orbClipItems.length ? 'Nothing matches in the clipboard' : 'Clipboard is empty';
    orbEmptyText.textContent = orbClipItems.length
      ? 'Try another search.'
      : 'Copy text anywhere on your Mac and it shows up here. Click an item to copy it again.';

    orbEl.classList.remove('has-sel');
    orbInspector.textContent = '';
    orbGrid.textContent = '';
    const frag = document.createDocumentFragment();
    items.forEach((clip) => frag.appendChild(orbClipTile(clip)));
    orbGrid.appendChild(frag);
  }

  function orbRender() {
    if (orbFilter === 'clipboard') {
      orbRenderClipboard();
      return;
    }
    const items = orbFiltered();
    orbCountEl.textContent = String(orbItems.length);
    orbEl.classList.toggle('empty', items.length === 0);
    orbEmptyTitle.textContent = orbItems.length ? 'Nothing matches in Orbit' : 'Orbit is empty';
    orbEmptyText.textContent = orbItems.length
      ? 'Try another filter, or clear the search.'
      : 'Drop screenshots, photos, videos or PDFs here — or save a note, bookmark or social post.';

    orbRenderFilters();
    orbGrid.textContent = '';
    const frag = document.createDocumentFragment();
    items.forEach((item) => frag.appendChild(orbTile(item)));
    orbGrid.appendChild(frag);
    orbRenderSelection();
    orbRenderInspector();
  }

  function orbRenderFilters() {
    orbFilters.textContent = '';
    ORB_FILTERS.forEach((filter) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'orb-chip' + (filter.id === orbFilter ? ' on' : '');
      chip.dataset.filter = filter.id;
      chip.textContent = filter.label;
      chip.addEventListener('click', () => {
        orbFilter = filter.id;
        orbTag = '';
        if (filter.id === 'clipboard') orbLoadClipboard(true);
        orbRender();
      });
      orbFilters.appendChild(chip);
    });
    const tags = [...new Set(orbItems.flatMap((item) => item.tags || []))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    if (tags.length) {
      const sep = document.createElement('span');
      sep.className = 'orb-filter-sep';
      orbFilters.appendChild(sep);
      tags.forEach((tag) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'orb-chip orb-chip-tag' + (orbTag === tag ? ' on' : '');
        chip.textContent = '#' + tag;
        chip.addEventListener('click', () => {
          orbTag = orbTag === tag ? '' : tag;
          orbRender();
        });
        orbFilters.appendChild(chip);
      });
    }
    if (orbFilter === 'clipboard' && orbClipItems.length) {
      const sep = document.createElement('span');
      sep.className = 'orb-filter-sep';
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'orb-chip';
      clear.textContent = 'Clear all';
      clear.title = 'Remove every unpinned clipboard item';
      clear.addEventListener('click', () => {
        orbInvoke('orbit:clipboard:clear').then(() => orbLoadClipboard(true));
      });
      orbFilters.append(sep, clear);
    }
  }

  function orbRecordToItem(record) {
    return {
      id: record.id,
      kind: record.kind,
      title: record.name,
      name: record.name,
      file: record.stored,
      url: record.url,
      size: record.size,
      ext: record.ext,
      addedAt: Date.now(),
      tags: [],
    };
  }

  function orbAddItems(items) {
    if (!items || !items.length) return;
    orbFilter = 'all';
    orbTag = '';
    orbQuery = '';
    orbSearchInput.value = '';
    orbItems.unshift(...items);
    orbSelected = items[0].id;
    orbSave();
    orbRender();
    orbScroll.scrollTop = 0;
  }

  async function orbImportPaths(paths) {
    if (!paths || !paths.length) return;
    const records = await orbInvoke('orbit:import', paths);
    if (Array.isArray(records) && records.length) {
      orbAddItems(records.map(orbRecordToItem));
      orbToast('Saved ' + records.length + (records.length === 1 ? ' item' : ' items'));
    } else {
      orbToast('Could not save those files');
    }
  }

  async function orbImportFiles(files) {
    const payload = [];
    for (const file of files) {
      try {
        const buffer = new Uint8Array(await file.arrayBuffer());
        let binary = '';
        for (let i = 0; i < buffer.length; i += 8192) {
          binary += String.fromCharCode.apply(null, buffer.subarray(i, i + 8192));
        }
        const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
        payload.push({ name: file.name || 'file.' + ext, ext, data: btoa(binary) });
      } catch (_) {}
    }
    if (!payload.length) { orbToast('Could not read those files'); return; }
    const records = await orbInvoke('orbit:import-buffer', payload);
    if (Array.isArray(records) && records.length) {
      orbAddItems(records.map(orbRecordToItem));
      orbToast('Saved ' + records.length + (records.length === 1 ? ' item' : ' items'));
    } else {
      orbToast('Could not save those files');
    }
  }

  async function orbPickFiles() {
    if (!orbHasBridge()) { orbToast('File import needs the desktop app'); return; }
    const paths = await orbInvoke('orbit:pick');
    if (!Array.isArray(paths) || !paths.length) return;
    await orbImportPaths(paths);
  }

  async function orbPasteImage() {
    if (!orbHasBridge()) { orbToast('Paste needs the desktop app'); return; }
    const record = await orbInvoke('orbit:clipboard-image');
    if (record && record.stored) {
      orbAddItems([orbRecordToItem(record)]);
      orbToast('Screenshot saved');
    } else if (record && record.error === 'unsupported') {
      orbToast('This build cannot read images from the clipboard — drop or import it instead');
    } else {
      orbToast('No image on the clipboard');
    }
  }

  function orbOpenSheet(kind) {
    orbDraft = kind;
    orbEl.classList.remove('menu-open');
    orbEl.classList.add('sheet-open');
    orbSheetTitle.textContent = kind === 'text' ? 'New text' : kind === 'link' ? 'New bookmark' : 'New social post';
    orbFieldTitle.classList.toggle('on', kind !== 'post');
    orbFieldUrl.classList.toggle('on', kind !== 'text');
    orbFieldPlatform.classList.toggle('on', kind === 'post');
    orbFieldAuthor.classList.toggle('on', kind === 'post');
    orbFieldBody.classList.toggle('on', true);
    orbInBodyLabel.textContent = kind === 'post' ? 'Post caption' : kind === 'link' ? 'Why save it' : 'Text';
    orbInTitle.value = '';
    orbInUrl.value = '';
    orbInAuthor.value = '';
    orbInBody.value = '';
    (kind === 'post' ? orbInAuthor : orbInTitle).focus();
  }

  function orbCloseSheet() {
    orbDraft = null;
    orbEl.classList.remove('sheet-open');
  }

  function orbSaveSheet() {
    if (!orbDraft) return;
    const kind = orbDraft;
    const title = orbInTitle.value.trim();
    const url = kind === 'text' ? '' : orbInUrl.value.trim();
    const body = orbInBody.value.trim();
    const author = kind === 'post' ? orbInAuthor.value.trim() : '';
    if (kind === 'link' && !/^https?:\/\//i.test(url)) { orbToast('Add a full http(s) link'); return; }
    if (!title && !body && !url) { orbToast('Nothing to save yet'); return; }
    const fallback = kind === 'link' ? (orbHost(url) || 'Bookmark') : kind === 'post' ? 'Social post' : 'Untitled note';
    const item = {
      id: orbUid(),
      kind,
      title: title || fallback,
      body,
      url,
      platform: kind === 'post' ? orbInPlatform.value : '',
      author,
      addedAt: Date.now(),
      tags: [],
    };
    orbCloseSheet();
    orbAddItems([item]);
    if (kind === 'link') orbFetchLinkMeta(item);
  }

  async function orbFetchLinkMeta(item, force) {
    if (!item || !item.url) return;
    if (force) orbToast('Fetching details…');
    const meta = await orbInvoke('orbit:fetch-meta', item.url);
    if (!meta) {
      if (force) orbToast('Could not fetch details for that link');
      return;
    }
    let changed = false;
    const host = orbHost(item.url);
    if (meta.title && (force || !item.title || item.title === host || item.title === 'Bookmark')) {
      item.title = meta.title;
      changed = true;
    }
    if (meta.description && (force || !item.body)) {
      item.body = meta.description;
      changed = true;
    }
    if (meta.image && (force || !item.image)) {
      item.image = meta.image;
      changed = true;
    }
    if (changed) {
      orbSave();
      orbRender();
      orbSelect(item.id);
      orbToast(force ? 'Details refreshed' : 'Bookmark details saved');
    } else if (force) {
      orbToast('No new details found');
    }
  }

  /* ---- orbit UI wiring ---- */
  document.getElementById('orbSearchBtn').addEventListener('click', () => {
    const open = orbEl.classList.toggle('searching');
    document.getElementById('orbSearchBtn').classList.toggle('on', open);
    if (open) {
      orbSearchInput.focus();
      orbSearchInput.select();
    } else {
      orbSearchInput.value = '';
      orbQuery = '';
      orbRender();
    }
  });
  orbSearchInput.addEventListener('input', () => {
    orbQuery = orbSearchInput.value;
    orbRender();
  });

  orbAddBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    orbEl.classList.toggle('menu-open');
  });

  document.addEventListener('click', (e) => {
    if (!orbEl.classList.contains('menu-open')) return;
    if (e.target.closest('#orbMenu') || e.target.closest('#orbAddBtn')) return;
    orbEl.classList.remove('menu-open');
  });

  function orbApplyView() {
    orbEl.classList.toggle('list-view', orbView === 'list');
    orbGridBtn.classList.toggle('on', orbView === 'grid');
    orbListBtn.classList.toggle('on', orbView === 'list');
    orbSortEl.value = orbSort;
    try { localStorage.setItem(ORB_VIEW_KEY, JSON.stringify({ mode: orbView, sort: orbSort })); } catch (_) {}
  }
  orbGridBtn.addEventListener('click', () => { orbView = 'grid'; orbApplyView(); });
  orbListBtn.addEventListener('click', () => { orbView = 'list'; orbApplyView(); });
  orbSortEl.addEventListener('change', () => { orbSort = orbSortEl.value; orbApplyView(); orbRender(); });

  orbViewerClose.addEventListener('click', orbCloseViewer);
  orbViewerOpen.addEventListener('click', () => {
    if (!orbViewing) return;
    if (orbViewing.file) {
      orbInvoke('orbit:open', orbViewing.file).then((ok) => { if (ok === false) orbToast('Could not open that file'); });
    } else if (orbViewing.url) {
      orbOpenExternal(orbViewing.url);
    }
  });
  orbViewer.addEventListener('click', (e) => {
    if (e.target === orbViewer) orbCloseViewer();
  });

  orbMenu.querySelectorAll('[data-orb-act]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.orbAct;
      orbEl.classList.remove('menu-open');
      if (action === 'files') orbPickFiles();
      else if (action === 'paste') orbPasteImage();
      else orbOpenSheet(action);
    });
  });

  document.getElementById('orbEmptyImport').addEventListener('click', orbPickFiles);
  document.getElementById('orbEmptyNote').addEventListener('click', () => orbOpenSheet('text'));
  document.getElementById('orbSheetCancel').addEventListener('click', orbCloseSheet);
  orbSheetSave.addEventListener('click', orbSaveSheet);

  orbEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (orbViewing) { orbCloseViewer(); e.stopPropagation(); return; }
      if (orbDraft) { orbCloseSheet(); e.stopPropagation(); return; }
      if (orbEl.classList.contains('menu-open')) { orbEl.classList.remove('menu-open'); e.stopPropagation(); return; }
      if (orbSelected) { orbSelect(null); e.stopPropagation(); return; }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && orbDraft && e.target.tagName === 'INPUT') {
      e.preventDefault();
      orbSaveSheet();
    }
  });

  function orbDroppedFiles(e) {
    const dt = e.dataTransfer;
    if (!dt) return null;
    const types = Array.from(dt.types || []);
    if (!types.includes('Files')) return null;
    return Array.from(dt.files || []);
  }

  orbEl.addEventListener('dragenter', (e) => {
    if (!orbDroppedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    orbEl.classList.add('dropping');
  });
  orbEl.addEventListener('dragover', (e) => {
    if (!orbDroppedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    orbEl.classList.add('dropping');
  });
  orbEl.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && orbEl.contains(e.relatedTarget)) return;
    orbEl.classList.remove('dropping');
  });
  orbEl.addEventListener('drop', async (e) => {
    const files = orbDroppedFiles(e);
    if (!files) return;
    e.preventDefault();
    e.stopPropagation();
    orbEl.classList.remove('dropping');
    if (!files.length) return;
    const paths = [];
    const rest = [];
    files.forEach((file) => {
      let resolved = '';
      try {
        if (window.electronAPI && typeof window.electronAPI.pathForFile === 'function') resolved = window.electronAPI.pathForFile(file);
      } catch (_) {}
      if (resolved) paths.push(resolved);
      else rest.push(file);
    });
    if (paths.length) await orbImportPaths(paths);
    if (rest.length) await orbImportFiles(rest);
  });

  // A file dropped anywhere else must not navigate the window away from the board.
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });

  orbLoad();
  orbApplyView();
  orbRender();

  /* ============================================================
     ARGON (ZivaiBot, embedded)
     The web app runs on this Mac (checkout: ~/Downloads/ZivaiBot,
     `pnpm dev:server` + `pnpm dev`); the main process keeps it alive and
     reports status. Its bots create canvas widgets through AKRA's MCP.
     ============================================================ */
  const rakazoAgentStage = document.getElementById('rakazoAgentStage');
  let rakazoFrame = null;

  const rakazoState = document.getElementById('rakazoState');
  const rakazoStateTitle = document.getElementById('rakazoStateTitle');
  const rakazoStateSub = document.getElementById('rakazoStateSub');
  const rakazoRetry = document.getElementById('rakazoRetry');

  let rakazoStatus = { state: 'idle', url: '', error: '' };
  let rakazoLoadedUrl = '';
  let rakazoFrameLoaded = false;
  let rakazoNavigatingUrl = '';
  let rakazoNativeUrl = '';
  // The OpenMausBot interface is a large bundle. Mounting it at launch was the
  // single biggest CPU spike in AKRA (a full minute of parsing and layout on
  // first paint), so it stays unmounted until the person opens ARGON.
  let rakazoUserOpened = false;

  // The ARGON app's UI code ships inside AKRA (vendor/openmausbot). The local
  // server serves it on 127.0.0.1:5199; AKRA mounts it natively in Shadow DOM
  // inside the ARGON pane, so no iframe and no separate window are needed.
  function clearRakazoNative() {
    rakazoNativeUrl = '';
    rakazoFrameLoaded = false;
    rakazoFrame = null;
    if (!rakazoAgentStage) return;
    try { if (window.NF && window.NF.NativeWidgetHost) window.NF.NativeWidgetHost.unmount(rakazoAgentStage); } catch (_) {}
    rakazoAgentStage.hidden = true;
  }

  window.__AKRA_BOARD__ = true;
  // Shared OpenMausBot composer bridge. ARGON runs as a native widget whose
  // scripts see a virtual window proxy, so the composer registers its live
  // actions/state on this one real object (by reference) instead of writing a
  // property the typing bar could never read.
  const akraOmbBus = {};
  window.__AKRA_OMB_BUS__ = akraOmbBus;
  function akraOmbBridge() {
    const b = window.__AKRA_OMB_BUS__;
    return b && typeof b.send === 'function' ? b : null;
  }
  function mountRakazoNative(rawUrl) {
    if (!rakazoAgentStage || !window.NF || !window.NF.NativeWidgetHost || !rawUrl) return false;
    const base = String(rawUrl).replace(/\/*$/, '/');
    if (rakazoNativeUrl === base) return true;
    rakazoNativeUrl = base;
    rakazoFrame = rakazoAgentStage;
    rakazoAgentStage.hidden = false;
    try { window.NF.NativeWidgetHost.unmount(rakazoAgentStage); } catch (_) {}
    fetch(base, { cache: 'no-cache' })
      .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
      .then((html) => {
        if (rakazoNativeUrl !== base) return null;
        return window.NF.NativeWidgetHost.mountHtml(rakazoAgentStage, html, {
          baseUrl: base,
          widgetId: 'argon',
          widgetName: 'ARGON',
          fill: true,
          onReady: () => { if (rakazoNativeUrl === base) rakazoFrameLoaded = true; },
        });
      })
      .catch(() => {
        if (rakazoNativeUrl !== base) return;
        clearRakazoNative();
        try { rakazoState.style.display = ''; } catch (_) {}
        rakazoStateTitle.textContent = 'ARGON is not running';
        rakazoStateSub.textContent = 'The ARGON interface could not be loaded from the local server.';
      });
    // If the native mount stays empty (for example a broken build), show the
    // status card again with Retry. ARGON never leaves the board.
    setTimeout(() => {
      if (rakazoNativeUrl !== base) return;
      try {
        const body = rakazoAgentStage.shadowRoot && rakazoAgentStage.shadowRoot.querySelector('.w-body');
        if (body && body.children.length) return;
        clearRakazoNative();
        rakazoState.style.display = '';
        rakazoRetry.style.display = '';
        rakazoStateTitle.textContent = 'ARGON did not open';
        rakazoStateSub.textContent = 'The local ARGON interface did not load. Choose Start ARGON.';
      } catch (_) {}
    }, 9000);
    return true;
  }

  function rakazoNavigate(url) {
    rakazoLoadedUrl = url;
    rakazoNavigatingUrl = '';
  }

  // Hand a prompt (and any picked files) to the live AKRA app. It runs its
  // own send path, so uploads and mentions behave like typed messages.
  function isOmbChatActive() {
    if (!rakazoAgentStage || rakazoAgentStage.hidden) return false;
    return !!akraOmbBridge();
  }

  function clearBotChatSelection() {
    if (selectedBotChatWidget() && typeof clearSelection === 'function') clearSelection();
  }

  if (rakazoAgentStage && rakazoAgentStage.parentElement) {
    rakazoAgentStage.parentElement.addEventListener('pointerdown', () => {
      if (!rakazoAgentStage.hidden) clearBotChatSelection();
    }, true);
  }

  function rakazoSend(text, files) {
    const bridge = akraOmbBridge();
    if (bridge) {
      return !!bridge.send(String(text || ''));
    }
    const frame = rakazoFrame && rakazoFrame.contentWindow;
    // Deliver whenever the app is loaded, even if the cached status is stale:
    // a missed "ready" event must never swallow what the user typed.
    if (!frame || !rakazoFrameLoaded) return false;
    try {
      frame.postMessage({ type: 'argon-send', text: String(text || ''), files: Array.isArray(files) ? files : [] }, '*');
      return true;
    } catch (_) {
      return false;
    }
  }

  // Every Enter in the AKRA typing bar either sends into the bot-chat card
  // the person clicked last, or makes a fresh OpenMausBot bot and board widget
  // dedicated to it. The card is the bot's chat only.
  const BOT_CHAT_WIDGET_ID = 'bot-chat';
  const BOT_CHAT_API = 'http://127.0.0.1:5199';
  const pendingBotNames = new Set();
  let lastSubmittedFiles = [];

  function botChatWidgetFor(id) {
    const widget = id ? widgets[id] : null;
    if (!widget || widget.kind !== 'widget') return null;
    if (String(widget.widgetId || '').toLowerCase() !== BOT_CHAT_WIDGET_ID) return null;
    if (!String(widget.botId || '').trim()) return null;
    return widget;
  }

  function isBotChatObject(el) {
    return !!(el && el.dataset && botChatWidgetFor(el.dataset.id));
  }

  // The bot-chat card the person clicked last, if it is still on the board.
  // Creating a card pans to it without selecting it, so a new card only takes
  // over the typing bar once it is actually clicked.
  function selectedBotChatWidget() {
    if (!selectedEl || !selectedEl.isConnected) return null;
    const id = selectedEl.dataset && selectedEl.dataset.id;
    if (!id || document.getElementById(id) !== selectedEl) return null;
    return botChatWidgetFor(id);
  }

  // Bot chat only needs the OpenMausBot stack, never the heavy ARGON UI.
  // Outside the desktop shell (plain browser / tests) there is no stack to
  // start, so the API is used directly.
  async function ensureRakazoReadyForBots() {
    if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') return true;
    if (rakazoStatus.state !== 'ready') {
      let status = null;
      try { status = await window.electronAPI.invoke('get-rakazo-status'); } catch (_) {}
      if (status && typeof status === 'object' && status.state) rakazoApply(status);
      else return true;
    }
    if (rakazoStatus.state === 'ready' && rakazoStatus.url) return true;
    if (rakazoStatus.state === 'failed') return false;
    return waitForRakazoReady(60000);
  }

  async function sendToBotChat(widget, text) {
    const message = String(text || '').trim();
    if (!widget || !message) return false;
    if (rakazoStatus.state !== 'ready') {
      const ready = await ensureRakazoReadyForBots();
      if (!ready) {
        orbToast('The bot service is not running. Open ARGON to start it.');
        return false;
      }
    }
    try {
      await botChatApi('/api/bots/' + encodeURIComponent(widget.botId) + '/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: message }),
      });
      const files = Array.isArray(lastSubmittedFiles) ? lastSubmittedFiles : [];
      lastSubmittedFiles = [];
      if (files.length) {
        const paths = files.map((f) => '- ' + (f.path || f.name)).join('\n');
        try {
          await botChatApi('/api/bots/' + encodeURIComponent(widget.botId) + '/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'Attachments:\n' + paths }),
          });
        } catch (_) {}
      }
      return true;
    } catch (err) {
      const why = err && err.message ? err.message : String(err);
      orbToast('Could not send to ' + (widget.name || 'this bot') + ': ' + why);
      return false;
    }
  }

  async function botChatApi(path, options) {
    const response = await fetch(BOT_CHAT_API + path, Object.assign({ cache: 'no-store' }, options || {}));
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      const detail = data && (data.error || data.message || data.detail);
      throw new Error(typeof detail === 'string' && detail ? detail : 'Request failed with status ' + response.status);
    }
    return data;
  }

  function chooseBotName(existingBots) {
    const taken = new Set(pendingBotNames);
    (Array.isArray(existingBots) ? existingBots : []).forEach((bot) => {
      const name = String((bot && bot.name) || '').trim().toLowerCase();
      if (name) taken.add(name);
    });
    let candidate = 'ARGON';
    if (taken.has(candidate.toLowerCase())) {
      for (let n = 2; n < 100000; n += 1) {
        const next = 'ARGON ' + n;
        if (!taken.has(next.toLowerCase())) { candidate = next; break; }
      }
    }
    return candidate;
  }

  async function createBotChatFromTyping(text) {
    const message = String(text || '').trim();
    // The bot service starts on demand. If this is the first thing the person
    // does after launch, wait for it instead of failing the request.
    if (rakazoStatus.state !== 'ready') {
      const wasOff = rakazoStatus.state !== 'starting';
      if (wasOff) orbToast('Starting the bot service…');
      const ready = await ensureRakazoReadyForBots();
      if (!ready) {
        orbToast('The bot service did not start. Open ARGON to start it, then try again.');
        return;
      }
    }
    // Reserve a name synchronously so two fast Enters never pick the same one
    // while their bot lists are still loading.
    let reservedName = chooseBotName([]);
    pendingBotNames.add(reservedName.toLowerCase());
    try {
      let existing = [];
      try {
        const list = await botChatApi('/api/bots?messages=0');
        existing = list && Array.isArray(list.bots) ? list.bots : [];
      } catch (_) {}
      // Re-check against the real bot list without counting our own hold.
      pendingBotNames.delete(reservedName.toLowerCase());
      reservedName = chooseBotName(existing);
      pendingBotNames.add(reservedName.toLowerCase());
      const created = await botChatApi('/api/bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: reservedName }),
      });
      const bot = created && created.bot;
      if (!bot || !bot.id) throw new Error('The bot service did not return a new bot.');
      const botId = String(bot.id);
      const botName = String(bot.name || reservedName).trim() || reservedName;
      const widgetId = createWidget({
        kind: 'widget',
        widgetId: BOT_CHAT_WIDGET_ID,
        botId,
        name: botName,
        w: 440,
        h: 580,
        source: 'user',
      });
      if (!widgetId) throw new Error('AKRA could not place the new bot chat widget on the board.');
      // focusObject selects the new card to bring it into view; drop that
      // highlight so the typing bar keeps making new bots until a card is
      // actually clicked.
      if (selectedEl && selectedEl.dataset && selectedEl.dataset.id === widgetId) clearSelection();
      if (message) {
        try {
          await botChatApi('/api/bots/' + encodeURIComponent(botId) + '/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: message }),
          });
        } catch (err) {
          const why = err && err.message ? err.message : String(err);
          orbToast(botName + ' was created, but its first message could not be sent: ' + why);
        }
      }
      const cFiles = Array.isArray(lastSubmittedFiles) ? lastSubmittedFiles : [];
      lastSubmittedFiles = [];
      if (cFiles.length) {
        const paths = cFiles.map((f) => '- ' + (f.path || f.name)).join('\n');
        try {
          await botChatApi('/api/bots/' + encodeURIComponent(botId) + '/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'Attachments:\n' + paths }),
          });
        } catch (_) {}
      }
      try { broadcastAppEvent('bot-chat:created', { botId, widgetId }, 'board'); } catch (_) {}
    } catch (err) {
      const why = err && err.message ? err.message : String(err);
      console.error('[AKRA] new bot chat failed:', err);
      orbToast('Could not create a new bot: ' + why);
    } finally {
      if (reservedName) pendingBotNames.delete(reservedName.toLowerCase());
    }
  }

  function rakazoSync() {
    const state = rakazoStatus.state || 'idle';
    rakazoState.classList.remove('off');
    rakazoRetry.style.display = 'none';

    if (state === 'ready' && rakazoStatus.url) {
      rakazoLoadedUrl = rakazoStatus.url;
      if (!rakazoUserOpened) {
        // Stack is running, but the heavy agent interface is not loaded yet.
        clearRakazoNative();
        rakazoNavigatingUrl = '';
        rakazoState.style.display = '';
        rakazoStateTitle.textContent = 'ARGON is ready';
        rakazoStateSub.textContent = 'Open the agent workspace when you need it. AKRA stays light until then.';
        rakazoRetry.textContent = 'Open ARGON';
        rakazoRetry.style.display = '';
        return;
      }
      if (mountRakazoNative(rakazoStatus.url)) {
        rakazoState.style.display = 'none';
        rakazoStateTitle.textContent = 'ARGON is ready';
        rakazoStateSub.textContent = '';
        return;
      }
      rakazoState.style.display = '';
      rakazoStateTitle.textContent = 'ARGON is ready';
      rakazoStateSub.textContent = 'Open this board in AKRA to use ARGON here.';
      return;
    }

    clearRakazoNative();
    rakazoState.style.display = '';
    if (state === 'starting') {
      rakazoNavigatingUrl = '';
      rakazoStateTitle.textContent = 'Starting ARGON…';
      rakazoStateSub.textContent = 'Booting the agent app and its web interface';
      return;
    }

    rakazoNavigatingUrl = '';
    rakazoStateTitle.textContent = state === 'failed' ? 'ARGON is not running' : state === 'idle' ? 'ARGON is off' : 'Connecting to ARGON…';
    rakazoStateSub.textContent = state === 'idle'
      ? 'Open it when you need the agent workspace. AKRA starts light and leaves it off until then.'
      : (rakazoStatus.error || 'Looking for the local stack on this Mac');
    rakazoRetry.textContent = 'Open ARGON';
    rakazoRetry.style.display = state === 'failed' || state === 'idle' ? '' : 'none';
  }

  function rakazoApply(status) {
    if (!status) return;
    rakazoStatus = status;
    rakazoSync();
  }

  try {
    if (window.electronAPI) {
      window.electronAPI.invoke('get-rakazo-status').then(rakazoApply).catch(() => {});
      window.electronAPI.on('rakazo-status', rakazoApply);
      // The main process only announces state changes, so a status event that
      // lands while this page is reloading is lost. Re-check until it is ready.
      setInterval(() => {
        if (rakazoStatus.state !== 'starting') return;
        window.electronAPI.invoke('get-rakazo-status').then(rakazoApply).catch(() => {});
      }, 2500);
    }
  } catch (_) {}
  rakazoSync();

  function rakazoOpen() {
    if (rakazoStatus.state === 'failed') { rakazoUserOpened = true; return false; }
    rakazoUserOpened = true;
    if (rakazoStatus.state === 'ready' && rakazoStatus.url) { rakazoSync(); return true; }
    // Off or still connecting: remembering the request is enough. The status
    // handler mounts the interface as soon as the stack reports ready.
    if (rakazoStatus.state === 'idle') startRakazoStack();
    return true;
  }

  // Ask the host to start the OpenMausBot stack. The host no longer starts it
  // from a status probe, so launch stays light until ARGON or a bot chat needs it.
  function startRakazoStack() {
    let pending = null;
    try {
      if (window.electronAPI) pending = window.electronAPI.invoke('start-rakazo');
    } catch (_) {}
    rakazoStatus = { state: 'starting', url: '', error: '' };
    rakazoSync();
    return Promise.resolve(pending).then(rakazoApply).catch(() => {});
  }

  // Resolves true once the stack is ready, false if it failed or timed out.
  // Called by ARGON open and by bot chat, the only features that need it.
  function waitForRakazoReady(timeoutMs) {
    if (rakazoStatus.state === 'ready' && rakazoStatus.url) return Promise.resolve(true);
    if (rakazoStatus.state === 'failed') return Promise.resolve(false);
    const pending = new Promise((resolve) => {
      const began = Date.now();
      const timer = setInterval(() => {
        if (rakazoStatus.state === 'ready' && rakazoStatus.url) { clearInterval(timer); resolve(true); }
        else if (rakazoStatus.state === 'failed' || Date.now() - began > (timeoutMs || 60000)) { clearInterval(timer); resolve(false); }
      }, 400);
    });
    if (rakazoStatus.state !== 'starting') startRakazoStack();
    return pending;
  }

  rakazoRetry.addEventListener('click', () => {
    if (rakazoOpen()) return;
    // Failed: stop whatever is left and start the stack again.
    clearRakazoNative();
    rakazoStatus = { state: 'starting', url: '', error: '' };
    rakazoSync();
    try {
      if (window.electronAPI) window.electronAPI.invoke('restart-rakazo').then(rakazoApply).catch(() => {});
    } catch (_) {}
  });

  // Clicking anywhere on the ready card opens ARGON too, not just the button.
  if (rakazoAgentStage && rakazoAgentStage.parentElement) {
    rakazoAgentStage.parentElement.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('#rakazoRetry')) return;
      if (rakazoUserOpened || rakazoAgentStage.hidden === false) return;
      rakazoOpen();
    });
  }
  /* ARGON sidebar: the agent app, plus the FreeLLMAPI router dashboard as a
     section of the same card. */
  const rkRail = document.getElementById('rakazoSide');
  const rkPanes = {
    agent: document.getElementById('rakazoPaneAgent'),
    orbit: document.getElementById('rakazoPaneOrbit'),
    freellmapi: document.getElementById('rakazoPaneLlm'),
    comfyui: document.getElementById('rakazoPaneComfyui'),
    voicebox: document.getElementById('rakazoPaneVoicebox'),
    hyperframes: document.getElementById('rakazoPaneHyperframes'),
    openwhispr: document.getElementById('rakazoPaneOpenwhispr'),
  };
  const rkLlmFrame = document.getElementById('rkLlmFrame');
  const rkLlmEmpty = document.getElementById('rkLlmEmpty');
  const rkLlmEmptyTitle = document.getElementById('rkLlmEmptyTitle');
  const rkLlmEmptyText = document.getElementById('rkLlmEmptyText');
  const rkLlmStatusEl = document.getElementById('rkLlmStatus');

  function rkLlmState(kind, text) {
    if (!rkLlmStatusEl) return;
    rkLlmStatusEl.textContent = text;
    rkLlmStatusEl.className = 'rk-llm-status' + (kind ? ' ' + kind : '');
  }

  function rkLlmShow(on) {
    if (rkLlmFrame) rkLlmFrame.hidden = !on;
    if (rkLlmEmpty) rkLlmEmpty.hidden = on;
  }

  function rkLlmSetEmpty(title, text) {
    if (rkLlmEmptyTitle) rkLlmEmptyTitle.textContent = title;
    if (rkLlmEmptyText) rkLlmEmptyText.textContent = text;
  }

  // The router is embedded in AKRA and starts with the app; the board asks the
  // main process for its actual endpoint and loads the dashboard from there.
  // No separate app, no manual endpoint, no Connect step.
  async function rkLlmConnect(restart) {
    if (!rkLlmFrame) return;
    rkLlmState('', restart ? 'Restarting…' : 'Starting…');
    rkLlmShow(false);
    rkLlmSetEmpty(restart ? 'Restarting FreeLLMAPI…' : 'Starting FreeLLMAPI…', 'The embedded router starts with AKRA.');
    let result = null;
    try {
      const invoke = window.electronAPI && window.electronAPI.invoke;
      if (!invoke) throw new Error('The embedded engine is only available inside AKRA.');
      result = await invoke(restart ? 'freellmapi:restart' : 'freellmapi:status');
      if (!restart && result && !result.running) {
        // Nothing starts the embedded router on its own; do it the first time
        // its tab asks for the dashboard.
        result = await invoke('freellmapi:start');
      }
    } catch (error) {
      result = { running: false, error: String((error && error.message) || error || 'Could not reach the embedded engine') };
    }
    if (result && result.running && result.endpoint) {
      rkLlmState('on', 'Running');
      rkLlmShow(true);
      // Frame the dashboard through AKRA's loopback embed proxy: the upstream
      // server refuses framing (X-Frame-Options / frame-ancestors), and the
      // native WKWebView has no response-header filter to strip them.
      const frameUrl = (result.embedEndpoint || result.endpoint) + '/';
      if (rkLlmFrame.getAttribute('src') !== frameUrl) rkLlmFrame.src = frameUrl;
    } else {
      rkLlmState('off', 'Unavailable');
      rkLlmShow(false);
      rkLlmFrame.removeAttribute('src');
      rkLlmSetEmpty('FreeLLMAPI could not start', (result && result.error) || 'The embedded engine did not respond.');
    }
  }

  let rkLlmLoaded = false;
  function rkLlmLoad() {
    if (rkLlmLoaded) return;
    rkLlmLoaded = true;
    rkLlmConnect(false);
  }

  /* The embedded local services (ComfyUI, voicebox, hyperframes, OpenWhispr)
     get their own rail tabs. Each pane is a status bar plus the service's own
     UI in an iframe, started and installed on demand through the main process. */
  const RK_SERVICES = {
    comfyui: { label: 'ComfyUI', hint: 'ComfyUI installs its Python runtime on first use.' },
    voicebox: { label: 'voicebox', hint: 'voicebox installs its Python and web runtime on first use.' },
    hyperframes: { label: 'hyperframes', hint: 'hyperframes installs its Bun workspace on first use.' },
    openwhispr: { label: 'Zivai', hint: 'Zivai starts with AKRA.', path: '/?panel=true', widgetId: 'zivai' },
  };
  const rkServiceState = {};
  Object.keys(RK_SERVICES).forEach((id) => {
    const pane = rkPanes[id];
    if (!pane) return;
    const st = {
      id,
      label: RK_SERVICES[id].label,
      hint: RK_SERVICES[id].hint,
      status: pane.querySelector('[data-rk-status]'),
      url: '',
      empty: pane.querySelector('[data-rk-empty]'),
      emptyTitle: pane.querySelector('[data-rk-empty-title]'),
      emptyText: pane.querySelector('[data-rk-empty-text]'),
      reload: pane.querySelector('[data-rk-reload]'),
      retry: pane.querySelector('[data-rk-retry]'),
      native: pane.querySelector('[data-rk-native]'),
      mountedUrl: '',
      timer: 0,
      active: false,
      last: null,
    };
    rkServiceState[id] = st;

    const setStatus = (kind, text) => {
      if (!st.status) return;
      st.status.textContent = text;
      st.status.className = 'rk-llm-status' + (kind ? ' ' + kind : '');
    };
    const setFrame = (on) => {
      if (st.frame) st.frame.hidden = !on;
      if (st.empty) st.empty.hidden = on;
    };
    const setEmpty = (title, text) => {
      if (st.emptyTitle) st.emptyTitle.textContent = title;
      if (st.emptyText) st.emptyText.textContent = text;
    };
    const clearNative = () => {
      st.mountedUrl = '';
      if (!st.native) return;
      try { if (window.NF && window.NF.NativeWidgetHost) window.NF.NativeWidgetHost.unmount(st.native); } catch (_) {}
      st.native.innerHTML = '';
      st.native.hidden = true;
    };
    // Services whose client code ships inside AKRA (Zivai / OpenWhispr) mount
    // natively in a Shadow DOM card instead of an iframe or a separate window.
    const mountNative = (url) => {
      if (!st.native || !url || !window.NF || !window.NF.NativeWidgetHost) return false;
      if (st.mountedUrl === url) return true;
      st.mountedUrl = url;
      st.native.hidden = false;
      try { window.NF.NativeWidgetHost.unmount(st.native); } catch (_) {}
      fetch(url, { cache: 'no-cache' })
        .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
        .then((html) => {
          if (st.mountedUrl !== url) return null;
          return window.NF.NativeWidgetHost.mountHtml(st.native, html, {
            baseUrl: url,
            widgetId: RK_SERVICES[id].widgetId || id,
            widgetName: st.label,
            fill: true,
          });
        })
        .then(() => { if (st.mountedUrl === url && st.empty) st.empty.hidden = true; })
        .catch((err) => {
          if (st.mountedUrl !== url) return;
          clearNative();
          setStatus('off', 'Unavailable');
          setEmpty(st.label + ' could not open', String((err && err.message) || err));
        });
      return true;
    };
    st.clearNative = clearNative;
    const poll = () => {
      clearTimeout(st.timer);
      st.timer = setTimeout(async () => {
        if (!st.active) return;
        try {
          const invoke = window.electronAPI && window.electronAPI.invoke;
          if (!invoke) return;
          const all = await invoke('embedded:status');
          const result = all && all[id];
          if (result) rkServiceApply(st, result);
        } catch (_) {}
      }, 1200);
    };
    const render = (result) => {
      st.last = result;
      if (!result) return;
      const base = result.url ? String(result.url).replace(/\/+$/, '') : '';
      const url = base ? base + (RK_SERVICES[id].path || '/') : '';
      st.url = url;
      if (result.running && result.healthy) {
        clearTimeout(st.timer);
        setStatus('on', 'Running');
        if (st.native && window.NF && window.NF.NativeWidgetHost && url) {
          if (st.empty) st.empty.hidden = true;
          mountNative(url);
          return;
        }
        if (st.empty) { st.empty.hidden = false; setEmpty(st.label + ' needs the AKRA desktop app', 'The service UI runs inside AKRA.'); }
        return;
      }
      if (st.clearNative) st.clearNative();
      if (st.empty) st.empty.hidden = false;
      if (result.installing) {
        const pct = Math.max(0, Math.min(100, Number(result.installProgress) || 0));
        setStatus('', 'Installing ' + pct + '%');
        setEmpty('Installing ' + st.label + ' (' + pct + '%)', result.installStep || st.hint);
        poll();
      } else if (result.starting) {
        setStatus('', 'Starting…');
        setEmpty('Starting ' + st.label + '…', 'The embedded service runs locally on this Mac.');
        poll();
      } else if (result.error) {
        clearTimeout(st.timer);
        setStatus('off', 'Unavailable');
        setEmpty(st.label + ' could not start', result.error);
      } else if (result.installed) {
        clearTimeout(st.timer);
        setStatus('', 'Stopped');
        setEmpty(st.label + ' is stopped', 'Choose Retry to start it again.');
      } else {
        setStatus('', 'Preparing…');
        setEmpty('Preparing ' + st.label + '…', st.hint);
        poll();
      }
    };
    st.render = render;
    st.kick = async (restart) => {
      st.active = true;
      clearTimeout(st.timer);
      setStatus('', restart ? 'Restarting…' : 'Starting…');
      setFrame(false);
      if (restart && st.clearNative) st.clearNative();
      setEmpty(restart ? 'Restarting ' + st.label + '…' : 'Starting ' + st.label + '…', st.hint);
      try {
        const invoke = window.electronAPI && window.electronAPI.invoke;
        if (!invoke) throw new Error('The embedded service is only available inside AKRA.');
        if (restart) { try { await invoke('embedded:stop', id); } catch (_) {} }
        const result = await invoke('embedded:start', id);
        render(result);
        if (result && !result.running && !result.installed && !result.installing && !result.starting && !result.error) {
          const started = await invoke('embedded:install', id);
          render(started);
        }
      } catch (error) {
        render({ running: false, healthy: false, starting: false, installing: false, error: String((error && error.message) || error) });
      }
    };
    if (st.reload) {
      st.reload.addEventListener('click', () => { if (st.clearNative) st.clearNative(); st.kick(false); });
    }
    if (st.retry) {
      st.retry.addEventListener('click', () => st.kick(true));
    }
  });

  function rkServiceApply(st, result) {
    if (st && st.render) st.render(result);
  }

  function rkShow(tab) {
    if (rkRail) rkRail.querySelectorAll('button[data-rk-tab]').forEach((b) => b.classList.toggle('on', b.dataset.rkTab === tab));
    Object.entries(rkPanes).forEach(([key, node]) => { if (node) node.hidden = key !== tab; });
    // Choosing the ARGON tab is an explicit request to open the agent UI.
    if (tab === 'agent') rakazoOpen();
    Object.values(rkServiceState).forEach((st) => {
      st.active = st.id === tab;
      const invoke = window.electronAPI && window.electronAPI.invoke;
      if (st.id === tab) {
        // Back in this tab: cancel a pending idle stop and start the backend.
        clearTimeout(st.idleTimer);
        st.idleTimer = null;
      } else {
        // Leave the tab: free the mounted UI now, then stop the backend when
        // it stays unused for a while. A long job still has time to finish.
        try { if (st.clearNative) st.clearNative(); } catch (_) {}
        if (st.last && st.last.running && invoke && !st.idleTimer) {
          st.idleTimer = setTimeout(() => {
            st.idleTimer = null;
            if (!st.active) { try { invoke('embedded:stop', st.id); } catch (_) {} }
          }, 5 * 60 * 1000);
        }
      }
    });
    if (tab === 'freellmapi') rkLlmLoad();
    const svc = rkServiceState[tab];
    if (svc && svc.kick) {
      if (svc.last && svc.last.running && svc.last.healthy) svc.render(svc.last);
      else svc.kick(false);
    }
  }

  if (rkRail) {
    rkRail.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-rk-tab]');
      if (btn) rkShow(btn.dataset.rkTab);
    });
  }
  const rkLlmReloadBtn = document.getElementById('rkLlmReload');
  if (rkLlmReloadBtn) {
    rkLlmReloadBtn.addEventListener('click', () => {
      rkLlmFrame.removeAttribute('src');
      rkLlmConnect(false);
    });
  }
  const rkLlmRetryBtn = document.getElementById('rkLlmRetry');
  if (rkLlmRetryBtn) {
    rkLlmRetryBtn.addEventListener('click', () => {
      rkLlmFrame.removeAttribute('src');
      rkLlmConnect(true);
    });
  }

  /* ============================================================
     ORBIT AGENT: typing bar → board actions
     ============================================================ */
  const agentConsole = document.getElementById('agentConsole');
  const acBody = document.getElementById('acBody');
  let agentHideTimer = 0;
  let promptBusy = false;

  const NOTE_COLORS = {
    silver: ['#f4f4f5', '#d4d4d8', '#3f3f46'],  // Silver palette: light, medium, dark gray
    white: ['#ffffff', '#f9fafb', '#f3f4f6'],  // White palette: pure white with subtle gray
    amber: ['#fffbeb', '#f59e0b', '#78350f'],
    sky: ['#eff6ff', '#3b82f6', '#1e3a8a'],
    emerald: ['#ecfdf5', '#10b981', '#064e3b'],
    rose: ['#fff1f2', '#f43f5e', '#881337'],
    violet: ['#f5f3ff', '#8b5cf6', '#4c1d95'],
    slate: ['#f8fafc', '#64748b', '#0f172a'],
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function objectTitle(id) {
    const el = document.getElementById(id);
    if (!el) return id;
    // Headerless widgets (AKRA, user widgets) carry their name here.
    const named = el.dataset && el.dataset.title;
    if (named) return String(named).replace(/\s+/g, ' ').trim();
    const node = el.querySelector('.panel-title, .card-title, .title');
    const text = node ? node.textContent : id;
    return String(text || id).replace(/\s+/g, ' ').trim();
  }

  /* ============================================================
     NOTES: plain text cards on the board (no widget runtime)
     ============================================================ */
  const NOTES_KEY = 'wb:v1:notes';
  const notes = {};

  function saveNotes() {
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch (_) {}
  }

  function noteColor(color) {
    return NOTE_COLORS[color] || NOTE_COLORS.amber;
  }

  function noteEl(id) {
    return document.getElementById(id);
  }

  function noteBodyHtml(text, color) {
    const palette = noteColor(color);
    return (
      '<div class="note-text" style="min-height:100%;' +
      'background:' + palette[0] + ';border-top:4px solid ' + palette[1] +
      ';color:' + palette[2] + '">' +
      escapeHtml(text) +
      '</div>'
    );
  }

  function buildNoteElement(id) {
    const note = notes[id];
    if (!note) return null;
    const el = document.createElement('div');
    el.className = 'obj obj-note panel panel-note';
    el.id = id;
    el.dataset.id = id;
    el.dataset.kind = 'panel';
    el.innerHTML =
      '<div class="panel-head" data-drag>' +
        '<div class="panel-ico amber">📝</div>' +
        '<div class="panel-titles">' +
          '<div class="panel-title"></div>' +
          '<div class="panel-sub">Note</div>' +
        '</div>' +
      '</div>' +
      '<div class="note-body" data-drag></div>';
    el.querySelector('.panel-title').textContent = note.title || 'Note';
    el.querySelector('.note-body').innerHTML = noteBodyHtml(note.text, note.color);
    return el;
  }

  function createNote(text, color, opts) {
    const body = String(text || '').trim();
    if (!body) return null;
    const options = opts || {};
    const pick = (value, fallback) => {
      if (value === null || value === undefined || value === '') return fallback;
      const n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    };
    const id = options.id || 'note-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    notes[id] = {
      id,
      title: String(options.title || body.split('\n')[0].slice(0, 48) || 'Note'),
      text: body,
      color: NOTE_COLORS[color] ? color : 'amber',
      x: snapGrid(pick(options.x, 96)),
      y: snapGrid(pick(options.y, 96)),
      w: Math.max(MIN_W, snapGrid(pick(options.w, 320))),
      h: Math.max(MIN_H, snapGrid(pick(options.h, 224))),
    };
    const note = notes[id];
    const node = buildNoteElement(id);
    if (!node) return null;
    byId[id] = { id, x: note.x, y: note.y, w: note.w, h: note.h };
    state[id] = { x: note.x, y: note.y, w: note.w, h: note.h, z: ++zTop };
    world.appendChild(node);
    objectEls.push(node);
    bindObject(node);
    applyObject(node);
    saveNotes();
    saveBoard();
    drawMiniMap();
    syncNameBadges();
    if (!options.skipAction && window.actionsModule) {
      window.actionsModule.dispatch({
        type: window.actionsModule.ActionType.CREATE,
        payload: {
          id,
          kind: 'note',
          data: { note: { ...note }, state: { ...state[id] } },
          previousState: { x: note.x, y: note.y, w: note.w, h: note.h, z: state[id].z },
        },
        source: options.source || 'user',
        description: 'Create note',
      });
    }
    return id;
  }

  function updateNote(id, patch, opts) {
    const note = notes[id];
    if (!note) return false;
    const options = opts || {};
    const src = patch || {};
    const previous = { text: note.text, title: note.title, color: note.color };
    let changed = false;
    if (typeof src.text === 'string' && src.text.trim() && src.text.trim() !== note.text) {
      note.text = src.text.trim();
      const body = noteEl(id);
      const holder = body && body.querySelector('.note-body');
      if (holder) holder.innerHTML = noteBodyHtml(note.text, note.color);
      changed = true;
    }
    if (typeof src.title === 'string' && src.title.trim() && src.title.trim() !== note.title) {
      note.title = src.title.trim().slice(0, 120);
      const node = noteEl(id);
      const title = node && node.querySelector('.panel-title');
      if (title) title.textContent = note.title;
      changed = true;
    }
    if (typeof src.color === 'string' && NOTE_COLORS[src.color] && src.color !== note.color) {
      note.color = src.color;
      const holder = noteEl(id) && noteEl(id).querySelector('.note-body');
      if (holder) holder.innerHTML = noteBodyHtml(note.text, note.color);
      changed = true;
    }
    saveNotes();
    if (changed && !options.skipAction && window.actionsModule) {
      const type = src.color !== undefined && src.text === undefined
        ? window.actionsModule.ActionType.NOTE_COLOR
        : window.actionsModule.ActionType.NOTE_EDIT;
      const current = type === window.actionsModule.ActionType.NOTE_COLOR ? note.color : note.text;
      const before = type === window.actionsModule.ActionType.NOTE_COLOR ? previous.color : previous.text;
      window.actionsModule.dispatch({
        type,
        payload: { id, previous: before, current },
        source: options.source || 'user',
        description: type === window.actionsModule.ActionType.NOTE_COLOR ? 'Change note color' : 'Edit note',
      });
    }
    return true;
  }

  function deleteNote(id, opts) {
    const options = opts || {};
    if (!notes[id]) return false;
    const snapshot = { note: { ...notes[id] }, state: state[id] ? { ...state[id] } : null };
    const node = noteEl(id);
    if (node) {
      node.remove();
      const idx = objectEls.indexOf(node);
      if (idx >= 0) objectEls.splice(idx, 1);
      if (selectedEl === node) clearSelection();
    }
    delete notes[id];
    delete state[id];
    delete byId[id];
    saveNotes();
    saveBoard();
    drawMiniMap();
    syncNameBadges();
    window.selectionModule?.onObjectDeleted?.(id);
    if (!options.skipAction && window.actionsModule) {
      window.actionsModule.dispatch({
        type: window.actionsModule.ActionType.DELETE,
        payload: {
          id,
          kind: 'note',
          data: snapshot,
          previousState: snapshot.state,
        },
        source: options.source || 'user',
        description: 'Delete note',
      });
    }
    return true;
  }

  function restoreNotes() {
    Object.keys(notes).forEach((id) => {
      if (document.getElementById(id) || !notes[id]) return;
      const note = notes[id];
      if (savedGeometry && savedGeometry[id]) {
        const g = savedGeometry[id];
        if (Number.isFinite(g.x)) note.x = snapGrid(g.x);
        if (Number.isFinite(g.y)) note.y = snapGrid(g.y);
        if (Number.isFinite(g.w)) note.w = Math.max(MIN_W, snapGrid(g.w));
        if (Number.isFinite(g.h)) note.h = Math.max(MIN_H, snapGrid(g.h));
      }
      const node = buildNoteElement(id);
      if (!node) return;
      byId[id] = { id, x: note.x, y: note.y, w: note.w, h: note.h };
      state[id] = { x: note.x, y: note.y, w: note.w, h: note.h, z: ++zTop };
      world.appendChild(node);
      objectEls.push(node);
      bindObject(node);
      applyObject(node);
    });
  }

  try {
    const stored = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      Object.keys(stored).forEach((id) => {
        const n = stored[id];
        if (!n || typeof n.text !== 'string' || !n.text.trim()) return;
        notes[id] = {
          id,
          title: String(n.title || n.text.slice(0, 48) || 'Note'),
          text: n.text,
          color: NOTE_COLORS[n.color] ? n.color : 'amber',
          x: Number(n.x) || 96,
          y: Number(n.y) || 96,
          w: Number(n.w) || 320,
          h: Number(n.h) || 224,
        };
      });
    }
  } catch (_) {}

  /* ============================================================
     WIDGET SYSTEM: user-created widgets (AKRA page / website / HTML)
     Every widget is a normal board object, so drag, resize, z-order,
     hide/restore, minimap, Fit, rename and layout lock all apply.
     ============================================================ */
  const WIDGETS_KEY = 'wb:v1:widgets';
  /* First failure each widget frame reports while loading, so a create or an
     update can be answered with the real error instead of "ok". */
  const widgetRuntimeErrors = {};
  // Widget requests can be retried when an ack is lost; run each id once.
  const widgetInvokeSeen = new Set();
  function widgetOfSource(source) {
    if (!source) return null;
    const node = objectEls.find((n) => {
      const frame = n.querySelector && n.querySelector('[data-w-frame]');
      return frame && frame.contentWindow === source;
    });
    return node ? node.dataset.id : null;
  }
  /* HTML that is still being written, one append at a time. Kept in memory
     only: a draft is not a widget yet and must never be restored on reload. */
  const widgetDrafts = {};
  /* Elision comments left behind by a model mean it skipped part of what the
     user gave it. Refuse those instead of mounting a stub. */
  function widgetElision(html) {
    const text = String(html || '');
    const patterns = [
      { re: /\/\*[^*\n]*\.\.\.[^*\n]*\*\//g, what: 'a skipped block' },
      { re: /\/\/[ \t]*\.\.\.[ \t]*$/gm, what: 'a skipped line' },
      { re: /\.\.\.[ \t]*(rest|remaining|same as|unchanged|implementation|omitted|etc\.?)\b/gi, what: 'a skipped section' },
      { re: /\b(your code here|implementation goes here|rest of the code|placeholder code|simplified (math|implementation|version))\b/gi, what: 'a placeholder note' },
    ];
    for (const { re, what } of patterns) {
      re.lastIndex = 0;
      const hit = re.exec(text);
      if (!hit) continue;
      const line = text.slice(0, hit.index).split('\n').length;
      const snippet = text.split('\n')[line - 1].trim().slice(0, 120);
      return 'line ' + line + ' has ' + what + ' — ' + snippet;
    }
    return '';
  }
  async function widgetFailure(id, ms) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (widgetRuntimeErrors[id]) return widgetRuntimeErrors[id];
      await new Promise((r) => setTimeout(r, 60));
    }
    return widgetRuntimeErrors[id] || '';
  }

  const WIDGET_BASE_CSS = [
    'html,body{height:100%;margin:0;}',
    'body{font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;',
    'color:#3f3f46;background:transparent!important;-webkit-font-smoothing:antialiased;overflow:auto;}',
    '*,*::before,*::after{box-sizing:border-box;}',
    'img,video,canvas,svg{max-width:100%;}',
    'a{color:#2563eb;}',
  ].join('');

  const WIDGET_BRIDGE_JS = [
    '(function(){',
    'function send(m){try{parent.postMessage(m,"*")}catch(e){}}',
    'window.argon={state:null,setState:function(v){send({type:"argon-widget:set-state",state:v})},resize:function(w,h){send({type:"argon-widget:resize",w:w,h:h})},notify:function(m){send({type:"argon-widget:notify",message:m})},ask:function(p){send({type:"argon-widget:ask",prompt:p})},open:function(u){send({type:"argon-widget:open",url:u})}};',
    'window.addEventListener("message",function(e){var d=e.data||{};if(d.type!=="argon-widget:state")return;window.argon.state=d.state;try{window.dispatchEvent(new CustomEvent("argon:state",{detail:d.state}))}catch(_){}});',
    'send({type:"argon-widget:ready",title:document.title||""});',
    'document.addEventListener("click",function(e){',
    'var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;',
    'var h=a.getAttribute("href")||"";if(!/^(https?:|mailto:)/i.test(h))return;',
    'e.preventDefault();send({type:"argon-widget:open",url:a.href});',
    '},true);',
    'try{new MutationObserver(function(){send({type:"argon-widget:title",title:document.title||""})}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}',
    '})();',
  ].join('');

  /* Runs before the widget's own script, so a syntax or runtime failure is
     reported to the board. The board turns it into the tool result AKRA
     reads, instead of leaving a silently blank card on the canvas. */
  const WIDGET_GUARD_JS = [
    '(function(){',
    'function send(m){try{parent.postMessage(m,"*")}catch(e){}}',
    'window.addEventListener("error",function(e){',
    'var t=e.target;',
    'if(t&&t!==window&&t.tagName&&t.tagName!=="SCRIPT"){return}',
    'if(t&&t!==window){send({type:"argon-widget:error",message:"Script failed to load: "+String(t.src||"inline"),line:0,column:0});return}',
    'send({type:"argon-widget:error",message:String(e.message||"Script error"),line:e.lineno||0,column:e.colno||0});',
    '},true);',
    'window.addEventListener("unhandledrejection",function(e){',
    'var r=e.reason;send({type:"argon-widget:error",message:"Unhandled promise rejection: "+String((r&&r.message)||r||""),line:0,column:0});',
    '});',
    '})();',
  ].join('');

  function widgetHtmlDocument(source) {
    const html = String(source || '');
    const bridge = '<script>' + WIDGET_BRIDGE_JS + '<\/script>';
    const guard = '<script>' + WIDGET_GUARD_JS + '<\/script>';
    // Keep the guard on one line so line numbers in errors still line up.
    const withGuard = (doc) => {
      if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => m + guard);
      if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, (m) => m + '<head>' + guard + '</head>');
      return guard + doc;
    };
    if (/<html[\s>]/i.test(html)) {
      const withBridge = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, bridge + '</body>') : html + bridge;
      return withGuard(withBridge);
    }
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' + guard +
      '<style>' + WIDGET_BASE_CSS + '</style></head><body>' + html + bridge + '</body></html>';
  }

  function widgetKindLabel(kind) {
    return kind === 'page' ? 'ARGON page'
      : kind === 'html' ? 'HTML'
      : kind === 'widget' ? 'Widget'
      : kind === 'computer' ? 'My Computer'
      : kind === 'os' ? 'Virtual devices simulators'
      : kind === 'zivaibot' ? 'ARGON widget'
      : 'Website';
  }
  function widgetKindPill(kind) {
    return kind === 'html' ? 'violet'
      : kind === 'page' ? 'sky'
      : kind === 'widget' ? 'violet'
      : kind === 'computer' ? 'red'
      : kind === 'os' ? 'amber'
      : kind === 'zivaibot' ? 'emerald'
      : 'ok';
  }

  /* LOD card: a small static face for a widget that is zoomed out. It carries
     only what a thumbnail can show: icon, title, status and last update. */
  const LOD_ICONS = {
    computer: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
    os: '<rect x="6" y="2" width="12" height="20" rx="2"/><line x1="10" y1="18" x2="14" y2="18"/>',
    page: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    url: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20z"/>',
    html: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    zivaibot: '<rect x="4" y="8" width="16" height="12" rx="2"/><circle cx="9" cy="14" r="1.2"/><circle cx="15" cy="14" r="1.2"/><path d="M12 8V4"/>',
    widget: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  };
  function lodIconSvg(widget) {
    const kind = widget && widget.kind;
    const body = LOD_ICONS[kind] || LOD_ICONS.widget;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  function lodCardMarkup(widget) {
    return '<div class="lod-card" data-w-lod aria-hidden="true">' +
      '<div class="lod-icon">' + lodIconSvg(widget) + '</div>' +
      '<div class="lod-title">' + escapeHtml(widget.name || widgetKindLabel(widget.kind)) + '</div>' +
      '<div class="lod-meta">' +
        '<span class="lod-dot idle" data-w-lod-dot></span>' +
        '<span data-w-lod-status>Idle</span>' +
        '<span class="lod-sep">·</span>' +
        '<span class="lod-time" data-w-lod-time>—</span>' +
      '</div>' +
    '</div>';
  }
  function lodAgo(ts) {
    const then = Number(ts) || 0;
    if (!then) return 'not opened yet';
    const sec = Math.max(0, Math.round((Date.now() - then) / 1000));
    if (sec < 45) return 'just now';
    const min = Math.round(sec / 60);
    if (min < 60) return min + 'm ago';
    const hr = Math.round(min / 60);
    if (hr < 24) return hr + 'h ago';
    return Math.round(hr / 24) + 'd ago';
  }
  /* Refresh one LOD card from the widget state. Cheap: called only when the
     board enters LOD, never per frame. */
  function refreshLodCard(id) {
    const el = document.getElementById(id);
    const widget = widgets[id];
    const card = el && el.querySelector('[data-w-lod]');
    if (!widget || !card) return;
    const failed = !!widgetRuntimeErrors[id];
    const seen = Number(widget.lastSeen) || 0;
    const live = !failed && seen && (Date.now() - seen < 15 * 60 * 1000);
    const status = failed ? 'error' : live ? 'live' : 'idle';
    const dot = card.querySelector('[data-w-lod-dot]');
    if (dot) dot.className = 'lod-dot ' + status;
    const label = card.querySelector('[data-w-lod-status]');
    if (label) label.textContent = failed ? 'Error' : live ? 'Live' : 'Idle';
    const time = card.querySelector('[data-w-lod-time]');
    if (time) time.textContent = lodAgo(seen || widget.createdAt);
    card.dataset.status = status;
  }

  // Widgets popped out into their own window share the same registry and
  // backend. This channel keeps state live in both windows without a reload.
  const widgetSync = typeof BroadcastChannel === 'function' ? new BroadcastChannel('akra-widgets-v1') : null;

  function pushWidgetStateToFrame(frame, state) {
    if (!frame || !window.NF || !window.NF.NativeWidgetHost) return;
    const host = window.NF.NativeWidgetHost.get(frame);
    if (!host || typeof host.deliverBoardMessage !== 'function') return;
    try { host.deliverBoardMessage({ type: 'argon-widget:state', state: state || {} }); } catch (_) {}
  }

  if (widgetSync) {
    widgetSync.onmessage = (event) => {
      const msg = event && event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'state' && typeof msg.id === 'string') {
        const local = widgets[msg.id];
        if (!local) return;
        const next = msg.state && typeof msg.state === 'object' ? msg.state : {};
        let same = false;
        try { same = JSON.stringify(local.sdkState || {}) === JSON.stringify(next); } catch (_) {}
        local.sdkState = next;
        local.lastSeen = Date.now();
        try { localStorage.setItem(WIDGETS_KEY, JSON.stringify(widgets)); } catch (_) {}
        if (same) return;
        const el = document.getElementById(msg.id);
        const frame = el && el.querySelector('[data-w-frame]');
        if (frame) pushWidgetStateToFrame(frame, next);
        return;
      }
      if (msg.type === 'widgets' && typeof msg.widgets === 'string') {
        let incoming = null;
        try { incoming = JSON.parse(msg.widgets); } catch (_) { return; }
        if (!incoming || typeof incoming !== 'object') return;
        const fields = ['name', 'kind', 'url', 'html', 'pageId', 'widgetId', 'botId'];
        Object.keys(widgets).forEach((id) => {
          const local = widgets[id];
          const remote = incoming[id];
          if (!local || !remote || typeof remote !== 'object') return;
          const structural = fields.some((key) => String(remote[key] == null ? '' : remote[key]) !== String(local[key] == null ? '' : local[key]));
          const nextState = remote.sdkState && typeof remote.sdkState === 'object' ? remote.sdkState : {};
          const prevStateJson = JSON.stringify(local.sdkState || {});
          local.sdkState = nextState;
          if (Number.isFinite(Number(remote.lastSeen))) local.lastSeen = Number(remote.lastSeen) || local.lastSeen;
          if (!structural) {
            if (JSON.stringify(nextState) === prevStateJson) return;
            const el = document.getElementById(id);
            const frame = el && el.querySelector('[data-w-frame]');
            if (frame) pushWidgetStateToFrame(frame, nextState);
            return;
          }
          fields.forEach((key) => { if (remote[key] !== undefined) local[key] = remote[key]; });
          local.accent = remote.accent || local.accent;
          const el = document.getElementById(id);
          if (el) {
            el.dataset.title = local.name || el.dataset.title || '';
            mountWidgetFrame(id, true);
          }
        });
      }
    };
  }

  function saveWidgets() {
    try { localStorage.setItem(WIDGETS_KEY, JSON.stringify(widgets)); } catch (_) {}
    try { if (widgetSync) widgetSync.postMessage({ type: 'widgets', widgets: JSON.stringify(widgets) }); } catch (_) {}
  }

  function nativeWidgetMarkup(widget) {
    const kind = widget.kind;
    const title = kind === 'computer' ? 'My Computer' : kind === 'zivaibot' ? 'ARGON widget' : 'Virtual devices simulators';
    const controls = kind === 'computer'
      ? '<span class="n-dot" data-n-dot></span>' +
        '<span class="n-status" data-n-status>Checking…</span>' +
        '<span class="n-agent" data-n-agent>AKRA is controlling</span>' +
        '<label class="n-arm" title="Allow AKRA to click and type on this Mac">' +
          '<input type="checkbox" data-n-arm />' +
          '<span class="n-arm-track"><i></i></span>' +
          '<span class="n-arm-label">Let AKRA control</span>' +
        '</label>' +
        '<label class="n-arm n-live" title="Show a live view of this Mac">' +
          '<input type="checkbox" data-n-live />' +
          '<span class="n-arm-track"><i></i></span>' +
          '<span class="n-arm-label">Live</span>' +
        '</label>' +
        '<button type="button" data-n-perms>Grant access</button>'
      : kind === 'os'
        ? '<select data-n-device aria-label="Virtual device"><option value="">Loading…</option></select>' +
          '<button type="button" data-n-start class="n-dark">Start</button>' +
          '<button type="button" data-n-stop>Stop</button>' +
          '<button type="button" data-n-refresh aria-label="Refresh">↻</button>' +
          '<button type="button" data-n-remove title="Remove widget" aria-label="Remove Virtual devices simulator widget">✕</button>'
        : kind === 'zivaibot'
          ? '<span class="n-dot" data-n-dot></span>' +
            '<span class="n-status" data-n-status>Idle</span>' +
            '<button type="button" data-n-use class="n-dark">Use widget</button>'
          : '';

    const stage = '<div class="native-stage empty" data-n-stage tabindex="0">' +
          '<img data-n-frame alt="' + title + ' screen" draggable="false" />' +
          '<div class="native-overlay" data-n-overlay></div>' +
        '</div>';

    return '<div class="app-body native-app">' + stage + '</div>' +
      '<div class="app-grab" aria-hidden="true">' +
        '<i class="gt" data-drag></i><i class="gb" data-drag></i><i class="gl" data-drag></i><i class="gr" data-drag></i>' +
      '</div>' +
      '<template data-w-actions>' + controls + '</template>' +
      '<div class="rz" data-rz></div>';
  }

  function ownerWidgetAllowed(widgetId) {
    if (String(widgetId || '').toLowerCase() !== 'access-control') return true;
    const registry = window.widgetRegistryModule;
    if (registry && typeof registry.isWidgetAllowedForCurrentUser === 'function') {
      return registry.isWidgetAllowedForCurrentUser(widgetId);
    }
    try {
      const saved = JSON.parse(localStorage.getItem('argon:account:v1') || 'null');
      if (!saved || saved.role !== 'owner') return false;
      return [saved.email, saved.identifier, saved.key]
        .some((value) => String(value || '').trim().toLowerCase() === 'aamas1577@gmail.com');
    } catch (_) {
      return false;
    }
  }

  function buildWidgetElement(id) {
    const widget = widgets[id];
    if (!widget) return null;
    const native = widget.kind === 'computer' || widget.kind === 'os';
    const el = document.createElement('div');
    el.className = 'obj panel panel-app widget-app' + (native ? ' native-widget' : '');
    el.id = id;
    el.dataset.id = id;
    el.dataset.kind = 'panel';
    el.dataset.title = widget.name || widgetKindLabel(widget.kind);
    el.dataset.widgetKind = widget.kind;
    // LOD metadata for CSS-driven LOD card rendering
    el.dataset.widgetTitle = widget.name || widgetKindLabel(widget.kind);
    if (native) {
      el.innerHTML = nativeWidgetMarkup(widget);
      const nativeBody = el.querySelector('.app-body');
      if (nativeBody) nativeBody.insertAdjacentHTML('afterbegin', lodCardMarkup(widget));
      return el;
    }
    const nativeHost = widget.kind === 'widget' && !!(window.NF && window.NF.NativeWidgetHost);
    const sandbox = (widget.kind === 'url' || widget.kind === 'widget')
      ? 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation allow-storage-access-by-user-activation'
      : 'allow-scripts allow-forms allow-popups allow-modals allow-downloads';
    // Let embedded apps (UXDuck, video, hardware tools) use fullscreen, sound,
    // clipboard, gamepad, serial/USB and similar browser features.
    // `cross-origin-isolated` must be delegated explicitly: the board itself is
    // isolated, but cross-origin frames lose SharedArrayBuffer and WASM threads
    // without this permission policy entry.
    const allowFeatures = 'cross-origin-isolated; fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-read; clipboard-write; gamepad; microphone; camera; serial; usb; hid; midi; xr-spatial-tracking; screen-wake-lock; geolocation; accelerometer; gyroscope; magnetometer';
    el.innerHTML =
      '<div class="app-body">' +
        // Skeleton shimmer loading state
        '<div class="app-loading on" data-w-loading>' +
          '<div class="skeleton skeleton-avatar"></div>' +
          '<div class="skeleton skeleton-text"></div>' +
          '<div class="skeleton skeleton-text"></div>' +
          '<div class="skeleton skeleton-text"></div>' +
        '</div>' +
        // Empty state (shown when widget has no content)
        '<div class="widget-empty" data-w-empty style="display:none">' +
          '<div class="empty-icon">📦</div>' +
          '<div class="empty-title" data-empty-title>No content yet</div>' +
          '<div class="empty-desc" data-empty-desc>This widget is waiting for content.</div>' +
        '</div>' +
        // Error boundary
        '<div class="app-error" data-w-error>' +
          '<div class="error-icon">⚠️</div>' +
          '<div class="error-title" data-error-title>Unable to load</div>' +
          '<div class="error-message" data-error-message></div>' +
          '<button type="button" class="app-retry" data-w-retry>Retry</button>' +
        '</div>' +
        '<div data-w-frame class="native-w-frame" role="group" aria-label="' + escapeHtml(widget.name || 'Widget') + '"></div>' +
      '</div>' +
      '<div class="app-grab" aria-hidden="true">' +
        '<i class="gt" data-drag></i><i class="gb" data-drag></i><i class="gl" data-drag></i><i class="gr" data-drag></i>' +
      '</div>' +
      '<div class="app-chrome">' +
        (widget.kind === 'html' ? '' : '<span class="pill ' + widgetKindPill(widget.kind) + '" data-w-kind>' + widgetKindLabel(widget.kind) + '</span>') +
        (widget.kind === 'url' ?
          '<button type="button" class="app-btn" data-w-open title="Open in a window" aria-label="Open in a window">' +
            '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>' +
          '</button>' : '') +
      '</div>' +
      '<div class="rz" data-rz></div>';
    const body = el.querySelector('.app-body');
    if (body) body.insertAdjacentHTML('afterbegin', lodCardMarkup(widget));
    return el;
  }

  function mountWidgetFrame(id, force) {
    const widget = widgets[id];
    const el = document.getElementById(id);
    if (!widget || !el) return;
    if (!lodActive) widget.lastSeen = Date.now();
    if (widget.kind === 'computer' || widget.kind === 'os' || widget.kind === 'zivaibot') {
      mountNativeWidget(id);
      return;
    }
    const frame = el.querySelector('[data-w-frame]');
    const ownerOnlyCard = widget.kind === 'widget' && String(widget.widgetId || '').toLowerCase() === 'access-control';
    if (ownerOnlyCard && !ownerWidgetAllowed(widget.widgetId)) {
      // Another account must not see this card at all, not even an owner-only note.
      if (window.NF && window.NF.NativeWidgetHost) window.NF.NativeWidgetHost.unmount(frame);
      el.style.display = 'none';
      el.setAttribute('data-owner-hidden', '1');
      return;
    }
    if (ownerOnlyCard && el.getAttribute('data-owner-hidden') === '1') {
      el.style.display = '';
      el.removeAttribute('data-owner-hidden');
    }
    const loading = el.querySelector('[data-w-loading]');
    const empty = el.querySelector('[data-w-empty]');
    const errorEl = el.querySelector('[data-w-error]');
    if (!frame) return;
    const clearLoading = () => { if (loading) loading.classList.add('off'); };
    const showEmpty = (title, desc) => {
      clearLoading();
      if (errorEl) errorEl.classList.remove('on');
      if (empty) {
        const t = empty.querySelector('[data-empty-title]');
        const d = empty.querySelector('[data-empty-desc]');
        if (t && title) t.textContent = title;
        if (d && desc) d.textContent = desc;
        empty.style.display = 'flex';
      }
    };
    const show = (message) => showWidgetError(id, message);
    // Reset per-mount UI state.
    if (empty) empty.style.display = 'none';
    if (errorEl) errorEl.classList.remove('on');
    if (widget.kind === 'widget') {
      if (!widget.widgetId) { showEmpty('Widget missing', 'Install this widget again from the Widget Gallery.'); return; }
      clearLoading();
      if (window.NF && window.NF.NativeWidgetHost) {
        const existingHost = window.NF.NativeWidgetHost.get(frame);
        if (!force && existingHost && !existingHost.destroyed
          && String(existingHost.widgetId || '') === String(widget.widgetId || '')
          && String(existingHost.botId || '') === String(widget.botId || '')) {
          return;
        }
        const isBotChat = String(widget.widgetId || '').toLowerCase() === 'bot-chat';
        window.NF.NativeWidgetHost.mount(frame, {
          widgetId: widget.widgetId,
          widgetName: widget.name || '',
          botId: widget.botId || '',
          params: { botId: String(widget.botId || ''), widgetKey: id },
          fill: isBotChat,
          onReload: () => { if (widgets[id]) refreshWidget(id); },
          onReady: () => {
            clearLoading();
            const w = widgets[id];
            if (w) { w.lastSeen = Date.now(); saveWidgets(); }
          },
        }).catch((err) => {
          if (!widgets[id] || !document.getElementById(id)) return;
          const message = err && err.message ? err.message : String(err || 'Widget failed to load');
          showWidgetError(id, message);
        });
        setTimeout(clearLoading, 8000);
        return;
      }
      show('This widget needs the AKRA desktop app.');
      return;
    }
    if (widget.kind === 'url') {
      if (!widget.url) { showEmpty('No website set', 'Add a URL in Widget Studio to fill this widget.'); return; }
      clearLoading();
      let hostName = '';
      try { hostName = new URL(widget.url).hostname.replace(/^www\./, ''); } catch (_) { hostName = widget.url; }
      frame.innerHTML = '<div class="widget-url-card">' +
        '<div class="widget-url-host">' + escapeHtml(hostName) + '</div>' +
        '<div class="widget-url-note">Websites open in their own window. AKRA does not embed them.</div>' +
        '<button type="button" class="orb-cta dark" data-w-open>Open website</button>' +
        '</div>';
      return;
    }
    if (widget.kind === 'html') {
      if (!String(widget.html || '').trim()) { showEmpty('Nothing to show', 'Add some HTML in Widget Studio.'); return; }
      clearLoading();
      if (window.NF && window.NF.NativeWidgetHost) {
        window.NF.NativeWidgetHost.mountHtml(frame, widgetHtmlDocument(widget.html), {
          onReady: () => clearLoading(),
        }).catch((err) => show(err && err.message ? err.message : String(err || 'Widget failed to load')));
        setTimeout(clearLoading, 8000);
        return;
      }
      show('HTML widgets need the AKRA desktop app.');
      return;
    }
    if (widget.kind === 'page') {
      if (!widget.pageId) { showEmpty('No page linked', 'Pick an AKRA page in Widget Studio.'); return; }
      if (!window.electronAPI || !window.electronAPI.invoke) {
        show('AKRA is only available in the desktop app.');
        return;
      }
      window.electronAPI.invoke('rakazo-page-document', { pageId: widget.pageId }).then((res) => {
        if (!widgets[id]) return;
        if (!res || !res.ok || !res.document) {
          show((res && res.error) || 'This AKRA page could not be loaded.');
          return;
        }
        if (errorEl) errorEl.classList.remove('on');
        if (window.NF && window.NF.NativeWidgetHost) {
          window.NF.NativeWidgetHost.mountHtml(frame, res.document, {
            onReady: () => clearLoading(),
          }).catch(() => show('This AKRA page could not be loaded.'));
        } else {
          show('AKRA pages need the AKRA desktop app.');
        }
      }).catch(() => show('This AKRA page could not be loaded.'));
      return;
    }
    show('Unknown widget type.');
  }

  /* Show the per-widget error boundary with a Retry button. */
  function showWidgetError(id, message) {
    const el = document.getElementById(id);
    if (!el) return;
    const errorEl = el.querySelector('[data-w-error]');
    const loading = el.querySelector('[data-w-loading]');
    const empty = el.querySelector('[data-w-empty]');
    if (loading) loading.classList.add('off');
    if (empty) empty.style.display = 'none';
    if (!errorEl) return;
    const msg = errorEl.querySelector('[data-error-message]');
    if (msg) msg.textContent = message || 'Something went wrong.';
    errorEl.classList.add('on');
  }

  /* Retry: tear down the error boundary and remount the frame. */
  function retryWidget(id) {
    const el = document.getElementById(id);
    if (el) {
      const errorEl = el.querySelector('[data-w-error]');
      if (errorEl) errorEl.classList.remove('on');
    }
    stopNativeLoop(id);
    mountWidgetFrame(id, true);
  }

  /* LOD: when the camera is below the threshold, suspend live content for a
     widget (stop native polling loops) so timers/iframes don't burn CPU while
     zoomed out. Idempotent — safe to call every frame. */
  const lodSuspended = new Set();
  let lodActive = false;
  function applyLodState() {
    world.querySelectorAll('#world > .obj, #world .obj').forEach((el) => { el.dataset.lod = 'true'; });
    Object.keys(widgets).forEach((id) => {
      if (lodSuspended.has(id)) return;
      lodSuspended.add(id);
      stopNativeLoop(id);
      const el = document.getElementById(id);
      if (el) el.dataset.lod = 'true';
      if (widgets[id]) widgets[id].lod = true;
      refreshLodCard(id);
      // Keep the frame loaded. Widgets must stay on when the app starts and
      // keep running while they are on the board; only the LOD card on top
      // changes with zoom.
    });
  }
  function clearLodState() {
    world.querySelectorAll('#world > .obj, #world .obj').forEach((el) => { el.dataset.lod = 'false'; });
    if (!lodSuspended.size) return;
    lodSuspended.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.dataset.lod = 'false';
      if (widgets[id]) widgets[id].lod = false;
      // Resume live content for widgets that are still mounted.
      if (document.getElementById(id)) mountWidgetFrame(id);
    });
    lodSuspended.clear();
  }

  /* ============================================================
     NATIVE SERVICE WIDGETS: host Mac and virtual devices simulators
     These run in the main process; the widget is a live view plus input.
     ============================================================ */
  const nativeLoops = new Map();

  function stopNativeLoop(id) {
    const entry = nativeLoops.get(id);
    if (!entry) return;
    if (entry.timer) clearInterval(entry.timer);
    if (entry.extra) clearInterval(entry.extra);
    if (entry.flush) clearTimeout(entry.flush);
    if (Array.isArray(entry.disposers)) {
      entry.disposers.forEach((off) => { try { off(); } catch (_) {} });
    }
    nativeLoops.delete(id);
  }

  function nativeInvoke(channel, payload) {
    if (!window.electronAPI || !window.electronAPI.invoke) {
      return Promise.resolve({ ok: false, error: 'This works in the desktop app only.' });
    }
    return window.electronAPI.invoke(channel, payload).catch((err) => ({ ok: false, error: String(err && err.message || err) }));
  }

  /* The controls a widget's name row owns live outside the widget element, so
     lookups fall back to the widget itself for everything inside it. */
  function nativeActionsFor(host) {
    const name = host && host.id ? '.obj-name[data-for="' + CSS.escape(host.id) + '"]' : '';
    const badge = name ? document.querySelector(name) : null;
    return badge ? badge.querySelector('.obj-name-actions') : null;
  }

  function nativeFind(host, selector) {
    const actions = nativeActionsFor(host);
    return (actions && actions.querySelector(selector)) || host.querySelector(selector);
  }

  function nativeOverlay(host, html) {
    const overlay = host.querySelector('[data-n-overlay]');
    if (!overlay) return;
    overlay.innerHTML = html;
    overlay.classList.add('on');
  }

  function nativeClearOverlay(host) {
    const overlay = host.querySelector('[data-n-overlay]');
    if (!overlay) return;
    overlay.innerHTML = '';
    overlay.classList.remove('on');
  }

  function nativeStatus(host, text, tone) {
    const status = nativeFind(host, '[data-n-status]');
    const dot = nativeFind(host, '[data-n-dot]');
    if (status) status.textContent = text;
    if (dot) dot.className = 'n-dot' + (tone ? ' ' + tone : '');
  }

  // Pointer -> frame pixel coordinates, accounting for object-fit: contain.
  function nativePoint(host, image, event) {
    const rect = image.getBoundingClientRect();
    const nw = image.naturalWidth || Number(host.dataset.frameW) || rect.width;
    const nh = image.naturalHeight || Number(host.dataset.frameH) || rect.height;
    if (!nw || !nh) return null;
    const scale = Math.min(rect.width / nw, rect.height / nh);
    const dw = nw * scale;
    const dh = nh * scale;
    const ox = rect.left + (rect.width - dw) / 2;
    const oy = rect.top + (rect.height - dh) / 2;
    const x = (event.clientX - ox) / scale;
    const y = (event.clientY - oy) / scale;
    if (x < 0 || y < 0 || x > nw || y > nh) return null;
    return { x: Math.round(x), y: Math.round(y) };
  }

  function nativeKeyForwarder(stage, send) {
    let buffer = '';
    let flushTimer = null;
    const flush = () => {
      if (!buffer) return;
      const text = buffer;
      buffer = '';
      send({ action: 'type', text });
    };
    const keyNames = {
      Enter: 'return', Backspace: 'backspace', Tab: 'tab', Escape: 'escape', Delete: 'delete',
      ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
      Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', ' ': 'space',
    };
    stage.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        const modifiers = [];
        if (event.metaKey) modifiers.push('cmd');
        if (event.ctrlKey) modifiers.push('ctrl');
        if (event.altKey) modifiers.push('alt');
        if (event.shiftKey) modifiers.push('shift');
        const key = event.key.length === 1 ? event.key.toLowerCase() : (keyNames[event.key] || event.key.toLowerCase());
        send({ action: 'key', key, modifiers });
        event.preventDefault();
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab' || event.key === 'Escape' || !event.key.length || event.key.length > 1) {
        flush();
        send({ action: 'key', key: keyNames[event.key] || event.key.toLowerCase() });
        event.preventDefault();
        return;
      }
      buffer += event.key;
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, 70);
      event.preventDefault();
    });
  }

  function mountNativeWidget(id) {
    const host = document.getElementById(id);
    const widget = widgets[id];
    if (!host || !widget) return;
    stopNativeLoop(id);
    // The name row owns this widget's controls, so it has to exist before the
    // widget wires them up. Re-cloning the controls on every mount keeps a
    // re-mounted widget from stacking duplicate listeners on the same buttons.
    const badge = nameBadgeFor(host);
    positionNameBadge(host);
    const actions = badge.querySelector('.obj-name-actions');
    const template = host.querySelector('template[data-w-actions]');
    if (actions && template) actions.replaceChildren(template.content.cloneNode(true));
    widget.native = widget.native && typeof widget.native === 'object' ? widget.native : {};
    if (!window.electronAPI || !window.electronAPI.invoke) {
      nativeOverlay(host, '<div class="n-card"><strong>Desktop app only</strong><span>Open this board in AKRA to use ' + escapeHtml(widgetKindLabel(widget.kind)) + '.</span></div>');
      return;
    }
    if (widget.kind === 'computer') mountComputerWidget(id, host, widget);
    else if (widget.kind === 'os') mountOsWidget(id, host, widget);
  }

  function wireNativeStage(id, host, send) {
    const stage = host.querySelector('[data-n-stage]');
    const image = host.querySelector('[data-n-frame]');
    if (!stage || !image) return;
    const click = (event) => {
      const point = nativePoint(host, image, event);
      if (!point) return;
      send({ action: 'click', x: point.x, y: point.y, count: event.detail > 1 ? 2 : 1 });
      stage.focus();
      event.preventDefault();
    };
    image.addEventListener('click', click);
    image.addEventListener('contextmenu', (event) => {
      const point = nativePoint(host, image, event);
      if (point) send({ action: 'right-click', x: point.x, y: point.y });
      event.preventDefault();
    });
    image.addEventListener('wheel', (event) => {
      const point = nativePoint(host, image, event);
      send({ action: 'scroll', x: point ? point.x : 0, y: point ? point.y : 0, direction: event.deltaY < 0 ? 'up' : 'down' });
      event.preventDefault();
    }, { passive: false });
    nativeKeyForwarder(stage, send);
    return stage;
  }

  async function mountComputerWidget(id, host, widget) {
    const image = host.querySelector('[data-n-frame]');
    const stage = host.querySelector('[data-n-stage]');
    const arm = nativeFind(host, '[data-n-arm]');
    const liveToggle = nativeFind(host, '[data-n-live]');
    const agentBadge = nativeFind(host, '[data-n-agent]');
    const controls = nativeActionsFor(host);
    const loop = { timer: null, disposers: [] };
    nativeLoops.set(id, loop);
    let granted = false;
    let armed = false;
    let busy = false;
    let live = widget.native.live !== false;
    let agentTimer = null;
    widget.native.live = live;

    const paintArm = () => {
      if (!arm) return;
      arm.checked = armed;
      const label = arm.closest('.n-arm');
      if (label) label.classList.toggle('disabled', !granted);
      arm.disabled = !granted;
      if (!granted) arm.checked = false;
      // Grant is a one-time action; hide it once macOS is satisfied.
      const perms = nativeFind(host, '[data-n-perms]');
      if (perms) perms.style.display = granted ? 'none' : '';
    };

    const paintLive = () => {
      if (!liveToggle) return;
      liveToggle.checked = live;
    };

    const renderLiveOff = () => {
      nativeStatus(host, 'Paused', 'warn');
      nativeOverlay(host,
        '<div class="n-card"><strong>Live view is off</strong>' +
        '<span>Screen capture is paused. Turn it back on whenever you need to see this Mac.</span>' +
        '<button type="button" data-n-live-on>Turn on live view</button></div>');
    };

    const setLive = (on) => {
      live = !!on;
      widget.native.live = live;
      saveWidgets();
      paintLive();
      if (live) {
        nativeClearOverlay(host);
        nativeStatus(host, 'Live', 'on');
        tick(true);
      } else {
        renderLiveOff();
      }
    };

    if (liveToggle) {
      liveToggle.addEventListener('change', () => setLive(liveToggle.checked));
    }

    const flashAgent = (payload) => {
      if (!agentBadge) return;
      agentBadge.textContent = payload && payload.kind === 'open-app' ? 'AKRA opened an app' : 'AKRA is controlling';
      agentBadge.classList.add('on');
      host.classList.add('agent-active');
      if (agentTimer) clearTimeout(agentTimer);
      agentTimer = setTimeout(() => {
        agentBadge.classList.remove('on');
        host.classList.remove('agent-active');
      }, 2600);
      loop.flush = agentTimer;
    };

    if (arm) {
      arm.addEventListener('change', async () => {
        const on = !!arm.checked;
        const result = await nativeInvoke('host:arm', on);
        armed = !!(result && result.ok && result.armed);
        paintArm();
      });
    }

    if (window.electronAPI && typeof window.electronAPI.on === 'function') {
      const offArm = window.electronAPI.on('host:arm', (payload) => {
        armed = !!(payload && payload.armed);
        paintArm();
      });
      const offAgent = window.electronAPI.on('host:agent-activity', (payload) => {
        if (payload && payload.armed) flashAgent(payload);
      });
      if (typeof offArm === 'function') loop.disposers.push(offArm);
      if (typeof offAgent === 'function') loop.disposers.push(offAgent);
    }

    const send = async (input) => {
      const result = await nativeInvoke('host:input', input);
      if (result && result.needsPermission) {
        granted = false;
        renderPermission();
      }
      return result;
    };

    wireNativeStage(id, host, send);

    const onControlClick = async (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-n-live-on]')) {
        setLive(true);
        return;
      }
      if (target.closest('[data-n-perms]') || target.closest('[data-n-grant]')) {
        nativeStatus(host, 'Waiting for approval…', 'warn');
        await nativeInvoke('host:grant');
        nativeOverlay(host, '<div class="n-card"><strong>Approve AKRA access</strong><span>macOS is asking for Accessibility and Screen Recording for CuaDriver. Allow both, then this screen appears.</span></div>');
        setTimeout(checkStatus, 1500);
        return;
      }
      if (target.closest('[data-n-settings]')) {
        nativeInvoke('host:open-settings');
        return;
      }
    };
    host.addEventListener('click', onControlClick);
    if (controls) controls.addEventListener('click', onControlClick);

    const renderPermission = () => {
      nativeStatus(host, 'Permission needed', 'warn');
      nativeOverlay(host,
        '<div class="n-card"><strong>Let AKRA use this Mac</strong>' +
        '<span>Screen Recording and Accessibility are required. Nothing is controlled until you allow them.</span>' +
        '<button type="button" data-n-grant>Grant access</button>' +
        '<button type="button" data-n-settings style="background:transparent;color:#e4e4e7;border-color:rgba(255,255,255,0.3)">Open Privacy settings</button></div>');
    };

    const checkStatus = async () => {
      const status = await nativeInvoke('host:status');
      widget.native.status = status;
      if (!status || !status.ok || !status.installed) {
        nativeStatus(host, 'CuaDriver missing', 'warn');
        paintArm();
        nativeOverlay(host, '<div class="n-card"><strong>CuaDriver is not installed</strong><span>Install CuaDriver.app to let AKRA see and control this Mac.</span></div>');
        return;
      }
      granted = !!status.granted;
      armed = !!status.armed;
      paintArm();
      paintLive();
      if (!granted) {
        renderPermission();
        return;
      }
      if (!live) {
        renderLiveOff();
        return;
      }
      nativeClearOverlay(host);
      nativeStatus(host, 'Live', 'on');
      tick(true);
    };

    const tick = async (forceOnce) => {
      if (busy || !live || !granted) return;
      if (!forceOnce && document.visibilityState !== 'visible') return;
      if (!host.isConnected) return;
      busy = true;
      try {
        const frame = await nativeInvoke('host:frame', { force: false });
        // The user may have turned Live off while this frame was in flight.
        if (!live || !host.isConnected) return;
        if (frame && frame.ok) {
          image.src = frame.dataUrl;
          host.dataset.frameW = String(frame.width || 0);
          host.dataset.frameH = String(frame.height || 0);
          stage.classList.remove('empty');
          nativeClearOverlay(host);
          nativeStatus(host, 'Live', 'on');
        } else if (frame && frame.error) {
          nativeStatus(host, 'Unavailable', 'warn');
          nativeOverlay(host, '<div class="n-card"><strong>Screen unavailable</strong><span>' + escapeHtml(frame.error) + '</span></div>');
        }
      } finally {
        busy = false;
      }
    };

    loop.timer = setInterval(tick, 1200);
    paintArm();
    paintLive();

    // The typing bar's drawer opens this screen and starts the permission flow
    // in one press.
    host.__argonLiveScreen = async () => {
      setLive(true);
      const status = await nativeInvoke('host:status');
      granted = !!(status && status.granted);
      paintArm();
      paintLive();
      if (granted) {
        checkStatus();
        return true;
      }
      nativeStatus(host, 'Waiting for approval…', 'warn');
      await nativeInvoke('host:grant');
      nativeOverlay(host,
        '<div class="n-card"><strong>Approve AKRA access</strong><span>macOS is asking for Accessibility and Screen Recording. Allow both, then this screen appears.</span></div>');
      setTimeout(checkStatus, 1500);
      return true;
    };

    checkStatus();
    loop.extra = setInterval(() => {
      if (!granted) checkStatus();
    }, 4000);
  }

  async function mountOsWidget(id, host, widget) {
    const select = nativeFind(host, '[data-n-device]');
    const image = host.querySelector('[data-n-frame]');
    const stage = host.querySelector('[data-n-stage]');
    const controls = nativeActionsFor(host);
    const loop = { timer: null };
    nativeLoops.set(id, loop);
    let busy = false;
    let running = false;
    let poll = null;

    const send = async (input) => {
      const device = widget.native.device;
      if (!device) return { ok: false };
      return nativeInvoke('os:input', { device, ...input });
    };
    wireNativeStage(id, host, send);

    const stopPoll = () => {
      if (poll) clearInterval(poll);
      poll = null;
      loop.extra = null;
    };

    const simLabels = { duorex: 'iPhone Duo', 'terminal-phone': 'iPhone', 'terminal-mac': 'macOS VM', atlas: 'Atlas' };
    const setupButtons = () => [ 'duorex', 'terminal-phone', 'terminal-mac', 'atlas' ]
      .map((provider) => '<button type="button" data-n-setup="' + provider + '">Start ' + simLabels[provider] + '</button>')
      .join('');

    // A fresh Mac has none of these tools. The card is the whole install: one
    // press installs the vendor helper, its runtime, and starts the device.
    const showSetup = (setup, info) => {
      const busySetup = !!(setup && setup.busy);
      const failed = !!(setup && setup.error);
      const guest = !!(setup && setup.ok && setup.needsGuestSetup);
      const label = (setup && setup.label) || 'simulator';
      const text = failed
        ? setup.error
        : busySetup
          ? (setup.message || 'Setting up the simulator…')
          : guest
            ? setup.message
            : 'One press installs any of these and starts it. macOS VM and iPhone download their runtime on first start.';
      nativeStatus(host, busySetup ? 'Setting up…' : failed ? 'Setup failed' : 'Not started', 'warn');
      nativeOverlay(host,
        '<div class="n-card"><strong>' + (busySetup ? 'Setting up the ' + escapeHtml(label) : 'Virtual devices simulators') + '</strong>' +
        '<span>' + escapeHtml(text) + '</span>' +
        (busySetup
          ? '<span class="app-spin"></span>'
          : guest
            ? (setup && setup.provider === 'atlas'
              ? '<span class="native-note">Finish the one-time Atlas helper setup in its window, then press Start again.</span>'
              : '<span class="native-note">Open the virtual Mac window, finish macOS setup, then open TerminalMacGuest.app inside the guest.</span>')
            : setupButtons()) +
        '<span class="native-note">duorex · terminal-mac · terminal-phone · atlas · installs on first start</span></div>');
    };

    const refresh = async (force) => {
      if (busy || !host.isConnected) return;
      const device = widget.native.device;
      if (!device) return;
      if (!force && document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const frame = await nativeInvoke('os:frame', { device, force: !!force });
        if (frame && frame.ok) {
          image.src = frame.dataUrl;
          host.dataset.frameW = String(frame.width || 0);
          host.dataset.frameH = String(frame.height || 0);
          stage.classList.remove('empty');
          nativeClearOverlay(host);
          nativeStatus(host, 'Live', 'on');
          running = true;
        } else if (frame && frame.error) {
          nativeStatus(host, 'Not running', 'warn');
          nativeOverlay(host,
            '<div class="n-card"><strong>Not started</strong><span>' + escapeHtml(frame.error) + '</span>' +
            (frame.needsSetup
              ? '<button type="button" data-n-setup="' + escapeHtml(device.provider) + '">Start ' + escapeHtml(simLabels[device.provider] || 'simulator') + '</button>'
              : '<span class="native-note">Press Start, then wait for the machine to boot.</span>') +
            '</div>');
        }
      } finally {
        busy = false;
      }
    };

    const load = async (preferProvider) => {
      const list = await nativeInvoke('os:list');
      const groups = (list && list.groups) || [];
      select.innerHTML = '';
      if (!groups.length) {
        select.innerHTML = '<option value="">No device</option>';
        widget.native.device = null;
        saveWidgets();
        // A finished setup from an earlier press (or one from before a restart)
        // must not make a fresh card look ready.
        const setup = list && list.setup;
        showSetup(setup && (setup.busy || setup.error) ? setup : null, list || {});
        return;
      }
      groups.forEach((group) => {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.label;
        group.devices.forEach((device) => {
          const option = document.createElement('option');
          option.value = device.provider + '::' + device.id;
          option.textContent = device.name || device.id;
          if (device.missing) option.dataset.missing = '1';
          optgroup.appendChild(option);
        });
        select.appendChild(optgroup);
      });
      const saved = widget.native.device;
      let key = saved ? saved.provider + '::' + saved.id : '';
      const values = Array.from(select.querySelectorAll('option')).map((option) => option.value);
      if (preferProvider) {
        const preferred = values.find((value) => value.split('::')[0] === preferProvider);
        if (preferred) key = preferred;
      }
      const chosen = values.includes(key) ? key : values[0] || '';
      select.value = chosen;
      if (chosen) {
        const parts = chosen.split('::');
        widget.native.device = { provider: parts[0], id: parts.slice(1).join('::') };
        saveWidgets();
        running = false;
        refresh(true);
      }
    };

    const afterSetup = async (setup) => {
      stopPoll();
      const provider = (setup && setup.provider) || 'duorex';
      await load(provider);
      if (setup && setup.needsGuestSetup) {
        showSetup(setup);
        return;
      }
      const device = widget.native.device;
      if (device) {
        nativeStatus(host, 'Starting…', 'warn');
        await nativeInvoke('os:lifecycle', { device, action: 'start' });
      }
      refresh(true);
    };

    const runSetup = async (provider) => {
      const which = simLabels[provider] ? provider : 'duorex';
      showSetup({ busy: true, provider: which, label: simLabels[which], message: 'Preparing ' + simLabels[which] + '…' });
      const started = await nativeInvoke('os:setup', { provider: which });
      if (!started || !started.ok) {
        showSetup({ error: (started && started.error) || 'The simulator could not be set up.', provider: which, label: simLabels[which] });
        return;
      }
      stopPoll();
      const tick = async () => {
        const status = await nativeInvoke('os:setup-status');
        const setup = status && status.setup;
        if (!setup) return;
        if (setup.busy) {
          showSetup(setup);
          return;
        }
        stopPoll();
        if (setup.ok) afterSetup(setup);
        else showSetup(setup);
      };
      poll = setInterval(tick, 1500);
      loop.extra = poll;
      tick();
    };

    // The typing bar starts a simulator here without opening the dropdown.
    host.__argonStartSim = (provider) => {
      runSetup(provider);
      return true;
    };

    const startDevice = async () => {
      const device = widget.native.device;
      if (!device) {
        runSetup('duorex');
        return;
      }
      nativeStatus(host, 'Starting…', 'warn');
      const result = await nativeInvoke('os:lifecycle', { device, action: 'start' });
      if (result && result.ok) {
        nativeStatus(host, 'Booting…', 'warn');
        setTimeout(() => refresh(true), 1200);
        return;
      }
      if (!result || result.needsSetup) {
        runSetup(device.provider);
        return;
      }
      nativeStatus(host, result.error || 'Start failed', 'warn');
      nativeOverlay(host,
        '<div class="n-card"><strong>Could not start</strong><span>' + escapeHtml(result.error || 'The device did not start.') + '</span>' +
        '<button type="button" data-n-setup="' + escapeHtml(device.provider) + '">Install and start</button>' +
        '</div>');
    };

    select.addEventListener('change', () => {
      const value = select.value;
      const parts = value.split('::');
      widget.native.device = { provider: parts[0], id: parts.slice(1).join('::') };
      saveWidgets();
      running = false;
      const option = select.selectedOptions && select.selectedOptions[0];
      if (option && option.dataset.missing) runSetup(parts[0]);
      else refresh(true);
    });

    const onControlClick = async (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const setupButton = target.closest('[data-n-setup]');
      if (setupButton) {
        runSetup(setupButton.getAttribute('data-n-setup') || undefined);
        return;
      }
      if (target.closest('[data-n-remove]')) {
        const removeDevice = widget.native.device;
        if (removeDevice) nativeInvoke('os:lifecycle', { device: removeDevice, action: 'stop' }).catch(() => {});
        deleteWidget(id);
        return;
      }
      const device = widget.native.device;
      if (!device) return;
      if (target.closest('[data-n-start]')) {
        startDevice();
        return;
      }
      if (target.closest('[data-n-stop]')) {
        nativeStatus(host, 'Stopping…', 'warn');
        await nativeInvoke('os:lifecycle', { device, action: 'stop' });
        nativeStatus(host, 'Stopped', 'warn');
        return;
      }
      if (target.closest('[data-n-refresh]')) refresh(true);
    };
    host.addEventListener('click', onControlClick);
    if (controls) controls.addEventListener('click', onControlClick);

    loop.timer = setInterval(() => refresh(false), 2200);
    load();
  }

  function createWidget(spec) {
    const source = spec || {};
    const allowed = ['html', 'url', 'page', 'widget', 'computer', 'os', 'zivaibot'];
    const kind = allowed.includes(source.kind) ? source.kind : 'page';
    const name = String(source.name || '').trim() || widgetKindLabel(kind) + ' widget';
    const id = source.id || 'widget-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    let w = Number(source.w);
    let h = Number(source.h);
    if (!Number.isFinite(w) || w <= 0) w = kind === 'computer' ? 720 : kind === 'os' ? 620 : kind === 'html' ? 420 : 480;
    if (!Number.isFinite(h) || h <= 0) h = kind === 'computer' ? 480 : kind === 'os' ? 560 : kind === 'html' ? 300 : 360;
    w = Math.max(MIN_W, snapGrid(w));
    h = Math.max(MIN_H, snapGrid(h));
    let x = Number.isFinite(Number(source.x)) ? Number(source.x) : null;
    let y = Number.isFinite(Number(source.y)) ? Number(source.y) : null;
    if (x === null || y === null) {
      const center = camera.screenToWorld(view.w / 2, (view.h - 80) / 2);
      x = snapGrid(center.x - w / 2 + (Math.random() * 40 - 20));
      y = snapGrid(center.y - h / 2 + (Math.random() * 40 - 20));
    }
    widgets[id] = {
      id,
      name,
      kind,
      url: kind === 'url' ? String(source.url || '') : '',
      html: kind === 'html' ? String(source.html || '') : '',
      pageId: kind === 'page' ? String(source.pageId || '') : '',
      widgetId: kind === 'widget' ? String(source.widgetId || '') : '',
      botId: kind === 'widget' ? String(source.botId || '') : '',
      accent: source.accent || (kind === 'html' ? 'violet' : kind === 'page' ? 'sky' : kind === 'computer' ? 'red' : kind === 'os' ? 'amber' : kind === 'zivaibot' ? 'emerald' : 'ok'),
      native: source.native && typeof source.native === 'object' ? source.native : {},
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    const node = buildWidgetElement(id);
    if (!node) return null;
    byId[id] = { id, x, y, w, h };
    state[id] = { x, y, w, h, z: ++zTop };
    world.appendChild(node);
    objectEls.push(node);
    bindObject(node);
    applyObject(node);
    mountWidgetFrame(id);
    saveWidgets();
    saveBoard();
    drawMiniMap();
    syncNameBadges();
    focusObject(id);
    if (!source.skipAction && window.actionsModule) {
      window.actionsModule.dispatch({
        type: window.actionsModule.ActionType.CREATE,
        payload: {
          id,
          kind: 'widget',
          data: { widget: { ...widgets[id] }, state: { ...state[id] } },
          previousState: { x, y, w, h, z: state[id].z },
        },
        source: source.source || 'user',
        description: 'Create ' + name,
      });
    }
    return id;
  }

  function deleteWidget(id, opts) {
    const options = opts || {};
    if (!widgets[id]) return false;
    const snapshot = { widget: { ...widgets[id] }, state: state[id] ? { ...state[id] } : null };
    delete widgetDrafts[id];
    stopNativeLoop(id);
    if (notes[id]) deleteNote(id, { skipAction: true });
    const el = document.getElementById(id);
    if (el) {
      const nativeFrame = el.querySelector && el.querySelector('[data-w-frame].native-w-frame');
      if (nativeFrame && window.NF && window.NF.NativeWidgetHost) window.NF.NativeWidgetHost.unmount(nativeFrame);
      el.remove();
      const idx = objectEls.indexOf(el);
      if (idx >= 0) objectEls.splice(idx, 1);
      if (selectedEl === el) clearSelection();
    }
    detachedEls.delete(id);
    delete widgets[id];
    delete state[id];
    delete byId[id];
    delete hiddenObjects[id];
    saveWidgets();
    saveHidden();
    saveBoard();
    drawMiniMap();
    // The floating name badges are a separate overlay: without this a deleted
    // widget leaves its name behind.
    syncNameBadges();
    window.selectionModule?.onObjectDeleted?.(id);
    if (!options.skipAction && window.actionsModule) {
      window.actionsModule.dispatch({
        type: window.actionsModule.ActionType.DELETE,
        payload: {
          id,
          kind: 'widget',
          data: snapshot,
          previousState: snapshot.state,
        },
        source: options.source || 'user',
        description: 'Delete widget',
      });
    }
    return true;
  }

  function refreshWidget(id) {
    if (!widgets[id]) return false;
    stopNativeLoop(id);
    mountWidgetFrame(id, true);
    return true;
  }

  // Load the registry before restoring so a reload brings every widget back.
  try {
    const stored = JSON.parse(localStorage.getItem(WIDGETS_KEY) || '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      let droppedLegacy = false;
      Object.keys(stored).forEach((id) => {
        const w = stored[id];
        if (!w || typeof w !== 'object') return;
        // The wallet widget was removed from AKRA; drop its saved card.
        if (String(w.kind) === 'wallet') { delete stored[id]; droppedLegacy = true; return; }
        const kind = ['html', 'url', 'page', 'widget', 'computer', 'os'].includes(w.kind) ? w.kind : 'page';
        widgets[id] = {
          id,
          name: String(w.name || widgetKindLabel(kind) + ' widget'),
          kind,
          url: String(w.url || ''),
          html: String(w.html || ''),
          pageId: String(w.pageId || ''),
          widgetId: String(w.widgetId || ''),
          botId: String(w.botId || ''),
          accent: w.accent || 'sky',
          native: w.native && typeof w.native === 'object' ? w.native : {},
          createdAt: Number(w.createdAt) || Date.now(),
          lastSeen: Number(w.lastSeen) || 0,
        };
        // The virtual devices simulators widget was renamed; keep the old card's label current.
        if (kind === 'os' && /^virtual os$/i.test(String(widgets[id].name).trim())) {
          widgets[id].name = 'Virtual devices simulators';
        }
        // The AKRA Hub widget became ARGON and moved to its own folder, so a
        // saved card keeps loading instead of asking for the old path.
        if (/\/renderer\/widgets\/akra-hub\//.test(widgets[id].url)) {
          widgets[id].url = widgets[id].url.replace('/renderer/widgets/akra-hub/', '/renderer/widgets/argon/');
          if (/^akra hub$/i.test(String(widgets[id].name).trim())) widgets[id].name = 'ARGON';
        }
        if (String(widgets[id].widgetId).toLowerCase() === 'akra-hub') {
          widgets[id].widgetId = 'argon';
          if (/^akra hub$/i.test(String(widgets[id].name).trim())) widgets[id].name = 'ARGON';
        }
      });
      // The feed and inbox cards were merged into one Unified widget. Point the
      // saved cards at the new widget and keep only the first one, so a board
      // saved before the merge does not load two dead frames.
      let keptUnified = '';
      Object.keys(widgets).forEach((id) => {
        const card = widgets[id];
        if (!card || card.kind !== 'widget') return;
        const saved = String(card.widgetId || '').toLowerCase();
        if (saved !== 'unified-feed' && saved !== 'unified-inbox') return;
        if (!keptUnified) {
          keptUnified = id;
          card.widgetId = 'unified';
          card.name = 'Unified';
          return;
        }
        delete widgets[id];
        delete widgetDrafts[id];
        delete savedGeometry[id];
        delete state[id];
        delete byId[id];
        delete hiddenObjects[id];
      });
      if (droppedLegacy) localStorage.setItem(WIDGETS_KEY, JSON.stringify(widgets));
      if (keptUnified) localStorage.setItem(WIDGETS_KEY, JSON.stringify(widgets));
    }
  } catch (_) {}

  // My Computer and Virtual devices simulators are on-demand tools: the
  // typing-bar drawer opens them. Older boards saved them as free-floating
  // widgets, so clear those once instead of restoring the clutter every load.
  try {
    const ON_DEMAND_KEY = 'wb:v1:onDemandNativeWidgets';
    if (!localStorage.getItem(ON_DEMAND_KEY)) {
      Object.keys(widgets).forEach((id) => {
        const kind = widgets[id] && widgets[id].kind;
        if (kind !== 'computer' && kind !== 'os') return;
        delete widgets[id];
        delete widgetDrafts[id];
        delete savedGeometry[id];
        delete state[id];
        delete byId[id];
      });
      localStorage.setItem(ON_DEMAND_KEY, '1');
      localStorage.setItem(WIDGETS_KEY, JSON.stringify(widgets));
    }
  } catch (_) {}

  function restoreWidgets() {
    Object.keys(widgets).forEach((id) => {
      if (document.getElementById(id)) return;
      const widget = widgets[id];
      let x = 96;
      let y = 96;
      let w = 480;
      let h = 360;
      const g = savedGeometry && savedGeometry[id];
      if (g) {
        if (Number.isFinite(g.x)) x = snapGrid(g.x);
        if (Number.isFinite(g.y)) y = snapGrid(g.y);
        if (Number.isFinite(g.w)) w = Math.max(MIN_W, snapGrid(g.w));
        if (Number.isFinite(g.h)) h = Math.max(MIN_H, snapGrid(g.h));
      }
      const node = buildWidgetElement(id);
      if (!node) return;
      byId[id] = { id, x, y, w, h };
      const hidden = hiddenObjects[id];
      if (hidden) {
        state[id] = { x: hidden.x, y: hidden.y, w: hidden.w, h: hidden.h, z: ++zTop };
        applyObject(node);
        bindObject(node);
        detachedEls.set(id, node);
        delete state[id];
        return;
      }
      state[id] = { x, y, w, h, z: ++zTop };
      world.appendChild(node);
      objectEls.push(node);
      bindObject(node);
      applyObject(node);
      mountWidgetFrame(id);
    });
    syncNameBadges();
  }

  /* ---------------- Widget Studio ---------------- */
  const wsEl = document.getElementById('widgetStudio');
  const wsPageList = document.getElementById('wsPageList');
  const wsPageStatus = document.getElementById('wsPageStatus');
  const wsBrief = document.getElementById('wsBrief');
  const wsHtmlPreview = document.getElementById('wsHtmlPreview');
  let wsBriefText = '';

  function wsSwitch(tab) {
    const next = ['page', 'url', 'html'].includes(tab) ? tab : 'page';
    wsEl.querySelectorAll('[data-ws-tab]').forEach((btn) => {
      const on = btn.dataset.wsTab === next;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    wsEl.querySelectorAll('[data-ws-pane]').forEach((pane) => {
      pane.classList.toggle('on', pane.dataset.wsPane === next);
    });
    if (next === 'page') loadAKRAPages();
    if (next === 'html') wsPreviewHtml();
  }

  function wsPreviewHtml() {
    if (!wsHtmlPreview) return;
    const text = String(document.getElementById('wsHtmlValue').value || '').trim();
    const html = text
      ? widgetHtmlDocument(text)
      : '<!DOCTYPE html><html><body style="margin:0;height:100%;display:grid;place-items:center;font:12px ui-sans-serif,system-ui;color:#a1a1aa;background:#fcfcfb">Your widget preview appears here.</body></html>';
    if (window.NF && window.NF.NativeWidgetHost && window.NF.NativeWidgetHost.mountHtml) {
      window.NF.NativeWidgetHost.mountHtml(wsHtmlPreview, html, {}).catch(() => {});
    } else {
      wsHtmlPreview.textContent = 'Preview needs the AKRA desktop app.';
    }
  }

  async function loadAKRAPages() {
    if (!wsPageList || !wsPageStatus) return;
    if (!window.electronAPI || !window.electronAPI.invoke) {
      wsPageStatus.textContent = 'AKRA pages are only available in the desktop app.';
      wsPageStatus.className = 'ws-status err';
      wsPageList.innerHTML = '';
      return;
    }
    wsPageStatus.className = 'ws-status';
    wsPageStatus.textContent = 'Looking for AKRA pages…';
    wsPageList.innerHTML = '';
    let res;
    try {
      res = await window.electronAPI.invoke('rakazo-pages-list');
    } catch (_) {
      res = { ok: false, error: 'AKRA is not reachable right now.' };
    }
    if (!wsEl.classList.contains('on')) return;
    if (!res || !res.ok) {
      wsPageStatus.className = 'ws-status err';
      wsPageStatus.textContent = (res && res.error) || 'AKRA is not reachable right now.';
      wsPageList.innerHTML = '<div class="ws-empty">Open the AKRA widget and sign in, then refresh this list.</div>';
      return;
    }
    const items = Array.isArray(res.items) ? res.items : [];
    if (!items.length) {
      wsPageStatus.textContent = 'No pages yet.';
      wsPageList.innerHTML = '<div class="ws-empty">Ask AKRA to build something, then it appears here as a page you can turn into a widget.</div>';
      return;
    }
    wsPageStatus.textContent = items.length + (items.length === 1 ? ' page ready' : ' pages ready');
    wsPageList.innerHTML = '';
    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'ws-page';
      const ico = document.createElement('div');
      ico.className = 'ws-page-ico';
      ico.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M4 9h16"/><path d="M9 9v11"/></svg>';
      const meta = document.createElement('div');
      meta.className = 'ws-page-meta';
      const title = document.createElement('div');
      title.className = 'ws-page-title';
      title.textContent = item.title || 'Untitled page';
      const sub = document.createElement('div');
      sub.className = 'ws-page-sub';
      const when = item.updatedAt ? new Date(item.updatedAt) : null;
      sub.textContent = when && !Number.isNaN(when.getTime())
        ? 'Updated ' + when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        : 'AKRA page';
      meta.appendChild(title);
      meta.appendChild(sub);
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'ws-btn dark';
      add.textContent = 'Add';
      add.addEventListener('click', () => {
        const id = createWidget({ kind: 'page', name: item.title, pageId: item.pageId });
        if (id) closeWidgetStudio();
      });
      row.appendChild(ico);
      row.appendChild(meta);
      row.appendChild(add);
      wsPageList.appendChild(row);
    });
  }

  function openWidgetStudio(opts) {
    const options = opts || {};
    wsBriefText = String(options.brief || '').trim();
    if (wsBrief) {
      wsBrief.hidden = !wsBriefText;
      wsBrief.textContent = wsBriefText ? 'Brief: ' + wsBriefText : '';
    }
    wsEl.classList.add('on');
    wsEl.setAttribute('aria-hidden', 'false');
    wsSwitch(options.tab || 'page');
    setTimeout(() => {
      const focus = wsEl.querySelector('.ws-pane.on input, .ws-pane.on textarea');
      if (focus) focus.focus();
    }, 30);
  }

  function closeWidgetStudio() {
    wsEl.classList.remove('on');
    wsEl.setAttribute('aria-hidden', 'true');
  }

  (function bindWidgetStudio() {
    if (!wsEl) return;
    document.getElementById('wsClose').addEventListener('click', closeWidgetStudio);
    document.getElementById('wsDone').addEventListener('click', closeWidgetStudio);
    wsEl.addEventListener('pointerdown', (e) => {
      if (e.target === wsEl) closeWidgetStudio();
    });
    wsEl.querySelectorAll('[data-ws-tab]').forEach((btn) => {
      btn.addEventListener('click', () => wsSwitch(btn.dataset.wsTab));
    });
    wsEl.querySelectorAll('[data-ws-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = createWidget({ kind: btn.dataset.wsQuick });
        if (id) closeWidgetStudio();
      });
    });
    document.getElementById('wsPageRefresh').addEventListener('click', loadAKRAPages);
    document.getElementById('wsAskAKRA').addEventListener('click', () => {
      closeWidgetStudio();
      focusObject('rakazo');
      const brief = wsBriefText
        ? 'Build me a board widget: ' + wsBriefText + '. Use the AKRA widgets_create tool to put it on the canvas in this same turn, then tell me it is ready.'
        : 'Build me a widget. Ask what it should do, then use the AKRA widgets_create tool to put it on the canvas.';
      try {
        {
          tbPost({ type: 'tb-prompt', prompt: brief }, '*');
        }
      } catch (_) {}
      renderAgent({ reply: 'AKRA is focused. Describe the widget there, then reopen Widget Studio and refresh the page list.' });
    });

    const urlName = document.getElementById('wsUrlName');
    const urlValue = document.getElementById('wsUrlValue');
    document.getElementById('wsUrlAdd').addEventListener('click', () => {
      let value = String(urlValue.value || '').trim();
      if (!/^https?:\/\//i.test(value)) value = 'https://' + value.replace(/^\/+/, '');
      let parsed = null;
      try { parsed = new URL(value); } catch (_) {}
      if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
        urlValue.focus();
        urlValue.style.borderColor = '#dc2626';
        return;
      }
      urlValue.style.borderColor = '';
      const name = String(urlName.value || '').trim() || parsed.hostname.replace(/^www\./, '');
      const id = createWidget({ kind: 'url', name, url: parsed.href });
      if (id) {
        urlName.value = '';
        urlValue.value = '';
        closeWidgetStudio();
      }
    });

    const htmlName = document.getElementById('wsHtmlName');
    const htmlValue = document.getElementById('wsHtmlValue');
    document.getElementById('wsHtmlAdd').addEventListener('click', () => {
      const html = String(htmlValue.value || '').trim();
      if (!html) { htmlValue.focus(); return; }
      const name = String(htmlName.value || '').trim() || 'HTML widget';
      const id = createWidget({ kind: 'html', name, html });
      if (id) {
        htmlName.value = '';
        htmlValue.value = '';
        wsPreviewHtml();
        closeWidgetStudio();
      }
    });
    document.getElementById('wsHtmlPreviewBtn').addEventListener('click', wsPreviewHtml);
    document.getElementById('wsHtmlValue').addEventListener('input', () => {
      clearTimeout(wsHtmlPreview._t || 0);
      wsHtmlPreview._t = setTimeout(wsPreviewHtml, 350);
    });
    const fileInput = document.getElementById('wsHtmlFileInput');
    document.getElementById('wsHtmlFile').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        htmlValue.value = String(reader.result || '');
        if (!htmlName.value) htmlName.value = file.name.replace(/\.html?$/i, '');
        wsPreviewHtml();
      };
      reader.readAsText(file);
      fileInput.value = '';
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && wsEl.classList.contains('on')) closeWidgetStudio();
    });
  })();

  // Widget controls (reload + close) sit beside each widget's name, not
  // inside it. The name row is a sibling of the widget, so resolve the widget
  // through the badge that owns the clicked button.
  function objectForAction(button) {
    if (!button) return null;
    const badge = button.closest('.obj-name');
    const id = badge ? badge.dataset.for : (button.closest('.obj') ? button.closest('.obj').dataset.id : '');
    return id ? document.getElementById(id) : null;
  }

  // Open one widget as its own top-level app window. Website widgets open the
  // site itself; every other widget gets a minimal standalone page that mounts
  // only that widget, sharing the board's local widget registry.
  function openWidgetWindow(id) {
    if (!id) return null;
    const isArgon = id === 'rakazo';
    const widget = isArgon ? null : widgets[id];
    if (!isArgon && !widget) return null;
    let url = '';
    if (widget && widget.kind === 'url' && widget.url) {
      url = widget.url;
    } else {
      const target = new URL('popout.html', window.location.href);
      target.searchParams.set('id', id);
      url = target.href;
    }
    try { return window.open(url, '_blank', 'noopener'); } catch (_) { return null; }
  }

  function reloadObject(id) {
    if (!id) return false;
    if (widgets[id]) return refreshWidget(id);
    if (id === 'rakazo') return reloadRakazoPanel();
    return false;
  }

  function reloadRakazoPanel() {
    const visiblePane = Object.values(rkPanes).find((pane) => pane && !pane.hidden);
    if (visiblePane && visiblePane.id !== 'rakazoPaneAgent') {
      const st = rkServiceState[visiblePane.dataset.rkService];
      if (st) {
        try { if (st.clearNative) st.clearNative(); } catch (_) {}
        if (st.kick) { st.kick(false); return true; }
      }
    }
    clearRakazoNative();
    rakazoSync();
    return true;
  }

  function closeObject(id) {
    if (!id) return false;
    if (widgets[id]) return deleteWidget(id);
    if (notes[id]) return deleteNote(id);
    return removeObject(id);
  }

  // Floating chrome actions for widgets and panels.
  document.addEventListener('click', (e) => {
    const openWin = e.target && e.target.closest && e.target.closest('[data-w-open]');
    if (openWin) {
      const host = openWin.closest('.obj');
      const id = host && host.dataset.id;
      // A real top-level window is cross-origin isolated, which the UXDuck
      // simulator needs before it will run its WASM autopilot.
      if (id && widgets[id]) openWidgetWindow(id);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const popout = e.target && e.target.closest && e.target.closest('[data-w-popout]');
    if (popout) {
      const host = objectForAction(popout);
      if (host) openWidgetWindow(host.dataset.id);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const reload = e.target && e.target.closest && e.target.closest('[data-w-reload]');
    if (reload) {
      const host = objectForAction(reload);
      if (host) { reloadObject(host.dataset.id); e.preventDefault(); e.stopPropagation(); }
      return;
    }
    const close = e.target && e.target.closest && e.target.closest('[data-w-close]');
    if (close) {
      const host = objectForAction(close);
      if (host) {
        closeObject(host.dataset.id);
        e.preventDefault();
        e.stopPropagation();
      }
    }
  }, true);

  function appWidgetList() {
    return Object.values(widgets || {})
      .filter((w) => w && w.id !== 'orbit')
      .map((w) => ({ id: w.id, name: w.name || '', kind: w.kind || '', widgetId: w.widgetId || '' }));
  }

  function broadcastAppEvent(topic, data, from, exceptSource) {
    const payload = { type: 'akra-app:event', topic: String(topic || ''), data: data === undefined ? null : data, from: String(from || 'board') };
    try { window.dispatchEvent(new CustomEvent('akra:widget-event', { detail: payload })); } catch (_) {}
    (objectEls || []).forEach((node) => {
      const frame = node && node.querySelector && node.querySelector('[data-w-frame]');
      const win = frame && frame.contentWindow;
      if (!win || win === exceptSource) return;
      try { win.postMessage(payload, '*'); } catch (_) {}
    });
  }

  // Widget pages report copy/link requests (AKRA's page runtime protocol).
  // Native (non-iframe) widgets deliver through the same handler.
  function handleBoardWidgetMessage(e) {
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    // Live OpenMausBot composer state relayed from the ARGON widget. The
    // engine forwards it to the typing bar on the same window, so the forward
    // itself is marked and never handled here again (otherwise it would
    // re-enter this handler and loop at full speed).
    if (d.type === 'akra-omb-composer-state' && !d.forwarded) {
      const state = d.state && typeof d.state === 'object' ? d.state : null;
      postToTypingBar({ type: 'akra-omb-composer-state', state, forwarded: true });
      return;
    }
    if (d.type === 'argon-widget:ready' && e.source) {
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const widget = widgets[target.dataset.id];
      if (widget) { widget.lastSeen = Date.now(); saveWidgets(); }
      try { e.source.postMessage({ type: 'argon-widget:state', state: (widget && widget.sdkState) || {} }, '*'); } catch (_) {}
      try { e.source.postMessage({ type: 'akra-app:widgets', requestId: '', widgets: appWidgetList() }, '*'); } catch (_) {}
      broadcastAppEvent('widget:ready', { id: target.dataset.id, name: widget ? widget.name : '' }, target.dataset.id, e.source);
      return;
    }
    if (typeof d.type === 'string' && d.type.startsWith('akra-app:') && e.source) {
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const fromId = target.dataset.id;
      const requestId = typeof d.requestId === 'string' ? d.requestId : '';
      const reply = (payload) => {
        if (!requestId) return;
        try { e.source.postMessage({ type: 'akra-app:reply', requestId, ...payload }, '*'); } catch (_) {}
      };
      if (d.type === 'akra-app:list') {
        reply({ ok: true, widgets: appWidgetList() });
        return;
      }
      if (d.type === 'akra-app:focus') {
        const id = String(d.id || '');
        if (state[id]) { focusObject(id); reply({ ok: true, id }); }
        else reply({ ok: false, error: 'Widget not found' });
        return;
      }
      if (d.type === 'akra-app:open') {
        const widgetId = String(d.widgetId || '').toLowerCase();
        if (!widgetId || typeof window.akraAddWidget !== 'function') {
          reply({ ok: false, error: 'Cannot open that widget' });
          return;
        }
        if (widgetId === 'access-control' && !ownerWidgetAllowed(widgetId)) {
          reply({ ok: false, error: 'That widget is only available to the owner account.' });
          return;
        }
        const id = window.akraAddWidget(widgetId, d.name || widgetId, d.size || null);
        reply(id ? { ok: true, id } : { ok: false, error: 'Could not open the widget' });
        return;
      }
      if (d.type === 'akra-app:event') {
        broadcastAppEvent(d.topic, d.data, fromId, e.source);
        return;
      }
    }
    if (d.type === 'rakazo-page:open-link' && typeof d.url === 'string') {
      try {
        if (window.electronAPI && window.electronAPI.invoke) {
          window.electronAPI.invoke('orbit:open-external', d.url);
        } else {
          window.open(d.url, '_blank', 'noopener');
        }
      } catch (_) {}
      return;
    }
    if (d.type === 'rakazo-page:copy' && typeof d.text === 'string' && e.source) {
      let ok = false;
      try {
        navigator.clipboard.writeText(d.text);
        ok = true;
      } catch (_) {}
      try {
        e.source.postMessage({ type: 'rakazo-page:copied', id: d.id, ok }, '*');
      } catch (_) {}
      return;
    }
    if (d.type === 'argon-widget:open' && typeof d.url === 'string') {
      try {
        if (/^https?:\/\//i.test(d.url) && window.electronAPI && window.electronAPI.invoke) {
          window.electronAPI.invoke('orbit:open-external', d.url);
        } else {
          window.open(d.url, '_blank', 'noopener');
        }
      } catch (_) {}
      return;
    }
    // A widget saved image/file buffers to Orbit through orbit:import-buffer;
    // add the returned records to the board's Orbit list and persist them.
    if (d.type === 'argon-widget:orbit-add' && e.source) {
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const records = Array.isArray(d.records) ? d.records : [];
      const items = records
        .filter((record) => record && record.id && record.kind)
        .map(orbRecordToItem);
      if (items.length) {
        orbAddItems(items);
        orbToast('Saved ' + items.length + (items.length === 1 ? ' item' : ' items') + ' to Orbit');
      }
      return;
    }
    if (d.type === 'argon-widget:error' && e.source) {
      const id = widgetOfSource(e.source);
      if (!id || widgetRuntimeErrors[id]) return;
      const widget = widgets[id];
      const line = Number(d.line) || 0;
      const source = widget && widget.kind === 'html' && line
        ? String(widget.html || '').split('\n')[line - 1] || ''
        : '';
      const where = line ? ' (line ' + line + (d.column ? ':' + d.column : '') + ')' : '';
      widgetRuntimeErrors[id] = String(d.message || 'Script error') + where +
        (source ? ' — ' + source.trim().slice(0, 160) : '');
      return;
    }
    if (d.type === 'argon-widget:ready' && e.source) {
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const widget = widgets[target.dataset.id];
      if (widget) { widget.lastSeen = Date.now(); saveWidgets(); }
      try { e.source.postMessage({ type: 'argon-widget:state', state: (widget && widget.sdkState) || {} }, '*'); } catch (_) {}
      return;
    }
    if (d.type === 'argon-widget:invoke' && e.source) {
      // Sandboxed widgets ask the board to run an allowlisted IPC channel.
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const requestId = typeof d.requestId === 'string' ? d.requestId : '';
      const bridge = window.electronAPI && typeof window.electronAPI.invoke === 'function'
        ? (channel, ...args) => window.electronAPI.invoke(channel, ...args)
        : null;
      const bridgeModule = window.widgetBridgeModule;
      if (!bridgeModule || typeof bridgeModule.handleWidgetInvoke !== 'function') {
        // The module script may not have run yet on a freshly restored board.
        // Stay silent: the widget retries until it gets an ack.
        return;
      }
      // Widgets retry when they never saw an ack, so run each request once.
      if (requestId) {
        if (widgetInvokeSeen.has(requestId)) return;
        widgetInvokeSeen.add(requestId);
        if (widgetInvokeSeen.size > 500) widgetInvokeSeen.clear();
      }
      const reply = (payload) => {
        try { e.source.postMessage({ type: 'argon-widget:invoke-result', requestId, ...payload }, '*'); } catch (_) {}
      };
      // Tell the widget the request landed, so it stops retrying right away.
      try { e.source.postMessage({ type: 'argon-widget:invoke-ack', requestId }, '*'); } catch (_) {}
      bridgeModule.handleWidgetInvoke({ channel: d.channel, args: d.args, invoke: bridge })
        .then((result) => reply({ ok: true, result }))
        .catch((error) => reply({ ok: false, error: error && error.message ? error.message : String(error) }));
      return;
    }
    if (d.type === 'argon-widget:set-state' && e.source) {
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const widget = widgets[target.dataset.id];
      if (!widget) return;
      widget.sdkState = d.state && typeof d.state === 'object' ? d.state : {};
      widget.lastSeen = Date.now();
      saveWidgets();
      return;
    }
    if (d.type === 'argon-widget:resize' && e.source) {
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const id = target.dataset.id;
      const s = state[id];
      if (!s) return;
      s.w = Math.max(MIN_W, snapGrid(Number(d.w) || s.w));
      s.h = Math.max(MIN_H, snapGrid(Number(d.h) || s.h));
      applyObject(target);
      showMeasure(target);
      saveBoard();
      drawMiniMap();
      return;
    }
    if (d.type === 'argon-widget:notify') {
      try { renderAgent({ reply: String(d.message || '') }); } catch (_) {}
      return;
    }
    if (d.type === 'argon-widget:ask') {
      try {
        {
          tbPost({ type: 'tb-prompt', prompt: String(d.prompt || '') }, '*');
        }
      } catch (_) {}
      return;
    }
    if (d.type === 'argon-widget:title' && typeof d.title === 'string' && e.source) {
      // Only adopt a title the widget owner did not set explicitly.
      const target = objectEls.find((node) => {
        const frame = node.querySelector && node.querySelector('[data-w-frame]');
        return frame && frame.contentWindow === e.source;
      });
      if (!target) return;
      const id = target.dataset.id;
      const widget = widgets[id];
      if (!widget || widget.kind !== 'url') return;
      const title = d.title.replace(/\s+/g, ' ').trim();
      if (title && widget.name === widget.url) {
        widget.name = title.slice(0, 80);
        target.dataset.title = widget.name;
        saveWidgets();
      }
    }
  }
  window.addEventListener('message', handleBoardWidgetMessage);
  window.addEventListener('akra:native-widget-message', (event) => {
    const detail = event && event.detail;
    if (!detail) return;
    handleBoardWidgetMessage({
      data: detail.data,
      source: detail.source,
      origin: detail.origin || window.location.origin,
    });
  });

  function focusObject(id) {
    const s = state[id];
    if (!s) return false;
    const pad = 72;
    const usableH = Math.max(200, view.h - 190);
    const scale = clamp(Math.min((view.w - pad * 2) / s.w, usableH / s.h), 0.15, 1.6);
    camera.scale = scale;
    camera.x = view.w / 2 - (s.x + s.w / 2) * scale;
    camera.y = (view.h - 150) / 2 - (s.y + s.h / 2) * scale;
    cancelZoomEase();
    requestRender();
    saveCamera();
    const el = document.getElementById(id);
    if (el) {
      selectObject(el);
      bringToFront(el);
    }
    return true;
  }

  // Account flow: signing in from the drawer unlocks the board, so refit the
  // canvas to the widgets that were behind covers.
  window.addEventListener('argon:account-ready', () => {
    setTimeout(() => {
      fitAll();
    }, 260);
  });
  window.addEventListener('argon:account', postOrbitState);
  // Access & Billing follows the signed-in account: load it for the owner and
  // remove it for every other account.
  window.addEventListener('argon:account', (event) => {
    Object.keys(widgets || {}).forEach((id) => {
      const widget = widgets[id];
      if (widget && widget.kind === 'widget' && String(widget.widgetId || '').toLowerCase() === 'access-control') {
        mountWidgetFrame(id, true);
      }
    });
    const account = event && event.detail ? event.detail : null;
    if (typeof broadcastAppEvent === 'function') {
      broadcastAppEvent('account', account ? {
        name: account.name || '', identifier: account.identifier || '', role: account.role || 'member', status: account.status || 'active',
      } : null, 'board');
    }
  });

  function findObjectRef(name) {
    let q = String(name || '').toLowerCase().trim().replace(/\s+(?:note|panel|card|widget|object)$/i, '');
    if (!q) return null;
    if (state[q]) return q;
    const aliases = {
      
      overview: 'overview', command: 'overview', commands: 'overview',
      timeline: 'timeline', time: 'timeline',
      call: 'call', voice: 'call',
      system: 'system', stats: 'system',
      suggestions: 'suggestions', prompts: 'suggestions', cards: 'suggestions',
    };
    if (aliases[q] && state[aliases[q]]) return aliases[q];
    let best = null;
    Object.keys(state).some((id) => {
      const title = objectTitle(id).toLowerCase();
      if (title === q || id.toLowerCase() === q) { best = id; return true; }
      return false;
    });
    if (best) return best;
    Object.keys(state).some((id) => {
      const title = objectTitle(id).toLowerCase();
      if (title.includes(q) || q.includes(title) || id.toLowerCase().includes(q)) { best = id; return true; }
      return false;
    });
    if (best) return best;
    // "focus the groceries note" → match a note whose title starts with the word.
    if (notes && Object.keys(notes).length) {
      const word = q.split(/[^a-z0-9]+/).filter(Boolean)[0];
      if (word) {
        Object.keys(notes).some((id) => {
          const note = notes[id];
          const title = String((note && note.title) || '').toLowerCase();
          if (title.startsWith(word) || title.includes(word)) { best = id; return true; }
          return false;
        });
      }
    }
    return best;
  }

  function arrangeObjects(ids, preset) {
    const list = (ids && ids.length ? ids : Object.keys(state)).filter((id) => state[id]);
    if (!list.length) return 0;
    const cols = preset === 'row' ? list.length : preset === 'column' ? 1 : Math.max(1, Math.ceil(Math.sqrt(list.length)));
    const gap = GRID * 2;
    let x0 = Infinity;
    let y0 = Infinity;
    list.forEach((id) => { x0 = Math.min(x0, state[id].x); y0 = Math.min(y0, state[id].y); });
    if (!Number.isFinite(x0)) x0 = 0;
    if (!Number.isFinite(y0)) y0 = 0;
    const widest = Math.max.apply(null, list.map((id) => state[id].w));
    list.forEach((id, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      state[id].x = snapGrid(x0 + col * (widest + gap));
      state[id].y = snapGrid(y0 + row * (Math.max.apply(null, list.map((i) => state[i].h)) + gap));
      const el = document.getElementById(id);
      if (el) applyObject(el);
    });
    saveBoard();
    drawMiniMap();
    return list.length;
  }

  async function executeAction(action) {
    if (!action || typeof action !== 'object') return { ok: false, label: 'invalid action' };
    const op = String(action.op || action.action || '').toLowerCase();
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

    if (op === 'new_widget' || op === 'create_widget' || op === 'widget') {
      const kind = String(action.kind || '').toLowerCase();
      if (['html', 'url', 'page', 'computer', 'os'].includes(kind)) {
        const id = createWidget({
          kind,
          name: action.title || action.name,
          html: action.html,
          url: action.url,
          pageId: action.pageId,
          x: num(action.x),
          y: num(action.y),
          w: num(action.w),
          h: num(action.h),
        });
        return id
          ? { ok: true, label: 'created “' + objectTitle(id) + '”' }
          : { ok: false, label: 'create_widget — could not add it' };
      }
      openWidgetStudio({ brief: action.brief || action.text || action.title || '' });
      return { ok: true, label: 'opened Widget Studio' };
    }

    if (op === 'open_computer' || op === 'computer') {
      const id = createWidget({ kind: 'computer' });
      return id ? { ok: true, label: 'opened My Computer' } : { ok: false, label: 'could not open My Computer' };
    }
    if (op === 'open_os' || op === 'virtual_os') {
      const id = createWidget({ kind: 'os' });
      return id ? { ok: true, label: 'opened Virtual devices simulators' } : { ok: false, label: 'could not open Virtual devices simulators' };
    }

    if (op === 'add_note' || op === 'note') {
      const text = String(action.text || action.content || '').trim();
      if (!text) return { ok: false, label: 'add_note — no text' };
      const id = createNote(text, String(action.color || 'amber'), {
        title: action.title,
        x: num(action.x),
        y: num(action.y),
        w: num(action.w),
        h: num(action.h),
      });
      if (!id) return { ok: false, label: 'add_note — could not add it' };
      focusObject(id);
      return { ok: true, label: 'add_note “' + objectTitle(id) + '”' };
    }

    if (op === 'update_note' || op === 'edit_note') {
      const id = findObjectRef(action.id || action.title || action.target);
      if (!id || !notes[id]) return { ok: false, label: 'update_note — note not found' };
      updateNote(id, { text: action.text, title: action.title, color: action.color });
      return { ok: true, label: 'update_note “' + objectTitle(id) + '”' };
    }

    if (op === 'move') {
      const id = findObjectRef(action.id || action.title || action.target);
      if (!id) return { ok: false, label: 'move — object not found' };
      const s = state[id];
      if (num(action.x) !== null) s.x = snapGrid(num(action.x));
      if (num(action.y) !== null) s.y = snapGrid(num(action.y));
      if (num(action.dx) !== null) s.x = snapGrid(s.x + num(action.dx));
      if (num(action.dy) !== null) s.y = snapGrid(s.y + num(action.dy));
      applyObject(document.getElementById(id));
      saveBoard();
      drawMiniMap();
      return { ok: true, label: 'move “' + objectTitle(id) + '”' };
    }

    if (op === 'resize') {
      const id = findObjectRef(action.id || action.title || action.target);
      if (!id) return { ok: false, label: 'resize — object not found' };
      const s = state[id];
      if (num(action.w) !== null) s.w = Math.max(MIN_W, snapGrid(num(action.w)));
      if (num(action.h) !== null) s.h = Math.max(MIN_H, snapGrid(num(action.h)));
      applyObject(document.getElementById(id));
      saveBoard();
      drawMiniMap();
      return { ok: true, label: 'resize “' + objectTitle(id) + '”' };
    }

    if (op === 'rename') {
      const id = findObjectRef(action.id || action.target || action.from);
      const title = String(action.title || action.name || '').trim();
      if (!id || !title) return { ok: false, label: 'rename — missing object or title' };
      if (notes[id]) updateNote(id, { title });
      if (widgets[id]) {
        widgets[id].name = title.slice(0, 120);
        saveWidgets();
      }
      const el = document.getElementById(id);
      if (el) el.dataset.title = title;
      if (!notes[id]) {
        const node = el && el.querySelector('.panel-title, .card-title, .title');
        if (node) node.textContent = title;
      }
      syncNameBadges();
      return { ok: true, label: 'rename “' + title + '”' };
    }

    if (op === 'delete' || op === 'remove') {
      const id = findObjectRef(action.id || action.target || action.title);
      if (!id) return { ok: false, label: 'delete — object not found' };
      const label = objectTitle(id);
      if (notes[id]) deleteNote(id);
      else removeObject(id);
      return { ok: true, label: 'delete “' + label + '”' };
    }

    if (op === 'restore') {
      const id = findObjectRef(action.id || action.target || action.title);
      if (id && notes[id] && !document.getElementById(id)) {
        restoreNotes();
        const ok = !!document.getElementById(id);
        return { ok, label: ok ? 'restore “' + objectTitle(id) + '”' : 'restore — not found' };
      }
      const ok = id ? restoreObject(id) : false;
      return { ok, label: ok ? 'restore “' + objectTitle(id) + '”' : 'restore — not found' };
    }

    if (op === 'restore_all') {
      const n = restoreAllObjects();
      return { ok: true, label: 'restore_all — ' + n + ' object(s)' };
    }

    if (op === 'focus') {
      const id = findObjectRef(action.id || action.target || action.title);
      if (!id) return { ok: false, label: 'focus — object not found' };
      focusObject(id);
      return { ok: true, label: 'focus “' + objectTitle(id) + '”' };
    }

    if (op === 'fit') {
      fitAll();
      return { ok: true, label: 'fit board' };
    }

    if (op === 'live_call' || op === 'call') {
      const on = action.active === undefined ? !callActive : !!action.active;
      setLiveCall(on);
      return { ok: true, label: 'live call ' + (on ? 'on' : 'off') };
    }

    if (op === 'set_theme' || op === 'theme') {
      const theme = String(action.theme || action.value || action.mode || '').toLowerCase();
      const ok = window.themeModule ? window.themeModule.setTheme(theme) : false;
      return ok ? { ok: true, label: 'theme ' + theme } : { ok: false, label: 'theme — unknown ' + theme };
    }

    if (op === 'set_canvas_bg' || op === 'canvas_bg' || op === 'background') {
      const bg = String(action.bg || action.canvasBg || action.value || '').toLowerCase();
      const ok = window.themeModule ? window.themeModule.setCanvasBg(bg) : false;
      return ok ? { ok: true, label: 'background ' + bg } : { ok: false, label: 'background — unknown ' + bg };
    }

    if (op === 'lock') {
      layoutLocked = !!action.locked;
      try { localStorage.setItem(LAYOUT_LOCK_KEY, layoutLocked ? '1' : '0'); } catch (_) {}
      if (layoutLocked) clearSelection();
      renderLayoutLock();
      return { ok: true, label: layoutLocked ? 'layout locked' : 'layout unlocked' };
    }

    if (op === 'zoom') {
      let scale = num(action.scale);
      if (scale !== null && scale > 4) scale = scale / 100;
      if (scale === null) return { ok: false, label: 'zoom — no scale' };
      smoothZoomTo(scale, view.w / 2, (view.h - 130) / 2);
      return { ok: true, label: 'zoom ' + Math.round(zoomTarget.scale * 100) + '%' };
    }

    if (op === 'arrange') {
      const ids = Array.isArray(action.ids) ? action.ids.map((n) => findObjectRef(n)).filter(Boolean) : null;
      const preset = ['row', 'column', 'grid'].includes(action.preset) ? action.preset : 'grid';
      const n = arrangeObjects(ids, preset);
      return { ok: n > 0, label: 'arrange ' + preset + ' — ' + n + ' object(s)' };
    }

    return { ok: false, label: op + ' — unsupported action' };
  }

  function renderAgent(viewState) {
    acBody.innerHTML = '';
    agentConsole.classList.add('on');
    if (viewState.pending) {
      const row = document.createElement('div');
      row.className = 'ac-reply';
      const spin = document.createElement('span');
      spin.className = 'ac-spin';
      row.appendChild(spin);
      row.appendChild(document.createTextNode(viewState.reply || 'Thinking…'));
      acBody.appendChild(row);
    } else if (viewState.error) {
      const row = document.createElement('div');
      row.className = 'ac-reply';
      row.style.color = '#fca5a5';
      row.textContent = viewState.error;
      acBody.appendChild(row);
    } else if (viewState.reply) {
      const row = document.createElement('div');
      row.className = 'ac-reply';
      row.textContent = viewState.reply;
      acBody.appendChild(row);
    }
    if (viewState.actions && viewState.actions.length) {
      const list = document.createElement('div');
      list.className = 'ac-actions';
      viewState.actions.forEach((entry) => {
        const line = document.createElement('div');
        line.className = 'ac-action' + (entry.ok ? '' : ' fail');
        const mark = document.createElement('b');
        mark.textContent = entry.ok ? '✓ ' : '✕ ';
        line.appendChild(mark);
        line.appendChild(document.createTextNode(entry.label));
        list.appendChild(line);
      });
      acBody.appendChild(list);
    }
    if (!viewState.pending) {
      clearTimeout(agentHideTimer);
      agentHideTimer = setTimeout(() => agentConsole.classList.remove('on'), 14000);
    }
  }

  async function applyPlan(plan) {
    const actions = Array.isArray(plan.actions) ? plan.actions : [];
    const log = [];
    for (const action of actions) {
      try {
        log.push(await executeAction(action));
      } catch (err) {
        log.push({ ok: false, label: String((action && action.op) || 'action') + ' — ' + err.message });
      }
    }
    const reply = String(plan.reply || '').trim() || (log.length ? 'Done — ' + log.length + ' change' + (log.length === 1 ? '' : 's') + '.' : 'Nothing to change.');
    renderAgent({ reply, actions: log });
    if (log.some((l) => l.ok)) drawMiniMap();
    return log;
  }

  function localPlan(text) {
    const t = text.trim();
    const low = t.toLowerCase();
    if (!t) return null;

    if (/^(fit|fit all|frame|frame everything|show everything)\b/.test(low)) {
      return { reply: 'Framed everything.', actions: [{ op: 'fit' }] };
    }
    if (/^unlock\b/.test(low)) return { reply: 'Layout unlocked.', actions: [{ op: 'lock', locked: false }] };
    if (/^lock\b/.test(low)) return { reply: 'Layout locked.', actions: [{ op: 'lock', locked: true }] };
    const wg = t.match(/^(?:new|create|make|add)\s+(?:a\s+)?widget\b[:\s-]*(.*)$/i);
    if (wg) {
      return { reply: 'Opening Widget Studio.', actions: [{ op: 'new_widget', brief: wg[1].trim() }] };
    }
    if (/^(?:open|show|use|start)\s+(?:my\s+)?(?:computer|mac|desktop|host)\b/i.test(t)) {
      return { reply: 'Opening My Computer.', actions: [{ op: 'open_computer' }] };
    }
    if (/^(?:open|show|use|start)\s+(?:the\s+)?(?:virtual\s+os|vm|virtual\s+machine|iphone|utm)\b/i.test(t)) {
      return { reply: 'Opening Virtual devices simulators.', actions: [{ op: 'open_os' }] };
    }
    const nt = t.match(/^(?:(?:add|create|make|new|write|take)\s+)?(?:a\s+)?(?:note|sticky)(?:\s+note)?\b[:\s-]*(.*)$/i);
    if (nt && (nt[1] || '').trim()) {
      const body = nt[1].trim();
      return { reply: 'Added the note.', actions: [{ op: 'add_note', text: body }] };
    }
    if (/^(restore|unhide|bring back)\b/.test(low)) {
      return { reply: 'Restoring hidden objects.', actions: [{ op: 'restore_all' }] };
    }
    if (/^zoom in\b/.test(low)) {
      return { reply: 'Zoomed in.', actions: [{ op: 'zoom', scale: camera.scale * 1.25 }] };
    }
    if (/^zoom out\b/.test(low)) {
      return { reply: 'Zoomed out.', actions: [{ op: 'zoom', scale: camera.scale / 1.25 }] };
    }
    const zoom = low.match(/^(?:set\s+)?zoom\s+(?:to\s+)?(\d{1,3})\s*%?$/);
    if (zoom) return { reply: 'Zoom set.', actions: [{ op: 'zoom', scale: Number(zoom[1]) / 100 }] };

    const ar = low.match(/^arrange(?:\s+(.+?))?\s+(?:in\s+)?(?:a\s+)?(grid|row|column)$/);
    if (ar) {
      const preset = ar[2];
      const names = ar[1] ? ar[1].split(/\s*(?:,|and)\s*/).filter(Boolean) : null;
      return { reply: 'Arranged them.', actions: [{ op: 'arrange', preset, ids: names }] };
    }

    const fc = t.match(/^(?:focus|show|center|centre|go to|jump to)\s+(?:the\s+)?(.+)$/i);
    if (fc) return { reply: 'Focused it.', actions: [{ op: 'focus', target: fc[1].trim() }] };

    const del = t.match(/^(?:delete|remove|hide)\s+(?:the\s+)?(.+)$/i);
    if (del) return { reply: 'Removed it.', actions: [{ op: 'delete', target: del[1].trim() }] };

    const rn = t.match(/^(?:rename|call)\s+(?:the\s+)?(.+?)\s+(?:to|as)\s+(.+)$/i);
    if (rn) return { reply: 'Renamed it.', actions: [{ op: 'rename', target: rn[1].trim(), title: rn[2].trim() }] };

    const md = t.match(/^(?:move|shift|nudge|put|place)\s+(?:the\s+)?(.+?)\s+(left|right|up|down)(?:\s+(?:by\s+)?(\d+))?$/i);
    if (md) {
      const n = Number(md[3] || 128);
      const dx = md[2].toLowerCase() === 'left' ? -n : md[2].toLowerCase() === 'right' ? n : 0;
      const dy = md[2].toLowerCase() === 'up' ? -n : md[2].toLowerCase() === 'down' ? n : 0;
      return { reply: 'Moved it.', actions: [{ op: 'move', target: md[1].trim(), dx, dy }] };
    }

    const mv = t.match(/^(?:move|place|put)\s+(?:the\s+)?(.+?)\s+(?:to\s+)?(-?\d+)\s*[, ]\s*(-?\d+)$/i);
    if (mv) return { reply: 'Moved it.', actions: [{ op: 'move', target: mv[1].trim(), x: Number(mv[2]), y: Number(mv[3]) }] };

    const rz = t.match(/^(?:resize|make)\s+(?:the\s+)?(.+?)\s+(?:to\s+)?(\d+)\s*[x×, ]\s*(\d+)$/i);
    if (rz) return { reply: 'Resized it.', actions: [{ op: 'resize', target: rz[1].trim(), w: Number(rz[2]), h: Number(rz[3]) }] };

    return null;
  }

  async function submitPrompt(text) {
    const value = String(text || '').trim();
    if (!value || promptBusy) return;
    promptBusy = true;
    renderAgent({ pending: true, reply: 'Working on “' + value.slice(0, 120) + '”…' });
    try {
      const plan = localPlan(value);
      if (plan) {
        await applyPlan(plan);
        return;
      }
      renderAgent({
        error: 'I can edit the board directly. Try “fit”, “zoom 120%”, “new widget”, “add note buy milk”, “move the browser right”, “focus orbit”, or “arrange in grid”.',
      });
    } finally {
      promptBusy = false;
    }
  }

  document.getElementById('acClose').addEventListener('click', () => {
    clearTimeout(agentHideTimer);
    agentConsole.classList.remove('on');
  });

  // The typing bar runs on its own origin, so only accept its frames.
  let barContentHeight = 0;
  let barLimit = 0;
  // The iframe is full-window, so only the clipping wrapper changes height.
  // The bar's content reports its own height (prompt row + open drawer).
  const BAR_DEFAULT_HEIGHT = 122;
  function applyBarHeight(height) {
    if (Number.isFinite(Number(height)) && Number(height) > 0) barContentHeight = Number(height);
    const limit = Math.round(window.innerHeight * 0.8);
    const content = Math.round(barContentHeight || BAR_DEFAULT_HEIGHT);
    const target = Math.max(80, Math.min(content, limit));
    tbWrap.style.height = target + 'px';
    // If the window is too short to show the whole drawer, tell the bar how
    // much room it has so it can scroll the controls instead of clipping the
    // input row at the bottom.
    if (limit !== barLimit) {
      barLimit = limit;
      try { tbPost({ type: 'tb-limit', max: limit }, '*'); } catch (_) {}
    }
  }


  function postOrbitState() {
        try { drawMiniMap(); } catch (_) {}
    let map = '';
    try {
      if (miniCanvas.width && miniCanvas.height) map = miniCanvas.toDataURL('image/png');
    } catch (_) {}
    let account = null;
    try {
      const saved = JSON.parse(localStorage.getItem('argon:account:v1') || 'null');
      if (saved && saved.id) {
        account = {
          name: saved.name || '',
          identifier: saved.identifier || '',
          key: saved.key || saved.identifier || '',
          role: saved.role || 'user',
          status: saved.status || 'active',
        };
      }
    } catch (_) {}
    try {
      tbPost({
        type: 'orbit-state',
        zoom: Math.round(camera.scale * 100),
        zoomLocked,
        layoutLocked,
        hidden: Object.keys(hiddenObjects).length,
        map,
        rakazo: rakazoStatus.state === 'ready',
        account,
        settings: (() => {
          let theme = { mode: 'system', canvasBg: 'dots' };
          try { theme = window.themeModule?.getTheme?.() || theme; } catch (_) {}
          let voice = {};
          try { voice = window.voiceInput?.getSettings?.() || {}; } catch (_) {}
          return {
            sound: !!settings.sound,
            amber: !!settings.amber,
            model: settings.model || 'flash',
            theme: theme.mode || 'system',
            canvasBg: theme.canvasBg || 'dots',
            voice,
          };
        })(),
      }, '*');
    } catch (_) {}
    if (window.drawingModule?.isDrawingEnabled) {
      renderDrawBtn(!!window.drawingModule.isDrawingEnabled());
    }
  }

  /* ---------- update status ---------- */
  let lastUpdateStatus = null;
  let updateCheckInFlight = false;
  let updateToastHideTimer = null;

  function postUpdateStatus(busy) {
        try {
      tbPost({
        type: 'update-status',
        update: lastUpdateStatus,
        busy: !!busy,
      }, '*');
    } catch (_) {}
  }

  function updateIsBusy(status) {
    if (!status) return false;
    return !!status.phase ||
      status.status === 'updating' ||
      status.status === 'building' ||
      status.status === 'downloading';
  }

  // Small white card at the top of the window. The typing bar sits at the
  // bottom, so the notice never covers it or the chat text in the middle.
  const UPDATE_TOAST_CSS = `
    #akra-update-toast {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483000;
      box-sizing: border-box;
      width: 328px;
      min-height: 164px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: #ffffff;
      color: #111111;
      border: 1px solid rgba(0, 0, 0, 0.1);
      border-radius: 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
      font: 13px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      text-align: left;
    }
    #akra-update-toast[hidden] { display: none; }
    @media (max-width: 900px) {
      #akra-update-toast { top: 66px; max-width: calc(100vw - 28px); }
    }
    .akra-update-toast-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .akra-update-toast-head strong {
      font-size: 14px;
      font-weight: 700;
      color: #111111;
    }
    #akraUpdateToastClose {
      flex: 0 0 auto;
      width: 22px;
      height: 22px;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      color: #666666;
      font: 16px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      cursor: pointer;
    }
    #akraUpdateToastClose:hover { background: rgba(0, 0, 0, 0.06); }
    #akraUpdateToastNotes {
      margin: 0;
      flex: 1 1 auto;
      color: #444444;
      font-size: 12px;
      line-height: 1.4;
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      word-break: break-word;
    }
    #akraUpdateToastAction {
      align-self: flex-start;
      height: 32px;
      padding: 0 14px;
      border: 0;
      border-radius: 0;
      background: #111111;
      color: #ffffff;
      font: 600 12px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      cursor: pointer;
    }
    #akraUpdateToastAction[hidden] { display: none; }
    #akraUpdateToastAction:hover { background: #2a2a2a; }
    #akraUpdateToastAction:disabled { opacity: 0.6; cursor: default; }
  `;

  function ensureUpdateToast() {
    let style = document.getElementById('akraUpdateToastStyle');
    if (!style) {
      style = document.createElement('style');
      style.id = 'akraUpdateToastStyle';
      style.textContent = UPDATE_TOAST_CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    let toast = document.getElementById('akra-update-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'akra-update-toast';
      toast.hidden = true;
      toast.setAttribute('role', 'status');
      toast.innerHTML =
        '<div class="akra-update-toast-head">' +
          '<strong id="akraUpdateToastTitle"></strong>' +
          '<button type="button" id="akraUpdateToastClose" aria-label="Close update notice">×</button>' +
        '</div>' +
        '<p id="akraUpdateToastNotes"></p>' +
        '<button type="button" id="akraUpdateToastAction">Restart and update</button>';
      document.body.appendChild(toast);
      toast.addEventListener('click', (event) => {
        if (event.target.closest('#akraUpdateToastClose')) { hideUpdateToast(); return; }
        if (!event.target.closest('#akraUpdateToastAction')) return;
        if (toast.classList.contains('busy')) return;
        if (toast.dataset.mode === 'check') refreshUpdateStatus(true);
        else applyUpdate();
      });
    }
    return toast;
  }

  function hideUpdateToast() {
    if (updateToastHideTimer) { clearTimeout(updateToastHideTimer); updateToastHideTimer = null; }
    const toast = document.getElementById('akra-update-toast');
    if (toast) toast.hidden = true;
  }

  function showUpdateToast({ title, notes, action, busy, hideAfter, mode }) {
    const toast = ensureUpdateToast();
    if (updateToastHideTimer) { clearTimeout(updateToastHideTimer); updateToastHideTimer = null; }
    const titleEl = document.getElementById('akraUpdateToastTitle');
    const notesEl = document.getElementById('akraUpdateToastNotes');
    const actionEl = document.getElementById('akraUpdateToastAction');
    if (titleEl) titleEl.textContent = title || '';
    if (notesEl) notesEl.textContent = notes || '';
    if (actionEl) {
      actionEl.hidden = !action;
      actionEl.textContent = action || '';
      actionEl.disabled = !!busy;
    }
    toast.dataset.mode = mode || 'apply';
    toast.classList.toggle('busy', !!busy);
    toast.hidden = false;
    if (hideAfter) updateToastHideTimer = setTimeout(hideUpdateToast, hideAfter);
  }

  function presentUpdateStatus(status, force) {
    if (!status || typeof status !== 'object') {
      if (force) showUpdateToast({ title: 'Update check failed', notes: 'AKRA could not read the update feed. Try again.', action: 'Check again', mode: 'check' });
      return;
    }
    const version = status.nextVersion || status.currentVersion || (window.electronAPI && window.electronAPI.appVersion) || '';
    const busy = updateIsBusy(status);
    if (status.status === 'ready') {
      showUpdateToast({ title: 'AKRA ' + (status.nextVersion || '') + ' is ready', notes: 'AKRA will restart now.', action: 'Restarting…', busy: true });
      return;
    }
    if (busy) {
      showUpdateToast({ title: 'Updating AKRA ' + (status.nextVersion || version), notes: status.phase || 'Downloading the new version…', action: 'Updating…', busy: true });
      return;
    }
    if (status.status === 'available' || status.pending) {
      if (status.writable === false) {
        showUpdateToast({
          title: 'AKRA ' + version + ' is available',
          notes: 'AKRA cannot update this copy. Move AKRA to a folder you can write to, then check again.',
          action: 'Check again',
          mode: 'check',
        });
        return;
      }
      showUpdateToast({
        title: 'AKRA ' + version + ' is ready',
        notes: status.notes || 'A new version of AKRA is available.',
        action: 'Restart and update',
      });
      return;
    }
    if (status.status === 'error') {
      const toast = document.getElementById('akra-update-toast');
      if (force || (toast && !toast.hidden)) {
        showUpdateToast({
          title: 'Update check failed',
          notes: status.error || 'AKRA could not reach GitHub. Check your connection and try again.',
          action: 'Check again',
          mode: 'check',
        });
      }
      return;
    }
    if (force) {
      if (status.status === 'current') {
        showUpdateToast({
          title: 'AKRA ' + (status.currentVersion || version) + ' is up to date',
          notes: 'You have the newest version of AKRA.',
          action: '',
          hideAfter: 5000,
        });
      } else {
        showUpdateToast({ title: 'Checking for updates…', notes: 'AKRA is asking GitHub for the newest version.', action: '', busy: true });
      }
    }
  }

  // Ask GitHub for the latest release. The automatic check stays quiet when
  // the app is current; a manual check always shows the result in the toast.
  async function refreshUpdateStatus(force) {
    if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') return null;
    if (updateCheckInFlight) return lastUpdateStatus;
    updateCheckInFlight = true;
    if (force) {
      showUpdateToast({ title: 'Checking for updates…', notes: 'AKRA is asking GitHub for the newest version.', action: '', busy: true });
    }
    try {
      lastUpdateStatus = await window.electronAPI.invoke('update:check', { force: !!force });
    } catch (_) {
      lastUpdateStatus = null;
    } finally {
      updateCheckInFlight = false;
    }
    postUpdateStatus(updateIsBusy(lastUpdateStatus));
    presentUpdateStatus(lastUpdateStatus, !!force);
    return lastUpdateStatus;
  }

  window.__akraCheckUpdates = () => refreshUpdateStatus(true);

  if (window.electronAPI && typeof window.electronAPI.on === 'function') {
    window.electronAPI.on('update:event', (status) => {
      if (!status || typeof status !== 'object') return;
      lastUpdateStatus = status;
      postUpdateStatus(updateIsBusy(status));
      presentUpdateStatus(status, false);
    });
  }

  async function applyUpdate() {
    if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') return;
    postUpdateStatus(true);
    showUpdateToast({ title: 'Updating AKRA…', notes: 'Downloading and installing the new version.', action: 'Updating…', busy: true });
    try {
      const result = await window.electronAPI.invoke('update:apply');
      if (!result || !result.ok) {
        postUpdateStatus(false);
        showUpdateToast({
          title: 'Update failed',
          notes: (result && result.error) || 'AKRA could not start the update. Try again.',
          action: 'Restart and update',
        });
        refreshUpdateStatus(false);
      }
    } catch (_) {
      postUpdateStatus(false);
      showUpdateToast({ title: 'Update failed', notes: 'AKRA could not start the update. Try again.', action: 'Restart and update' });
    }
  }

  setTimeout(() => refreshUpdateStatus(false), 1200);
  setInterval(() => refreshUpdateStatus(false), 60000);

  /* ============================================================
     COMMAND PALETTE (⌘K)
     The palette UI lives in the typing bar drawer. This side supplies the
     fuzzy matches and runs the chosen item.
     ============================================================ */
  const PALETTE_COMMANDS = [
    { id: 'new-widget', label: 'New Widget', icon: 'grid', keywords: 'create add widget studio', run: () => openWidgetStudio() },
    { id: 'arrange-widgets', label: 'Auto Arrange Widgets', icon: 'grid', keywords: 'tidy organize layout grid clean sort', run: () => autoArrangeWidgets() },
    { id: 'new-note', label: 'New Note', icon: 'note', keywords: 'create add note sticky', run: () => { const p = camera.screenToWorld(view.w / 2, view.h / 2); createNote('New note', 'amber', { x: p.x, y: p.y }); } },
    { id: 'new-frame', label: 'New Frame', icon: 'frame', keywords: 'create add frame section', run: () => { const p = camera.screenToWorld(view.w / 2, view.h / 2); window.framesModule?.createFrame(p.x - 200, p.y - 150, 400, 300, 'New Frame'); } },
    { id: 'browse-widgets', label: 'Browse Widgets', icon: 'grid', keywords: 'gallery marketplace install widget', run: () => window.widgetGalleryModule?.renderWidgetGallery(true, () => {}) },
    { id: 'toggle-theme', label: 'Toggle Theme', icon: 'bolt', keywords: 'dark light mode appearance', run: () => window.themeModule?.setTheme(window.themeModule.getTheme().mode === 'dark' ? 'light' : 'dark') },
    { id: 'presentation', label: 'Start Presentation', icon: 'frame', keywords: 'present slideshow', run: () => window.presentationModule?.startPresentation() },
    { id: 'lock-view', label: 'Lock View', icon: 'check', keywords: 'lock pan zoom move', run: () => window.AKRA?.toggleLayoutLock?.() },
    { id: 'undo', label: 'Undo', icon: 'bolt', keywords: 'back undo history', run: () => { const inverse = window.actionsModule?.actionStack?.undo?.(); if (inverse) window.AKRA_APPLY_HISTORY?.(inverse); } },
    { id: 'redo', label: 'Redo', icon: 'bolt', keywords: 'forward redo history', run: () => { const replayed = window.actionsModule?.actionStack?.redo?.(); if (replayed) window.AKRA_APPLY_HISTORY?.(replayed); } },
    { id: 'export-board', label: 'Export Board', icon: 'download', keywords: 'export save download json akra', run: () => window.AKRA_EXPORT_BOARD?.() },
    { id: 'save-bookmark', label: 'Save Camera Bookmark', icon: 'bookmark', keywords: 'camera bookmark save view', run: () => window.cameraBookmarksModule?.saveCameraBookmark() },
  ];
  const paletteItemsById = new Map();

  function paletteScore(query, text) {
    if (!query) return 1;
    const q = String(query).toLowerCase();
    const t = String(text || '').toLowerCase();
    if (!t) return 0;
    if (t === q) return 100;
    if (t.startsWith(q)) return 80;
    if (t.includes(q)) return 60;
    let qi = 0;
    let score = 0;
    let prev = -2;
    for (let i = 0; i < t.length && qi < q.length; i += 1) {
      if (t[i] === q[qi]) { score += prev === i - 1 ? 5 : 2; prev = i; qi += 1; }
    }
    return qi === q.length ? Math.min(50, score) : 0;
  }

  function paletteMatches(query, label, keywords) {
    return Math.max(paletteScore(query, label), paletteScore(query, keywords) - 10);
  }

  function paletteGroup(name, items) {
    const sorted = items.filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 6);
    return sorted.length ? { group: name, items: sorted } : null;
  }

  function buildPaletteGroups(query) {
    const q = String(query || '').trim();
    const groups = [];
    const commands = PALETTE_COMMANDS.map((cmd) => ({
      id: 'cmd:' + cmd.id,
      kind: 'command',
      label: cmd.label,
      description: 'Command',
      icon: cmd.icon,
      score: paletteMatches(q, cmd.label, cmd.keywords),
    }));
    const widgetItems = Object.entries(widgets).map(([id, widget]) => ({
      id: 'widget:' + id,
      kind: 'widget',
      targetId: id,
      label: widget.name || 'Widget',
      description: 'Widget',
      icon: 'grid',
      score: paletteMatches(q, widget.name || '', widget.kind || ''),
    }));
    const noteItems = Object.entries(notes).map(([id, note]) => ({
      id: 'note:' + id,
      kind: 'note',
      targetId: id,
      label: note.title || String(note.text || '').slice(0, 40) || 'Note',
      description: 'Note',
      icon: 'note',
      score: paletteMatches(q, note.title || note.text || '', 'note'),
    }));
    let frames = [];
    try {
      frames = Object.values(window.framesModule?.getFrames?.() || {}).map((frame) => ({
        id: 'frame:' + frame.id,
        kind: 'frame',
        targetId: frame.id,
        label: frame.title || 'Frame',
        description: 'Frame',
        icon: 'frame',
        score: paletteMatches(q, frame.title || '', 'frame'),
      }));
    } catch (_) {}
    let boards = [];
    try {
      const current = window.boardsModule?.getCurrentBoardId?.();
      boards = (window.boardsModule?.getBoards?.() || []).map((board) => ({
        id: 'board:' + board.id,
        kind: 'board',
        targetId: board.id,
        label: board.name || 'Board',
        description: board.id === current ? 'Current board' : 'Board',
        icon: 'board',
        score: paletteMatches(q, board.name || '', 'board'),
      }));
    } catch (_) {}
    let bookmarks = [];
    try {
      bookmarks = (window.cameraBookmarksModule?.getBookmarks?.() || []).map((bookmark) => ({
        id: 'bookmark:' + bookmark.id,
        kind: 'bookmark',
        targetId: bookmark.id,
        label: bookmark.name || 'Bookmark',
        description: 'Camera bookmark',
        icon: 'bookmark',
        score: paletteMatches(q, bookmark.name || '', 'bookmark camera'),
      }));
    } catch (_) {}

    paletteItemsById.clear();
    // An empty query shows just the commands, so the drawer stays short.
    const sources = q
      ? [['Commands', commands], ['Widgets', widgetItems], ['Notes', noteItems], ['Frames', frames], ['Boards', boards], ['Bookmarks', bookmarks]]
      : [['Commands', commands]];
    sources.forEach(([name, items]) => {
      const group = paletteGroup(name, items);
      if (!group) return;
      group.items.forEach((item) => {
        delete item.score;
        paletteItemsById.set(item.id, item);
      });
      groups.push(group);
    });
    return groups;
  }

  function postPaletteResults(query) {
        try {
      tbPost({ type: 'tb-palette-results', query: String(query || ''), groups: buildPaletteGroups(query) }, '*');
    } catch (_) {}
  }

  function openBarPalette() {
    // The board's command palette is a native overlay. The typing bar no
    // longer mounts Orbit controls, so its drawer has no palette to open.
    try {
      window.commandPaletteModule?.commandPalette?.open?.();
    } catch (_) {}
  }

  function focusPaletteObject(id) {
    if (!id) return;
    // focusObject already pans the camera to the object and picks a readable zoom.
    focusObject(id);
  }

  function runPaletteItem(id) {
    const item = paletteItemsById.get(id);
    if (!item) return;
    if (item.kind === 'command') {
      const cmd = PALETTE_COMMANDS.find((entry) => 'cmd:' + entry.id === id);
      if (cmd) cmd.run();
    } else if (item.kind === 'widget' || item.kind === 'note' || item.kind === 'frame') {
      focusPaletteObject(item.targetId);
    } else if (item.kind === 'board') {
      window.boardsModule?.switchBoard?.(item.targetId);
    } else if (item.kind === 'bookmark') {
      window.cameraBookmarksModule?.gotoBookmark?.(item.targetId);
    }
  }

  /* One-click tidy: pack every widget into a grid that keeps each column as
     narrow as its widest card, then save and redraw the map. */
  function autoArrangeWidgets() {
    const ids = Object.keys(widgets).filter((id) => state[id]);
    if (!ids.length) {
      orbToast('No widgets to arrange');
      return 0;
    }
    const gap = GRID * 2;
    ids.sort((a, b) => (state[a].y - state[b].y) || (state[a].x - state[b].x));
    let x0 = Infinity;
    let y0 = Infinity;
    ids.forEach((id) => {
      x0 = Math.min(x0, state[id].x);
      y0 = Math.min(y0, state[id].y);
    });
    const cols = Math.max(1, Math.ceil(Math.sqrt(ids.length)));
    const colW = new Array(cols).fill(0);
    ids.forEach((id, index) => {
      const col = index % cols;
      colW[col] = Math.max(colW[col], state[id].w);
    });
    let y = y0;
    for (let row = 0; row * cols < ids.length; row += 1) {
      const rowIds = ids.slice(row * cols, row * cols + cols);
      let x = x0;
      let rowH = 0;
      rowIds.forEach((id, col) => {
        state[id].x = snapGrid(x);
        state[id].y = snapGrid(y);
        x += colW[col] + gap;
        rowH = Math.max(rowH, state[id].h);
        const el = document.getElementById(id);
        if (el) applyObject(el);
      });
      y += rowH + gap;
    }
    saveBoard();
    drawMiniMap();
    orbToast('Arranged ' + ids.length + (ids.length === 1 ? ' widget' : ' widgets'));
    return ids.length;
  }

  function handleOrbitControl(action) {
    const click = (id) => {
      const el = document.getElementById(id);
      if (el) el.click();
    };
    if (action === 'arrange') {
      autoArrangeWidgets();
      // Reveal the tidy board: the drawer is no longer needed.
      try { tbPost({ type: 'tb-close-drawer' }, '*'); } catch (_) {}
    }
    else if (action === 'zoom-in') click('zoomIn');
    else if (action === 'zoom-out') click('zoomOut');
    else if (action === 'zoom-reset') click('zoomPct');
    else if (action === 'fit') click('zoomFit');
    else if (action === 'view-lock') click('zoomLock');
    else if (action === 'move-lock') click('layoutBtn');
    else if (action === 'new-widget') openWidgetStudio();
    else if (action === 'virtual-devices') focusVirtualDevices();
    else if (action === 'remove-virtual-devices') {
      Object.keys(widgets).forEach((key) => {
        if (widgets[key] && widgets[key].kind === 'os') deleteWidget(key);
      });
      try { tbPost({ type: 'tb-close-drawer' }, '*'); } catch (_) {}
    }
    else if (action === 'live-screen') startLiveScreenFromBar();
    else if (action === 'switch-account' || action === 'sign-in') {
      if (window.__argonAuth) window.__argonAuth.open();
    } else if (action === 'sign-out') {
      if (window.__argonAuth) window.__argonAuth.signOut();
    } else if (action === 'sync-account') {
      if (window.__argonAuth) window.__argonAuth.syncWidgets();
    }
    postOrbitState();
  }

  // The typing bar drawer is the single home for app preferences. Every control
  // it posts lands here so the canvas, prompt engine and voice module stay in
  // agreement with what the drawer shows.
  function applyBarPref(key, value) {
    if (key === 'sound') settings.sound = !!value;
    else if (key === 'amber') settings.amber = !!value;
    else if (key === 'model') settings.model = ['flash', 'pro', 'claude'].includes(String(value)) ? String(value) : 'flash';
    else if (key === 'theme') window.themeModule?.setTheme(String(value));
    else if (key === 'canvasBg') window.themeModule?.setCanvasBg(String(value));
    else if (key === 'voice' && value && typeof value === 'object') window.voiceInputModule?.updateVoiceSettings(value);
    else if (key === 'replay-tour') startTour();
    else if (key === 'shortcuts') {
      window.shortcutsSheetModule?.renderShortcutsSheet(true, () => {
        window.shortcutsSheetModule.renderShortcutsSheet(false, () => {});
      });
    }
    persistSettings();
    sendConfig();
    postOrbitState();
  }

  function focusVirtualDevices() {
    let id = Object.keys(widgets).find((key) => widgets[key] && widgets[key].kind === 'os');
    if (!id) id = createWidget({ kind: 'os' });
    if (id) focusObject(id);
  }

  // The drawer's Live screen button focuses the My Computer widget, turns its
  // live view on and opens the macOS permission flow in one press.
  function startLiveScreenFromBar() {
    let id = Object.keys(widgets).find((key) => widgets[key] && widgets[key].kind === 'computer');
    if (!id) id = createWidget({ kind: 'computer' });
    if (!id) return;
    const widget = widgets[id];
    if (widget) {
      widget.native = widget.native || {};
      widget.native.live = true;
      saveWidgets();
    }
    focusObject(id);
    const host = document.getElementById(id);
    if (!host) return;
    let tries = 0;
    const reveal = () => {
      if (typeof host.__argonLiveScreen === 'function') {
        host.__argonLiveScreen();
        return;
      }
      if ((tries += 1) < 20) setTimeout(reveal, 300);
    };
    setTimeout(reveal, 300);
  }

  // The typing bar's simulator buttons land here. They reuse the widget's own
  // one-press setup, so nothing can drift between the two entry points.
  function startSimulatorFromBar(provider) {
    const which = ['duorex', 'terminal-phone', 'terminal-mac', 'atlas'].includes(provider) ? provider : 'duorex';
    let id = Object.keys(widgets).find((key) => widgets[key] && widgets[key].kind === 'os');
    if (!id) id = createWidget({ kind: 'os' });
    if (!id) return;
    const host = document.getElementById(id);
    if (!host) return;
    let tries = 0;
    const run = () => {
      const start = host.__argonStartSim;
      if (typeof start === 'function') { start(which); return; }
      if ((tries += 1) < 20) setTimeout(run, 150);
    };
    run();
    {
      try { tbPost({ type: 'tb-sim-state', provider: which, state: 'starting' }, '*'); } catch (_) {}
    }
  }

  // The drawer hosts the notch settings now. It reads and writes through these
  // relays so the renderer never needs its own copy of the preferences.
  function postToTypingBar(message) {
        try { tbPost(message, '*'); } catch (_) {}
  }

  async function replyNotchState(extra) {
    if (!window.electronAPI || !window.electronAPI.invoke) return;
    try {
      const state = await window.electronAPI.invoke('notch:settings');
      if (!state || !state.ok) return;
      let tasks = [];
      try {
        const list = await window.electronAPI.invoke('notch:tasks');
        tasks = Array.isArray(list) ? list : [];
      } catch (_) { tasks = []; }
      postToTypingBar({
        type: 'tb-notch-state',
        settings: extra && extra.settings ? extra.settings : state.settings,
        tasks,
      });
    } catch (_) {
      /* the notch is optional; the drawer shows "Loading…" instead */
    }
  }

  // The drawer lists the macOS permissions AKRA needs, so the bar reads the
  // live status here and asks for the matching System Settings pane.
  async function replyPermissions() {
    if (!window.electronAPI || !window.electronAPI.invoke) return;
    try {
      const result = await window.electronAPI.invoke('permissions:status');
      postToTypingBar({ type: 'tb-permissions-state', items: (result && result.items) || [] });
    } catch (_) {
      postToTypingBar({ type: 'tb-permissions-state', items: [] });
    }
  }

  async function handlePermissionMessage(d) {
    if (!window.electronAPI || !window.electronAPI.invoke) return;
    if (d.type === 'tb-permissions-request') {
      try {
        const result = await window.electronAPI.invoke('permissions:request');
        postToTypingBar({ type: 'tb-permissions-state', items: (result && result.items) || [] });
      } catch (_) {
        await replyPermissions();
      }
      return;
    }
    if (d.type === 'tb-open-permission') {
      try {
        await window.electronAPI.invoke('permissions:open-settings', String(d.key || ''));
      } catch (_) {}
      // macOS updates the switch while the user is away; re-read shortly after.
      setTimeout(replyPermissions, 900);
      return;
    }
    await replyPermissions();
  }

  async function handleNotchMessage(d) {
    if (!window.electronAPI || !window.electronAPI.invoke) return;
    if (d.type === 'tb-notch-get') {
      await replyNotchState();
      return;
    }
    if (d.type === 'tb-notch-refresh') {
      try { await window.electronAPI.invoke('notch:refresh'); } catch (_) {}
      await replyNotchState();
      return;
    }
    if (d.type === 'tb-notch-set') {
      try {
        const result = await window.electronAPI.invoke('notch:settings-set', d.patch || {});
        await replyNotchState(result && result.settings ? { settings: result.settings } : null);
      } catch (_) {}
      return;
    }
    if (d.type === 'tb-notch-action') {
      const channel = d.action === 'hide' ? 'notch:hide' : d.action === 'recenter' ? 'notch:recenter' : '';
      if (channel) {
        try { await window.electronAPI.invoke(channel); } catch (_) {}
        await replyNotchState();
      }
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d) return;
    if (d.type === 'tb-notch-get' || d.type === 'tb-notch-refresh' || d.type === 'tb-notch-set' || d.type === 'tb-notch-action') {
      handleNotchMessage(d);
      return;
    }
    if (d.type === 'tb-permissions-get' || d.type === 'tb-permissions-request' || d.type === 'tb-open-permission') {
      handlePermissionMessage(d);
      return;
    }
    if (d.type === 'tb-submit') {
      const value = String(d.text || '').trim();
      const files = Array.isArray(d.files) ? d.files : [];
      if (!value && !files.length) return;
      lastSubmittedFiles = files;
      // A clicked bot-chat card owns the next Enter. Otherwise, when an
      // OpenMausBot chat is open in ARGON, Enter sends straight into that chat
      // through its own live backend. With neither active, Enter makes a new
      // bot and chat-only card.
      const target = value ? selectedBotChatWidget() : null;
      if (target) sendToBotChat(target, value);
      else if (value && isOmbChatActive()) {
        const bridge = akraOmbBridge();
        const combined = files.length
          ? (value ? value + '\n\nAttachments:\n' + files.map((f) => '- ' + (f.path || f.name)).join('\n') : 'Attachments:\n' + files.map((f) => '- ' + (f.path || f.name)).join('\n'))
          : value;
        const sent = bridge ? bridge.send(combined) : false;
        lastSubmittedFiles = [];
        if (!sent) orbToast('OpenMausBot could not send that message right now.');
      }
      else createBotChatFromTyping(value);
      // File-only submissions still reach a clicked bot chat or an active
      // OpenMausBot chat even when there is no typed text.
      if (!value && files.length) {
        const selectedBot = selectedBotChatWidget();
        if (selectedBot) {
          const paths = files.map((f) => '- ' + (f.path || f.name)).join('\n');
          lastSubmittedFiles = [];
          sendToBotChat(selectedBot, 'Attachments:\n' + paths);
        } else if (isOmbChatActive()) {
          const bridge = akraOmbBridge();
          const paths = files.map((f) => '- ' + (f.path || f.name)).join('\n');
          lastSubmittedFiles = [];
          const sent = bridge ? bridge.send('Attachments:\n' + paths) : false;
          if (!sent) orbToast('OpenMausBot could not send that message right now.');
        }
      }
    } else if (d.type === 'tb-attach-dropped') {
      const incoming = Array.isArray(d.files) ? d.files : [];
      (async () => {
        const saved = [];
        for (const f of incoming) {
          if (!f || !f.dataUrl) { if (f) saved.push(f); continue; }
          try {
            const res = await window.electronAPI.invoke('save-attachment', { name: f.name, dataUrl: f.dataUrl });
            if (res && res.ok && res.path) saved.push({ name: f.name, type: f.type, size: res.size || f.size, path: res.path });
            else orbToast((res && res.error) || ('Could not save ' + (f.name || 'file')));
          } catch (err) {
            orbToast('Could not save ' + (f && f.name ? f.name : 'file'));
          }
        }
        if (saved.length) tbPost({ type: 'tb-attachment', files: saved }, '*');
      })();
    } else if (d.type === 'tb-notify') {
      if (d.message) orbToast(String(d.message));
    } else if (d.type === 'tb-attach-request') {
      (async () => {
        let picked = null;
        try {
          picked = await window.electronAPI.invoke('pick-attachments');
        } catch (err) {
          console.error('Attach picker failed:', err);
        }
        if (!picked || !picked.ok || !Array.isArray(picked.files) || !picked.files.length) return;
                tbPost({ type: 'tb-attachment', files: picked.files }, '*');
      })();
    } else if (d.type === 'tb-attach-board') {
      // Attach what is on this board (notes and widgets) as a small text file
      // the composer can read, so the prompt carries the workspace itself.
      const lines = [];
      try {
        const noteEntries = Object.values(notes || {});
        lines.push('# Board contents');
        lines.push('');
        lines.push('## Notes (' + noteEntries.length + ')');
        if (!noteEntries.length) lines.push('(no notes)');
        noteEntries.forEach((note) => {
          lines.push('');
          lines.push('### ' + (note.title || 'Note'));
          lines.push(String(note.text || '').trim());
        });
        const widgetEntries = Object.values(widgets || {});
        lines.push('');
        lines.push('## Widgets (' + widgetEntries.length + ')');
        if (!widgetEntries.length) lines.push('(no widgets)');
        widgetEntries.forEach((w) => {
          lines.push('- ' + objectTitle(w.id) + (w.kind ? ' (' + w.kind + ')' : '') + (w.url ? ' — ' + w.url : ''));
        });
        // Any other object on the canvas (files, embeds, native panels).
        const other = [];
        document.querySelectorAll('.obj').forEach((el) => {
          const id = el.dataset && el.dataset.id;
          if (!id || notes[id] || widgets[id]) return;
          other.push('- ' + objectTitle(id));
        });
        if (other.length) {
          lines.push('');
          lines.push('## Other objects (' + other.length + ')');
          lines.push(...other);
        }
      } catch (_) {}
      const text = lines.join('\n').trim() || '# Board contents\n\n(empty board)';
      let dataUrl = '';
      try {
        dataUrl = 'data:text/plain;base64,' + btoa(unescape(encodeURIComponent(text)));
      } catch (_) {}
      {
        tbPost({
          type: 'tb-attachment',
          files: [{
            name: 'board-contents.txt',
            type: 'text/plain',
            size: text.length,
            dataUrl,
          }],
        }, '*');
      }
    }
    else if (d.type === 'tb-draw-toggle') {
      window.drawingModule?.toggleDrawing();
    }
    else if (d.type === 'tb-call') setLiveCall(!!d.active);
    else if (d.type === 'tb-state-request') postOrbitState();
    else if (d.type === 'tb-palette-search') postPaletteResults(d.query);
    else if (d.type === 'tb-palette-run') runPaletteItem(String(d.id || ''));
    else if (d.type === 'tb-height') applyBarHeight(d.height);
    else if (d.type === 'tb-drawer') {
      if (d.open) {
        postOrbitState();
        refreshUpdateStatus();
      }
    } else if (d.type === 'tb-update-check') {
      refreshUpdateStatus(!!d.force);
    } else if (d.type === 'tb-update-apply') {
      applyUpdate();
    } else if (d.type === 'tb-pref') {
      applyBarPref(String(d.key || ''), d.value);
    } else if (d.type === 'tb-control') {
      handleOrbitControl(String(d.action || ''));
    } else if (d.type === 'tb-start-sim') {
      startSimulatorFromBar(String(d.provider || 'duorex'));
    } else if (d.type === 'tb-stop') {
      const bridge = akraOmbBridge();
      if (bridge && typeof bridge.stop === 'function') {
        try { bridge.stop(); } catch (_) {}
      }
      const frame = rakazoFrame && rakazoFrame.contentWindow;
      if (frame && rakazoStatus.state === 'ready') {
        try { frame.postMessage({ type: 'argon-stop' }, '*'); } catch (_) {}
      }
    } else if (d.type === 'tb-map') {
      const nx = Number(d.nx);
      const ny = Number(d.ny);
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !mini.scale) return;
      const wx = ((Math.min(1, Math.max(0, nx)) * mini.w) - mini.ox) / mini.scale;
      const wy = ((Math.min(1, Math.max(0, ny)) * mini.h) - mini.oy) / mini.scale;
      centerCameraOn(wx, wy);
      postOrbitState();
    }
  });

  // AKRA reports whether a reply is running; the bar mirrors its Stop control.
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'argon-state') return;
    if (!rakazoFrame || e.source !== rakazoFrame.contentWindow) return;
        try {
      tbPost({ type: 'tb-running', running: !!d.running }, '*');
    } catch (_) {}
  });

  // OpenWhispr embedded panel bridge: request/response relay between the
  // vendored iframe shim and the main process (hotkeys, whisper, llama, etc.).
  let owFrameWindow = null;
  const resolveOwFrame = () => {
    owFrameWindow = null;
    return owFrameWindow;
  };
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.__owIpc !== true || !d.channel) return;
    if (!window.electronAPI || typeof window.electronAPI.owIpcRequest !== 'function') return;
    (async () => {
      try {
        const result = await window.electronAPI.owIpcRequest({ method: d.channel, args: d.args || [] });
        const frameWindow = owFrameWindow || resolveOwFrame();
        if (!frameWindow) return;
        frameWindow.postMessage({
          __owIpc: true,
          id: d.id,
          result: result && result.result !== undefined ? result.result : result,
          error: result && result.error,
        }, '*');
      } catch (err) {
        const frameWindow = owFrameWindow || resolveOwFrame();
        if (!frameWindow) return;
        frameWindow.postMessage({
          __owIpc: true,
          id: d.id,
          error: String(err),
        }, '*');
      }
    })();
  });

  window.addEventListener('resize', () => applyBarHeight());

  window.addEventListener('keydown', (e) => {
    // Don't intercept shortcuts when typing in inputs
    const isInput = !!(e.target && e.target.matches && e.target.matches('input, textarea, [contenteditable="true"]'));

    // In drawing mode Backspace is the eraser, not "delete selection".
    if (!isInput && e.key === 'Backspace' && window.drawingModule?.isDrawingEnabled?.()) return;

    // Delete / Backspace and arrow nudging act on the current selection.
    if (!isInput && window.selectionModule?.handleSelectionKeydown?.(e)) return;

    // Escape clears the selection (presentation mode owns Esc while active).
    if (e.key === 'Escape' && !isInput && !window.presentationModule?.isPresentationMode?.()) {
      window.selectionModule?.clearSelection?.();
      clearSelection();
      return;
    }
    
    // ⌘K - Command Palette, in the typing bar drawer.
    if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
      e.preventDefault();
      openBarPalette();
      return;
    }
    
    // ⌘Z / ⇧⌘Z - Undo/Redo
    if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'z' && !isInput) {
      e.preventDefault();
      if (e.shiftKey) {
        const replayed = window.actionsModule?.actionStack?.redo();
        if (replayed) {
          applyHistoryAction(replayed);
          if (window.orbToast) window.orbToast(`Redid: ${replayed.description || 'Action'}`);
        }
      } else {
        const inverse = window.actionsModule?.actionStack?.undo();
        if (inverse) {
          applyHistoryAction(inverse);
          if (window.orbToast) window.orbToast(`Undid: ${inverse.description || 'Action'}`);
        }
      }
      return;
    }
    
    // ⌘Y - Redo (alternative)
    if ((e.metaKey || e.ctrlKey) && e.key === 'y' && !isInput) {
      e.preventDefault();
      const inverse = window.actionsModule?.actionStack?.redo();
      if (inverse && window.orbToast) {
        window.orbToast(`Redid: ${inverse.description || 'Action'}`);
      }
      return;
    }
    
    // ⌘G / ⇧⌘G - Group/Ungroup
    if ((e.metaKey || e.ctrlKey) && e.key === 'g' && !isInput) {
      e.preventDefault();
      if (window.selectionModule) {
        if (e.shiftKey) {
          window.selectionModule.ungroupSelection();
        } else {
          window.selectionModule.groupSelection();
        }
      }
      return;
    }
    
    // ⌘⌥G - Frame selection
    if (e.metaKey && e.altKey && e.key === 'g' && !isInput) {
      e.preventDefault();
      if (window.selectionModule && window.framesModule) {
        const selected = window.selectionModule.getSelection();
        if (selected.length > 0) {
          window.framesModule.frameSelection(selected);
        }
      }
      return;
    }
    
    // ⌘L - Lock toggle
    if ((e.metaKey || e.ctrlKey) && e.key === 'l' && !isInput) {
      e.preventDefault();
      const selected = window.selectionModule?.getSelection();
      if (selected.length > 0 && window.actionsModule) {
        const locked = !selected[0].locked; // Toggle based on first selected
        for (const id of selected) {
          window.actionsModule.dispatch({ type: window.actionsModule.ActionType.LOCK, payload: { id, locked }, source: 'user' });
        }
      }
      return;
    }
    
    // ⌘H - Hide toggle
    if ((e.metaKey || e.ctrlKey) && e.key === 'h' && !isInput) {
      e.preventDefault();
      // Handled by existing hide logic
      return;
    }
    
    // ⌘A - Select all
    if ((e.metaKey || e.ctrlKey) && e.key === 'a' && !isInput) {
      e.preventDefault();
      window.selectionModule?.selectAll();
      return;
    }
    
    // ⌘⇧B - Save bookmark
    if (e.metaKey && e.shiftKey && e.key === 'B' && !isInput) {
      e.preventDefault();
      window.cameraBookmarksModule?.saveCameraBookmark();
      return;
    }
    
    // ⌘⇧P - Presentation
    if (e.metaKey && e.shiftKey && e.key === 'P' && !isInput) {
      e.preventDefault();
      window.presentationModule?.startPresentation();
      return;
    }
    
    // D - Drawing toggle
    if (String(e.key).toLowerCase() === 'd' && !isInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      window.drawingModule?.toggleDrawing();
      return;
    }

    // N - New sticky note at the centre of the view.
    if (String(e.key).toLowerCase() === 'n' && !isInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const point = camera.screenToWorld(view.w / 2, view.h / 2);
      createNote('New note', 'amber', { x: point.x - 160, y: point.y - 112 });
      return;
    }
    
    // ? - Shortcuts sheet
    if (e.key === '?' && !isInput) {
      e.preventDefault();
      if (window.shortcutsSheetModule) {
        window.shortcutsSheetModule.renderShortcutsSheet(true, () => {
          window.shortcutsSheetModule.renderShortcutsSheet(false, () => {});
        });
      }
      return;
    }
    
    // Number keys 1-9 for bookmarks (when not in input)
    if (!isInput && !e.metaKey && !e.ctrlKey && !e.altKey && e.key >= '1' && e.key <= '9') {
      const n = parseInt(e.key, 10);
      if (window.cameraBookmarksModule?.gotoBookmarkByNumber(n)) {
        e.preventDefault();
        return;
      }
      return;
    }
    
    // Arrow keys pan the canvas when nothing is selected.
    if (!isInput && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      // Handled by camera pan logic
      return;
    }
    
    // +/- for zoom
    if (!isInput && (e.key === '=' || e.key === '-') && !e.metaKey && !e.ctrlKey) {
      // Handled by zoom logic
      return;
    }
    
    // Forward to typing bar for other shortcuts
    if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
      try { tbPost({ type: 'tb-prompt', prompt: '' }, '*'); } catch (_) {}
    }
  });

  /* ============================================================
     LAUNCH SWEEP (glimm port)
     A faithful, framework-free port of glimm's WebGL sweep: the same
     fragment shader, palette, easing and timing the library ships.
     Plays once when the board opens, then removes itself. Skipped
     entirely for prefers-reduced-motion.
     ============================================================ */
  // glimm presets, produced by its oklch cosine fitter.
  const GLIMM_PALETTES = {
    prism: {
      a: [0.3684592797948963, 0.4881247708401166, 0.9038692199431876],
      b: [0.3854926506569833, 0.2702838249649173, 0.08016243089311854],
      c: [0.5, 0.5, 0.5],
      d: [0.4942178463019591, 0.06945359243097093, 0.7768178046241645],
    },
    spectrum: {
      a: [0.74, 0.72, 0.76],
      b: [0.5, 0.52, 0.48],
      c: [1, 1, 1],
      d: [0.92, 0.25, 0.58],
    },
    lagoon: {
      a: [0.04956605754546784, 0.6598822209631878, 0.6795621074037422],
      b: [0.06686264698700799, 0.14219949232410012, 0.32933894797410407],
      c: [0.5, 0.5, 0.5],
      d: [0.30502284966286686, 0.6112777361700785, 0.88090153219168],
    },
    azure: {
      a: [0.2090915192315867, 0.5473397383301045, 0.9345442928780864],
      b: [0.2325181858550447, 0.17803891458504525, 0.06638280133017015],
      c: [0.5, 0.5, 0.5],
      d: [0.4006833754592838, 0.004680656331183197, 0.6927248673247974],
    },
  };
  const GLIMM_PALETTE = 'lagoon';

  // cubic-bezier(0.25, 0.1, 0.25, 1) — glimm's "ease" curve.
  function glimmEase(x) {
    const x1 = 0.25, y1 = 0.1, x2 = 0.25, y2 = 1;
    const bezX = (t) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    const bezY = (t) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    const bezXd = (t) => 3 * (1 - 4 * t + 3 * t * t) * x1 + 3 * (2 * t - 3 * t * t) * x2 + 3 * t * t;
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const dx = bezX(t) - x;
      if (Math.abs(dx) < 1e-6) break;
      const d = bezXd(t);
      if (Math.abs(d) < 1e-6) break;
      t -= dx / d;
    }
    return bezY(t);
  }
  function glimmEaseInOutCubic(p) {
    return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  }

  function runLaunchSweep() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (_) { return; }

    const canvas = document.createElement('canvas');
    canvas.id = 'glimmSweep';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);

    let gl = null;
    try {
      gl = canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
      });
    } catch (_) {}
    if (!gl) { canvas.remove(); return; }

    const VS = `
attribute vec2 a;
void main(){ gl_Position = vec4(a, 0.0, 1.0); }
`;

    const FS = `
precision mediump float;
uniform vec2 uRes;
uniform float uFeather;
uniform float uTime;
uniform float uProgress;
uniform float uAlpha;
uniform float uBandTight;
uniform float uPosStart;
uniform float uPosEnd;
uniform float uHueShift;
uniform float uDirection;
uniform float uWaveAmount;
uniform float uRippleAmount;
uniform float uWaveSpeed;
uniform float uBrightness;
uniform float uSwellAmount;
uniform float uCurve;
uniform float uSpan;
uniform float uCenter;
uniform vec3 uPalA;
uniform vec3 uPalB;
uniform vec3 uPalC;
uniform vec3 uPalD;

#define PI 3.14159265359

vec3 pal(in float t, in vec3 a, in vec3 b, in vec3 c, in vec3 d) {
  return a + b * cos(2.0 * PI * (c * t + d));
}

void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float axis  = mix(uv.x, uv.y, uDirection);
  float cross = mix(uv.y, uv.x, uDirection);

  float pos = uPosStart + uProgress * (uPosEnd - uPosStart);
  float tw = uTime * uWaveSpeed;

  float waveX = sin(cross * 4.2 + tw * 0.08 + 0.3) * 0.004;
  waveX *= uWaveAmount;

  float c = (cross - uCenter) / max(0.5 * uSpan, 0.001);
  float cc = clamp(c, -1.0, 1.0);
  float lag = uCurve * cc * cc;
  float spanMask = uSpan >= 1.0 ? 1.0 : 1.0 - smoothstep(0.45, 1.0, abs(c));

  float d = (axis - pos) - waveX + sign(uPosEnd - uPosStart) * lag;
  float band = exp(-d * d * uBandTight);

  float dhDaxis = -2.0 * d * uBandTight * band;
  vec2 slope;
  slope.x = mix(dhDaxis, 0.0, uDirection);
  slope.y = mix(0.0, dhDaxis, uDirection);

  vec3 N = normalize(vec3(-slope.x * 0.18, slope.y * 0.18, 1.0));

  float behind = max(-d * sign(uPosEnd - uPosStart), 0.0);
  float trail = smoothstep(0.0, 0.08, behind)
              * (1.0 - smoothstep(0.12, 0.65, behind)) * 0.10;

  float midpointFocus = 4.0 * uProgress * (1.0 - uProgress);
  float halo = exp(-d * d * 2.5) * 0.05 * midpointFocus;
  float intensity = max(band, trail) * spanMask;
  intensity = clamp(intensity + halo * (1.0 - band), 0.0, 1.0);

  float vfade = 1.0;

  float ripple = sin(cross * 12.0 + axis * 3.0 + tw * 0.40)
               * 0.015 * uRippleAmount;
  float t = N.x * 0.12 + N.y * 0.08
          + axis * 0.90 + cross * 0.16
          + ripple + uHueShift + uTime * 0.04;
  vec3 col = pal(t, uPalA, uPalB, uPalC, uPalD) * 0.50
           + pal(t - 0.18, uPalA, uPalB, uPalC, uPalD) * 0.25
           + pal(t + 0.18, uPalA, uPalB, uPalC, uPalD) * 0.25;
  col *= uBrightness;

  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L = normalize(vec3(0.35, 0.55, 0.9));
  vec3 H = normalize(L + V);
  float NdotH = clamp(dot(N, H), 0.0, 1.0);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NdotV, 3.0);
  float spec    = pow(NdotH, 80.0);

  float entryFade = mix(0.2, 1.0, 4.0 * uProgress * (1.0 - uProgress));

  float bodyA = intensity * vfade * uAlpha * entryFade;
  vec3  bodyPM = col * bodyA;

  float highMask = band * spanMask * vfade * uAlpha * entryFade * uSwellAmount;
  vec3  highEmit = (col * fresnel * 0.55 + vec3(spec) * 1.1) * highMask;
  float highA    = (fresnel * 0.4 + spec * 0.9) * highMask;

  vec2 edgeDist = min(gl_FragCoord.xy, uRes - gl_FragCoord.xy);
  float edgeFade = uFeather > 0.0 ? smoothstep(0.0, uFeather, min(edgeDist.x, edgeDist.y)) : 1.0;

  gl_FragColor = vec4(bodyPM + highEmit, min(bodyA + highA, 1.0)) * edgeFade;
}
`;

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    const vs = compile(gl.VERTEX_SHADER, VS);
    const fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) { canvas.remove(); return; }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      canvas.remove();
      return;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const attr = gl.getAttribLocation(program, 'a');
    gl.useProgram(program);
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    const U = {};
    [
      'uRes', 'uFeather', 'uTime', 'uProgress', 'uAlpha', 'uBandTight',
      'uPosStart', 'uPosEnd', 'uHueShift', 'uDirection', 'uWaveAmount',
      'uRippleAmount', 'uWaveSpeed', 'uBrightness', 'uSwellAmount',
      'uCurve', 'uSpan', 'uCenter', 'uPalA', 'uPalB', 'uPalC', 'uPalD',
    ].forEach((name) => { U[name] = gl.getUniformLocation(program, name); });

    const palette = GLIMM_PALETTES[GLIMM_PALETTE] || GLIMM_PALETTES.prism;
    const hueShift = Math.random() * 0.4;
    const SWEEP_MS = 1100;
    const OUTRO_MS = 220;
    const BAND_TIGHT = 14;
    const OVERSCAN = 0.2;
    const POS_START = -OVERSCAN;
    const POS_END = 1 + OVERSCAN;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() {
      canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    size();
    window.addEventListener('resize', size);

    // Page-move (glimm's HTML-in-Canvas beat, approximated): the board
    // gathers slightly and settles as the band leaves. Uses the individual
    // `scale`/`translate` properties so it composes with the camera's
    // inline transform on #world instead of fighting it.
    const worldEl = document.getElementById('world');
    const boardEl = document.getElementById('board');
    const washEl = document.getElementById('wash');
    function pageMove(bell) {
      const scale = String(1 - 0.04 * bell);
      const shift = (bell * 20).toFixed(2) + 'px';
      [worldEl, boardEl, washEl].forEach((el) => {
        if (!el) return;
        el.style.scale = scale;
        el.style.translate = shift + ' 0px';
      });
    }
    function pageReset() {
      [worldEl, boardEl, washEl].forEach((el) => {
        if (!el) return;
        el.style.scale = '';
        el.style.translate = '';
      });
    }

    const started = performance.now();
    let raf = 0;
    let done = false;

    function cleanup() {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', size);
      pageReset();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      canvas.remove();
    }

    function frame(now) {
      const elapsed = now - started;
      const raw = Math.min(1, elapsed / SWEEP_MS);
      const progress = glimmEase(raw);
      const alpha = elapsed <= SWEEP_MS
        ? 1
        : Math.max(0, 1 - glimmEaseInOutCubic(Math.min(1, (elapsed - SWEEP_MS) / OUTRO_MS)));

      gl.clear(gl.COLOR_BUFFER_BIT);
      if (alpha > 0) {
        gl.useProgram(program);
        gl.uniform2f(U.uRes, canvas.width, canvas.height);
        gl.uniform1f(U.uFeather, 0);
        gl.uniform1f(U.uTime, elapsed / 1000);
        gl.uniform1f(U.uProgress, progress);
        gl.uniform1f(U.uAlpha, alpha);
        gl.uniform1f(U.uBandTight, BAND_TIGHT);
        gl.uniform1f(U.uPosStart, POS_START);
        gl.uniform1f(U.uPosEnd, POS_END);
        gl.uniform1f(U.uHueShift, hueShift);
        gl.uniform1f(U.uDirection, 0);
        gl.uniform1f(U.uWaveAmount, 0);
        gl.uniform1f(U.uRippleAmount, 1);
        gl.uniform1f(U.uWaveSpeed, 1);
        gl.uniform1f(U.uBrightness, 1);
        gl.uniform1f(U.uSwellAmount, 0.55);
        gl.uniform1f(U.uCurve, 0);
        gl.uniform1f(U.uSpan, 1);
        gl.uniform1f(U.uCenter, 0.5);
        gl.uniform3f(U.uPalA, palette.a[0], palette.a[1], palette.a[2]);
        gl.uniform3f(U.uPalB, palette.b[0], palette.b[1], palette.b[2]);
        gl.uniform3f(U.uPalC, palette.c[0], palette.c[1], palette.c[2]);
        gl.uniform3f(U.uPalD, palette.d[0], palette.d[1], palette.d[2]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // Page bells along with the band: rises and settles within the sweep.
      pageMove(Math.sin(Math.PI * Math.min(1, raw)) );

      if (elapsed < SWEEP_MS + OUTRO_MS) raf = requestAnimationFrame(frame);
      else cleanup();
    }

    raf = requestAnimationFrame(frame);
  }

  /* ============================================================
     BOARD RPC: AKRA (through AKRA's MCP server) drives the board
     ============================================================ */
  function widgetSnapshot(id) {
    const widget = widgets[id];
    const s = state[id];
    if (!widget || !s) return null;
    return {
      id,
      name: widget.name,
      kind: widget.kind,
      widgetId: widget.widgetId,
      url: widget.url,
      pageId: widget.pageId,
      html: widget.kind === 'html' ? widget.html : undefined,
      draftBytes: widgetDrafts[id] ? widgetDrafts[id].length : 0,
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      native: widget.native || {},
      state: widget.sdkState || {},
    };
  }

  function widgetElementById(id) {
    return objectEls.find((node) => node.dataset && node.dataset.id === id) || document.getElementById(id);
  }

  function boardWidgetByKind(kind) {
    const wanted = String(kind || '').toLowerCase();
    return Object.values(widgets || {}).find((w) =>
      w && w.kind === 'widget' && String(w.widgetId || '').toLowerCase() === wanted
    ) || null;
  }

  function postToWidget(widget, message) {
    if (!widget) return false;
    const el = widgetElementById(widget.id);
    const frame = el && el.querySelector ? el.querySelector('[data-w-frame]') : null;
    const win = frame && frame.contentWindow;
    if (!win) return false;
    try { win.postMessage(message, '*'); return true; } catch (_) { return false; }
  }

  function widgetSdkState(widget) {
    return (widget && widget.sdkState && typeof widget.sdkState === 'object') ? widget.sdkState : {};
  }

  function numbersFromSeries(value) {
    if (!Array.isArray(value)) return [];
    const out = [];
    value.forEach((item) => {
      let n;
      if (item && typeof item === 'object') {
        n = Number(item.value !== undefined ? item.value : item.y !== undefined ? item.y : item.data);
      } else {
        n = Number(item);
      }
      if (Number.isFinite(n)) out.push(n);
    });
    return out;
  }

  // MCP tool names (snake_case, legacy API) → internal board RPC methods.
  const MCP_METHOD_ALIASES = {
    board_list: 'boards.list',
    board_get: 'boards.get',
    board_create: 'boards.create',
    board_update: 'boards.update',
    board_delete: 'boards.delete',
    board_switch: 'boards.switch',
    board_duplicate: 'boards.duplicate',
    widget_list: 'widgets.list',
    widget_create: 'widgets.create',
    widget_update: 'widgets.update',
    widget_delete: 'widgets.delete',
    note_create: 'notes.create',
    note_update: 'notes.update',
    note_delete: 'notes.delete',
    frame_list: 'frames.list',
    frame_create: 'frames.create',
    frame_update: 'frames.update',
    frame_delete: 'frames.delete',
    camera_bookmarks_list: 'camera.list',
    camera_goto: 'camera.goto',
    camera_bookmark_save: 'camera.save',
    gallery_search: 'gallery.search',
    gallery_install: 'gallery.install',
    board_undo_run: 'agent.undo',
    board_list_agent_runs: 'agent.runs',
  };

  async function handleBoardRpc(method, params) {
    const p = params || {};
    if (Object.prototype.hasOwnProperty.call(MCP_METHOD_ALIASES, method)) {
      if (method === 'widget_create' || method === 'widget_update') {
        if (p.config && typeof p.config === 'object') {
          Object.keys(p.config).forEach((key) => { if (p[key] === undefined) p[key] = p.config[key]; });
        }
      }
      if (method === 'widget_update' || method === 'widget_delete') {
        if (!p.id && p.widgetId) p.id = p.widgetId;
      }
      method = MCP_METHOD_ALIASES[method];
    }
    if (method === 'widgets.list') {
      return { ok: true, data: { ok: true, widgets: Object.keys(widgets).map(widgetSnapshot).filter(Boolean) } };
    }
    if (method === 'widgets.create') {
      const draft = !!p.draft && (p.kind === 'html' || !p.kind);
      const id = createWidget({
        kind: p.kind,
        name: p.name,
        html: draft ? '' : p.html,
        url: p.url,
        pageId: p.pageId,
        widgetId: p.widgetId || (p.config && p.config.widgetId) || '',
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
      });
      if (!id) return { ok: false, error: 'The widget could not be created.' };
      if (draft) {
        widgetDrafts[id] = '';
        return { ok: true, data: { ok: true, draft: true, id, bytes: 0, widget: widgetSnapshot(id) } };
      }
      const made = widgets[id];
      if (made && made.kind === 'html') {
        delete widgetRuntimeErrors[id];
        const skipped = widgetElision(made.html);
        if (skipped) {
          deleteWidget(id);
          return {
            ok: false,
            error:
              'The widget was NOT created: the HTML skips code (' + skipped +
              '). Write that part out and call widgets_create again with the complete HTML.',
          };
        }
        const failure = await widgetFailure(id, 1600);
        if (failure) {
          deleteWidget(id);
          return {
            ok: false,
            error:
              'The widget was NOT created: its HTML failed to run — ' + failure +
              '. Fix that line and call widgets_create again with the corrected HTML.',
          };
        }
      }
      return { ok: true, data: { ok: true, widget: widgetSnapshot(id) } };
    }
    if (method === 'widgets.update') {
      const widget = widgets[p.id];
      const el = widgetElementById(p.id);
      if (!widget || !el) return { ok: false, error: 'No widget with that id.' };
      if (typeof p.name === 'string' && p.name.trim()) {
        widget.name = p.name.trim();
        el.dataset.title = widget.name;
      }
      // Commit everything appended so far. The model never has to re-send the
      // whole file, which is where large ports lose sections.
      if (p.commit && widget.kind === 'html') {
        const assembled = Object.prototype.hasOwnProperty.call(widgetDrafts, p.id)
          ? widgetDrafts[p.id]
          : widget.html || '';
        if (!assembled) {
          return { ok: false, error: 'There is nothing drafted for this widget yet. Call widgets_update with append first.' };
        }
        const previousHtml = widget.html;
        widget.html = assembled;
        saveWidgets();
        positionNameBadge(el);
        delete widgetRuntimeErrors[p.id];
        const skipped = widgetElision(assembled);
        if (skipped) {
          widget.html = previousHtml;
          mountWidgetFrame(p.id);
          return {
            ok: false,
            error: 'The draft skips code (' + skipped + '). Rewrite the draft without it, or send the complete corrected html.',
          };
        }
        mountWidgetFrame(p.id);
        const failure = await widgetFailure(p.id, 1600);
        if (failure) {
          widget.html = previousHtml;
          saveWidgets();
          delete widgetRuntimeErrors[p.id];
          mountWidgetFrame(p.id);
          return {
            ok: false,
            error: 'The draft was NOT committed: it failed to run — ' + failure +
              '. Your draft is still saved, so fix that line and commit again.',
          };
        }
        delete widgetDrafts[p.id];
        return { ok: true, data: { ok: true, committed: true, bytes: assembled.length, widget: widgetSnapshot(p.id) } };
      }
      // Append to a widget that is still being written. Nothing is mounted
      // until the last update carries the finished html.
      if (typeof p.append === 'string' && widget.kind === 'html') {
        const started = Object.prototype.hasOwnProperty.call(widgetDrafts, p.id);
        widgetDrafts[p.id] = (started ? widgetDrafts[p.id] : widget.html || '') + p.append;
        saveWidgets();
        if (typeof p.name === 'string' && p.name.trim()) positionNameBadge(el);
        return {
          ok: true,
          data: {
            ok: true,
            draft: true,
            id: p.id,
            bytes: widgetDrafts[p.id].length,
            note: 'Saved. Nothing is on screen yet — call widgets_update again with the next append, or with the finished html.',
          },
        };
      }
      const previousHtml = widget.html;
      if (typeof p.html === 'string' && widget.kind === 'html') widget.html = p.html;
      if (typeof p.url === 'string' && widget.kind === 'url') widget.url = p.url;
      if (typeof p.pageId === 'string' && widget.kind === 'page') widget.pageId = p.pageId;
      delete widgetDrafts[p.id];
      saveWidgets();
      positionNameBadge(el);
      delete widgetRuntimeErrors[p.id];
      if (widget.kind === 'html' && typeof p.html === 'string') {
        const skipped = widgetElision(p.html);
        if (skipped) {
          widget.html = previousHtml;
          mountWidgetFrame(p.id);
          return {
            ok: false,
            error: 'The update was rejected: the HTML skips code (' + skipped +
              '). The previous version was kept. Write that part out and send the complete HTML.',
          };
        }
      }
      mountWidgetFrame(p.id);
      if (widget.kind === 'html' && typeof p.html === 'string') {
        const failure = await widgetFailure(p.id, 1600);
        if (failure) {
          widget.html = previousHtml;
          saveWidgets();
          delete widgetRuntimeErrors[p.id];
          mountWidgetFrame(p.id);
          return {
            ok: false,
            error: 'The update was rejected: the new HTML failed to run — ' + failure +
              '. The previous version was kept. Fix that line and call widgets_update again.',
          };
        }
      }
      return { ok: true, data: { ok: true, widget: widgetSnapshot(p.id) } };
    }
    if (method === 'widgets.move') {
      const s = state[p.id];
      const el = widgetElementById(p.id);
      if (!s || !el) return { ok: false, error: 'No widget with that id.' };
      s.x = snapGrid(Number(p.x) || 0);
      s.y = snapGrid(Number(p.y) || 0);
      applyObject(el);
      saveBoard();
      drawMiniMap();
      return { ok: true, data: { ok: true, x: s.x, y: s.y } };
    }
    if (method === 'widgets.resize') {
      const s = state[p.id];
      const el = widgetElementById(p.id);
      if (!s || !el) return { ok: false, error: 'No widget with that id.' };
      s.w = Math.max(MIN_W, snapGrid(Number(p.w) || s.w));
      s.h = Math.max(MIN_H, snapGrid(Number(p.h) || s.h));
      applyObject(el);
      saveBoard();
      drawMiniMap();
      return { ok: true, data: { ok: true, w: s.w, h: s.h } };
    }
    if (method === 'widgets.focus') {
      if (!widgets[p.id]) return { ok: false, error: 'No widget with that id.' };
      focusObject(p.id);
      return { ok: true, data: { ok: true } };
    }
    if (method === 'widgets.delete') {
      if (!widgets[p.id]) return { ok: false, error: 'No widget with that id.' };
      deleteWidget(p.id);
      return { ok: true, data: { ok: true } };
    }
    if (method === 'widgets.state.get') {
      const widget = widgets[p.id];
      if (!widget) return { ok: false, error: 'No widget with that id.' };
      return { ok: true, data: { ok: true, state: widget.sdkState || {} } };
    }
    if (method === 'widgets.state.set') {
      const widget = widgets[p.id];
      const el = widgetElementById(p.id);
      if (!widget || !el) return { ok: false, error: 'No widget with that id.' };
      widget.sdkState = p.state && typeof p.state === 'object' ? p.state : {};
      saveWidgets();
      const frame = el.querySelector && el.querySelector('[data-w-frame]');
      if (frame && frame.contentWindow) {
        try { frame.contentWindow.postMessage({ type: 'argon-widget:state', state: widget.sdkState }, '*'); } catch (_) {}
      }
      return { ok: true, data: { ok: true, state: widget.sdkState } };
    }
    if (method === 'notes.create') {
      const id = createNote(String(p.text || ''), String(p.color || 'amber'), {
        title: p.title,
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
      });
      if (!id) return { ok: false, error: 'The note needs some text.' };
      focusObject(id);
      return { ok: true, data: { ok: true, id } };
    }
    if (method === 'notes.update') {
      if (!notes[p.noteId]) return { ok: false, error: 'No note with that id.' };
      updateNote(p.noteId, { text: p.text, title: p.title, color: p.color }, { source: 'agent' });
      return { ok: true, data: { ok: true, note: { ...notes[p.noteId] } } };
    }
    if (method === 'notes.delete') {
      if (!notes[p.noteId]) return { ok: false, error: 'No note with that id.' };
      deleteNote(p.noteId, { source: 'agent' });
      return { ok: true, data: { ok: true } };
    }

    /* ---------- boards ---------- */
    if (method === 'boards.list') {
      const m = window.boardsModule;
      if (!m || typeof m.getBoards !== 'function') return { ok: false, error: 'Boards are not ready yet.' };
      return {
        ok: true,
        data: {
          ok: true,
          boards: m.getBoards().map((b) => ({ id: b.id, name: b.name, createdAt: b.createdAt, updatedAt: b.updatedAt })),
        },
      };
    }
    if (method === 'boards.get') {
      const m = window.boardsModule;
      const board = m && typeof m.getBoards === 'function' ? m.getBoards().find((b) => b.id === p.boardId) : null;
      if (!board) return { ok: false, error: 'No board with that id.' };
      return { ok: true, data: { ok: true, board } };
    }
    if (method === 'boards.create') {
      const m = window.boardsModule;
      if (!m || typeof m.createBoard !== 'function') return { ok: false, error: 'Boards are not ready yet.' };
      const id = m.createBoard(p.name || 'New Board', p.template || null);
      return { ok: true, data: { ok: true, id, boardId: id } };
    }
    if (method === 'boards.update') {
      const m = window.boardsModule;
      if (!m || typeof m.renameBoard !== 'function') return { ok: false, error: 'Boards are not ready yet.' };
      if (typeof p.name !== 'string' || !p.name.trim()) return { ok: false, error: 'The board needs a name.' };
      const ok = m.renameBoard(p.boardId, p.name);
      return ok ? { ok: true, data: { ok: true } } : { ok: false, error: 'No board with that id.' };
    }
    if (method === 'boards.delete') {
      const m = window.boardsModule;
      if (!m || typeof m.deleteBoard !== 'function') return { ok: false, error: 'Boards are not ready yet.' };
      const ok = m.deleteBoard(p.boardId);
      return ok ? { ok: true, data: { ok: true } } : { ok: false, error: 'The board could not be deleted.' };
    }
    if (method === 'boards.switch') {
      const m = window.boardsModule;
      if (!m || typeof m.switchBoard !== 'function') return { ok: false, error: 'Boards are not ready yet.' };
      const ok = m.switchBoard(p.boardId);
      return ok ? { ok: true, data: { ok: true } } : { ok: false, error: 'No board with that id.' };
    }
    if (method === 'boards.duplicate') {
      const m = window.boardsModule;
      if (!m || typeof m.duplicateBoard !== 'function') return { ok: false, error: 'Boards are not ready yet.' };
      const id = m.duplicateBoard(p.boardId);
      return id ? { ok: true, data: { ok: true, id, boardId: id } } : { ok: false, error: 'No board with that id.' };
    }

    /* ---------- frames ---------- */
    if (method === 'frames.list') {
      const m = window.framesModule;
      if (!m || typeof m.getFrames !== 'function') return { ok: false, error: 'Frames are not ready yet.' };
      return { ok: true, data: { ok: true, frames: m.getFrames() } };
    }
    if (method === 'frames.create') {
      const m = window.framesModule;
      if (!m || typeof m.createFrame !== 'function') return { ok: false, error: 'Frames are not ready yet.' };
      const colors = Array.isArray(m.FRAME_COLORS) ? m.FRAME_COLORS : [];
      const index = p.color ? colors.findIndex((c) => (c && c.name ? c.name : c) === p.color) : -1;
      const options = index >= 0 ? { colorIndex: index } : {};
      const id = m.createFrame(
        Number(p.x) || 0,
        Number(p.y) || 0,
        Number(p.w) || 400,
        Number(p.h) || 300,
        p.title || 'Frame',
        options
      );
      return { ok: true, data: { ok: true, id, frameId: id } };
    }
    if (method === 'frames.update') {
      const m = window.framesModule;
      if (!m || typeof m.updateFrame !== 'function') return { ok: false, error: 'Frames are not ready yet.' };
      const patch = {};
      if (typeof p.title === 'string') patch.title = p.title;
      if (typeof p.collapsed === 'boolean') patch.collapsed = p.collapsed;
      ['x', 'y', 'w', 'h'].forEach((key) => {
        if (p[key] !== undefined && Number.isFinite(Number(p[key]))) patch[key] = Number(p[key]);
      });
      const ok = m.updateFrame(p.frameId, patch);
      return ok ? { ok: true, data: { ok: true } } : { ok: false, error: 'No frame with that id.' };
    }
    if (method === 'frames.delete') {
      const m = window.framesModule;
      if (!m || typeof m.deleteFrame !== 'function') return { ok: false, error: 'Frames are not ready yet.' };
      const ok = m.deleteFrame(p.frameId);
      return ok ? { ok: true, data: { ok: true } } : { ok: false, error: 'No frame with that id.' };
    }

    /* ---------- camera bookmarks ---------- */
    if (method === 'camera.list') {
      const m = window.cameraBookmarksModule;
      return { ok: true, data: { ok: true, bookmarks: m && typeof m.getBookmarks === 'function' ? m.getBookmarks() : [] } };
    }
    if (method === 'camera.goto') {
      const m = window.cameraBookmarksModule;
      if (!m) return { ok: false, error: 'Camera bookmarks are not ready yet.' };
      let ok = false;
      if (p.bookmarkId && typeof m.gotoBookmark === 'function') ok = !!m.gotoBookmark(p.bookmarkId);
      else if (p.index !== undefined && typeof m.gotoBookmarkByNumber === 'function') ok = !!m.gotoBookmarkByNumber(Number(p.index));
      return ok ? { ok: true, data: { ok: true } } : { ok: false, error: 'No matching camera bookmark.' };
    }
    if (method === 'camera.save') {
      const m = window.cameraBookmarksModule;
      if (!m || typeof m.saveCameraBookmark !== 'function') return { ok: false, error: 'Camera bookmarks are not ready yet.' };
      const bookmark = m.saveCameraBookmark(p.name || null);
      return bookmark ? { ok: true, data: { ok: true, bookmark } } : { ok: false, error: 'Could not save the camera bookmark.' };
    }

    /* ---------- gallery ---------- */
    if (method === 'gallery.search') {
      const m = window.widgetRegistryModule;
      if (!m || typeof m.searchWidgets !== 'function') return { ok: false, error: 'The widget gallery is not ready yet.' };
      return { ok: true, data: { ok: true, widgets: m.searchWidgets(p.query || '', p.category || null) } };
    }
    if (method === 'gallery.install') {
      const m = window.widgetRegistryModule;
      if (!m || typeof m.installWidget !== 'function') return { ok: false, error: 'The widget gallery is not ready yet.' };
      const widget = typeof m.getWidget === 'function' ? m.getWidget(p.widgetId) : null;
      if (!widget) return { ok: false, error: 'No widget with that id.' };
      await m.installWidget(widget);
      return { ok: true, data: { ok: true } };
    }

    /* ---------- agent runs ---------- */
    if (method === 'agent.runs') {
      const m = window.agentUndoModule;
      return { ok: true, data: { ok: true, runs: m && typeof m.getAgentRunIds === 'function' ? m.getAgentRunIds() : [] } };
    }
    if (method === 'agent.undo') {
      const m = window.agentUndoModule;
      if (!m || typeof m.undoAgentRun !== 'function') return { ok: false, error: 'Agent undo is not ready yet.' };
      const runId = p.runId || (typeof m.getLatestAgentRunId === 'function' ? m.getLatestAgentRunId() : null);
      if (!runId) return { ok: false, error: 'There is no agent run to undo.' };
      const undone = m.undoAgentRun(runId);
      return { ok: true, data: { ok: true, undone: undone || 0 } };
    }

    /* ---------- widget tools: Kanban ---------- */
    if (method === 'kanban_create_card') {
      const w = boardWidgetByKind('kanban');
      const label = Array.isArray(p.labels) ? (p.labels[0] || '') : (p.labels || '');
      if (!postToWidget(w, { type: 'akra:kanban:create-card', title: p.title, column: p.columnId, label, due: p.dueDate || p.due || '' })) {
        return { ok: false, error: 'Add the Kanban widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'kanban_move_card') {
      const w = boardWidgetByKind('kanban');
      if (!postToWidget(w, { type: 'akra:kanban:move-card', cardId: p.cardId, column: p.columnId, position: p.position })) {
        return { ok: false, error: 'Add the Kanban widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'kanban_create_column') {
      const w = boardWidgetByKind('kanban');
      if (!postToWidget(w, { type: 'akra:kanban:create-column', title: p.title || 'New column' })) {
        return { ok: false, error: 'Add the Kanban widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'kanban_update_card') {
      const w = boardWidgetByKind('kanban');
      if (!postToWidget(w, {
        type: 'akra:kanban:update-card',
        cardId: p.cardId, title: p.title, description: p.description, due: p.dueDate || p.due,
        labels: p.labels, column: p.columnId,
      })) {
        return { ok: false, error: 'Add the Kanban widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }

    /* ---------- widget tools: Charts ---------- */
    if (method === 'charts_set_data') {
      const w = boardWidgetByKind('charts');
      if (!w) return { ok: false, error: 'Add the Charts widget to the board first.' };
      const data = numbersFromSeries(p.data !== undefined ? p.data : p.series);
      if (typeof p.type === 'string' && p.panelId) {
        postToWidget(w, { type: 'akra:charts:update-panel', panelId: p.panelId, patch: { type: p.type } });
      }
      postToWidget(w, { type: 'akra:charts:set-data', panelId: p.panelId, data });
      return { ok: true, data: { ok: true } };
    }
    if (method === 'charts_add_panel') {
      const w = boardWidgetByKind('charts');
      const panel = {
        id: 'p' + Date.now().toString(36),
        type: p.type || 'line',
        title: p.title || 'Chart',
        data: numbersFromSeries(p.data),
      };
      if (panel.type === 'kpi') panel.delta = 0;
      if (!postToWidget(w, { type: 'akra:charts:add-panel', panel })) {
        return { ok: false, error: 'Add the Charts widget to the board first.' };
      }
      return { ok: true, data: { ok: true, id: panel.id } };
    }
    if (method === 'charts_remove_panel') {
      const w = boardWidgetByKind('charts');
      if (!postToWidget(w, { type: 'akra:charts:remove-panel', panelId: p.panelId })) {
        return { ok: false, error: 'Add the Charts widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'charts_update_panel') {
      const w = boardWidgetByKind('charts');
      const patch = {};
      if (typeof p.title === 'string') patch.title = p.title;
      if (typeof p.type === 'string') patch.type = p.type;
      if (p.delta !== undefined && Number.isFinite(Number(p.delta))) patch.delta = Number(p.delta);
      if (p.data !== undefined) patch.data = numbersFromSeries(p.data);
      if (!postToWidget(w, { type: 'akra:charts:update-panel', panelId: p.panelId, patch })) {
        return { ok: false, error: 'Add the Charts widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }

    /* ---------- widget tools: Email ---------- */
    if (method === 'email_list') {
      const w = boardWidgetByKind('email-preview');
      const emails = Array.isArray(widgetSdkState(w).emails) ? widgetSdkState(w).emails : [];
      const max = Number(p.maxResults) > 0 ? Number(p.maxResults) : emails.length;
      const query = String(p.query || '').toLowerCase();
      const filtered = query
        ? emails.filter((m) => JSON.stringify(m).toLowerCase().includes(query))
        : emails;
      return { ok: true, data: { ok: true, emails: filtered.slice(0, max) } };
    }
    if (method === 'email_get_thread') {
      const w = boardWidgetByKind('email-preview');
      const emails = Array.isArray(widgetSdkState(w).emails) ? widgetSdkState(w).emails : [];
      const email = emails.find((m) => m && (m.id === p.threadId || m.id === p.emailId)) || emails[Number(p.threadId)] || null;
      return email ? { ok: true, data: { ok: true, thread: email } } : { ok: false, error: 'No email with that id.' };
    }
    if (method === 'email_mark_read') {
      const w = boardWidgetByKind('email-preview');
      if (!postToWidget(w, { type: 'akra:email:mark-read', emailId: p.emailId || p.threadId })) {
        return { ok: false, error: 'Add the Email Preview widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }

    /* ---------- widget tools: Live Data ---------- */
    const liveRoutes = {
      live_data_add_symbol: { type: 'akra:live-data:add-symbol', payload: { symbol: p.symbol } },
      live_data_remove_symbol: { type: 'akra:live-data:remove-symbol', payload: { symbol: p.symbol } },
      live_data_add_crypto: { type: 'akra:live-data:add-crypto', payload: { id: p.id } },
      live_data_remove_crypto: { type: 'akra:live-data:remove-crypto', payload: { id: p.id } },
      live_data_set_weather: { type: 'akra:live-data:set-weather', payload: { location: p.location } },
      live_data_add_feed: { type: 'akra:live-data:add-feed', payload: { url: p.url } },
      live_data_remove_feed: { type: 'akra:live-data:remove-feed', payload: { url: p.url } },
    };
    if (Object.prototype.hasOwnProperty.call(liveRoutes, method)) {
      const route = liveRoutes[method];
      const w = boardWidgetByKind('live-data');
      if (!postToWidget(w, Object.assign({ type: route.type }, route.payload))) {
        return { ok: false, error: 'Add the Live Data widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }

    /* ---------- widget tools: Calendar & Tasks ---------- */
    if (method === 'calendar_list') {
      const w = boardWidgetByKind('calendar-tasks');
      const state = widgetSdkState(w);
      return { ok: true, data: { ok: true, events: state.events || [], calendars: state.calendars || [], tasks: state.tasks || [] } };
    }
    if (method === 'calendar_create_event') {
      const w = boardWidgetByKind('calendar-tasks');
      if (!postToWidget(w, { type: 'akra:calendar:create-event', summary: p.summary, start: p.start, end: p.end, calendarId: p.calendarId })) {
        return { ok: false, error: 'Add the Calendar & Tasks widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'tasks_create') {
      const w = boardWidgetByKind('calendar-tasks');
      if (!postToWidget(w, { type: 'akra:tasks:create', title: p.title, dueDate: p.dueDate, notes: p.notes })) {
        return { ok: false, error: 'Add the Calendar & Tasks widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'tasks_update') {
      const w = boardWidgetByKind('calendar-tasks');
      if (!postToWidget(w, { type: 'akra:tasks:update', taskId: p.taskId, title: p.title, completed: p.completed, dueDate: p.dueDate })) {
        return { ok: false, error: 'Add the Calendar & Tasks widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }

    /* ---------- widget tools: Terminal + Editor ---------- */
    if (method === 'terminal_exec') {
      const w = boardWidgetByKind('terminal-editor');
      if (!w) return { ok: false, error: 'Add the Terminal + Editor widget to the board first.' };
      if (!widgetSdkState(w).terminalArmed) return { ok: false, error: 'Arm the terminal in the widget first.' };
      if (!postToWidget(w, { type: 'akra:terminal:exec', command: p.command, cwd: p.cwd })) {
        return { ok: false, error: 'The terminal is not ready.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'editor_open') {
      const w = boardWidgetByKind('terminal-editor');
      if (!postToWidget(w, { type: 'akra:editor:open', path: p.path })) {
        return { ok: false, error: 'Add the Terminal + Editor widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'editor_save') {
      const w = boardWidgetByKind('terminal-editor');
      if (!postToWidget(w, { type: 'akra:editor:save', path: p.path, content: p.content })) {
        return { ok: false, error: 'Add the Terminal + Editor widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'editor_list_files') {
      const w = boardWidgetByKind('terminal-editor');
      const files = widgetSdkState(w).files || {};
      return { ok: true, data: { ok: true, files: Object.keys(files) } };
    }

    /* ---------- widget tools: Media Player ---------- */
    const mediaRoutes = {
      media_play: { type: 'akra:media:play' },
      media_pause: { type: 'akra:media:pause' },
      media_next: { type: 'akra:media:next' },
      media_prev: { type: 'akra:media:prev' },
    };
    if (Object.prototype.hasOwnProperty.call(mediaRoutes, method)) {
      const w = boardWidgetByKind('media-player');
      if (!postToWidget(w, { type: mediaRoutes[method].type })) {
        return { ok: false, error: 'Add the Media Player widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'media_add_to_queue') {
      const w = boardWidgetByKind('media-player');
      if (!postToWidget(w, { type: 'akra:media:queue', url: p.url || p.trackId, name: p.name || '' })) {
        return { ok: false, error: 'Add the Media Player widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'media_set_volume') {
      const w = boardWidgetByKind('media-player');
      if (!postToWidget(w, { type: 'akra:media:set-volume', volume: Number(p.volume) })) {
        return { ok: false, error: 'Add the Media Player widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }

    /* ---------- widget tools: PDF Reader ---------- */
    if (method === 'pdf_open') {
      const w = boardWidgetByKind('pdf-reader');
      if (!postToWidget(w, { type: 'akra:pdf:open', url: p.url, name: p.name || '' })) {
        return { ok: false, error: 'Add the PDF Reader widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'pdf_add_annotation') {
      const w = boardWidgetByKind('pdf-reader');
      if (!postToWidget(w, { type: 'akra:pdf:annotate', page: p.page, text: p.content, kind: p.type, position: p.position })) {
        return { ok: false, error: 'Add the PDF Reader widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'pdf_get_annotations') {
      const w = boardWidgetByKind('pdf-reader');
      return { ok: true, data: { ok: true, annotations: widgetSdkState(w).annotations || [] } };
    }

    /* ---------- widget tools: AI Image ---------- */
    if (method === 'ai_image_generate') {
      const w = boardWidgetByKind('ai-image');
      if (!postToWidget(w, { type: 'akra:ai-image:generate', prompt: p.prompt, provider: p.provider, model: p.model })) {
        return { ok: false, error: 'Add the AI Image widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'ai_image_save') {
      const w = boardWidgetByKind('ai-image');
      if (!postToWidget(w, { type: 'akra:ai-image:save', imageId: p.imageId })) {
        return { ok: false, error: 'Add the AI Image widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'ai_image_history') {
      const w = boardWidgetByKind('ai-image');
      return { ok: true, data: { ok: true, history: widgetSdkState(w).history || [] } };
    }

    /* ---------- widget tools: Web Clipper ---------- */
    if (method === 'clipper_clip') {
      const w = boardWidgetByKind('web-clipper');
      if (!postToWidget(w, { type: 'akra:clipper:clip', url: p.url })) {
        return { ok: false, error: 'Add the Web Clipper widget to the board first.' };
      }
      return { ok: true, data: { ok: true } };
    }
    if (method === 'clipper_get_reader') {
      const w = boardWidgetByKind('web-clipper');
      const clips = Array.isArray(widgetSdkState(w).clips) ? widgetSdkState(w).clips : [];
      const clip = clips.find((c) => c && c.id === p.clipId) || null;
      return clip ? { ok: true, data: { ok: true, clip } } : { ok: false, error: 'No clipped article with that id.' };
    }
    if (method === 'clipper_list') {
      const w = boardWidgetByKind('web-clipper');
      return { ok: true, data: { ok: true, clips: widgetSdkState(w).clips || [] } };
    }

    return { ok: false, error: `Unknown board method "${method}".` };
  }

  if (window.electronAPI && typeof window.electronAPI.onBoardRpc === 'function') {
    window.electronAPI.onBoardRpc(async (message) => {
      if (!message || typeof message.requestId !== 'number') return;
      let response;
      try {
        response = await handleBoardRpc(String(message.method || ''), message.params || {});
      } catch (err) {
        response = { ok: false, error: String(err && err.message || err) };
      }
      window.electronAPI.respondBoardRpc({
        requestId: message.requestId,
        ok: !!response.ok,
        result: response.data,
        error: response.error || '',
      });
    });
  }

  /* ============================================================
     INIT
     ============================================================ */
  renderLayoutLock();
  renderCall();
  restoreNotes();
  restoreWidgets();
  syncNameBadges();
  resize();
  scheduleInitialFit();
  requestRender();
  // ---------------- Onboarding 4-Step Tour ----------------
  const TOUR_KEY = 'wb:v1:tourCompleted';
  const tourOverlay = document.getElementById('tourOverlay');
  const tourHighlight = document.getElementById('tourHighlight');
  const tourStepEl = document.getElementById('tourStep');
  const tourTitle = document.getElementById('tourTitle');
  const tourDesc = document.getElementById('tourDesc');
  const tourNext = document.getElementById('tourNext');
  const tourSkip = document.getElementById('tourSkip');

  const tourSteps = [
    {
      title: 'Welcome to AKRA',
      desc: 'An infinite canvas for your AI agents, workspace tools, and notes. Let us show you around in 4 quick steps.',
      target: null,
    },
    {
      title: 'Widgets & Tools',
      desc: 'Embed websites, AKRA pages, and system tools directly onto the canvas. Drag them anywhere you like.',
      target: '#rakazo',
    },
    {
      title: 'Infinite Zoom & LOD',
      desc: 'Zoom out past 35% to automatically switch widgets into lightweight LOD cards for high-performance rendering.',
      target: '#zoom',
    },
    {
      title: 'Widget Studio',
      desc: 'Use Widget Studio or the bar drawer to add new websites, HTML snippets, or connected AKRA agent pages.',
      target: '#zoomLock',
    },
  ];

  let currentTourStep = 0;

  function showTourStep(index) {
    if (index >= tourSteps.length) {
      endTour();
      return;
    }
    currentTourStep = index;
    const step = tourSteps[index];
    tourTitle.textContent = step.title;
    tourDesc.textContent = step.desc;
    tourNext.textContent = index === tourSteps.length - 1 ? 'Get Started' : 'Next';

    if (step.target) {
      const el = document.querySelector(step.target);
      if (el) {
        const r = el.getBoundingClientRect();
        tourHighlight.style.display = 'block';
        tourHighlight.style.left = (r.left - 8) + 'px';
        tourHighlight.style.top = (r.top - 8) + 'px';
        tourHighlight.style.width = (r.width + 16) + 'px';
        tourHighlight.style.height = (r.height + 16) + 'px';
        
        // Position card near target
        tourStepEl.style.left = Math.min(window.innerWidth - 340, Math.max(20, r.left)) + 'px';
        tourStepEl.style.top = Math.min(window.innerHeight - 240, r.bottom + 16) + 'px';
      } else {
        tourHighlight.style.display = 'none';
        centerTourCard();
      }
    } else {
      tourHighlight.style.display = 'none';
      centerTourCard();
    }
  }

  function centerTourCard() {
    // Keep the card out of the canvas centre: notes and widgets are created
    // there, and the card should never sit on top of what the user is doing.
    tourStepEl.style.left = '24px';
    tourStepEl.style.top = '120px';
  }

  function startTour() {
    if (!tourOverlay) return;
    tourOverlay.classList.add('active');
    showTourStep(0);
    try {
      tourOverlay.setAttribute('tabindex', '-1');
      tourOverlay.focus({ preventScroll: true });
    } catch (_) {}
  }
  window.AKRA_START_TOUR = startTour;

  function endTour() {
    if (tourOverlay) tourOverlay.classList.remove('active');
    try {
      localStorage.setItem(TOUR_KEY, '1');
      // Keep the legacy module flag in sync so the polish module does not
      // schedule a second tour after reload.
      localStorage.setItem('argon:onboarded:v1', '1');
    } catch (_) {}
  }

  if (tourNext) tourNext.addEventListener('click', () => showTourStep(currentTourStep + 1));
  if (tourSkip) tourSkip.addEventListener('click', endTour);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tourOverlay && tourOverlay.classList.contains('active')) {
      endTour();
    }
  });

  // Legacy 4-step spotlight tour is manual-only now; first-run onboarding owns startup.

  function importOrbitBookmarks(rawItems) {
    if (!Array.isArray(rawItems) || !rawItems.length) return { added: 0, total: orbItems.length };
    const existing = new Set(orbItems.filter((item) => item && item.kind === 'link' && item.url).map((item) => item.url));
    const addedItems = [];
    const now = Date.now();
    for (const entry of rawItems) {
      if (!entry || !entry.url) continue;
      const url = String(entry.url).trim();
      if (!/^https?:\/\//i.test(url) || existing.has(url)) continue;
      existing.add(url);
      addedItems.push({
        id: orbUid(),
        kind: 'link',
        title: String(entry.title || '').trim() || orbHost(url) || url,
        url,
        body: '',
        note: '',
        tags: ['Imported'],
        starred: false,
        addedAt: now,
      });
    }
    if (addedItems.length) {
      orbItems.unshift(...addedItems);
      orbSave();
      orbRender();
    }
    return { added: addedItems.length, total: orbItems.length };
  }

  // Play the one-shot launch sweep after startup settles so WebGL shader
  // compilation never stalls initial paint or typing bar mount.
  const scheduleLaunchSweep = () => {
    if (document.visibilityState === 'hidden') return;
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => runLaunchSweep(), { timeout: 2500 });
    } else {
      runLaunchSweep();
    }
  };
  setTimeout(scheduleLaunchSweep, 1800);

  // ============================================================
  // BRIDGE: expose board internals to the ES-module layer
  // (modules run in module scope and cannot see these closures)
  // ============================================================
  window.AKRA = {
    widgets,
    notes,
    state,
    camera,
    view,
    objectEls,
    applyObject,
    deleteWidget,
    deleteNote,
    updateNote,
    createNote,
    createWidget,
    focusObject,
    refreshWidget,
    restoreWidgets,
    restoreNotes,
    restoreHidden: restoreAllObjects,
    getHiddenIds: () => Object.keys(hiddenObjects),
    get hiddenObjects() { return hiddenObjects; },
    lodSuspended,
    toast: orbToast,
    importOrbitBookmarks,
    getTbFrame: () => ({ contentWindow: window }),
    toggleLayoutLock: () => { if (typeof layoutBtn !== 'undefined' && layoutBtn) layoutBtn.click(); },
  };
  // Legacy global used by several feature modules
  window.orbToast = orbToast;
}
