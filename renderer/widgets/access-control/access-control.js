// renderer/widgets/access-control/access-control.js
// Owner controls for accounts on this copy of AKRA, plus the Whop checkout.
// The widget iframe has no electronAPI, so every call goes through the board
// bridge and one of the allowlisted access:* channels.

(function () {
  'use strict';

  const invoke = (...args) => window.AKRAWidgetBridge.invoke(...args);
  const root = document.getElementById('ac-root');
  const FALLBACK_PLAN = 'plan_DD01Ae0Khmy22';
  const FALLBACK_CHECKOUT = 'https://whop.com/checkout/plan_DD01Ae0Khmy22';

  const S = {
    tab: 'people',
    users: [],
    policy: { trialDays: 30 },
    billing: { planId: FALLBACK_PLAN, checkoutUrl: FALLBACK_CHECKOUT, trialDays: 30 },
    me: null,
    loading: true,
    busy: false,
    error: '',
    note: '',
  };

  function openExternal(url) {
    if (!url) return;
    try { parent.postMessage({ type: 'argon-widget:open', url: String(url) }, '*'); }
    catch (_) { try { window.open(String(url), '_blank', 'noopener'); } catch (__) {} }
  }

  const esc = (value) => String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));

  function fmtDay(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function fmtSeen(ts) {
    if (!ts) return 'never';
    const diff = Date.now() - ts;
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return 'now';
    if (minutes < 60) return minutes + 'm ago';
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + 'h ago';
    return Math.round(hours / 24) + 'd ago';
  }

  function initials(user) {
    const source = String(user.name || user.email || user.identifier || '?').trim();
    return source.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  }

  function stateChip(user) {
    if (user.role === 'owner') return '<span class="chip ok">Owner</span>';
    if (user.state === 'active') return '<span class="chip ok">Paying</span>';
    if (user.state === 'trial') return '<span class="chip trial">Trial</span>';
    if (user.state === 'expired') return '<span class="chip bad">Expired</span>';
    if (user.state === 'blocked') return '<span class="chip bad">Blocked</span>';
    if (user.state === 'revoked') return '<span class="chip bad">Revoked</span>';
    return '<span class="chip">Unknown</span>';
  }

  function actionsFor(user) {
    if (user.role === 'owner') return '<span class="ac-muted">Always on</span>';
    const key = esc(user.key || user.identifier || user.id);
    const buttons = [];
    if (user.state === 'blocked' || user.state === 'revoked') {
      buttons.push('<button class="ac-btn small" data-act="restore" data-key="' + key + '">Restore</button>');
    } else {
      if (user.plan !== 'paid') {
        buttons.push('<button class="ac-btn small" data-act="extend" data-key="' + key + '">+30 days</button>');
      }
      buttons.push('<button class="ac-btn small ac-primary" data-act="activate" data-key="' + key + '">Mark paid</button>');
      buttons.push('<button class="ac-btn small danger" data-act="block" data-key="' + key + '">Block</button>');
    }
    buttons.push('<button class="ac-btn small danger" data-act="remove" data-key="' + key + '">Remove</button>');
    return buttons.join('');
  }

  function trialCell(user) {
    if (user.role === 'owner') return '<span class="ac-muted">No limit</span>';
    if (user.plan === 'paid') return '<span class="ac-muted">Subscribed</span>';
    if (user.state === 'expired') {
      return '<div class="days">Trial ended<small><br>on ' + fmtDay(user.trialEndsAt) + '</small></div>';
    }
    return '<div class="days">' + user.daysLeft + ' of ' + user.trialDays + ' days<small><br>ends ' + fmtDay(user.trialEndsAt) + '</small></div>';
  }

  function stats() {
    const users = S.users;
    const trial = users.filter((u) => u.state === 'trial').length;
    const paid = users.filter((u) => u.state === 'active' && u.role !== 'owner').length;
    const locked = users.filter((u) => u.state === 'expired' || u.state === 'blocked' || u.state === 'revoked').length;
    return (
      '<div class="ac-stats">' +
        '<div class="ac-stat"><b>' + users.length + '</b><span>Accounts</span></div>' +
        '<div class="ac-stat"><b>' + trial + '</b><span>On trial</span></div>' +
        '<div class="ac-stat"><b>' + paid + '</b><span>Paying</span></div>' +
        '<div class="ac-stat"><b>' + locked + '</b><span>Locked</span></div>' +
      '</div>'
    );
  }

  function peopleTab() {
    const rows = S.users.map((user) => (
      '<tr>' +
        '<td><div class="who"><span class="av">' + esc(initials(user)) + '</span>' +
          '<div><b>' + esc(user.name || 'Unnamed') + '</b><span>' + esc(user.email || user.identifier || '') + '</span></div>' +
        '</div></td>' +
        '<td>' + stateChip(user) + '</td>' +
        '<td>' + trialCell(user) + '</td>' +
        '<td class="ac-muted">' + fmtSeen(user.lastSeenAt) + '</td>' +
        '<td><div class="acts">' + actionsFor(user) + '</div></td>' +
      '</tr>'
    )).join('');

    return (
      '<div class="ac-card">' +
        '<h2>Add a user</h2>' +
        '<div class="ac-add">' +
          '<input id="acName" placeholder="Name" autocomplete="off">' +
          '<input id="acEmail" placeholder="email@example.com" autocomplete="off" spellcheck="false">' +
          '<button id="acAdd" type="button">Add with ' + (S.policy.trialDays || 30) + '-day trial</button>' +
        '</div>' +
      '</div>' +
      '<div class="ac-card">' +
        '<h2>Accounts</h2>' +
        (S.users.length
          ? '<table class="ac-table"><thead><tr>' +
              '<th>User</th><th>Status</th><th>Trial</th><th>Last seen</th><th style="text-align:right">Controls</th>' +
            '</tr></thead><tbody>' + rows + '</tbody></table>'
          : '<div class="ac-empty">No accounts yet. The first account that signs in becomes the owner.</div>') +
      '</div>' +
      '<div class="ac-card">' +
        '<h2>Trial policy</h2>' +
        '<div class="ac-policy">' +
          '<input id="acTrialDays" type="number" min="1" max="365" value="' + (S.policy.trialDays || 30) + '">' +
          '<span>free days for every new account. After that the account locks until it pays.</span>' +
          '<button class="ac-btn" id="acSavePolicy" type="button">Save</button>' +
        '</div>' +
      '</div>'
    );
  }

  function billingTab() {
    const plan = S.billing && S.billing.planId ? S.billing.planId : FALLBACK_PLAN;
    const link = S.billing && S.billing.checkoutUrl ? S.billing.checkoutUrl : FALLBACK_CHECKOUT;
    const trialDays = S.policy.trialDays || 30;
    return (
      '<div class="ac-card">' +
        '<div class="ac-plan">' +
          '<div><strong>AKRA plan</strong><span>Plan ID ' + esc(plan) + ' · billed through Whop</span></div>' +
          '<span class="chip trial">' + trialDays + '-day free trial</span>' +
        '</div>' +
        '<div class="ac-checkout">' +
          '<div class="ac-pay">' +
            '<span class="ac-pay-brand">Whop</span>' +
            '<h3>Subscribe to AKRA</h3>' +
            '<p class="ac-pay-lead">Checkout is handled on Whop\u2019s secure hosted page. AKRA opens it in your browser \u2014 card details never touch this app.</p>' +
            '<ol class="ac-pay-steps">' +
              '<li><b>Start the plan.</b> Add a card on Whop\u2019s checkout page for plan <code>' + esc(plan) + '</code>.</li>' +
              '<li><b>Trial first.</b> Nothing is charged for the first ' + trialDays + ' days. Whop bills the card when the trial ends.</li>' +
              '<li><b>Unlock here.</b> After paying, press \u201cMark paid\u201d on the account row to unlock it immediately.</li>' +
            '</ol>' +
            '<button class="ac-pay-btn" type="button" data-act="open-checkout"><span>Continue to secure checkout</span><span aria-hidden="true">\u2197</span></button>' +
            '<p class="ac-pay-note">Plan <code>' + esc(plan) + '</code> · you\u2019ll return to AKRA after paying.</p>' +
          '</div>' +
        '</div>' +
        '<div class="ac-foot">' +
          '<span>Users pay here after their trial ends.</span>' +
          '<a href="' + esc(link) + '" data-act="open-checkout">Open checkout page</a>' +
        '</div>' +
      '</div>' +
      '<div class="ac-card">' +
        '<h2>How the trial works</h2>' +
        '<p class="ac-muted" style="margin:0 0 8px">1. A new account gets ' + trialDays + ' free days. No card is needed.</p>' +
        '<p class="ac-muted" style="margin:0 0 8px">2. When the days run out, AKRA locks the board and shows this checkout.</p>' +
        '<p class="ac-muted" style="margin:0 0 8px">3. The card is charged after the ' + trialDays + ' days. Turn on the free trial for this plan in the Whop dashboard too, so Whop bill the card only after the trial.</p>' +
        '<p class="ac-muted" style="margin:0">4. After a payment, press \u201cMark paid\u201d on the user row to unlock the account at once.</p>' +
      '</div>'
    );
  }

  function render() {
    if (!root) return;
    if (S.loading) {
      root.innerHTML = '<div class="ac-loading">Loading accounts…</div>';
      return;
    }

    const me = S.me;
    const isOwner = !!(me && me.role === 'owner');
    if (!isOwner) {
      root.innerHTML =
        '<div class="ac-locked">' +
          '<h2>Access &amp; Billing</h2>' +
          '<p>This widget is only available to the owner account.</p>' +
        '</div>';
      return;
    }

    root.innerHTML =
      '<div class="ac-head">' +
        '<div><h1>Access &amp; Billing</h1><p>Control who uses this AKRA app, their free trial and their plan.</p></div>' +
        '<div class="ac-tabs">' +
          '<button type="button" data-tab="people" class="' + (S.tab === 'people' ? 'on' : '') + '">People</button>' +
          '<button type="button" data-tab="billing" class="' + (S.tab === 'billing' ? 'on' : '') + '">Billing</button>' +
        '</div>' +
      '</div>' +
      (S.error ? '<div class="ac-error">' + esc(S.error) + '</div>' : '') +
      (S.note ? '<div class="ac-note">' + esc(S.note) + '</div>' : '') +
      stats() +
      (S.tab === 'billing' ? billingTab() : peopleTab());
  }

  async function load() {
    S.error = '';
    try {
      const me = await invoke('access:me');
      if (me && me.ok && me.user) S.me = me.user;
      const isOwner = !!(S.me && S.me.role === 'owner');
      if (isOwner) {
        const list = await invoke('access:list');
        if (list && list.ok) {
          S.users = Array.isArray(list.users) ? list.users : [];
          S.policy = list.policy || S.policy;
          S.billing = list.billing || S.billing;
        } else if (list && list.error) {
          S.error = list.error;
        }
      }
    } catch (error) {
      S.error = (error && error.message) || 'Could not load accounts';
    }
    S.loading = false;
  }

  async function act(action, key) {
    if (S.busy) return;
    if (action === 'remove' && !window.confirm('Remove this user? They lose access at the next sign-in.')) return;
    S.busy = true;
    S.error = '';
    S.note = '';
    try {
      const result = action === 'remove'
        ? await invoke('access:remove', { key })
        : await invoke('access:update', { key, action });
      if (!result || !result.ok) {
        S.error = (result && result.error) || 'Could not update the user';
      } else {
        S.note = action === 'remove' ? 'User removed.' : 'Saved.';
      }
      await load();
    } catch (error) {
      S.error = (error && error.message) || 'Could not update the user';
    }
    S.busy = false;
    render();
  }

  root.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-tab]');
    if (tab) {
      S.tab = tab.dataset.tab;
      S.note = '';
      render();
      return;
    }
    const action = event.target.closest('[data-act]');
    if (action) {
      if (action.dataset.act === 'open-checkout') {
        event.preventDefault();
        openExternal((S.billing && S.billing.checkoutUrl) || FALLBACK_CHECKOUT);
        return;
      }
      act(action.dataset.act, action.dataset.key);
      return;
    }
    if (event.target.id === 'acAdd') {
      const name = (document.getElementById('acName') || {}).value || '';
      const email = (document.getElementById('acEmail') || {}).value || '';
      if (!email.trim()) { S.error = 'Enter an email for the new user.'; render(); return; }
      S.busy = true;
      S.error = '';
      invoke('access:add', { name: name.trim(), email: email.trim() })
        .then(async (result) => {
          if (!result || !result.ok) S.error = (result && result.error) || 'Could not add the user';
          else S.note = 'User added. Their trial starts now.';
          await load();
          S.busy = false;
          render();
        })
        .catch(async (error) => {
          S.error = error && error.message ? error.message : 'Could not add the user';
          S.busy = false;
          render();
        });
      return;
    }
    if (event.target.id === 'acSavePolicy') {
      const input = document.getElementById('acTrialDays');
      const days = Number(input && input.value) || 30;
      invoke('access:policy', { trialDays: days })
        .then((result) => {
          if (result && result.ok) {
            S.policy = result.policy || S.policy;
            S.note = 'New accounts get ' + S.policy.trialDays + ' free days.';
          } else {
            S.error = (result && result.error) || 'Could not save the policy';
          }
          render();
        })
        .catch((error) => {
          S.error = error && error.message ? error.message : 'Could not save the policy';
          render();
        });
    }
  });

  render();
  load().then(() => {
    render();
    try { parent.postMessage({ type: 'argon-widget:ready', title: 'Access & Billing' }, '*'); } catch (_) {}
  });
})();
