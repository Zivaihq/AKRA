/* ============================================================
   ACCOUNT: one identity for the whole app
   Sign-in lives in the typing bar drawer. Until an account exists,
   every canvas widget wears a cover that opens that drawer.
   ============================================================ */
(() => {
  'use strict';

  const ACCOUNT_KEY = 'argon:account:v1';
  const ACCOUNTS_KEY = 'argon:accounts:v1';
  const WALLET_ORIGIN = 'http://localhost:3100';

  const $ = (id) => document.getElementById(id);

  function barFrame() {
    return document.getElementById('typingBar');
  }

  function postToBar(message) {
    const frame = barFrame();
    if (!frame || !frame.contentWindow) return;
    try { frame.contentWindow.postMessage(message, '*'); } catch (_) {}
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) { return fallback; }
  }

  function accountsIndex() {
    const value = readJSON(ACCOUNTS_KEY, {});
    return value && typeof value === 'object' ? value : {};
  }

  function current() {
    const account = readJSON(ACCOUNT_KEY, null);
    return account && account.id ? account : null;
  }

  function randomPassword() {
    const bytes = new Uint8Array(18);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    return Array.from(bytes, (b) => (b % 36).toString(36)).join('') + 'Aa1!';
  }

  function shortHash(text) {
    let h = 7;
    const value = String(text || '');
    for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) >>> 0;
    return h.toString(36).slice(-4).padStart(4, '0');
  }

  function titleCase(text) {
    return String(text || '').replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
  }

  function classify(raw) {
    const value = String(raw || '').trim();
    if (!value) return null;
    if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value)) {
      return { kind: 'email', identifier: value.toLowerCase(), email: value.toLowerCase() };
    }
    const phone = value.replace(/[\s().-]/g, '');
    if (/^\+?\d{7,15}$/.test(phone)) return { kind: 'phone', identifier: phone, phone };
    const social = value.match(/^(?:@|(?:instagram|x|twitter|linkedin|github|tiktok|threads|facebook):?\/?@?)([a-z0-9_.-]{1,39})$/i);
    if (social) return { kind: 'social', identifier: '@' + social[1].toLowerCase(), handle: '@' + social[1].toLowerCase() };
    if (/^[a-z0-9][a-z0-9_.-]{1,39}$/i.test(value)) {
      return { kind: 'social', identifier: '@' + value.toLowerCase(), handle: '@' + value.toLowerCase() };
    }
    return null;
  }

  function deriveName(pending) {
    if (pending.kind === 'email') return titleCase(pending.email.split('@')[0]) || 'AKRA User';
    if (pending.kind === 'social') return titleCase(pending.handle.replace(/^@/, '')) || 'AKRA User';
    return 'AKRA User';
  }

  function walletFor(account) {
    if (account.wallet && account.wallet.username && account.wallet.password) return account.wallet;
    const seed = (account.email || account.phone || account.identifier || account.name || 'akra')
      .toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 11) || 'akra';
    const username = ('argon_' + seed + '_' + shortHash(account.identifier || account.id)).slice(0, 20);
    const email = account.email || (account.phone
      ? 'phone' + account.phone.replace(/\D/g, '') + '@argon.local'
      : seed + '@argon.local');
    const name = String(account.name || 'AKRA User').trim() || 'AKRA User';
    const parts = name.split(/\s+/);
    const wallet = {
      username,
      password: randomPassword(),
      email,
      firstName: (parts[0] || 'AKRA').slice(0, 50),
      lastName: (parts.slice(1).join(' ') || 'AKRA').slice(0, 50) || 'AKRA',
    };
    if (wallet.firstName.length < 3) wallet.firstName = 'AKRA';
    if (wallet.lastName.length < 3) wallet.lastName = 'AKRA';
    account.wallet = wallet;
    return wallet;
  }

  /* ---------- widget hand-off ---------- */
  function syncWidgets() {
    const account = current();
    if (!account) return;
    const wallet = walletFor(account);
    const walletPayload = {
      type: 'argon-auth',
      username: wallet.username,
      password: wallet.password,
      email: wallet.email,
      firstName: wallet.firstName,
      lastName: wallet.lastName,
      name: account.name,
    };
    document.querySelectorAll('iframe').forEach((frame) => {
      let origin = '';
      try {
        const parsed = new URL(frame.src);
        if (parsed.port === '3100' || parsed.port === '5199') origin = parsed.origin;
      } catch (_) { return; }
      try {
        frame.contentWindow.postMessage(origin === WALLET_ORIGIN ? walletPayload : { type: 'argon-account', account }, origin);
      } catch (_) {}
    });
    const celeste = $('celesteFrame');
    if (celeste && celeste.contentWindow) {
      try { celeste.contentWindow.postMessage({ type: 'argon-account', account }, '*'); } catch (_) {}
    }
  }

  setInterval(syncWidgets, 2500);
  document.addEventListener('load', (event) => {
    if (event.target && event.target.tagName === 'IFRAME') syncWidgets();
  }, true);
  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'argon-auth-ok') syncWidgets();
  });

  /* ---------- covers on every other widget ---------- */
  const LOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';

  function openSignIn() {
    postToBar({ type: 'tb-open-drawer', auth: true });
  }

  function coverFor(el) {
    const title = el.dataset.title || el.getAttribute('aria-label') || 'this widget';
    const cover = document.createElement('div');
    cover.className = 'auth-cover';
    cover.dataset.authCover = '1';
    cover.innerHTML =
      '<div class="auth-cover-card">' +
        '<div class="auth-cover-lock">' + LOCK_SVG + '</div>' +
        '<strong>Sign in to open ' + String(title).replace(/[<>&"]/g, '') + '</strong>' +
        '<span>Sign in once from the bar drawer — it unlocks every widget.</span>' +
        '<button type="button">Open sign-in</button>' +
      '</div>';
    cover.addEventListener('pointerdown', (event) => { event.stopPropagation(); });
    cover.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openSignIn();
    });
    return cover;
  }

  function applyCovers() {
    // Browser previews and Playwright have no Electron bridge; hide the
    // sign-in wall rather than blocking the board with unclickable covers.
    if (!window.electronAPI) {
      document.querySelectorAll('[data-auth-cover]').forEach((cover) => cover.remove());
      return;
    }
    if (current()) {
      document.querySelectorAll('[data-auth-cover]').forEach((cover) => {
        cover.classList.add('is-gone');
        setTimeout(() => cover.remove(), 420);
      });
      return;
    }
    document.querySelectorAll('#world > .obj:not(#hero):not(.obj-note)').forEach((el) => {
      if (el.querySelector(':scope > [data-auth-cover]')) return;
      el.appendChild(coverFor(el));
    });
  }

  if (document.body && typeof MutationObserver === 'function') {
    let coverTimer = 0;
    new MutationObserver(() => {
      clearTimeout(coverTimer);
      coverTimer = setTimeout(applyCovers, 120);
    }).observe(document.getElementById('world') || document.body, { childList: true, subtree: true });
  }

  /* ---------- account state ---------- */
  function markSignedIn() {
    applyCovers();
    const account = current();
    window.dispatchEvent(new CustomEvent('argon:account-ready', { detail: account }));
    syncWidgets();
  }

  function setAccount(account) {
    walletFor(account);
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
    const index = accountsIndex();
    index[account.key || account.identifier] = account;
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(index));
    window.dispatchEvent(new CustomEvent('argon:account', { detail: account }));
    markSignedIn();
  }

  function signOut() {
    localStorage.removeItem(ACCOUNT_KEY);
    // Sign the wallet out too, and let Celeste drop its greeting. Both live in
    // iframes on other origins, so a message is the only way to reach them.
    document.querySelectorAll('iframe').forEach((frame) => {
      try {
        const parsed = new URL(frame.src);
        if (parsed.port === '3100') {
          frame.contentWindow.postMessage({ type: 'argon-signout' }, parsed.origin);
        }
      } catch (_) { /* ignore frames we cannot parse */ }
    });
    const celeste = $('celesteFrame');
    if (celeste && celeste.contentWindow) {
      try { celeste.contentWindow.postMessage({ type: 'argon-account', account: null }, '*'); } catch (_) {}
    }
    window.dispatchEvent(new CustomEvent('argon:account', { detail: null }));
    applyCovers();
  }

  /* ---------- sign in / create from the drawer ---------- */
  async function submitIdentifier(raw, extras) {
    const info = extras && typeof extras === 'object' ? extras : {};
    const parsed = classify(raw);
    if (!parsed) {
      return { ok: false, error: 'Enter an email, a phone number with a country code, or an @handle.' };
    }
    let verdict = null;
    try {
      verdict = await window.electronAPI.invoke('access:status', parsed.identifier);
      if (verdict && verdict.known && verdict.status === 'revoked') {
        return { ok: false, error: 'Access to AKRA was removed for this account. Contact the owner.' };
      }
    } catch (_) { /* registry unavailable: keep local sign-in working */ }

    let account = accountsIndex()[parsed.identifier];
    if (!account || !account.id) {
      account = {
        id: 'acct_' + Date.now().toString(36) + '_' + shortHash(parsed.identifier + Math.random()),
        key: parsed.identifier,
        identifier: parsed.identifier,
        kind: parsed.kind,
        email: parsed.email || '',
        phone: parsed.phone || '',
        name: info.name || deriveName(parsed),
        socials: parsed.kind === 'social' ? { primary: parsed.handle } : {},
        contacts: Array.isArray(info.contacts) ? info.contacts : [],
        primaryChannel: info.primaryChannel || '',
        provider: '',
        createdAt: Date.now(),
      };
    }
    if (info.name) account.name = info.name;
    if (Array.isArray(info.contacts) && info.contacts.length) account.contacts = info.contacts;
    if (info.primaryChannel) account.primaryChannel = info.primaryChannel;
    if (verdict && verdict.owner === parsed.identifier) account.role = 'owner';
    try {
      const record = await window.electronAPI.invoke('access:record', account);
      if (record && record.revoked) {
        return { ok: false, error: record.error || 'Access to AKRA was removed for this account. Contact the owner.' };
      }
      if (record && record.ok && record.user) {
        if (record.user.status === 'revoked') {
          return { ok: false, error: 'Access to AKRA was removed for this account. Contact the owner.' };
        }
        account.role = record.user.role;
        account.status = record.user.status;
      }
    } catch (_) { /* sign-in still works if the registry cannot be written */ }
    setAccount(account);
    checkTrialGate();
    return { ok: true, account: current() };
  }

  async function postAccessList() {
    try {
      const [list, status] = await Promise.all([
        window.electronAPI.invoke('access:list'),
        window.electronAPI.invoke('access:sync-status'),
      ]);
      postToBar({
        type: 'access-list',
        ok: !!(list && list.ok),
        owner: list ? list.owner : null,
        users: list && Array.isArray(list.users) ? list.users : [],
        sheet: status && status.sheet ? status.sheet : (list ? list.sheet : null),
      });
    } catch (err) {
      postToBar({ type: 'access-list', ok: false, error: String(err && err.message || err) });
    }
  }

  window.addEventListener('message', (event) => {
    const frame = barFrame();
    if (!frame || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (!data) return;
    if (data.type === 'tb-auth-submit') {
      submitIdentifier(data.identifier, {
        name: data.name,
        contacts: data.contacts,
        primaryChannel: data.primaryChannel,
      })
        .then((result) => {
          postToBar({ type: 'auth-result', ok: !!result.ok, error: result.error || '' });
        })
        .catch((err) => {
          postToBar({ type: 'auth-result', ok: false, error: String(err && err.message || err) });
        });
      return;
    }
    if (data.type === 'tb-access-list') {
      postAccessList();
      return;
    }
    if (data.type === 'tb-access-status') {
      window.electronAPI.invoke('access:set-status', {
        key: data.key,
        status: data.status,
        by: (current() || {}).key || '',
      }).then((result) => {
        if (!result || !result.ok) {
          postToBar({ type: 'access-error', error: (result && result.error) || 'Could not update access.' });
        }
        postAccessList();
      }).catch((err) => {
        postToBar({ type: 'access-error', error: String(err && err.message || err) });
      });
      return;
    }
    if (data.type === 'tb-access-sync') {
      window.electronAPI.invoke('access:sync-now')
        .then(() => postAccessList())
        .catch((err) => postToBar({ type: 'access-error', error: String(err && err.message || err) }));
    }
  });

  window.__argonAuth = {
    current,
    signOut,
    syncWidgets,
    open: openSignIn,
  };

  /* ---------- trial gate ---------- */
  // An account with no paid plan sees the checkout in place of the board once
  // its free days are over. The owner account never sees this gate.
  const TRIAL_CHECKOUT_PLAN = 'plan_DD01Ae0Khmy22';
  const TRIAL_CHECKOUT_URL = 'https://whop.com/checkout/plan_DD01Ae0Khmy22';
  let trialGateCss = false;
  let trialCheckoutLoader = false;

  function trialGateStyles() {
    if (trialGateCss) return;
    trialGateCss = true;
    const style = document.createElement('style');
    style.id = 'akraTrialGateStyles';
    style.textContent = [
      '#akraTrialGate{position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;padding:24px;background:rgba(10,10,12,.72);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif}',
      '#akraTrialGate.on{display:flex}',
      '#akraTrialGate .tg-card{width:min(520px,100%);max-height:calc(100vh - 48px);overflow:auto;background:#111114;color:#f5f5f7;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:24px;box-shadow:0 30px 90px rgba(0,0,0,.6)}',
      '#akraTrialGate .tg-badge{display:inline-block;font-size:10px;font-weight:800;letter-spacing:.14em;color:#d9ff6a;border:1px solid rgba(217,255,106,.35);border-radius:999px;padding:3px 9px;margin-bottom:12px}',
      '#akraTrialGate h2{margin:0 0 7px;font-size:20px;letter-spacing:-.02em}',
      '#akraTrialGate p{margin:0 0 14px;color:#a1a1aa;font-size:13px;line-height:1.5}',
      '#akraTrialGate .tg-checkout{border:1px solid rgba(255,255,255,.12);border-radius:12px;overflow:hidden;background:#fff}',
      '#akraTrialGate .tg-checkout>div{min-height:330px}',
      '#akraTrialGate .tg-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;font-size:12px}',
      '#akraTrialGate .tg-foot a{color:#d9ff6a}',
      '#akraTrialGate button{border:0;border-radius:8px;font-weight:650;cursor:pointer}',
      '#akraTrialGate #trialGateCheck{height:32px;padding:0 12px;background:#d9ff6a;color:#111}',
      '#akraTrialGate .tg-note{margin-top:10px;font-size:11.5px;color:#fbbf24;min-height:14px}',
      '#akraTrialGate .tg-switch{margin-top:14px;background:transparent;color:#a1a1aa;text-decoration:underline;font-size:11.5px;padding:0}',
      '#akraTrialGate .tg-offline{display:grid;place-items:center;min-height:330px;color:#71717a;font-size:12px}',
      '#akraTrialGate .tg-checkout iframe{display:block;width:100%;border:0}',
    ].join('\n');
    document.head.appendChild(style);
  }

  function trialGateEl() {
    let gate = document.getElementById('akraTrialGate');
    if (gate) return gate;
    trialGateStyles();
    gate = document.createElement('div');
    gate.id = 'akraTrialGate';
    gate.setAttribute('role', 'dialog');
    gate.setAttribute('aria-modal', 'true');
    gate.innerHTML = [
      '<div class="tg-card">',
      '  <div class="tg-badge">AKRA</div>',
      '  <h2 id="trialGateTitle">Your free trial has ended</h2>',
      '  <p id="trialGateCopy">Subscribe to keep your boards, widgets and agent. All your work stays on this Mac.</p>',
      '  <div class="tg-checkout" id="trialGateCheckout"></div>',
      '  <div class="tg-foot">',
      '    <button type="button" id="trialGateCheck">I have paid — check again</button>',
      '    <a href="' + TRIAL_CHECKOUT_URL + '" target="_blank" rel="noreferrer">Open checkout page</a>',
      '  </div>',
      '  <div class="tg-note" id="trialGateNote"></div>',
      '  <button type="button" class="tg-switch" id="trialGateSwitch">Switch account</button>',
      '</div>',
    ].join('');
    document.body.appendChild(gate);
    const check = gate.querySelector('#trialGateCheck');
    if (check) check.addEventListener('click', () => checkTrialGate(true));
    const swap = gate.querySelector('#trialGateSwitch');
    if (swap) {
      swap.addEventListener('click', () => {
        hideTrialGate();
        signOut();
        openSignIn();
      });
    }
    return gate;
  }

  function mountTrialCheckout() {
    const box = document.getElementById('trialGateCheckout');
    if (!box || box.dataset.mounted === '1') return;
    box.dataset.mounted = '1';
    box.innerHTML = '';
    const mount = document.createElement('div');
    mount.setAttribute('data-whop-checkout-plan-id', TRIAL_CHECKOUT_PLAN);
    mount.setAttribute('data-whop-checkout-theme', 'light');
    mount.setAttribute('data-whop-checkout-skip-redirect', 'true');
    const append = () => box.appendChild(mount);
    if (trialCheckoutLoader) { append(); return; }
    trialCheckoutLoader = true;
    const script = document.createElement('script');
    script.src = 'https://js.whop.com/static/checkout/loader.js';
    script.async = true;
    script.onload = append;
    script.onerror = () => {
      box.innerHTML = '<div class="tg-offline">The checkout could not load. Use “Open checkout page”.</div>';
    };
    document.head.appendChild(script);
  }

  function showTrialGate(verdict) {
    const gate = trialGateEl();
    gate.classList.add('on');
    const title = document.getElementById('trialGateTitle');
    const copy = document.getElementById('trialGateCopy');
    const days = verdict && verdict.trialDays ? verdict.trialDays : 30;
    if (verdict && verdict.state === 'blocked') {
      if (title) title.textContent = 'This account is blocked';
      if (copy) copy.textContent = 'The owner stopped access for this account. Subscribe with another account or contact the owner.';
    } else {
      if (title) title.textContent = 'Your free trial has ended';
      if (copy) copy.textContent = 'Your ' + days + '-day free trial is over. Subscribe to keep your boards, widgets and agent. All your work stays on this Mac.';
    }
    mountTrialCheckout();
  }

  function hideTrialGate() {
    const gate = document.getElementById('akraTrialGate');
    if (gate) gate.classList.remove('on');
  }

  async function checkTrialGate(showNote) {
    const account = current();
    if (!account || !window.electronAPI || typeof window.electronAPI.invoke !== 'function') {
      hideTrialGate();
      return;
    }
    const key = account.key || account.identifier;
    if (!key) return;
    let verdict = null;
    try {
      verdict = await window.electronAPI.invoke('access:status', key);
    } catch (_) {
      return;
    }
    if (!verdict || !verdict.known) return;
    if (verdict.state === 'expired' || verdict.state === 'blocked') {
      showTrialGate(verdict);
      if (showNote) {
        const note = document.getElementById('trialGateNote');
        if (note) note.textContent = 'No active plan found yet. A payment can take a minute to arrive.';
      }
    } else {
      hideTrialGate();
    }
  }

  window.addEventListener('focus', () => {
    const gate = document.getElementById('akraTrialGate');
    if (gate && gate.classList.contains('on')) checkTrialGate();
  });

  /* ---------- start ---------- */
  applyCovers();

  async function checkAccessOnStart() {
    const account = current();
    if (!account || !window.electronAPI || typeof window.electronAPI.invoke !== 'function') return;
    try {
      const record = await window.electronAPI.invoke('access:touch', account);
      if (record && record.ok && record.user) {
        if (record.user.status === 'revoked') {
          signOut();
          postToBar({ type: 'auth-result', ok: false, error: 'Access to AKRA was removed for this account. Contact the owner.' });
          openSignIn();
          return;
        }
        account.role = record.user.role;
        account.status = record.user.status;
        localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
        window.dispatchEvent(new CustomEvent('argon:account', { detail: account }));
        syncWidgets();
        checkTrialGate();
      }
    } catch (_) { /* local sign-in is the fallback */ }
  }

  if (current()) {
    markSignedIn();
    checkAccessOnStart();
  } else {
    // The sign-in lives in the drawer now: open it once the bar is ready.
    [900, 2400, 4200].forEach((delay) => setTimeout(() => {
      if (!current()) openSignIn();
    }, delay));
  }
})();
