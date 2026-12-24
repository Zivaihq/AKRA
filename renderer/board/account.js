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
    // Keep the generated password: without this every sync made a new one.
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account)); } catch (_) {}
    return wallet;
  }

  /* ---------- widget hand-off ---------- */
  let lastSyncKey = '';

  function syncWidgets(force) {
    const account = current();
    if (!account) {
      lastSyncKey = '';
      return;
    }
    const wallet = walletFor(account);
    // Post only when the account data changed, or when a frame just loaded
    // and missed the earlier message. This stops the 2.5 s rebuild loop.
    const key = JSON.stringify([
      account.id, account.name, account.role, account.status,
      wallet.username, wallet.password, wallet.email, wallet.firstName, wallet.lastName,
    ]);
    if (!force && key === lastSyncKey) return;
    lastSyncKey = key;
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
      if (frame.id === 'celesteFrame') return;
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
    document.querySelectorAll('[data-w-frame].native-w-frame').forEach((frame) => {
      try { if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'argon-account', account }, '*'); } catch (_) {}
    });
  }

  setInterval(() => syncWidgets(false), 10000);
  document.addEventListener('load', (event) => {
    if (event.target && event.target.tagName === 'IFRAME') syncWidgets(true);
  }, true);
  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'argon-auth-ok') syncWidgets(false);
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
    document.querySelectorAll('#world > .obj:not(.obj-note)').forEach((el) => {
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
    lastSyncKey = '';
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
    document.querySelectorAll('[data-w-frame].native-w-frame').forEach((frame) => {
      try { if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'argon-account', account: null }, '*'); } catch (_) {}
    });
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
