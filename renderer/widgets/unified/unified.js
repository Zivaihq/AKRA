// renderer/widgets/unified/unified.js
// One widget for messages and feeds, in the style of the Relay app.
// It talks to the board through the shared widget bridge.

(function () {
  'use strict';

  const api = (channel, ...args) => window.AKRAWidgetBridge.invoke(channel, ...args);

  const state = {
    view: 'inbox',
    accounts: [],
    accountId: '',
    messages: [],
    selectedUid: null,
    feeds: [],
    feedFilter: '',
    items: [],
    query: '',
    busy: false,
  };

  const $ = (id) => document.getElementById(id);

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

  function setStatus(message, isError) {
    const node = $('status');
    node.textContent = message || '';
    node.className = 'status' + (isError ? ' err' : '');
  }

  function setSyncNote(text) {
    $('syncNote').textContent = text;
  }

  // ---------------- inbox ----------------

  async function loadAccounts() {
    let result;
    try {
      result = await api('inbox:accounts');
    } catch (error) {
      setStatus(error.message || 'Could not reach the inbox', true);
      return;
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Could not load accounts', true);
      return;
    }
    state.accounts = result.accounts || [];
    if (!state.accounts.some((account) => account.id === state.accountId)) {
      state.accountId = state.accounts.length ? state.accounts[0].id : '';
    }
    renderAccounts();
    if (state.accountId) await loadMessages();
    else {
      state.messages = [];
      renderMessages();
    }
  }

  function renderAccounts() {
    const box = $('accounts');
    box.textContent = '';
    if (!state.accounts.length) {
      box.append(el('span', { class: 'title', text: 'No account' }));
      return;
    }
    state.accounts.forEach((account) => {
      const pill = el('button', {
        class: 'pill' + (account.id === state.accountId ? ' on' : ''),
        text: account.label || account.email,
        title: account.email + ' · ' + account.host,
      });
      pill.addEventListener('click', async () => {
        state.accountId = account.id;
        state.selectedUid = null;
        renderAccounts();
        await loadMessages();
      });
      box.append(pill);
    });
  }

  async function loadMessages() {
    if (!state.accountId) return;
    let result;
    try {
      result = await api('inbox:messages', state.accountId);
    } catch (error) {
      setStatus(error.message || 'Could not read messages', true);
      return;
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Could not read messages', true);
      return;
    }
    state.messages = result.messages || [];
    if (!state.messages.some((message) => message.uid === state.selectedUid)) {
      state.selectedUid = state.messages.length ? state.messages[0].uid : null;
    }
    renderMessages();
    renderConversation();
  }

  function visibleMessages() {
    const query = state.query.trim().toLowerCase();
    if (!query) return state.messages;
    return state.messages.filter((message) => {
      const haystack = [
        message.subject,
        message.snippet,
        message.text,
        message.from && message.from.name,
        message.from && message.from.address,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderMessages() {
    const box = $('messages');
    box.textContent = '';
    const unread = state.messages.filter((message) => message.unread).length;
    $('unreadCount').textContent = unread ? String(unread) : '';
    const messages = visibleMessages();
    if (!messages.length) {
      box.append(
        el('div', { class: 'empty' }, [
          el('strong', { text: state.accounts.length ? 'No messages' : 'No mail account yet' }),
          state.accounts.length
            ? 'Press Sync to fetch the latest mail.'
            : 'Add an account in the Hub window, then sync here.',
        ]),
      );
      return;
    }
    messages.forEach((message) => {
      const from = message.from || {};
      const row = el('div', { class: 'row' + (message.uid === state.selectedUid ? ' on' : '') }, [
        el('div', { class: 'avatar', text: initials(from.name, from.address) }),
        el('div', { class: 'body' }, [
          el('div', { class: 'who' }, [
            message.unread ? el('span', { class: 'dot' }) : null,
            el('span', { class: 'name', text: from.name || from.address || 'Unknown' }),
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
    state.selectedUid = message.uid;
    renderMessages();
    renderConversation();
    if (!message.unread || !message.uid) return;
    message.unread = false;
    const result = await api('inbox:mark-read', state.accountId, message.uid);
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Could not mark the message as read', true);
    }
  }

  function renderConversation() {
    const pane = $('conversation');
    pane.textContent = '';
    const message = state.messages.find((item) => item.uid === state.selectedUid);
    if (!message) {
      pane.append(
        el('div', { class: 'empty' }, [
          el('strong', { text: 'Pick a message' }),
          'The full text and a reply box show here.',
        ]),
      );
      return;
    }
    const from = message.from || {};
    pane.append(
      el('div', { class: 'mail-head' }, [
        el('h2', { text: message.subject || '(no subject)' }),
        el('div', {
          class: 'meta',
          text: [from.name || from.address, message.date ? new Date(message.date).toLocaleString() : '']
            .filter(Boolean)
            .join(' · '),
        }),
      ]),
      el('div', { class: 'scroll' }, [
        el('div', { class: 'mail-body', text: message.text || message.snippet || '(empty message)' }),
      ]),
    );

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
        result = await api('inbox:send', {
          accountId: state.accountId,
          to: from.address,
          subject: 'Re: ' + (message.subject || ''),
          text,
        });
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
      setStatus('Reply sent to ' + (from.address || 'the sender'));
    });
    pane.append(el('div', { class: 'composer' }, [reply, send]));
  }

  async function syncInbox() {
    if (!state.accountId) {
      setStatus('Add a mail account first', true);
      return;
    }
    setStatus('Syncing…');
    let result;
    try {
      result = await api('inbox:sync', state.accountId, { limit: 30 });
    } catch (error) {
      result = { ok: false, error: error.message };
    }
    if (!result || !result.ok) {
      setStatus((result && result.error) || 'Sync failed', true);
      return;
    }
    setStatus('Fetched ' + (result.added || 0) + ' new message(s)');
    setSyncNote('Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    await loadMessages();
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

  // ---------------- shell ----------------

  function setView(view) {
    state.view = view;
    document.querySelectorAll('.seg button').forEach((button) => {
      button.classList.toggle('on', button.dataset.view === view);
    });
    $('view-inbox').classList.toggle('on', view === 'inbox');
    $('view-feed').classList.toggle('on', view === 'feed');
    setStatus('');
    if (view === 'inbox') loadAccounts();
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
    inboxTab.addEventListener('click', () => setView('inbox'));
    feedTab.addEventListener('click', () => setView('feed'));

    const search = el('input', { class: 'search', id: 'search', placeholder: 'Search' });
    search.addEventListener('input', () => {
      state.query = search.value;
      if (state.view === 'inbox') renderMessages();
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
        el('div', { class: 'seg' }, [inboxTab, feedTab]),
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
            ]),
            el('div', { class: 'pane-head', id: 'accounts' }),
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
      ]),
      el('div', { class: 'status', id: 'status' }),
    );

    $('sync').addEventListener('click', syncInbox);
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
