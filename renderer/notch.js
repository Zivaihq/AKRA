// renderer/notch.js
// The Codenotch notch, reproduced from the upstream Windows/WebView2 surface
// (windows/codenotch/ui/notch.html). The markup, geometry, palette, motion and
// card are upstream's; this file bridges them to Electron and to AKRA's own
// provider readings and running tasks.

(function () {
  'use strict';

  /* ---- Bridge ----------------------------------------------------------- */

  const api = window.electronAPI || {};
  const ipc = typeof api.invoke === 'function' ? api.invoke.bind(api) : async () => null;
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.has('preview');

  // Commands the upstream page speaks are translated to AKRA's channels here.
  function invoke(cmd, args) {
    if (PREVIEW) return Promise.resolve(null);
    switch (cmd) {
      case 'open_settings': return ipc('notch:open-settings');
      case 'show_notch_menu': return ipc('notch:menu');
      case 'refresh_ring': return ipc('notch:refresh').then(() => false).catch(() => false);
      case 'begin_carry': return Promise.resolve(null);
      case 'report_dpr':
      case 'set_hot':
      case 'log_js':
      case 'notch_hidden':
      case 'carry_revealed':
        return Promise.resolve(null);
      case 'get_state': return Promise.resolve({ clock_24h: false, lang_resolved: 'en', sessions: [] });
      case 'get_usage': return Promise.resolve(claudeSnap());
      case 'get_codex': return Promise.resolve(codexSnap());
      case 'get_notch_edge': return Promise.resolve(settings.edge || 'right');
      case 'get_ui_flags': return Promise.resolve(uiFlags());
      case 'get_full_screen': return Promise.resolve(false);
      case 'get_notch_shows_remaining': return Promise.resolve(false);
      case 'get_show_usage_pace': return Promise.resolve(false);
      case 'get_weekly_ring': return Promise.resolve('off');
      case 'get_weekly_ring_dashed': return Promise.resolve(false);
      case 'get_color_transition': return Promise.resolve('hard_step');
      case 'get_watch_limit': return Promise.resolve(0.5);
      case 'get_critical_limit': return Promise.resolve(0.7);
      case 'get_notch_slots': return Promise.resolve(null);
      case 'get_activity': return Promise.resolve([]);
      case 'get_glyphs': return Promise.resolve(glyphs);
      case 'get_claude_auth': return Promise.resolve({ busy: false, message: '' });
      case 'claude_sign_in': return Promise.resolve(null);
      default: return ipc(cmd, args);
    }
  }
  function listen() { return Promise.resolve(); }

  function uiFlags() {
    return { notch_on_hover: settings.visibility === 'hover' && settings.keepOpen !== true };
  }

  /* ---- The page ---------------------------------------------------------- */

  const card = document.getElementById('card');
  const pill = document.getElementById('pill');
  const tail = document.getElementById('tail');
  const rest = document.getElementById('rest');
  const orb = document.getElementById('orb');
  const noticeEl = document.getElementById('notice');

  /* ---- Settings and data ------------------------------------------------ */

  let settings = {
    edge: params.get('edge') || 'right',
    visibility: 'hover',
    keepOpen: false,
    enabled: ['claude', 'codex'],
  };
  let akraProviders = [];
  let akraTasks = [];
  let updatedAt = 0;
  let notchSlots = null;

  const DEMO_PROVIDERS = [
    { id: 'claude', name: 'Claude', glyph: 'C', state: 'ok', plan: 'Max 20x',
      windows: [
        { id: 'session', label: 'Current session', used: 62, resetsAt: Date.now() + 51 * 60000 },
        { id: 'seven_day', label: 'Weekly limit', used: 41, resetsAt: Date.now() + 4 * 86400000 },
      ] },
    { id: 'codex', name: 'Codex', glyph: 'Cx', state: 'ok', plan: 'Pro',
      windows: [
        { id: 'primary', label: '5-hour limit', used: 12, resetsAt: Date.now() + 3 * 60000 },
        { id: 'secondary', label: 'Weekly limit', used: 73, resetsAt: Date.now() + 3 * 86400000 },
      ] },
  ];

  function normaliseWindowId(providerId, window, index, all) {
    const label = String(window.label || '').toLowerCase();
    const id = String(window.id || '').toLowerCase();
    if (providerId === 'claude') {
      if (index === 0) return 'session';
      if (/opus/.test(label + id)) return 'seven_day_opus';
      if (/week|seven|all model/.test(label + id)) return 'seven_day';
      return index === 1 ? 'seven_day' : id || ('window-' + index);
    }
    if (providerId === 'codex') {
      if (/week|secondary|7.?day/.test(label + id)) return 'secondary';
      return index === 0 ? 'primary' : 'secondary';
    }
    return id || ('window-' + index);
  }

  function claudeSnap() {
    const provider = akraProviders.find((p) => p.id === 'claude');
    return provider ? mapProvider(provider) : { status: 'absent', windows: [], fetched_at: 0, note: '' };
  }
  function codexSnap() {
    const provider = akraProviders.find((p) => p.id === 'codex');
    return provider ? mapProvider(provider) : { status: 'absent', windows: [], fetched_at: 0, note: '' };
  }

  function mapProvider(provider) {
    const windows = (Array.isArray(provider.windows) ? provider.windows : []).map((w, i, all) => ({
      id: normaliseWindowId(provider.id, w, i, all),
      label: String(w.label || 'Limit'),
      used: Math.max(0, Math.min(1, Number(w.used) / 100 || 0)),
      resets_at: Number(w.resetsAt) || null,
      duration_ms: null,
    }));
    const state = provider.state;
    const status = state === 'ok' ? 'ok'
      : state === 'needs-auth' ? 'needsAuth'
        : state === 'stale' ? 'stale'
          : state === 'error' ? 'error'
            : state === 'empty' ? 'empty' : 'absent';
    return {
      status,
      windows,
      fetched_at: updatedAt || 0,
      note: String(provider.note || ''),
      plan: String(provider.plan || ''),
      manageUrl: String(provider.manageUrl || ''),
    };
  }

  // One cell per enabled provider, in the upstream order (Claude first).
  function providers() {
    const list = akraProviders.map((p, i) => {
      const base = p.id;
      return {
        id: base,
        base,
        name: p.name || base,
        glyph: p.glyph || String(p.name || base).slice(0, 1),
        snap: mapProvider(p),
        account: '',
        manageUrl: p.manageUrl || '',
      };
    });
    if (Array.isArray(notchSlots) && notchSlots.length) {
      const picked = list.filter((p) => notchSlots.some((s) => s && s.provider === p.base));
      if (picked.length) return picked;
    }
    return list;
  }

  /* ---- Palette and type ------------------------------------------------- */

  let AMPLE = '#00FF88', WATCH = '#F2FF00', CRIT = '#FF3F00';
  let TRACK = '#303030', INK = '#ffffff', DIM = '#808080', HOLE = '#2a2a2a';
  function readPalette() {
    const s = getComputedStyle(document.documentElement);
    const v = (name, fallback) => s.getPropertyValue(name).trim() || fallback;
    TRACK = v('--track', TRACK); INK = v('--ink', INK); DIM = v('--ink-dim', DIM); HOLE = v('--hole', HOLE);
    AMPLE = v('--ample', AMPLE); WATCH = v('--watch', WATCH); CRIT = v('--crit', CRIT);
  }
  readPalette();

  let colorTransition = 'hard_step';
  let watchLimit = 0.5, criticalLimit = 0.7;
  let borderThickness = 2.5;
  let carried = false;
  const stepTone = (f) => (f >= criticalLimit ? CRIT : f >= watchLimit ? WATCH : AMPLE);
  function hex3(c) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function lerpHex(a, b, t) {
    const A = hex3(a), B = hex3(b);
    const ch = (i) => Math.round(A[i] + (B[i] - A[i]) * t);
    return `rgb(${ch(0)},${ch(1)},${ch(2)})`;
  }
  const rampTone = (f) => {
    f = Math.max(0, Math.min(1, f));
    if (f < watchLimit) return lerpHex(AMPLE, WATCH, f / watchLimit);
    return lerpHex(WATCH, CRIT, (f - watchLimit) / (1 - watchLimit));
  };
  const tone = (f) => (colorTransition === 'ramp' ? rampTone(f) : stepTone(f));

  function smallPct(v) {
    if (v <= 0) return '0';
    const t = Math.round(v * 10) / 10;
    if (t < 0.1) return '<0.1';
    if (t > 99.9) return '>99.9';
    return t.toFixed(1);
  }
  function pctText(f) { const v = f * 100; return v > 0 && v < 1 ? smallPct(v) : String(Math.round(v)); }
  function leftPctText(f) {
    const v = f * 100;
    if ((v > 0 && v < 1) || (v > 99 && v < 100)) { const l = Math.max(0, 100 - v); return l > 99.9 ? '>99.9' : smallPct(l); }
    return String(Math.max(0, 100 - Math.round(v)));
  }
  function meteredFraction(f, showRemaining) { return showRemaining ? 1 - f : f; }
  function usedHalves(f, derived) {
    const v = f * 100;
    let used, left;
    if ((v > 0 && v < 1) || (v > 99 && v < 100)) { used = smallPct(v); left = 100 - v > 99.9 ? '>99.9' : smallPct(Math.max(0, 100 - v)); }
    else { const u = Math.round(v); used = String(u); left = String(Math.max(0, 100 - u)); }
    if (derived) used = '~' + used;
    return [used, left];
  }
  function usedCopy(w) {
    const [u, l] = usedHalves(w.used, w.derived);
    return UI.en.usedLeft(u, l);
  }

  const UI = {
    en: {
      locale: 'en-US', title: (n) => n + ' Usage', resetting: 'Resetting…', resetsIn: (m) => `Resets in ${m} min`,
      resetsAt: (t) => `Resets at ${t}`, resetsOn: (d, t) => `Resets ${d} ${t}`, resetsDate: (d) => `Resets ${d}`,
      ago: (m) => (m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`),
      usedLeft: (used, left) => `${used}% Used · ${left}% left`, leftUsed: (left, used) => `${left}% left · ${used}% Used`,
      deficit: (v) => `${v}% deficit`, andMore: (n) => `and ${n} more`, updated: (a) => `Updated ${a}`,
    },
  };
  function ui() { return UI.en; }
  function textCopy(value) { return value || ''; }

  /* ---- Reading selectors ------------------------------------------------ */

  function tightestOf(ws) {
    return ws.filter((w) => w.count == null && w.amount == null)
      .reduce((a, b) => (!a || b.used > a.used || (b.used === a.used && b.id < a.id) ? b : a), null);
  }
  function laneIs(w, limit) {
    const t = (w.id + ' ' + w.label).toLowerCase();
    return limit === 'weekly' ? t.includes('weekly') : ['5h', '5-hour', 'five hour', 'five-hour', 'hourly', 'session'].some((k) => t.includes(k));
  }
  function laneFamily(w) { const id = w.id.toLowerCase(); return id.startsWith('gemini') ? 'gemini' : (id.startsWith('3p') || id.startsWith('claude')) ? '3p' : ''; }
  let agPrefs = { limit: 'automatic', model: 'gemini' };

  function headlineOf(snap, id) {
    const ws = snap.windows; if (!ws.length) return null;
    const byId = (x) => ws.find((w) => w.id === x) || null;
    if (id === 'claude') return byId('session') || byId('spend');
    if (id === 'codex') return byId('primary');
    if (id === 'cursor') return byId('included') || byId('api');
    if (id === 'grok') return byId('credits') || ws[0];
    if (id === 'copilot') return byId('premium_interactions') || ws[0];
    if (id === 'glm') return byId('session');
    if (id === 'deepseek') return byId('credits') || byId('balance') || byId('today');
    if (id === 'opencode') return byId('rolling');
    if (id === 'commandcode') return byId('monthly');
    if (id === 'qoder') return byId('quota');
    if (id === 'mistral') return ws[0];
    return tightestOf(ws.filter((w) => w.used < 1)) || tightestOf(ws) || ws[0];
  }

  function weeklyOf(snap, id) {
    const ws = snap.windows.filter((w) => w.count == null && w.amount == null); if (!ws.length) return null;
    const byId = (x) => ws.find((w) => w.id === x) || null;
    if (id === 'claude') return byId('seven_day') || byId('weekly_all') || byId('weekly');
    if (id === 'codex') return byId('secondary');
    if (id === 'glm' || id === 'opencode' || id === 'commandcode') return byId('weekly');
    return null;
  }

  function staleOf(snap) {
    if (snap.status === 'stale') return true;
    return snap.fetched_at > 0 && (Date.now() - snap.fetched_at) > 15 * 60 * 1000;
  }
  function claudeQuotaCurrent(snap, w, now = Date.now()) {
    return snap.status === 'ok' && snap.fetched_at > 0 && !staleOf(snap)
      && !!w && (w.resets_at == null || w.resets_at > now);
  }
  function ringWindow(snap, id, w) {
    return id !== 'claude' || claudeQuotaCurrent(snap, w) ? w : null;
  }
  function quotaResetCopy(snap, id, w) {
    if (id === 'claude' && !claudeQuotaCurrent(snap, w))
      return w.resets_at ? textCopy('Last reported reset') + ': ' + new Date(w.resets_at).toLocaleString() : '';
    return resetCopy(w.resets_at);
  }
  function resetCopy(ms) {
    if (!ms) return '';
    const diff = ms - Date.now();
    if (diff <= 0) return ui().resetting;
    const min = Math.round(diff / 60000);
    if (min < 60) return ui().resetsIn(Math.max(1, min));
    const d = new Date(ms), locale = ui().locale;
    if (daysApart(Date.now(), ms) >= 7) return ui().resetsDate(d.toLocaleDateString(locale, { month: 'short', day: 'numeric' }));
    const t = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });
    if (diff < 24 * 60 * 60 * 1000) return ui().resetsAt(t);
    return ui().resetsOn(d.toLocaleDateString(locale, { weekday: 'short' }), t);
  }
  function daysApart(from, to) {
    const day = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    return Math.round((day(to) - day(from)) / 86400000);
  }
  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 60000);
    return ui().ago(m);
  }

  /* ---- Glyphs ----------------------------------------------------------- */

  const GLYPH_FILES = {
    claude: 'claude', codex: 'codex', cursor: 'cursor', grok: 'grok',
    copilot: 'copilot', gemini: 'gemini', opencode: 'opencode',
    deepseek: 'deepseek', qoder: 'qoder', mistral: 'mistral',
  };
  let glyphs = {};
  async function loadGlyphs() {
    const entries = await Promise.all(Object.entries(GLYPH_FILES).map(async ([id, file]) => {
      try {
        const res = await fetch('assets/codenotch/' + file + '.svg');
        if (!res.ok) return null;
        return [id, { kind: 'svg', svg: await res.text() }];
      } catch (_) { return null; }
    }));
    glyphs = Object.fromEntries(entries.filter(Boolean));
    renderRing();
    if (card.classList.contains('show')) renderCard();
  }

  function glyphHtml(p, small) {
    const g = glyphs[p.base || p.id];
    if (g && g.kind === 'svg' && g.svg) return '<span class="mark">' + g.svg + '</span>';
    if (g && g.url) return '<img class="' + g.kind + '" src="' + g.url + '" alt="' + esc(p.name) + '"' + (small ? ' style="width:16px;height:16px;border-radius:4px"' : '') + '>';
    return small ? '' : (p.glyph || '');
  }

  /* ---- Rings ------------------------------------------------------------ */

  let refreshing = {};
  let showRemaining = false;
  let weeklyRing = 'off';
  let weeklyRingDashed = false;

  function workState(id) {
    const acts = akraTasks.filter((t) => t.provider === id);
    if (acts.some((t) => t.state === 'error')) return 'attention';
    if (acts.some((t) => t.state === 'starting' || t.state === 'running')) return 'running';
    return 'idle';
  }

  function svgArc(r, frac, color, width, extra = '') {
    if (!(frac > 0)) return '';
    const C = 2 * Math.PI * r;
    return `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${(C * frac).toFixed(2)} ${C.toFixed(2)}" stroke-linecap="round" transform="rotate(-90 28 28)" ${extra}/>`;
  }
  function dashedArc(r, frac, color, width, extra = '') {
    if (!(frac > 0)) return '';
    const C = 2 * Math.PI * r, len = C * Math.min(frac, 1), seg = 4, gap = 2, parts = [];
    let pos = 0;
    for (;;) {
      const d = Math.min(seg, len - pos); pos += d;
      if (pos + gap >= len) { parts.push(d, C - pos); break; }
      parts.push(d, gap); pos += gap;
    }
    return `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${parts.map((n) => n.toFixed(2)).join(' ')}" stroke-linecap="butt" transform="rotate(-90 28 28)" ${extra}/>`;
  }

  function renderRing() {
    const ps = providers();
    const want = ps.map((p) => p.id + ':' + (glyphs[p.base] ? glyphs[p.base].kind : '-')).join(',');
    if (pill.dataset.cells !== want) {
      pill.innerHTML = ps.map((p, i) => `<div class="cell" data-p="${p.id}" style="--i:${i}">
        <div class="ringwrap"><svg class="ring" viewBox="0 0 56 56"></svg><svg class="reading" viewBox="0 0 56 56"></svg><svg class="activity" viewBox="0 0 56 56"></svg><div class="glyph ${(!glyphs[p.base] && p.glyph.length > 1) ? 'small' : ''}">${glyphHtml(p)}</div></div>
        <div class="pct">—</div></div>`).join('');
      pill.dataset.cells = want;
    }
    for (const p of ps) {
      const cell = pill.querySelector(`.cell[data-p="${p.id}"]`); if (!cell) continue;
      const svg = cell.querySelector('svg.ring'), reading = cell.querySelector('svg.reading'), activity = cell.querySelector('svg.activity'), pct = cell.querySelector('.pct'), glyph = cell.querySelector('.glyph'), wrap = cell.querySelector('.ringwrap');
      const h = ringWindow(p.snap, p.base, headlineOf(p.snap, p.base));
      let inner = `<circle cx="28" cy="28" r="22" fill="${HOLE}"/><circle cx="28" cy="28" r="25" fill="none" stroke="${TRACK}" stroke-width="5"/>`;
      wrap.classList.toggle('pressed', !!refreshing[p.id]);
      const readingInner = h && h.count == null && h.amount == null ? svgArc(25, Math.min(Math.max(meteredFraction(h.used, showRemaining), 0), 1), tone(h.used), 5) : '';
      if (reading._inner !== readingInner) { reading._inner = readingInner; reading.innerHTML = readingInner; }
      if (weeklyRing !== 'off') {
        const wk = ringWindow(p.snap, p.base, weeklyOf(p.snap, p.base));
        const taken = weeklyRing === 'inside' && workState(p.base) !== 'idle';
        if (wk && (!h || wk.id !== h.id) && !taken) {
          const r = weeklyRing === 'inside' ? 16 : 31;
          const frac = Math.min(Math.max(meteredFraction(wk.used, showRemaining), 0), 1);
          const track = weeklyRingDashed
            ? `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${TRACK}" stroke-width="2.4" stroke-dasharray="4 2" opacity="0.7"/>`
            : `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${TRACK}" stroke-width="2.4" opacity="0.7"/>`;
          const arc = weeklyRingDashed
            ? dashedArc(r, frac, tone(wk.used), 2.4, 'opacity="0.85"')
            : svgArc(r, frac, tone(wk.used), 2.4, 'opacity="0.85"');
          inner += track + arc;
        }
      }
      // The poll runs every 3s; rewriting identical SVG forced a repaint in a
      // transparent always-on-top window and made the desktop stutter.
      if (svg._inner !== inner) { svg._inner = inner; svg.innerHTML = inner; }
      {
        const ws = workState(p.base);
        const activityInner = ws === 'running' ? `<g class="arc-spin">${svgArc(19, 0.28, INK, 2.5)}</g>`
          : ws === 'attention' ? `<g class="arc-pulse"><circle cx="28" cy="28" r="19" fill="none" stroke="${WATCH}" stroke-width="2.5"/></g>`
            : '';
        if (activity._inner !== activityInner) { activity._inner = activityInner; activity.innerHTML = activityInner; }
      }
      if (p.snap.status === 'needsAuth' || p.snap.status === 'none') pct.textContent = '—';
      else if (h && h.count != null) pct.textContent = '~' + h.count;
      else if (h && h.amount != null) pct.textContent = h.amount;
      else if (h) pct.textContent = (h.derived ? '~' : '') + (showRemaining ? leftPctText(h.used) : pctText(h.used)) + '%';
      else pct.textContent = p.snap.windows.length ? '—' : '…';
      glyph.classList.toggle('dim', !!(h && h.used >= 1));
      wrap.classList.toggle('stale', staleOf(p.snap));
    }
  }

  /* ---- Card ------------------------------------------------------------- */

  const STATE_DOT = { running: INK, attention: WATCH, done: AMPLE, idle: TRACK };
  const SESSION_ROWS = 5;
  function moreRow(n) { return n > 0 ? `<div class="s-more">${ui().andMore(n)}</div>` : ''; }

  let hoverId = 'claude';

  function esc(s) { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

  function renderCard() {
    const ps = providers();
    const p = ps.find((x) => x.id === hoverId) || ps[0];
    if (!p) { card.innerHTML = ''; return; }
    const snap = p.snap;
    let html = `<div class="c-head">${glyphHtml(p, true)}<span class="c-title">${esc(ui().title(p.account ? 'Claude' : p.name))}</span></div>`;
    if (p.account) html += `<div class="c-sub c-account">${esc(p.account)}</div>`;
    if (staleOf(snap) && snap.fetched_at) html += `<div class="c-sub">${ui().updated(ago(snap.fetched_at))}</div>`;
    if (snap.status === 'needsAuth') {
      const who = {
        claude: 'Sign in to Claude Code to see usage.', codex: 'Sign in to Codex to see usage.',
        cursor: 'Sign in to Cursor to see usage.', grok: 'Run grok login to see usage.',
        copilot: 'Run gh auth login to see usage.', opencode: 'Run opencode auth login to see usage.',
        gemini: 'Sign in to Antigravity to see usage.', qoder: 'Sign in to qodercli to see usage.',
      }[p.base] || '';
      html += `<div class="c-note">${textCopy(who)}<br>${esc(textCopy(snap.note || ''))}</div>`;
    } else if (!snap.windows.length) {
      html += `<div class="c-note">${esc(textCopy(snap.note || 'Waiting for first reading…'))}</div>`;
    } else {
      if (p.base === 'claude' && snap.windows.some((w) => !claudeQuotaCurrent(snap, w)))
        html += `<div class="c-note">${esc(textCopy('Last known usage — not current.'))}</div>`;
      let group = null;
      for (const w of snap.windows) {
        if ((w.group || null) !== group) {
          if (group) html += `</div>`;
          group = w.group || null;
          if (group) html += `<div class="g-head">${esc(textCopy(group))}</div><div class="g-box">`;
        }
        if (w.count != null) {
          html += `<div class="win"><div class="w-row"><span class="w-label">${esc(textCopy(w.label))}</span></div><div class="w-used">${w.count > 0 ? '~' + w.count + ' requests today' : textCopy('no requests today')}</div></div>`;
          continue;
        }
        if (w.amount != null) {
          html += `<div class="win"><div class="w-row"><span class="w-label">${esc(textCopy(w.label))}</span></div><div class="w-used">${esc(w.amount)}</div></div>`;
          continue;
        }
        html += `<div class="win">
          <div class="w-row"><span class="w-label">${esc(textCopy(w.label))}</span><span class="w-reset">${esc(quotaResetCopy(snap, p.base, w))}</span></div>
          <div class="w-track"><div class="w-fill" style="width:${(Math.min(Math.max(meteredFraction(w.used, showRemaining), 0), 1) * 100).toFixed(0)}%;background:${tone(w.used)}"></div></div>
          <div class="w-used">${esc(usedCopy(w))}</div>
        </div>`;
      }
      if (group) html += `</div>`;
      if (snap.note) html += `<div class="c-note">${esc(textCopy(snap.note))}</div>`;
    }
    // AKRA's running tasks, in the card's own session rows. Codenotch draws live
    // sessions in exactly this block; here they are the board's tasks.
    if (akraTasks.length) {
      html += `<div class="c-sessions">`;
      for (const t of akraTasks.slice(0, SESSION_ROWS)) {
        const col = t.state === 'error' ? WATCH : t.state === 'starting' || t.state === 'running' ? INK : TRACK;
        html += `<div class="s-row"><span class="s-dot" style="background:${col}"></span>${esc(t.title || 'Task')}<span style="color:#808080;margin-left:auto">${esc(elapsed(t.startedAt))}</span></div>`;
      }
      html += moreRow(akraTasks.length - SESSION_ROWS) + `</div>`;
    }
    card.innerHTML = html;
    placeCard();
  }

  function elapsed(at) {
    if (!at) return '';
    const secs = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (secs < 60) return secs + 's';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return mins + 'm';
    return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
  }

  /* ---- Card placement --------------------------------------------------- */

  const TAIL_GAP = 10.5, TAIL_LENGTH = 28.2;
  function edgeIsVertical() { return notchEdge === 'left' || notchEdge === 'right'; }

  function placeCard() {
    if (PREVIEW) { /* still place inside the preview frame */ }
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const cell = pill.querySelector(`.cell[data-p="${hoverId}"]`) || pill;
    const cr = box(cell);
    const rr = box(cell.querySelector('.ringwrap') || cell);
    card.style.transform = 'none';
    if (edgeIsVertical()) {
      const cy = cr.top + cr.height / 2;
      const H = innerHeight, ch = card.offsetHeight || 0;
      let top = Math.round(cy - ch / 2);
      top = Math.max(8, Math.min(top, H - ch - 8));
      card.style.top = top + 'px'; card.style.left = '';
      const ry = rr.top + rr.height / 2;
      const th = tail.offsetHeight || 33, ty = Math.max(top + 16 + th / 2, Math.min(top + ch - 16 - th / 2, ry));
      tail.style.top = Math.round(ty - th / 2) + 'px'; tail.style.left = '';
    } else {
      const pr = box(pill);
      const cx = cr.left + cr.width / 2;
      const W = innerWidth, cw = card.offsetWidth || 0, ch = card.offsetHeight || 0;
      let left = Math.round(cx - cw / 2);
      left = Math.max(8, Math.min(left, W - cw - 8));
      card.style.left = left + 'px';
      const rx = rr.left + rr.width / 2;
      const tw = tail.offsetWidth || 33, tx = Math.max(left + 16 + tw / 2, Math.min(left + cw - 16 - tw / 2, rx));
      tail.style.left = Math.round(tx - tw / 2) + 'px';
      if (notchEdge === 'top') { card.style.top = Math.round(pr.bottom + TAIL_GAP + TAIL_LENGTH) + 'px'; tail.style.top = Math.round(pr.bottom + TAIL_GAP) + 'px'; }
      else { card.style.top = Math.round(pr.top - TAIL_GAP - TAIL_LENGTH - ch) + 'px'; tail.style.top = Math.round(pr.top - TAIL_GAP - TAIL_LENGTH) + 'px'; }
    }
  }

  function glideCard() {
    card.classList.add('gliding'); tail.classList.add('gliding');
    clearTimeout(glideEnd); glideEnd = setTimeout(endGlide, 400);
    requestAnimationFrame(followGlide);
  }
  function followGlide() { if (!card.classList.contains('gliding')) return; requestHot(); requestAnimationFrame(followGlide); }
  function endGlide() { clearTimeout(glideEnd); card.classList.remove('gliding'); tail.classList.remove('gliding'); requestHot(); }
  let glideEnd = null;
  let hideTimer = null;

  function showCard() {
    clearTimeout(hideTimer); clearTimeout(glideEnd);
    card.classList.remove('gliding'); tail.classList.remove('gliding');
    card.classList.add('show'); renderCard();
  }
  function hideCard() { card.classList.remove('show'); }
  function scheduleHide() { clearTimeout(hideTimer); hideTimer = setTimeout(hideCard, 250); }

  /* ---- Hover, click-through and report ---------------------------------- */

  let notchEdge = PREVIEW ? (params.get('edge') || 'right') : (settings.edge || 'right');
  document.body.dataset.edge = notchEdge;
  function applyEdge(next) {
    const edge = (next === 'left' || next === 'top' || next === 'bottom') ? next : 'right';
    if (edge === notchEdge && document.body.dataset.edge === edge) return;
    notchEdge = edge;
    document.body.dataset.edge = edge;
    if (card.classList.contains('show')) placeCard();
    requestHot();
  }

  function inRect(x, y, r, pad) { return x >= r.left - pad && y >= r.top - pad && x < r.right + pad && y < r.bottom + pad; }
  function cellAt(x, y) {
    for (const el of pill.querySelectorAll('.cell')) { if (inRect(x, y, el.getBoundingClientRect(), 6)) return el.dataset.p; }
    return null;
  }

  let orbAt = null, gripAt = null;
  function near(at, x, y) { return !!at && Math.hypot(x - at.x, y - at.y) <= at.reach; }
  const gripOut = () => hovered === 'orb' || hovered === 'grip';
  function onHandle(x, y) { return near(orbAt, x, y) ? 'orb' : (gripOut() && near(gripAt, x, y)) ? 'grip' : null; }

  function pointerInHot(x, y) {
    const p = pill.getBoundingClientRect();
    if (inRect(x, y, p, 4)) return true;
    if (orbAt && near(orbAt, x, y)) return true;
    if (gripAt && gripOut() && near(gripAt, x, y)) return true;
    if (!card.classList.contains('show')) return false;
    const c = card.getBoundingClientRect();
    if (inRect(x, y, c, 4)) return true;
    const t = tail.getBoundingClientRect();
    if (t.width && inRect(x, y, t, 2)) return true;
    const u = { left: Math.min(p.left, c.left), top: Math.min(p.top, c.top), right: Math.max(p.right, c.right), bottom: Math.max(p.bottom, c.bottom) };
    return inRect(x, y, u, 0);
  }

  const WAKE_BAND = 34;
  function inWake(x, y) {
    const r = rest.getBoundingClientRect();
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    if (notchEdge === 'left') right += WAKE_BAND;
    else if (notchEdge === 'top') bottom += WAKE_BAND;
    else if (notchEdge === 'bottom') top -= WAKE_BAND;
    else left -= WAKE_BAND;
    return x >= left && y >= top && x < right && y < bottom;
  }

  let ignoring = null;
  let pointer = { x: -1, y: -1 };
  function setIgnore(next) {
    if (PREVIEW || next === ignoring) return;
    ignoring = next;
    ipc('notch:set-ignore', next).catch(() => {});
  }
  function requestHot() {
    const hot = folded ? inWake(pointer.x, pointer.y) : pointerInHot(pointer.x, pointer.y);
    setIgnore(!hot);
  }

  /* ---- The handles ------------------------------------------------------ */

  const HANDLE_REACH = 28.5;
  let hovered = null, orbSpins = 0;
  let showPace = false;
  const grip = document.getElementById('grip'), gripDots = document.getElementById('gripDots');
  const gripBlur = grip.querySelector('feGaussianBlur');
  const [gripCore, gripNeck, ...gripDot] = gripDots.children;
  const orbGoo = document.getElementById('orbGoo'), orbCut = orbGoo.querySelector('#orbCut circle');
  let orbFillet = 38.7;
  const GRIP_DOT = 6.1, GRIP_PITCH = 9.9, GRIP_GAP = 11.9, DISC_R = 23.3, GRIP_HOT = 26.3;
  const GRIP_WIDTH = GRIP_PITCH + GRIP_DOT, GRIP_REACH = DISC_R + GRIP_GAP + GRIP_WIDTH / 2;

  function put(el, x, y, z) {
    el.style.left = (x / z - HANDLE_REACH) + 'px'; el.style.top = (y / z - HANDLE_REACH) + 'px';
    el.classList.add('placed');
    return { x, y, reach: HANDLE_REACH * z };
  }
  const away = () => (edgeIsVertical() ? [0, 1] : [1, 0]);
  function placeHandles() {
    const r = pill.getBoundingClientRect();
    if (!r.width) return false;
    const z = 1;
    const R = (parseFloat(getComputedStyle(pill).getPropertyValue('--fillet')) || 38.7) * z;
    const cs = getComputedStyle(pill), bb = (parseFloat(cs.borderBottomWidth) || 0) * z, br = (parseFloat(cs.borderRightWidth) || 0) * z;
    const far = notchEdge === 'left' ? [r.left + R, r.bottom - bb + R]
      : notchEdge === 'top' ? [r.right - br + R, r.top + R]
        : notchEdge === 'bottom' ? [r.right - br + R, r.bottom - R]
          : [r.right - R, r.bottom - bb + R];
    orbAt = put(orb, far[0], far[1], z);
    grip.style.left = (far[0] / z) + 'px'; grip.style.top = (far[1] / z) + 'px';
    grip.classList.add('placed');
    orbGoo.style.left = grip.style.left; orbGoo.style.top = grip.style.top;
    orbGoo.classList.add('placed');
    orbFillet = R / z; orbCut.setAttribute('r', (orbFillet + .5).toFixed(2));
    const [dx, dy] = away();
    gripAt = { x: far[0] + dx * GRIP_REACH * z, y: far[1] + dy * GRIP_REACH * z, reach: GRIP_HOT * z };
    return true;
  }
  function gripRect() {
    const g = gripAt;
    if (!g) return null;
    return { left: g.x - g.reach, top: g.y - g.reach, right: g.x + g.reach, bottom: g.y + g.reach };
  }
  function setHovered(which) {
    if (which === hovered) return;
    const wasOut = gripOut();
    hovered = which;
    orb.classList.toggle('hover', gripOut());
    document.body.style.cursor = which === 'grip' ? 'grab' : '';
    if (gripOut() !== wasOut) { gripTo(gripOut()); requestHot(); if (gripOut()) holdOrb(); else releaseOrb(); }
    gripHover.to = which === 'grip' ? 1 : 0;
    runGrip();
  }

  /* ---- Orb and dots motion (upstream NotchRootView) --------------------- */

  function bezier(x1, y1, x2, y2) {
    const at = (t, a, b) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
    return (x) => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let lo = 0, hi = 1, t = x;
      for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (at(t, x1, x2) < x) lo = t; else hi = t; }
      return at(t, y1, y2);
    };
  }
  const GRIP_OUT_EASE = bezier(.35, 0, .25, 1), GRIP_IN_EASE = bezier(.42, 0, 1, 1);
  function springStep(gap, velocity, elapsed, response, damping) {
    const omega = 2 * Math.PI / response; let moved = 0;
    for (let i = 0; i < 2; i++) { const dt = elapsed / 2; velocity += (omega * omega * (gap - moved) - 2 * damping * omega * velocity) * dt; moved += velocity * dt; }
    return { moved, velocity };
  }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let gripSep = 0, gripFrame = 0, gripLast = null;
  const gripHover = { v: 0, velocity: 0, to: 0 };
  let gripRun = null;
  function gripTo(out) {
    gripRun = { from: gripSep, to: out ? 1 : 0, start: performance.now() + (out ? 20 : 0), dur: out ? 420 : 200, ease: out ? GRIP_OUT_EASE : GRIP_IN_EASE };
    runGrip();
  }
  function runGrip() { if (!gripFrame) gripFrame = requestAnimationFrame(gripTick); }
  function gripTick(t) {
    gripFrame = 0;
    const elapsed = gripLast == null ? 1 / 60 : Math.min(Math.max((t - gripLast) / 1000, 0), 1 / 30);
    gripLast = t;
    const hidden = carried && handleCarry && !handleCarry.landedAt;
    let busy = !!handleCarry && !hidden;
    if (gripRun) {
      const u = still() ? 1 : Math.min(Math.max((t - gripRun.start) / gripRun.dur, 0), 1);
      gripSep = gripRun.from + (gripRun.to - gripRun.from) * gripRun.ease(u);
      if (u < 1) busy = true; else gripRun = null;
    }
    const gap = gripHover.to - gripHover.v;
    if (still() || (Math.abs(gap) < .002 && Math.abs(gripHover.velocity) < .02)) { gripHover.v = gripHover.to; gripHover.velocity = 0; }
    else { const s = springStep(gap, gripHover.velocity, elapsed, .22, .55); gripHover.v += s.moved; gripHover.velocity = s.velocity; busy = true; }
    if (arcRun) {
      const u = still() ? 1 : clamp01((t - arcRun.start) / arcRun.dur);
      arcSep = arcRun.from + (arcRun.to - arcRun.from) * arcRun.ease(u);
      if (u < 1) busy = true; else { arcSep = arcRun.to; arcRun = null; }
    }
    if (release) { if (still() || t >= release.start + release.dur) { release = null; orb.classList.remove('releasing'); } else busy = true; }
    if (!hidden) { drawGrip(); drawOrb(t); }
    if (handleCarry && handleCarry.landedAt && Date.now() - handleCarry.landedAt > HANDLE_SETTLES) endHandleCarry();
    if (busy) runGrip(); else gripLast = null;
  }
  const smooth = (x) => { const t = Math.min(Math.max(x, 0), 1); return t * t * (3 - 2 * t); };
  function gripOffsets() {
    const v = edgeIsVertical(), pts = [];
    for (const line of [-.5, .5]) for (const row of [-1, 0, 1]) { const a = line * GRIP_PITCH, c = row * GRIP_PITCH; pts.push(v ? [c, a] : [a, c]); }
    return pts;
  }
  function setCircle(el, x, y, r) { el.setAttribute('cx', x.toFixed(2)); el.setAttribute('cy', y.toFixed(2)); el.setAttribute('r', Math.max(r, 0).toFixed(2)); }
  function drawGrip() {
    if (handleCarry) { drawCarriedHandle(); return; }
    gripDots.style.opacity = '';
    const t = gripSep, [dx, dy] = away();
    gripDots.style.display = t > .01 ? '' : 'none';
    if (t <= .01) return;
    const start = DISC_R * .6, pull = GRIP_REACH * .18 * Math.sin(Math.PI * Math.min(t / .8, 1));
    const out = start + (GRIP_REACH - start) * smooth(t / .6) + pull, mx = dx * out, my = dy * out;
    const goo = 3 * (1 - smooth((t - .42) / .36)), liquid = goo > .3;
    gripDots.classList.toggle('liquid', liquid);
    if (liquid) { gripDots.setAttribute('filter', 'url(#gripGoo)'); gripBlur.setAttribute('stdDeviation', goo.toFixed(2)); }
    else gripDots.removeAttribute('filter');
    const core = liquid ? DISC_R * .55 * smooth(t / .15) : 0;
    setCircle(gripCore, dx * (DISC_R - core), dy * (DISC_R - core), core);
    const dot = GRIP_DOT / 2 * (1 + .3 * gripHover.v);
    gripOffsets().forEach(([ox, oy], i) => {
      const s = smooth((t - .32 - .015 * i) / .4);
      setCircle(gripDot[i], mx + ox * s, my + oy * s, dot * (1 + 1.9 * (1 - s)) * smooth(t / .12));
    });
    const neck = GRIP_WIDTH * .55 * (1 - smooth((t - .25) / .35));
    if (!liquid || neck <= .5) { gripNeck.setAttribute('d', ''); return; }
    const fx = dx * (DISC_R - 2), fy = dy * (DISC_R - 2), cx = (fx + mx) / 2, cy = (fy + my) / 2, px = -dy, py = dx;
    const side = (x, y, half, sign) => `${(x + px * half * sign).toFixed(2)} ${(y + py * half * sign).toFixed(2)}`;
    const base = GRIP_WIDTH * .8, top = GRIP_WIDTH * .5;
    gripNeck.setAttribute('d', `M${side(fx, fy, base / 2, 1)} Q${side(cx, cy, neck / 2, 1)} ${side(mx, my, top / 2, 1)} L${side(mx, my, top / 2, -1)} Q${side(cx, cy, neck / 2, -1)} ${side(fx, fy, base / 2, -1)} Z`);
  }

  const HANDLE_SETTLES = 500;
  let handleCarry = null;
  const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
  function handleFrame(c, now) {
    const easeOut = (x) => { const u = 1 - clamp01(x); return 1 - u * u * u; };
    const easeOutBack = (x) => { const t = clamp01(x) - 1; return 1 + 2.5 * t * t * t + 1.5 * t * t; };
    const t = (now - c.at) / 1000;
    const slide = easeOutBack((t - .12) / .36);
    let squeeze = easeOut(t / .26);
    if (c.releasedAt) squeeze *= 1 - easeOutBack((now - c.releasedAt) / 1000 / .34);
    let merged = smooth(t / .3), held = slide, dots = 1, arc = 0, gear = 1 - smooth(t / .1), grow = 0;
    if (c.landedAt) {
      const v = (now - c.landedAt) / 1000;
      if (c.fromHover) { merged *= 1 - smooth(v / .32); held *= 1 - easeOutBack(v / .36); gear = Math.max(gear, smooth((v - .16) / .16)); grow = smooth(v / .3); }
      else { dots = 1 - smooth(v / .24); arc = easeOutBack((v - .06) / .34); }
    }
    return { t, slide, squeeze, merged, held, dots, arc, gear, grow };
  }
  function drawCarriedHandle() {
    const c = handleCarry, f = handleFrame(c, Date.now()), [dx, dy] = away();
    gripDots.style.display = ''; gripDots.classList.remove('liquid'); gripDots.removeAttribute('filter');
    setCircle(gripCore, 0, 0, 0); gripNeck.setAttribute('d', '');
    const shift = c.fromHover ? GRIP_REACH * (1 - f.held) : 0;
    const scale = c.fromHover ? 1 : .4 + .6 * f.slide;
    const r = GRIP_DOT / 2 * (1 - .3 * f.squeeze) * (1 + .3 * f.grow) * scale, pitch = (1 - .18 * f.squeeze) * scale;
    gripOffsets().forEach(([ox, oy], i) => setCircle(gripDot[i], dx * shift + ox * pitch, dy * shift + oy * pitch, r));
    gripDots.style.opacity = clamp01(c.fromHover ? 1 : f.slide) * f.dots;
    const [restArc, disc, gearEl] = ['.h-rest', '.h-disc', '.h-glyph'].map((q) => orb.querySelector(q));
    orb.classList.add('carried');
    if (c.fromHover) {
      restArc.style.opacity = 0;
      const merging = f.merged > .001;
      disc.style.opacity = merging ? 0 : 1;
      gearEl.style.opacity = f.gear;
      paintOrb(merging ? discMerge(f.merged, orbFillet, ORB_STROKE, DISC_R, pocket()) : null);
    } else {
      paintOrb(null);
      const arc = c.landedAt ? clamp01(f.arc) : 1 - smooth(f.t / .2);
      const size = c.landedAt ? .6 + .4 * f.arc : 1 - .4 * smooth(f.t / .25);
      restArc.style.opacity = arc; restArc.style.transform = `rotate(var(--arc)) scale(${size})`;
      disc.style.opacity = 0; gearEl.style.opacity = 0;
    }
  }
  function beginHandleCarry(fromHover) {
    release = null; arcRun = null; arcSep = 1;
    orb.classList.remove('drawn', 'releasing');
    handleCarry = { at: Date.now(), fromHover };
    runGrip();
    return { at: handleCarry.at, fromHover, dot: GRIP_DOT, pitch: GRIP_PITCH, reach: GRIP_REACH, disc: DISC_R, stroke: ORB_STROKE };
  }
  function endHandleCarry() {
    const fromHover = handleCarry.fromHover;
    handleCarry = null;
    orb.classList.remove('carried');
    for (const el of orb.children) { el.style.opacity = ''; el.style.transform = ''; }
    paintOrb(null);
    gripRun = null; gripSep = fromHover ? 1 : 0;
    hovered = fromHover ? 'grip' : null;
    gripHover.v = gripHover.to = fromHover ? 1 : 0;
    orb.classList.toggle('hover', fromHover);
    document.body.style.cursor = fromHover ? 'grab' : '';
    drawGrip(); requestHot();
  }

  const orbInk = document.getElementById('orbInk'), orbBlur = orbGoo.querySelector('feGaussianBlur');
  const [plainInk, liquidInk] = orbInk.children, [pRing, pFill, pDisc] = plainInk.children, [lBand, lNeck, lArc, lDisc] = liquidInk.children;
  const ARC_R = 28.5, ORB_STROKE = 6.8;
  const ARC_DIVIDES = 340, ARC_RETURN = 400, ARC_QUICK = 260, TURNS_BACK = 500;
  const ARC_DIVIDE = bezier(.35, 0, .25, 1), EASE_IN_OUT = bezier(.42, 0, .58, 1), EASE_OUT = bezier(0, 0, .58, 1), RELEASE = bezier(.3, 0, .2, 1);
  let arcSep = 1, arcRun = null, arcHome = -Infinity, release = null, tuckTimer = null;
  function pocket() { const s = Math.SQRT1_2; return notchEdge === 'right' ? [s, -s] : notchEdge === 'bottom' ? [-s, s] : [-s, -s]; }
  function quarter(m, r, a, b, sx = 0, sy = 0) {
    const th = Math.atan2(m[1], m[0]) - Math.PI / 4;
    const p = (s) => `${(sx + r * Math.cos(th + s * Math.PI / 2)).toFixed(2)} ${(sy + r * Math.sin(th + s * Math.PI / 2)).toFixed(2)}`;
    return `M${p(a)} A${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${p(b)}`;
  }
  function strand(f, t, base, pinch, top) {
    const dx = t[0] - f[0], dy = t[1] - f[1], l = Math.max(Math.hypot(dx, dy), .001), px = -dy / l, py = dx / l, mid = [f[0] + dx / 2, f[1] + dy / 2];
    const side = (p, h, s) => `${(p[0] + px * h * s).toFixed(2)} ${(p[1] + py * h * s).toFixed(2)}`;
    return `M${side(f, base, 1)} Q${side(mid, pinch, 1)} ${side(t, top, 1)} L${side(t, top, -1)} Q${side(mid, pinch, -1)} ${side(f, base, -1)} Z`;
  }
  function discMerge(t, F, S, D, m) {
    t = clamp01(t);
    const goo = 5 * smooth(t / .2), at = (o) => [m[0] * (F - o), m[1] * (F - o)];
    const inside = at(-D * .75), k = smooth(t), c = [inside[0] * k, inside[1] * k], r = D * (1 - .72 * smooth((t - .2) / .8));
    const g = { goo, liquid: goo > .3, disc: [c[0], c[1], r] };
    if (!g.liquid) return g;
    const band = S * 2.4, hold = smooth(t / .22);
    g.band = { d: quarter(m, F + .5 + band / 2, 0, 1), width: band };
    if (hold > .02) g.neck = strand(at(-S), c, D * 1.1 * hold / 2, r * .8 * hold / 2, r * 1.2 * hold / 2);
    return g;
  }
  function gooArc(sep, returning, quick, F, S, m) {
    if (sep <= .001) return null;
    const rest = F - ARC_R, t = clamp01(sep), rq = returning && quick, buried = -(rest + S * 1.4);
    const goo = rq ? 0 : returning ? S * .45 * (1 + .8 * (1 - smooth((sep - .04) / .32))) * smooth((.93 - sep) / .15) * smooth(sep / .05)
      : S * .4 * smooth(sep / .15) * (1 - smooth((sep - .6) / .35));
    const slide = rq ? 0 : returning ? buried * (1 - t) + (t < .85 ? rest * 1.2 * Math.sin(Math.PI * t / .85) : 0)
      : buried * (1 - t) + (t < .8 ? rest * 2.1 * Math.sin(Math.PI * t / .8) : 0);
    const unrolled = rq ? smooth((sep - .05) / .9) : returning ? smooth((sep - .6) / .35) : smooth((sep - .52) / .43);
    let width = S * 2.3 + (S - S * 2.3) * unrolled;
    if (rq) width = S * smooth(sep / .7);
    if (returning && !quick) width *= smooth(sep / .35);
    if (width < .4) return null;
    const half = Math.max(.004, unrolled / 2), whole = unrolled >= .999;
    const g = { goo, liquid: goo > .2, arc: { d: quarter(m, ARC_R, whole ? 0 : .5 - half, whole ? 1 : .5 + half, -m[0] * slide, -m[1] * slide), width } };
    if (!g.liquid) return g;
    g.arc.width += goo * .4;
    const neck = returning ? (quick ? 0 : S * 1.1 * smooth((.94 - sep) / .1)) : S * 1.1 * (1 - smooth((sep - .2) / .5));
    if (neck > S * .18) {
      const reach = returning ? smooth((.92 - sep) / .32) : 1, out = rest + slide;
      const from = [m[0] * (F + S), m[1] * (F + S)], drop = [m[0] * (F - out), m[1] * (F - out)];
      g.neck = strand(from, [from[0] + (drop[0] - from[0]) * reach, from[1] + (drop[1] - from[1]) * reach], S * 1.3, neck / 2, S * .7);
    }
    const band = S + goo * 1.6;
    g.band = { d: quarter(m, F + .5 + band / 2, 0, 1), width: band };
    return g;
  }
  function discToArc(p, S, D, m) {
    p = clamp01(p);
    const onto = smooth(p / .55), half = Math.max(.004, .5 * smooth((p - .08) / .82)), from = 2 * D - 2;
    return { goo: 0, liquid: false, arc: { d: quarter(m, ARC_R, .5 - half, .5 + half, -m[0] * ARC_R * (1 - onto), -m[1] * ARC_R * (1 - onto)), width: from + (S - from) * smooth(p / .8) } };
  }
  function paintOrb(g) {
    if (!g) { orbInk.style.display = 'none'; return; }
    orbInk.style.display = '';
    plainInk.style.display = g.liquid ? 'none' : ''; liquidInk.style.display = g.liquid ? '' : 'none';
    const a = g.arc, d = g.disc || [0, 0, 0];
    if (!g.liquid) {
      pRing.setAttribute('d', a ? a.d : ''); pRing.setAttribute('stroke-width', a && borderThickness > 0 ? (a.width + 2 * borderThickness).toFixed(2) : '0');
      pFill.setAttribute('d', a ? a.d : ''); pFill.setAttribute('stroke-width', a ? a.width.toFixed(2) : '0');
      setCircle(pDisc, d[0], d[1], d[2] - .5);
      return;
    }
    orbBlur.setAttribute('stdDeviation', g.goo.toFixed(2));
    lArc.setAttribute('d', a ? a.d : ''); lArc.setAttribute('stroke-width', a ? (a.width + 2 * borderThickness).toFixed(2) : '0');
    lBand.setAttribute('d', g.band ? g.band.d : ''); lBand.setAttribute('stroke-width', g.band ? g.band.width.toFixed(2) : '0');
    lNeck.setAttribute('d', g.neck || '');
    setCircle(lDisc, d[0], d[1], d[2]);
  }
  function drawOrb(now) {
    if (handleCarry) return;
    let g = null, drawn = false;
    if (release) {
      const p = RELEASE(clamp01((now - release.start) / release.dur)), m = pocket();
      g = release.home ? discMerge(p, orbFillet, ORB_STROKE, DISC_R, m) : discToArc(p, ORB_STROKE, DISC_R, m);
    } else if (!gripOut() && (arcRun || arcSep < 1)) {
      g = gooArc(arcSep, !!arcRun && arcRun.returning, !!arcRun && arcRun.quick, orbFillet, ORB_STROKE, pocket());
      drawn = true;
    }
    orb.classList.toggle('drawn', drawn);
    paintOrb(g);
  }
  function arcTo(to, run) {
    arcRun = { from: arcSep, to, returning: false, quick: false, start: performance.now(), ...run };
    runGrip();
  }
  function arcOut() {
    if (arcRun ? arcRun.to === 1 : arcSep >= 1) return;
    if (performance.now() - arcHome < ARC_RETURN) arcTo(1, { returning: true, dur: 350, ease: EASE_OUT });
    else { arcSep = 0; arcTo(1, { start: performance.now() + ARC_DIVIDES, dur: 950, ease: ARC_DIVIDE }); }
  }
  function arcIn(quick) {
    if (arcRun ? arcRun.to === 0 : arcSep <= 0) return;
    arcHome = performance.now();
    arcTo(0, { returning: true, quick, dur: quick ? ARC_QUICK : ARC_RETURN, ease: EASE_IN_OUT });
  }
  function releaseOrb() {
    if (handleCarry || still()) return;
    const home = (arcRun ? arcRun.to : arcSep) < .5;
    release = { start: performance.now() + (home ? 0 : 100), dur: home ? 340 : 400, home };
    orb.classList.add('releasing');
    runGrip();
  }
  function holdOrb() { release = null; orb.classList.remove('releasing'); runGrip(); }

  /* ---- Fold on hover ---------------------------------------------------- */

  let onHover = false, fullScreen = false, folded = false, pointerIn = false, menuOpen = false, foldTimer = null;
  const FOLD_GRACE = 450;
  function foldAllowed() { return (onHover || fullScreen) && !pointerIn && !dragging && !menuOpen; }
  function setFolded(f) {
    if (f === folded) return;
    folded = f;
    if (f) { clearTimeout(hideTimer); hideCard(); arcIn(true); setHovered(null); } else arcOut();
    document.body.classList.toggle('folded', f);
    requestHot();
  }
  function unfold() { clearTimeout(foldTimer); clearTimeout(tuckTimer); setFolded(false); arcOut(); }
  function scheduleFold() {
    clearTimeout(foldTimer); clearTimeout(tuckTimer);
    if (!onHover && !fullScreen) { setFolded(false); arcOut(); return; }
    if (!foldAllowed()) { if (!folded) arcOut(); return; }
    const turnBack = gripOut() ? TURNS_BACK : release ? Math.max(0, release.start + release.dur - performance.now()) : 0;
    tuckTimer = setTimeout(() => { if (foldAllowed()) arcIn(false); }, turnBack);
    foldTimer = setTimeout(() => { if (foldAllowed()) setFolded(true); }, FOLD_GRACE + turnBack);
  }
  function applyUiFlags() { onHover = settings.visibility === 'hover' && settings.keepOpen !== true; scheduleFold(); }

  /* ---- Pointer ---------------------------------------------------------- */

  let press = null, dragging = false, dragStart = 0, dragAxis = 'x', dragLast = 0, justDragged = false;
  let hideLogged = 0;

  function beginDrag(event) {
    dragging = true;
    clearTimeout(hideTimer); hideCard();
    dragAxis = edgeIsVertical() ? 'y' : 'x';
    dragLast = dragAxis === 'y' ? event.screenY : event.screenX;
    dragStart = performance.now();
    document.body.style.cursor = 'grabbing';
    try { orb.classList.remove('hover'); } catch (_) {}
  }
  function moveDrag(event) {
    if (!dragging) return;
    const now = dragAxis === 'y' ? event.screenY : event.screenX;
    const delta = now - dragLast;
    if (!delta) return;
    dragLast = now;
    ipc('notch:drag', delta).catch(() => {});
  }
  function endDrag() {
    if (!dragging) return;
    dragging = false;
    justDragged = performance.now() - dragStart > 120;
    setTimeout(() => { justDragged = false; }, 250);
    document.body.style.cursor = '';
    ipc('notch:drag-end').catch(() => {});
    scheduleFold();
  }

  document.addEventListener('mousemove', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    moveDrag(e);
    if (folded) {
      if (inWake(e.clientX, e.clientY)) { pointerIn = true; unfold(); }
      requestHot();
      return;
    }
    pointerIn = true;
    clearTimeout(foldTimer);
    if (dragging) return;
    setHovered(onHandle(e.clientX, e.clientY));
    if (hovered) { if (card.classList.contains('show')) { clearTimeout(hideTimer); hideCard(); } requestHot(); return; }
    const hot = pointerInHot(e.clientX, e.clientY);
    if (hot) {
      clearTimeout(hideTimer);
      const id = cellAt(e.clientX, e.clientY);
      if (id && id !== hoverId) { hoverId = id; if (card.classList.contains('show')) { glideCard(); renderCard(); } }
      if (!card.classList.contains('show')) showCard();
    } else if (card.classList.contains('show')) {
      if (hideLogged++ < 5) { /* keep the console quiet */ }
      scheduleHide();
    }
    requestHot();
  });

  document.addEventListener('mouseout', (e) => {
    if (PREVIEW) return;
    if (!e.relatedTarget) {
      pointerIn = false;
      setHovered(null);
      if (card.classList.contains('show')) scheduleHide();
      setIgnore(true);
      scheduleFold();
    }
  });

  pill.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || folded) return;
    press = { x: e.clientX, y: e.clientY, id: cellAt(e.clientX, e.clientY) || hoverId, alt: e.altKey };
    if (e.altKey) { e.preventDefault(); beginDrag(e); }
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    if (dragging) { endDrag(); press = null; return; }
    if (press && !justDragged && press.id) refreshRing(press.id);
    press = null;
  });
  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (PREVIEW || dragging || !pointerInHot(e.clientX, e.clientY)) return;
    menuOpen = true;
    ipc('notch:menu').catch(() => {}).finally(() => { menuOpen = false; scheduleFold(); });
  });

  /* ---- Rings: click to refresh ----------------------------------------- */

  const PRESS_MIN = 380, PRESS_MAX = 6000;
  function refreshRing(id) {
    if (refreshing[id]) return;
    refreshing[id] = { at: Date.now(), timer: setTimeout(() => settle(id), PRESS_MAX) };
    renderRing();
    turnReading(id);
    const provider = (providers().find((p) => p.id === id) || {}).base || id;
    invoke('refresh_ring', { provider }).then((coming) => { if (!coming) settle(id); }).catch(() => settle(id));
  }
  function turnReading(id) {
    const el = pill.querySelector(`.cell[data-p="${id}"] svg.reading`);
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getAnimations().some((a) => a.playState === 'running')) return;
    el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 950, easing: 'cubic-bezier(.32,0,.14,1)' });
  }
  function settle(id) {
    const r = refreshing[id]; if (!r) return;
    clearTimeout(r.timer);
    const wait = r.at + PRESS_MIN - Date.now();
    if (wait > 0) { r.timer = setTimeout(() => settle(id), wait); return; }
    delete refreshing[id];
    renderRing();
  }

  /* ---- The orb's own events -------------------------------------------- */

  orb.addEventListener('click', (e) => {
    if (!near(orbAt, e.clientX, e.clientY)) return;
    if (PREVIEW) { try { window.parent.postMessage({ type: 'codenotch-settings' }, '*'); } catch (_) {} return; }
    orb.style.setProperty('--spins', ++orbSpins);
    pressIn(orb);
    invoke('open_settings').catch(() => {});
  });
  function pressIn(el) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ transform: 'scale(1)', easing: 'ease-out' }, { transform: 'scale(.84)', offset: .21, easing: 'cubic-bezier(.34,1.56,.64,1)' }, { transform: 'scale(1)' }], { duration: 430 });
  }
  grip.parentElement.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || hovered !== 'grip' || !near(gripAt, e.clientX, e.clientY) || dragging) return;
    e.stopPropagation(); e.preventDefault();
    beginDrag(e);
  }, true);

  /* ---- Notices ---------------------------------------------------------- */

  function notice(msg) {
    noticeEl.textContent = msg;
    noticeEl.style.cssText = 'position:absolute;left:8px;bottom:8px;right:8px;z-index:20;padding:6px 8px;border-radius:8px;background:#2b2b2e;color:#fff;font-size:11px;line-height:1.35';
    clearTimeout(noticeEl._h);
    noticeEl._h = setTimeout(() => { noticeEl.style.cssText = 'display:none'; }, 6000);
  }

  /* ---- Settings, data polling and startup ------------------------------ */

  function applySettings(next) {
    if (!next) return;
    const beforeEdge = notchEdge;
    settings = { ...settings, ...next };
    onHover = settings.visibility === 'hover' && settings.keepOpen !== true;
    applyEdge(settings.edge);
    if (settings.visibility === 'always') { folded = false; document.body.classList.remove('folded'); arcOut(); }
    if (beforeEdge !== notchEdge && card.classList.contains('show')) placeCard();
    scheduleFold();
  }

  async function bootstrap() {
    if (PREVIEW) {
      settings = { edge: params.get('edge') || 'right', visibility: 'always', keepOpen: true };
      akraProviders = DEMO_PROVIDERS;
      akraTasks = [];
      updatedAt = Date.now();
      applySettings(settings);
      document.body.classList.remove('folded');
      renderRing(); renderCard();
      return;
    }
    try {
      const [state, snap, tasks] = await Promise.all([
        ipc('notch:settings'),
        ipc('notch:providers'),
        ipc('notch:tasks'),
      ]);
      if (state && state.settings) applySettings(state.settings);
      if (snap && Array.isArray(snap.providers)) { akraProviders = snap.providers; updatedAt = snap.updatedAt || 0; }
      if (Array.isArray(tasks)) akraTasks = tasks;
    } catch (_) {}
    renderRing(); renderCard();
    if (akraProviders.length) { requestHot(); } else { setIgnore(true); }
    scheduleFold();
  }

  async function poll() {
    if (PREVIEW) return;
    // A hidden window has nothing to draw. Repainting it still cost a
    // compositor pass over the whole desktop, which is what made the pointer
    // feel slow while the notch was hidden or the screen was locked.
    if (document.visibilityState === 'hidden') return;
    try {
      const [state, snap, tasks] = await Promise.all([
        ipc('notch:settings'),
        ipc('notch:providers'),
        ipc('notch:tasks'),
      ]);
      if (state && state.settings) applySettings(state.settings);
      if (snap && Array.isArray(snap.providers)) { akraProviders = snap.providers; updatedAt = snap.updatedAt || 0; }
      if (Array.isArray(tasks)) akraTasks = tasks;
    } catch (_) {}
    renderRing();
    if (card.classList.contains('show')) renderCard();
  }

  if (PREVIEW) {
    window.addEventListener('message', (e) => {
      const data = e.data;
      if (!data || data.type !== 'codenotch-data') return;
      if (Array.isArray(data.providers)) akraProviders = data.providers;
      if (Array.isArray(data.tasks)) akraTasks = data.tasks;
      if (data.settings) applySettings(data.settings);
      updatedAt = Date.now();
      renderRing();
      if (card.classList.contains('show')) renderCard();
    });
    new MutationObserver(() => {}).observe(document.body, { attributes: true });
  }

  // Make the orb's arc appear as the notch opens, as upstream does on first paint.
  requestAnimationFrame(() => {
    if (!PREVIEW) { applyUiFlags(); }
    if (!settings.keepOpen && settings.visibility === 'hover') scheduleFold();
    else { folded = false; document.body.classList.remove('folded'); arcOut(); }
    placeHandles();
    requestHot();
  });

  loadGlyphs();
  bootstrap();
  if (!PREVIEW) {
    // Fast enough while someone is looking at it (open, or unfolded on hover),
    // slow at rest: four readings a minute do not need twelve repaints.
    let pollTimer = null;
    const nextPoll = (delay) => {
      clearTimeout(pollTimer);
      pollTimer = setTimeout(async () => {
        await poll();
        const busy = !document.body.classList.contains('folded') || card.classList.contains('show');
        nextPoll(busy ? 3000 : 10000);
      }, delay);
    };
    nextPoll(3000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') nextPoll(0); });
  }
})();
