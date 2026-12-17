// renderer/widgets/unified/unified.js
// One widget for messages and feeds, in the style of the Relay app.
// The inbox reads one local database that holds email, social DMs, comments
// and mentions, so a Bluesky reply sits next to a Gmail thread.

(function () {
  'use strict';

  const api = (channel, ...args) => window.AKRAWidgetBridge.invoke(channel, ...args);

  const state = {
    view: 'inbox',
    accounts: [],
    social: [],
    platformMeta: [],
    stats: [],
    accountFilter: '',
    platformFilter: '',
    messages: [],
    selectedId: null,
    feeds: [],
    feedFilter: '',
    items: [],
    query: '',
    busy: false,
    addOpen: false,
  };

  const $ = (id) => document.getElementById(id);

  // Mail server settings and where to get the app password for each provider.
  const MAIL_PRESETS = {
    gmail: {
      label: 'Gmail / Google Workspace',
      host: 'imap.gmail.com', port: 993, secure: true,
      smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true,
      helpUrl: 'https://myaccount.google.com/apppasswords',
      helpText: 'Turn on 2-Step Verification, then create an App password. Use the 16-letter app password here.',
    },
    icloud: {
      label: 'iCloud Mail',
      host: 'imap.mail.me.com', port: 993, secure: true,
      smtpHost: 'smtp.mail.me.com', smtpPort: 587, smtpSecure: false,
      helpUrl: 'https://account.apple.com/account/manage',
      helpText: 'Create an app-specific password in Apple Account → Sign-In & Security → App-Specific Passwords.',
    },
    outlook: {
      label: 'Outlook / Microsoft 365',
      host: 'outlook.office365.com', port: 993, secure: true,
      smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false,
      helpUrl: 'https://account.live.com/proofs/AppPassword',
      helpText: 'Microsoft 365 needs OAuth. Outlook.com accounts can use an app password.',
    },
    yahoo: {
      label: 'Yahoo Mail',
      host: 'imap.mail.yahoo.com', port: 993, secure: true,
      smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, smtpSecure: true,
      helpUrl: 'https://login.yahoo.com/account/security',
      helpText: 'Generate an app password in Yahoo Account Security.',
    },
    custom: {
      label: 'Other (IMAP / SMTP)',
      host: '', port: 993, secure: true,
      smtpHost: '', smtpPort: 465, smtpSecure: true,
      helpUrl: '',
      helpText: 'Ask your mail host for its IMAP and SMTP server names.',
    },
  };

  // Help pages for the keys each social platform needs.
  const SOCIAL_HELP = {
    bluesky: { url: 'https://bsky.app/settings/app-passwords', text: 'Create a Bluesky app password' },
    facebook: { url: 'https://developers.facebook.com/docs/pages-api/getting-started', text: 'Get a Facebook Page access token' },
    instagram: { url: 'https://developers.facebook.com/docs/instagram-api/getting-started', text: 'Get an Instagram access token' },
    threads: { url: 'https://developers.facebook.com/docs/threads/get-started', text: 'Get a Threads access token' },
    linkedin: { url: 'https://learn.microsoft.com/en-us/linkedin/marketing/', text: 'Get a LinkedIn access token' },
    youtube: { url: 'https://developers.google.com/youtube/v3/getting-started', text: 'Get a YouTube API key' },
  };

  // Ready-to-add feeds so a new user can test the Feed tab in one click.
  const FEED_PRESETS = [
    { title: 'Hacker News', url: 'https://hnrss.org/frontpage' },
    { title: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
    { title: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
    { title: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
    { title: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
    { title: 'The Guardian', url: 'https://www.theguardian.com/world/rss' },
    { title: 'NASA', url: 'https://www.nasa.gov/feed/' },
  ];

  function openLink(url) {
    if (!url) return;
    api('orbit:open-external', url).catch(() => {});
  }

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value;
        else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
        else node.setAttribute(key, value);
      }
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach((child) => {
        if (child === null || child === undefined) return;
        node.append(child.nodeType ? child : document.createTextNode(String(child)));
      });
    }
    return node;
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff)) return '';
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return 'now';
    if (minutes < 60) return minutes + 'm';
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + 'h';
    return Math.round(hours / 24) + 'd';
  }

  function initials(name, fallback) {
    const source = String(name || fallback || '?').trim();
    const parts = source.split(/[\s@._-]+/).filter(Boolean);
    return (parts[0] || '?').slice(0, 1) + (parts[1] ? parts[1].slice(0, 1) : '');
  }

  function platformInfo(id) {
    return state.platformMeta.find((entry) => entry.id === id) || null;
  }

  function platformLabel(id) {
    if (id === 'email') return 'Email';
    const info = platformInfo(id);
    return info ? info.label : id;
  }

  function platformShort(id) {
    if (id === 'email') return '@';
    const info = platformInfo(id);
    return info ? info.short : '·';
  }

  function setStatus(message, isError) {
    const node = $('status');
    node.textContent = message || '';
    node.className = 'status' + (isError ? ' err' : '');
  }

  function setSyncNote(text) {
    $('syncNote').textContent = text;
  }

  // ---------------- inbox ----------------

  async function loadInbox() {
    const [accounts, social, platforms, stats, list] = await Promise.all([
      api('inbox:accounts').catch((error) => ({ ok: false, error: error.message })),
      api('social:accounts').catch((error) => ({ ok: false, error: error.message })),
      api('social:platforms').catch(() => ({ ok: false })),
      api('unified:stats').catch((error) => ({ ok: false, error: error.message })),
      api('unified:list', {
        accountId: state.accountFilter,
        platform: state.platformFilter,
        query: state.query,
        limit: 300,
      }).catch((error) => ({ ok: false, error: error.message })),
    ]);

    state.accounts = (accounts && accounts.ok && accounts.accounts) || [];
    state.social = (social && social.ok && social.accounts) || [];
    state.platformMeta = (platforms && platforms.ok && platforms.platforms) || [];
    state.stats = (stats && stats.ok && stats.platforms) || [];

    if (!list || !list.ok) {
      setStatus((list && list.error) || 'Could not read the inbox', true);
      state.messages = [];
    } else {
      state.messages = list.messages || [];
      if (!state.messages.some((message) => message.id === state.selectedId)) {
        state.selectedId = state.messages.length ? state.messages[0].id : null;
      }
      if (stats && stats.ok) setSyncNote(storageNote(stats.backend));
    }
    renderAccounts();
    renderPlatforms();
    renderMessages();
    renderConversation();
  }

  function storageNote(backend) {
    const social = state.social.length;
    const mail = state.accounts.length;
    const where = backend === 'sqlite' ? 'local SQLite' : 'local file';
    return mail + ' mail · ' + social + ' social · ' + where;
  }

  function renderAccounts() {
    const box = $('accounts');
    box.textContent = '';
    const entries = [
      ...state.accounts.map((account) => ({
        id: account.id,
        label: account.label || account.email,
        kind: 'email',
        canDelete: false,
      })),
      ...state.social.map((account) => ({
        id: account.id,
        label: account.label || account.platformLabel,
        kind: 'social',
        canDelete: true,
        error: account.error,
      })),
    ];
    if (!entries.length) {
      box.append(el('span', { class: 'title', text: 'No account yet' }));
      return;
    }
    entries.forEach((entry) => {
      const pill = el('button', {
        class: 'pill' + (entry.id === state.accountFilter ? ' on' : ''),
        text: entry.label,
        title: entry.error ? 'Last error: ' + entry.error : entry.kind === 'email' ? 'Mail account' : 'Social account',
      });
      pill.addEventListener('click', () => {
        state.accountFilter = state.accountFilter === entry.id ? '' : entry.id;
        loadInbox();
      });
      box.append(pill);
    });
  }

  function renderPlatforms() {
    const box = $('platforms');
    box.textContent = '';
    if (!state.stats.length) return;
    const total = state.stats.reduce((sum, entry) => sum + entry.total, 0);
    const all = el('button', {
      class: 'chip' + (state.platformFilter === '' ? ' on' : ''),
      text: 'All ' + total,
    });
    all.addEventListener('click', () => {
      state.platformFilter = '';
      loadInbox();
    });
    box.append(all);
    state.stats
      .slice()
      .sort((a, b) => b.total - a.total)
      .forEach((entry) => {
        const chip = el('button', {
          class: 'chip' + (state.platformFilter === entry.platform ? ' on' : ''),
          text: platformLabel(entry.platform) + ' ' + entry.total,
        });
        if (entry.unread) chip.append(el('span', { class: 'unread', text: String(entry.unread) }));
        chip.addEventListener('click', () => {
          state.platformFilter = state.platformFilter === entry.platform ? '' : entry.platform;
          loadInbox();
        });
        box.append(chip);
      });
  }

  function renderMessages() {
    const box = $('messages');
    box.textContent = '';
    const unread = state.stats.reduce((sum, entry) => sum + entry.unread, 0);
    $('unreadCount').textContent = unread ? String(unread) : '';
    if (!state.messages.length) {
      const hasAccounts = state.accounts.length || state.social.length;
      const guideBtn = el('button', { class: 'btn primary', text: hasAccounts ? 'Sync now' : 'Open setup guide' });
      guideBtn.addEventListener('click', () => {
        if (hasAccounts) syncInbox();
        else setView('setup');
      });
      box.append(
        el('div', { class: 'empty' }, [
          el('strong', { text: hasAccounts ? 'No messages here' : 'No inbox yet' }),
          hasAccounts ? 'Press Sync to fetch mail and social messages.' : 'Follow the 3 steps in the setup guide. It takes about two minutes.',
          guideBtn,
        ]),
      );
      return;
    }
    state.messages.forEach((message) => {
      const row = el('div', { class: 'row' + (message.id === state.selectedId ? ' on' : '') }, [
        el('div', { class: 'avatar badge-' + message.platform, text: platformShort(message.platform) }),
        el('div', { class: 'body' }, [
          el('div', { class: 'who' }, [
            message.unread ? el('span', { class: 'dot' }) : null,
            el('span', { class: 'name', text: message.author || message.handle || 'Unknown' }),
            el('span', { class: 'when', text: timeAgo(message.date) }),
          ]),
          el('div', { class: 'subject', text: message.subject || '(no subject)' }),
          el('div', { class: 'snippet', text: message.snippet || '' }),
        ]),
      ]);
      row.addEventListener('click', () => selectMessage(message));
      box.append(row);
    });
  }

  async function selectMessage(message) {
    state.selectedId = message.id;
    renderMessages();
    renderConversation();
    if (!message.unread) return;
    message.unread = false;
    try {
      await api('unified:mark-read', message.id, true);
      if (message.platform === 'email' && message.raw && message.raw.uid) {
        await api('inbox:mark-read', message.accountId, message.raw.uid);
      }
      const entry = state.stats.find((item) => item.platform === message.platform);
      if (entry && entry.unread > 0) entry.unread -= 1;
      renderPlatforms();
    } catch (_) {}
  }

  function canReplyTo(message) {
    if (message.platform === 'email') return true;
    const account = state.social.find((entry) => entry.id === message.accountId);
    return Boolean(account && account.canReply);
  }

  function renderConversation() {
    const pane = $('conversation');
    pane.textContent = '';
    const message = state.messages.find((item) => item.id === state.selectedId);
    if (!message) {
      pane.append(
        el('div', { class: 'empty' }, [
          el('strong', { text: 'Pick a message' }),
          'Email, social DMs, comments and mentions all land here.',
          el('button', { class: 'btn primary add-open', text: 'Connect a social account' }),
        ]),
      );
      pane.querySelector('.add-open').addEventListener('click', openAddAccount);
      return;
    }

    const who = [message.author || message.handle, message.handle && message.author !== message.handle ? message.handle : '']
      .filter(Boolean)
      .join(' · ');
    pane.append(
      el('div', { class: 'mail-head' }, [
        el('div', { class: 'head-line' }, [
          el('h2', { text: message.subject || '(no subject)' }),
          el('span', { class: 'tag tag-' + message.platform, text: platformLabel(message.platform) }),
        ]),
        el('div', {
          class: 'meta',
          text: [who, message.date ? new Date(message.date).toLocaleString() : ''].filter(Boolean).join(' · '),
        }),
      ]),
      el('div', { class: 'scroll' }, [
        el('div', { class: 'mail-body', text: message.text || message.snippet || '(empty message)' }),
        message.url
          ? el('button', {
              class: 'btn open-link',
              text: 'Open on ' + platformLabel(message.platform),
              onclick: () => api('orbit:open-external', message.url),
            })
          : null,
      ]),
    );

    if (!canReplyTo(message)) {
      pane.append(
        el('div', { class: 'composer note' }, [
          'This platform does not take replies from the app. Answer it on ' + platformLabel(message.platform) + '.',
        ]),
      );
      return;
    }

    const reply = el('textarea', { placeholder: 'Write a reply…' });
    const send = el('button', { class: 'btn primary', text: 'Send' });
    send.addEventListener('click', async () => {
      const text = reply.value.trim();
      if (!text || state.busy) return;
      state.busy = true;
      send.disabled = true;
      setStatus('Sending…');
      let result;
      try {
        result =
          message.platform === 'email'
            ? await api('inbox:send', {
                accountId: message.accountId,
                to: message.handle,
                subject: 'Re: ' + (message.subject || ''),
                text,
              })
            : await api('social:reply', { messageId: message.id, text });
      } catch (error) {
        result = { ok: false, error: error.message };
      }
      state.busy = false;
      send.disabled = false;
      if (!result || !result.ok) {
        setStatus((result && result.error) || 'Could not send the reply', true);
        return;
      }
      reply.value = '';
      setStatus('Reply sent');
    });
    pane.append(el('div', { class: 'composer' }, [reply, send]));
  }

  async function syncInbox() {
    if (!state.accounts.length && !state.social.length) {
      setStatus('Add an account first', true);
      return;
    }
    setStatus('Syncing…');
    const errors = [];
    for (const account of state.accounts) {
      try {
        const result = await api('inbox:sync', account.id, { limit: 30 });
        if (!result || !result.ok) errors.push(result && result.error ? result.error : account.label);
      } catch (error) {
        errors.push(error.message);
      }
    }
    if (state.social.length) {
      try {
        const result = await api('social:sync-all');
        if (!result || !result.ok) errors.push(result && result.error ? result.error : 'Social sync');
        else (result.errors || []).forEach((entry) => errors.push(entry.platform + ': ' + entry.error));
      } catch (error) {
        errors.push(error.message);
      }
    }
    setSyncNote('Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    await loadInbox();
    setStatus(errors.length ? errors.slice(0, 2).join(' · ') : 'Up to date', errors.length > 0);
  }

  // ---------------- add a social account ----------------

  function openAddAccount() {
    state.addOpen = true;
    renderConversation();
    const pane = $('conversation');
    pane.textContent = '';
    const platforms = state.platformMeta;
    const picker = el('select', { id: 'acctPlatform' });
    platforms.forEach((entry) => picker.append(el('option', { value: entry.id, text: entry.label })));
    const label = el('input', { id: 'acctLabel', placeholder: 'Name in the inbox (optional)' });
    const handle = el('input', { id: 'acctHandle', placeholder: 'Bluesky handle' });
    const target = el('input', { id: 'acctTarget', placeholder: 'Account or page id' });
    const secret = el('input', { id: 'acctSecret', type: 'password', placeholder: 'App password or token' });
    const targetFieldLabel = el('span', { text: 'Account id' });
    const secretFieldLabel = el('span', { text: 'Key' });
    const handleRow = el('label', { class: 'field' }, [el('span', { text: 'Handle' }), handle]);

    function syncFields() {
      const info = platformInfo(picker.value) || {};
      handleRow.style.display = picker.value === 'bluesky' ? '' : 'none';
      targetFieldLabel.textContent = info.targetLabel || 'Account id';
      secretFieldLabel.textContent = info.secretLabel || 'Key';
      target.placeholder = info.targetLabel || 'Account id';
      secret.placeholder = info.secretLabel || 'Key';
      handle.placeholder = info.handleLabel || 'Handle';
    }
    picker.addEventListener('change', syncFields);
    syncFields();

    const save = el('button', { class: 'btn primary', text: 'Connect' });
    save.addEventListener('click', async () => {
      save.disabled = true;
      setStatus('Connecting…');
      let result;
      try {
        result = await api('social:add-account', {
          platform: picker.value,
          label: label.value.trim(),
          handle: handle.value.trim(),
          targetId: target.value.trim(),
          secret: secret.value,
        });
      } catch (error) {
        result = { ok: false, error: error.message };
      }
      save.disabled = false;
      if (!result || !result.ok) {
        setStatus((result && result.error) || 'Could not connect that account', true);
        return;
      }
      state.addOpen = false;
      setStatus('Connected ' + (result.account ? result.account.label : 'the account'));
      await syncInbox();
    });
    const cancel = el('button', { class: 'btn', text: 'Cancel' });
    cancel.addEventListener('click', () => {
      state.addOpen = false;
      renderConversation();
    });

    const list = el('div', { class: 'connected' });
    state.social.forEach((account) => {
      const remove = el('button', { class: 'btn ghost', text: 'Remove' });
      remove.addEventListener('click', async () => {
        await api('social:remove-account', account.id);
        if (state.accountFilter === account.id) state.accountFilter = '';
        await loadInbox();
        openAddAccount();
      });
      list.append(
        el('div', { class: 'connected-row' }, [
          el('div', { class: 'avatar badge-' + account.platform, text: platformShort(account.platform) }),
          el('div', { class: 'body' }, [
            el('div', { class: 'name', text: account.label }),
            el('div', { class: 'snippet', text: account.error || platformLabel(account.platform) }),
          ]),
          remove,
        ]),
      );
    });

    const help = SOCIAL_HELP[picker.value] || null;
    const helpBtn = el('button', {
      class: 'btn link-btn',
      text: help ? help.text + ' ↗' : 'Platform docs ↗',
    });
    helpBtn.addEventListener('click', () => {
      const current = SOCIAL_HELP[picker.value];
      if (current) openLink(current.url);
    });

    pane.append(
      el('div', { class: 'scroll add-panel' }, [
        el('h2', { text: 'Connect a social account' }),
        el('p', {
          class: 'hint',
          text: 'The app reads DMs, comments and mentions through the platform’s official API. Keys stay in the vault.',
        }),
        el('label', { class: 'field' }, [el('span', { text: 'Platform' }), picker]),
        helpBtn,
        el('label', { class: 'field' }, [el('span', { text: 'Label' }), label]),
        handleRow,
        el('label', { class: 'field' }, [targetFieldLabel, target]),
        el('label', { class: 'field' }, [secretFieldLabel, secret]),
        el('div', { class: 'row-actions' }, [save, cancel]),
        state.social.length ? el('h3', { text: 'Connected' }) : null,
        list,
      ]),
    );
    pane.querySelector('input')?.focus();
  }

  // ---------------- feed ----------------

  async function loadFeeds() {
    let result;
    try {
      result = await api('feed:list');
    } catch (error) {
      setStatus(error.message || 'Could not load feeds', true);
      return;
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Could not load feeds', true);
      return;
    }
    state.feeds = result.feeds || [];
    if (state.feedFilter && !state.feeds.some((feed) => feed.id === state.feedFilter)) {
      state.feedFilter = '';
    }
    renderChips();
    await loadItems();
  }

  function renderChips() {
    const box = $('chips');
    box.textContent = '';
    const all = el('button', { class: 'chip' + (state.feedFilter === '' ? ' on' : ''), text: 'All feeds' });
    all.addEventListener('click', async () => {
      state.feedFilter = '';
      renderChips();
      await loadItems();
    });
    box.append(all);
    state.feeds.forEach((feed) => {
      const chip = el('button', {
        class: 'chip' + (state.feedFilter === feed.id ? ' on' : ''),
        title: feed.error ? 'Last error: ' + feed.error : feed.url,
      }, [feed.title || feed.url]);
      chip.addEventListener('click', async () => {
        state.feedFilter = feed.id;
        renderChips();
        await loadItems();
      });
      const remove = el('span', { class: 'x', text: '×', title: 'Remove feed' });
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        await api('feed:remove', feed.id);
        await loadFeeds();
      });
      chip.append(remove);
      box.append(chip);
    });
  }

  async function loadItems() {
    let result;
    try {
      result = await api('feed:items', { feedId: state.feedFilter, limit: 200 });
    } catch (error) {
      setStatus(error.message || 'Could not load items', true);
      return;
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Could not load items', true);
      return;
    }
    state.items = result.items || [];
    renderItems();
  }

  function renderItems() {
    const box = $('items');
    box.textContent = '';
    const query = state.query.trim().toLowerCase();
    const items = query
      ? state.items.filter((item) =>
          [item.title, item.summary, item.author].filter(Boolean).join(' ').toLowerCase().includes(query),
        )
      : state.items;
    if (!items.length) {
      box.append(
        el('div', { class: 'empty' }, [
          el('strong', { text: state.feeds.length ? 'Nothing here yet' : 'No feeds yet' }),
          state.feeds.length ? 'Press Refresh to pull the latest posts.' : 'Paste a feed URL above to start.',
        ]),
      );
      return;
    }
    const grid = el('div', { class: 'feed-grid' });
    items.forEach((item) => {
      const card = el('div', { class: 'post' }, [
        item.image
          ? el('img', { src: item.image, alt: '', loading: 'lazy' })
          : el('div', { class: 'noimg' }),
        el('div', { class: 'copy' }, [
          el('h3', { text: item.title || 'Untitled' }),
          el('p', { text: item.summary || '' }),
          el('div', {
            class: 'src',
            text: [item.author, timeAgo(item.published)].filter(Boolean).join(' · '),
          }),
        ]),
      ]);
      if (item.link) {
        card.addEventListener('click', () => api('orbit:open-external', item.link));
      }
      grid.append(card);
    });
    box.append(grid);
  }

  async function refreshFeeds() {
    if (!state.feeds.length) {
      setStatus('Add a feed first', true);
      return;
    }
    setStatus('Refreshing…');
    let result;
    try {
      result = await api('feed:refresh', state.feedFilter || undefined);
    } catch (error) {
      result = { ok: false, error: error.message };
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Refresh failed', true);
      return;
    }
    const failed = (result.summary || []).filter((entry) => !entry.ok);
    setStatus(failed.length ? failed.length + ' feed(s) failed' : 'Up to date', failed.length > 0);
    setSyncNote('Refreshed ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    await loadFeeds();
  }

  async function addFeed() {
    const input = $('feedUrl');
    const url = input.value.trim();
    if (!url) return;
    setStatus('Adding…');
    let result;
    try {
      result = await api('feed:add', { url });
    } catch (error) {
      result = { ok: false, error: error.message };
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Could not add that feed', true);
      return;
    }
    input.value = '';
    await api('feed:refresh', result.feed.id);
    setStatus('Feed added');
    await loadFeeds();
  }

  // ---------------- setup guide ----------------

  // Step 1 form: connect a mail account with server settings filled in.
  function buildMailForm(onDone) {
    const box = el('div', { class: 'guide-form' });
    const provider = el('select', { id: 'mailProvider' });
    Object.keys(MAIL_PRESETS).forEach((key) => {
      provider.append(el('option', { value: key, text: MAIL_PRESETS[key].label }));
    });
    const email = el('input', { id: 'mailEmail', type: 'email', placeholder: 'you@example.com' });
    const password = el('input', { id: 'mailPassword', type: 'password', placeholder: 'App password' });
    const host = el('input', { id: 'mailHost', placeholder: 'imap.example.com' });
    const port = el('input', { id: 'mailPort', type: 'number', placeholder: '993' });
    const smtpHost = el('input', { id: 'mailSmtpHost', placeholder: 'smtp.example.com' });
    const smtpPort = el('input', { id: 'mailSmtpPort', type: 'number', placeholder: '465' });
    const label = el('input', { id: 'mailLabel', placeholder: 'Work (optional)' });
    const helpText = el('p', { class: 'hint' });
    const helpBtn = el('button', { class: 'btn link-btn', text: '' });
    const serverFields = el('div', { class: 'mail-fields' }, [
      el('label', { class: 'field' }, [el('span', { text: 'IMAP server' }), host]),
      el('label', { class: 'field' }, [el('span', { text: 'IMAP port' }), port]),
      el('label', { class: 'field' }, [el('span', { text: 'SMTP server' }), smtpHost]),
      el('label', { class: 'field' }, [el('span', { text: 'SMTP port' }), smtpPort]),
    ]);

    function applyPreset() {
      const preset = MAIL_PRESETS[provider.value] || MAIL_PRESETS.custom;
      host.value = preset.host;
      port.value = preset.port;
      smtpHost.value = preset.smtpHost;
      smtpPort.value = preset.smtpPort;
      helpText.textContent = preset.helpText;
      helpBtn.style.display = preset.helpUrl ? '' : 'none';
      helpBtn.textContent = 'Open help page ↗';
      serverFields.style.display = provider.value === 'custom' ? '' : 'none';
    }
    provider.addEventListener('change', applyPreset);
    applyPreset();
    helpBtn.addEventListener('click', () => {
      const preset = MAIL_PRESETS[provider.value];
      if (preset && preset.helpUrl) openLink(preset.helpUrl);
    });

    const save = el('button', { class: 'btn primary', text: 'Connect mail' });
    save.addEventListener('click', async () => {
      const address = email.value.trim();
      const secret = password.value;
      if (!address || !address.includes('@')) { setStatus('Enter your email address', true); return; }
      if (!secret) { setStatus('Enter the app password', true); return; }
      const preset = MAIL_PRESETS[provider.value] || MAIL_PRESETS.custom;
      const imapHost = (provider.value === 'custom' ? host.value : preset.host) || preset.host;
      const smtp = (provider.value === 'custom' ? smtpHost.value : preset.smtpHost) || preset.smtpHost || imapHost;
      if (!imapHost) { setStatus('Enter the IMAP server', true); return; }
      save.disabled = true;
      setStatus('Connecting mail…');
      let result;
      try {
        result = await api('inbox:add-account', {
          email: address,
          label: label.value.trim() || address,
          password: secret,
          host: imapHost,
          port: Number(provider.value === 'custom' ? port.value : preset.port) || 993,
          secure: provider.value === 'custom' ? true : preset.secure,
          smtpHost: smtp,
          smtpPort: Number(provider.value === 'custom' ? smtpPort.value : preset.smtpPort) || 465,
          smtpSecure: provider.value === 'custom' ? true : preset.smtpSecure,
        });
      } catch (error) {
        result = { ok: false, error: error.message };
      }
      save.disabled = false;
      if (!result || !result.ok) {
        setStatus((result && result.error) || 'Could not add that mail account', true);
        return;
      }
      setStatus('Mail account added. Syncing the inbox…');
      state.accountFilter = '';
      if (onDone) onDone();
    });

    box.append(
      el('label', { class: 'field' }, [el('span', { text: 'Mail provider' }), provider]),
      el('label', { class: 'field' }, [el('span', { text: 'Email address' }), email]),
      el('label', { class: 'field' }, [el('span', { text: 'App password' }), password]),
      el('label', { class: 'field' }, [el('span', { text: 'Account name' }), label]),
      helpText,
      helpBtn,
      serverFields,
      el('div', { class: 'row-actions' }, [save]),
    );
    return box;
  }

  async function renderSetup() {
    const pane = $('setup');
    pane.textContent = '';
    const goInbox = () => { setView('inbox'); syncInbox(); };
    pane.append(
      el('div', { class: 'guide-head' }, [
        el('h2', { text: 'Set up Unified in 3 steps' }),
        el('p', {
          class: 'hint',
          text: 'Connect one or more sources. Everything lands in one inbox. Keys stay in the vault on this Mac.',
        }),
      ]),
    );

    // Step 1: mail
    const mailDone = state.accounts.length > 0;
    const step1 = el('section', { class: 'guide-step' + (mailDone ? ' done' : '') }, [
      el('div', { class: 'step-head' }, [
        el('span', { class: 'guide-num', text: mailDone ? '✓' : '1' }),
        el('div', {}, [
          el('strong', { text: 'Connect your email' }),
          el('p', { class: 'hint', text: 'Read mail over IMAP and send replies over SMTP. Use an app password, not your main password.' }),
        ]),
      ]),
    ]);
    state.accounts.forEach((account) => {
      const remove = el('button', { class: 'btn ghost', text: 'Remove' });
      remove.addEventListener('click', async () => {
        await api('inbox:remove-account', account.id).catch(() => {});
        await loadInbox();
        renderSetup();
      });
      step1.append(el('div', { class: 'connected-row' }, [
        el('div', { class: 'avatar badge-email', text: '@' }),
        el('div', { class: 'body' }, [
          el('div', { class: 'name', text: account.label || account.email }),
          el('div', { class: 'snippet', text: account.email + ' · ' + account.host }),
        ]),
        remove,
      ]));
    });
    step1.append(buildMailForm(async () => {
      await loadInbox();
      renderSetup();
      await syncInbox();
    }));
    pane.append(step1);

    // Step 2: social
    const socialDone = state.social.length > 0;
    const step2 = el('section', { class: 'guide-step' + (socialDone ? ' done' : '') }, [
      el('div', { class: 'step-head' }, [
        el('span', { class: 'guide-num', text: socialDone ? '✓' : '2' }),
        el('div', {}, [
          el('strong', { text: 'Connect a social account' }),
          el('p', { class: 'hint', text: 'Bluesky DMs, comments and mentions work right away. Other platforms need a developer key.' }),
        ]),
      ]),
    ]);
    const socialBtn = el('button', { class: 'btn primary', text: socialDone ? 'Manage social accounts' : 'Connect a social account' });
    socialBtn.addEventListener('click', () => {
      setView('inbox');
      openAddAccount();
    });
    step2.append(el('div', { class: 'row-actions' }, [socialBtn]));
    Object.keys(SOCIAL_HELP).forEach((key) => {
      const link = el('button', { class: 'btn link-btn', text: SOCIAL_HELP[key].text + ' ↗' });
      link.addEventListener('click', () => openLink(SOCIAL_HELP[key].url));
      step2.append(el('div', { class: 'guide-link-row' }, [link]));
    });
    pane.append(step2);

    // Step 3: feeds
    const feedDone = state.feeds.length > 0;
    const step3 = el('section', { class: 'guide-step' + (feedDone ? ' done' : '') }, [
      el('div', { class: 'step-head' }, [
        el('span', { class: 'guide-num', text: feedDone ? '✓' : '3' }),
        el('div', {}, [
          el('strong', { text: 'Add a feed' }),
          el('p', { class: 'hint', text: 'Paste any RSS, Atom or JSON feed link. Pick one below to start in one click.' }),
        ]),
      ]),
    ]);
    const presets = el('div', { class: 'preset-grid' });
    FEED_PRESETS.forEach((preset) => {
      const added = state.feeds.some((feed) => feed.url === preset.url);
      const chip = el('button', { class: 'preset' + (added ? ' on' : ''), text: added ? preset.title + ' ✓' : '+ ' + preset.title });
      chip.addEventListener('click', async () => {
        if (added) return;
        setStatus('Adding ' + preset.title + '…');
        try {
          const res = await api('feed:add', { url: preset.url, title: preset.title });
          if (!res || !res.ok) { setStatus((res && res.error) || 'Could not add that feed', true); return; }
          await api('feed:refresh', res.feed.id).catch(() => {});
          setStatus(preset.title + ' added');
        } catch (error) {
          setStatus(error.message || 'Could not add that feed', true);
          return;
        }
        await loadFeeds();
        renderSetup();
      });
      presets.append(chip);
    });
    const customUrl = el('input', { id: 'guideFeedUrl', type: 'url', placeholder: 'https://example.com/feed.xml' });
    const addCustom = el('button', { class: 'btn', text: 'Add feed' });
    addCustom.addEventListener('click', async () => {
      const url = customUrl.value.trim();
      if (!url) return;
      setStatus('Adding feed…');
      try {
        const res = await api('feed:add', { url });
        if (!res || !res.ok) { setStatus((res && res.error) || 'Could not add that feed', true); return; }
        await api('feed:refresh', res.feed.id).catch(() => {});
      } catch (error) {
        setStatus(error.message || 'Could not add that feed', true);
        return;
      }
      setStatus('Feed added');
      await loadFeeds();
      renderSetup();
    });
    step3.append(
      presets,
      el('div', { class: 'guide-inline' }, [customUrl, addCustom]),
      el('p', { class: 'hint', text: 'YouTube: use the channel feed link https://www.youtube.com/feeds/videos.xml?channel_id=CHANNEL_ID' }),
    );
    pane.append(step3);

    const finish = el('button', { class: 'btn primary', text: 'Sync everything now' });
    finish.addEventListener('click', async () => {
      await syncInbox();
      await refreshFeeds();
      setView('inbox');
    });
    pane.append(el('div', { class: 'guide-foot' }, [finish]));
  }

  // ---------------- shell ----------------

  function setView(view) {
    state.view = view;
    document.querySelectorAll('.seg button').forEach((button) => {
      button.classList.toggle('on', button.dataset.view === view);
    });
    $('view-inbox').classList.toggle('on', view === 'inbox');
    $('view-feed').classList.toggle('on', view === 'feed');
    $('view-setup').classList.toggle('on', view === 'setup');
    setStatus('');
    if (view === 'inbox') loadInbox();
    else if (view === 'setup') loadInbox().then(renderSetup);
    else loadFeeds();
  }

  function build() {
    const app = $('app');
    app.textContent = '';

    const inboxTab = el('button', { class: 'on', 'data-view': 'inbox' }, [
      el('span', { text: 'Inbox' }),
      el('span', { class: 'count', id: 'unreadCount' }),
    ]);
    const feedTab = el('button', { 'data-view': 'feed' }, [el('span', { text: 'Feed' })]);
    const setupTab = el('button', { 'data-view': 'setup' }, [el('span', { text: 'Setup' })]);
    inboxTab.addEventListener('click', () => setView('inbox'));
    feedTab.addEventListener('click', () => setView('feed'));
    setupTab.addEventListener('click', () => setView('setup'));

    const search = el('input', { class: 'search', id: 'search', placeholder: 'Search all' });
    search.addEventListener('input', () => {
      state.query = search.value;
      if (state.view === 'inbox') loadInbox();
      else renderItems();
    });

    const refresh = el('button', { class: 'icon-btn', id: 'refresh', title: 'Refresh' }, ['↻']);
    refresh.addEventListener('click', () => {
      if (state.view === 'inbox') syncInbox();
      else refreshFeeds();
    });

    app.append(
      el('header', { class: 'top' }, [
        el('div', { class: 'brand' }, [
          el('div', { class: 'mark', text: 'U' }),
          el('div', {}, [
            el('h1', { text: 'Unified' }),
            el('p', { id: 'syncNote', text: 'Messages and feeds in one place' }),
          ]),
        ]),
        el('div', { class: 'seg' }, [inboxTab, feedTab, setupTab]),
        el('div', { class: 'spacer' }),
        search,
        refresh,
      ]),
      el('main', {}, [
        el('section', { class: 'view on', id: 'view-inbox' }, [
          el('div', { class: 'pane list-pane' }, [
            el('div', { class: 'pane-head' }, [
              el('span', { class: 'title', text: 'Messages' }),
              el('div', { class: 'spacer' }),
              el('button', { class: 'btn', id: 'sync', text: 'Sync' }),
              el('button', { class: 'btn', id: 'markAll', text: 'Mark all read', title: 'Mark every message as read' }),
              el('button', { class: 'btn', id: 'setupOpen', text: 'Setup', title: 'Open the setup guide' }),
              el('button', { class: 'btn', id: 'addAccount', text: '＋', title: 'Connect a social account' }),
            ]),
            !state.addOpen
              ? el('div', { class: 'pane-head accounts', id: 'accounts' })
              : el('div', { class: 'pane-head accounts', id: 'accounts', hidden: '' }),
            el('div', { class: 'chips inner', id: 'platforms' }),
            el('div', { class: 'scroll', id: 'messages' }),
          ]),
          el('div', { class: 'pane detail-pane', id: 'conversation' }),
        ]),
        el('section', { class: 'view', id: 'view-feed' }, [
          el('div', { class: 'pane detail-pane' }, [
            el('div', { class: 'pane-head' }, [
              el('span', { class: 'title', text: 'Feed' }),
              el('div', { class: 'spacer' }),
              el('button', { class: 'btn', id: 'feedRefresh', text: 'Refresh' }),
            ]),
            el('div', { class: 'feed-add' }, [
              el('input', { id: 'feedUrl', type: 'url', placeholder: 'https://rsshub.app/youtube/user/@handle' }),
              el('button', { class: 'btn primary', id: 'feedAdd', text: 'Add' }),
            ]),
            el('div', { class: 'chips', id: 'chips' }),
            el('div', { class: 'scroll', id: 'items' }),
          ]),
        ]),
        el('section', { class: 'view', id: 'view-setup' }, [
          el('div', { class: 'pane detail-pane' }, [
            el('div', { class: 'scroll', id: 'setup' }),
          ]),
        ]),
      ]),
      el('div', { class: 'status', id: 'status' }),
    );
    $('markAll').addEventListener('click', async () => {
      await api('unified:mark-all-read', '').catch(() => {});
      await loadInbox();
      setStatus('All messages marked read');
    });
    $('setupOpen').addEventListener('click', () => setView('setup'));

    $('sync').addEventListener('click', syncInbox);
    $('addAccount').addEventListener('click', openAddAccount);
    $('feedRefresh').addEventListener('click', refreshFeeds);
    $('feedAdd').addEventListener('click', addFeed);
    $('feedUrl').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') addFeed();
    });
  }

  build();
  renderMessages();
  renderConversation();
  renderChips();
  renderItems();
  setView('inbox');
  try {
    parent.postMessage({ type: 'argon-widget:ready', title: 'Unified' }, '*');
  } catch (_) {}
})();
