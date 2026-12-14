// renderer/hub-ui.js
// One implementation of the ARGON interface. The standalone window
// (hub.html) passes electronAPI.invoke; the board widget passes a postMessage
// bridge to the board, which forwards only allowlisted channels.

(function () {
  'use strict';

  const MARKUP = [
    '<nav>',
    '  <h1>ARGON</h1>',
    '  <button data-tab="cleaner" class="on">Mac Cleaner</button>',
    '  <button data-tab="vault">Vault</button>',
    '  <button data-tab="ai">ARGON AI</button>',
    '  <button data-tab="feed">Unified Feed</button>',
    '  <button data-tab="inbox">Unified Inbox</button>',
    '  <button data-tab="cloudpool">Cloud Pool</button>',
    '  <button data-tab="freellmapi">FreeLLMAPI</button>',
    '  <div class="spacer"></div>',
    '  <div class="hint">Drag this widget anywhere on the board.</div>',
    '</nav>',
    '<main>',
    '  <section id="tab-cleaner" class="on">',
    '    <h2>Mac Cleaner</h2>',
    '    <p class="sub">Scans only known cache and log locations. Nothing outside that list can be removed, and every clean asks first.</p>',
    '    <div class="row" style="margin-bottom:10px">',
    '      <button class="btn" id="cleanerScan">Scan</button>',
    '      <button class="btn danger" id="cleanerClean" disabled>Clean selected</button>',
    '      <span class="size grow" id="cleanerTotal" style="text-align:right"></span>',
    '    </div>',
    '    <div class="list" id="cleanerList"><div class="empty">Scan to see what can be freed.</div></div>',
    '    <div class="status" id="cleanerStatus"></div>',
    '  </section>',

    '  <section id="tab-vault">',
    '    <h2>Vault</h2>',
    '    <p class="sub">Secrets are encrypted with the macOS Keychain-backed safeStorage.</p>',
    '    <div class="card">',
    '      <div class="row">',
    '        <input class="grow" id="vaultKey" placeholder="Key, e.g. api:openai" />',
    '        <input class="grow" id="vaultValue" type="password" placeholder="Value" />',
    '        <button class="btn primary" id="vaultSave">Save</button>',
    '      </div>',
    '    </div>',
    '    <div class="list" id="vaultList"><div class="empty">No secrets saved yet.</div></div>',
    '    <div class="status" id="vaultStatus"></div>',
    '  </section>',

    '  <section id="tab-ai">',
    '    <h2>ARGON AI</h2>',
    '    <p class="sub">One chat surface over FreeLLMAPI, OpenMausBot, Clove, OpenAI, Anthropic, Ollama or any OpenAI-compatible endpoint.</p>',
    '    <div id="providers"></div>',
    '    <div class="card">',
    '      <label class="field">Chat</label>',
    '      <div class="row" style="margin-bottom:7px">',
    '        <select id="aiProvider" class="grow"></select>',
    '        <input id="aiModel" class="grow" placeholder="Model (optional)" />',
    '        <button class="btn" id="aiTest">Test</button>',
    '      </div>',
    '      <div class="chat-log" id="aiLog"></div>',
    '      <div class="row">',
    '        <textarea id="aiPrompt" class="grow" placeholder="Ask anything…" style="min-height:40px"></textarea>',
    '        <button class="btn primary" id="aiSend">Send</button>',
    '      </div>',
    '    </div>',
    '    <div class="status" id="aiStatus"></div>',
    '  </section>',

    '  <section id="tab-feed">',
    '    <h2>Unified Feed</h2>',
    '    <p class="sub">Articles, videos and social posts in one timeline. Point it at RSSHub for YouTube, Bluesky, X, Instagram or Threads.</p>',
    '    <div class="card">',
    '      <div class="row">',
    '        <input class="grow" id="feedUrl" type="url" placeholder="https://rsshub.app/youtube/user/@handle" />',
    '        <button class="btn primary" id="feedAdd">Add feed</button>',
    '        <button class="btn" id="feedRefresh">Refresh</button>',
    '      </div>',
    '    </div>',
    '    <div class="chips" id="feedChips"></div>',
    '    <div id="feedItems"><div class="empty">Add a feed to start your timeline.</div></div>',
    '    <div class="status" id="feedStatus"></div>',
    '  </section>',

    '  <section id="tab-inbox">',
    '    <h2>Unified Inbox</h2>',
    '    <p class="sub">IMAP in, SMTP out. Passwords live in the vault, never in the account file.</p>',
    '    <div class="card">',
    '      <label class="field">Add an account</label>',
    '      <div class="grid2" style="margin-bottom:7px">',
    '        <input id="inLabel" placeholder="Label (Work)" />',
    '        <input id="inEmail" placeholder="you@example.com" />',
    '        <input id="inHost" placeholder="IMAP host" />',
    '        <input id="inPort" type="number" placeholder="993" />',
    '        <input id="inSmtp" placeholder="SMTP host" />',
    '        <input id="inSmtpPort" type="number" placeholder="465" />',
    '      </div>',
    '      <div class="row">',
    '        <input class="grow" id="inPassword" type="password" placeholder="App password" />',
    '        <button class="btn primary" id="inAdd">Add account</button>',
    '      </div>',
    '    </div>',
    '    <div class="list" id="inAccounts"><div class="empty">No mail accounts yet.</div></div>',
    '    <div class="row" style="margin:10px 0">',
    '      <select id="inAccount" class="grow"></select>',
    '      <button class="btn" id="inSync">Sync inbox</button>',
    '    </div>',
    '    <div id="inMessages"></div>',
    '    <div class="status" id="inStatus"></div>',
    '  </section>',

    '  <section id="tab-cloudpool">',
    '    <h2>Cloud Pool</h2>',
    '    <p class="sub">Drop files once. They are sorted into Photos, Videos, Docs, Archives and Other, then copied to every cloud you link.</p>',
    '    <div class="card" id="poolDrop" style="text-align:center; padding:22px 16px; border-style:dashed; cursor:pointer">',
    '      <div style="font-size:22px; margin-bottom:4px">↓</div>',
    '      <b id="poolHeadline">Drop files or folders here</b>',
    '      <div id="poolSub" style="font-size:12px; color:var(--muted); margin-top:3px">Everything stays sorted in ~/CloudPool</div>',
    '      <div class="row" style="justify-content:center; margin-top:9px">',
    '        <button class="btn" id="poolAdd">Browse files…</button>',
    '        <button class="btn" id="poolAddFolder">Add a folder</button>',
    '      </div>',
    '    </div>',
    '    <div class="chips" id="poolChips"></div>',
    '    <div class="row" style="margin-bottom:10px">',
    '      <button class="btn primary" id="poolSync">↑ Sync to all clouds</button>',
    '      <button class="btn" id="poolFolder">Open folder</button>',
    '      <button class="btn" id="poolFull">Open full window</button>',
    '      <button class="btn" id="poolSetup">One-click setup</button>',
    '      <button class="btn" id="poolRefresh">Refresh</button>',
    '    </div>',
    '    <div class="list" id="poolProviders"><div class="empty">Checking linked clouds…</div></div>',
    '    <div class="status" id="poolStatus"></div>',
    '  </section>',

    '  <section id="tab-freellmapi">',
    '    <div class="row" style="justify-content:space-between; margin-bottom:10px">',
    '      <h2>FreeLLMAPI</h2>',
    '      <span class="badge" id="llmStatus">Checking…</span>',
    '    </div>',
    '    <p class="sub">The FreeLLMAPI router dashboard. Start the FreeLLMAPI app on this Mac, then press Connect.</p>',
    '    <div class="card">',
    '      <div class="row">',
    '        <input class="grow" id="llmEndpoint" spellcheck="false" autocomplete="off" placeholder="http://127.0.0.1:31415" />',
    '        <button class="btn primary" id="llmConnect">Connect</button>',
    '        <button class="btn" id="llmReload">Reload</button>',
    '        <button class="btn" id="llmOpen">Open ↗</button>',
    '      </div>',
    '    </div>',
    '    <div class="llm-stage">',
    '      <iframe id="llmFrame" title="FreeLLMAPI dashboard" hidden></iframe>',
    '      <div class="empty" id="llmEmpty">',
    '        <b>FreeLLMAPI is not running</b>',
    '        <p>Start the FreeLLMAPI app on this Mac, then press Connect.</p>',
    '        <p>Desktop app: 127.0.0.1:31415 · Server install: 127.0.0.1:3001</p>',
    '      </div>',
    '    </div>',
    '  </section>',
    '</main>',
  ].join('\n');

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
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

  const $ = (id) => document.getElementById(id);

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return value + ' B';
    if (value < 1048576) return (value / 1024).toFixed(0) + ' KB';
    if (value < 1073741824) return (value / 1048576).toFixed(1) + ' MB';
    return (value / 1073741824).toFixed(2) + ' GB';
  }

  function setStatus(id, message, isError) {
    const node = $(id);
    if (!node) return;
    node.textContent = message || '';
    node.className = 'status' + (isError ? ' err' : '');
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff)) return '';
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return minutes + 'm ago';
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + 'h ago';
    return Math.round(hours / 24) + 'd ago';
  }

  function init(api, onlySection) {
    // ---- tabs ----
    const tabs = document.querySelectorAll('nav button[data-tab]');
    tabs.forEach((button) => {
      button.addEventListener('click', () => {
        tabs.forEach((other) => other.classList.toggle('on', other === button));
        document.querySelectorAll('main section').forEach((section) => {
          section.classList.toggle('on', section.id === 'tab-' + button.dataset.tab);
        });
        const tab = button.dataset.tab;
        if (tab === 'cleaner') loadTargets();
        if (tab === 'vault') loadVault();
        if (tab === 'ai') loadProviders();
        if (tab === 'feed') loadFeeds();
        if (tab === 'inbox') loadAccounts();
        if (tab === 'cloudpool') loadCloudPool();
        if (tab === 'freellmapi') loadLlm();
      });
    });

    // ---- cleaner ----
    let cleanerTargets = [];

    async function loadTargets() {
      let result;
      try {
        result = await api('cleaner:targets');
      } catch (error) {
        setStatus('cleanerStatus', error && error.message ? error.message : 'Could not reach the cleaner', true);
        return;
      }
      if (!result || !result.ok) { setStatus('cleanerStatus', (result && result.error) || 'Could not read targets', true); return; }
      cleanerTargets = result.targets || [];
      if (cleanerTargets.length) await scanCleaner();
    }

    async function scanCleaner() {
      setStatus('cleanerStatus', 'Scanning…');
      let result;
      try {
        result = await api('cleaner:scan');
      } catch (error) {
        setStatus('cleanerStatus', error && error.message ? error.message : 'Scan failed', true);
        return;
      }
      if (!result || !result.ok) { setStatus('cleanerStatus', (result && result.error) || 'Scan failed', true); return; }
      renderCleaner(result.results || [], result.totalBytes || 0);
      setStatus('cleanerStatus', '');
    }

    function renderCleaner(results, total) {
      const list = $('cleanerList');
      list.textContent = '';
      const rows = results.map((target) => {
        const checkbox = el('input', { type: 'checkbox', value: target.id });
        checkbox.checked = target.bytes > 0;
        checkbox.disabled = !target.bytes;
        return el('div', { class: 'item' }, [
          checkbox,
          el('div', { class: 'meta' }, [
            el('div', { class: 'name', text: target.label }),
            el('div', { class: 'note', text: target.exists ? target.path : target.path + ' — not present' }),
          ]),
          el('span', { class: 'sev ' + target.risk, text: target.risk }),
          el('span', { class: 'size', text: target.bytes ? formatBytes(target.bytes) : '—' }),
        ]);
      });
      list.append(...rows);
      $('cleanerTotal').textContent = total ? formatBytes(total) + ' reclaimable' : '';
      $('cleanerClean').disabled = total === 0;
    }

    $('cleanerScan').addEventListener('click', scanCleaner);
    $('cleanerClean').addEventListener('click', async () => {
      const ids = Array.from($('cleanerList').querySelectorAll('input:checked')).map((input) => input.value);
      if (!ids.length) { setStatus('cleanerStatus', 'Select at least one item', true); return; }
      const risky = cleanerTargets.filter((target) => ids.includes(target.id) && target.risk !== 'safe');
      const warning = risky.length ? '\n\nThis includes: ' + risky.map((target) => target.label).join(', ') : '';
      if (!window.confirm('Permanently delete the selected caches?' + warning)) return;
      setStatus('cleanerStatus', 'Cleaning…');
      const result = await api('cleaner:clean', ids, { confirm: true });
      if (!result || !result.ok) { setStatus('cleanerStatus', (result && result.error) || 'Cleanup failed', true); return; }
      setStatus('cleanerStatus', 'Freed ' + formatBytes(result.freedBytes));
      await scanCleaner();
    });

    // ---- vault ----
    async function loadVault() {
      const keys = await api('vault:list', '');
      if (!Array.isArray(keys)) { setStatus('vaultStatus', 'Could not read the vault', true); return; }
      const list = $('vaultList');
      list.textContent = '';
      if (!keys.length) { list.append(el('div', { class: 'empty', text: 'No secrets saved yet.' })); return; }
      for (const key of keys.slice().sort()) {
        const reveal = el('button', { class: 'btn', text: 'Reveal' });
        const remove = el('button', { class: 'btn danger', text: 'Delete' });
        const value = el('div', { class: 'note', text: '••••••••' });
        reveal.addEventListener('click', async () => {
          const stored = await api('vault:get', key, { includeMetadata: true });
          const secret = stored && stored.value !== undefined ? String(stored.value) : '';
          value.textContent = secret ? secret.slice(0, 120) : '(empty)';
          reveal.disabled = true;
        });
        remove.addEventListener('click', async () => {
          if (!window.confirm('Delete ' + key + '?')) return;
          await api('vault:delete', key);
          loadVault();
        });
        list.append(el('div', { class: 'item' }, [
          el('div', { class: 'meta' }, [el('div', { class: 'name', text: key }), value]),
          reveal,
          remove,
        ]));
      }
    }

    $('vaultSave').addEventListener('click', async () => {
      const key = $('vaultKey').value.trim();
      if (!key) { setStatus('vaultStatus', 'A key is required', true); return; }
      await api('vault:set', key, $('vaultValue').value, { metadata: { type: 'secret' } });
      $('vaultKey').value = '';
      $('vaultValue').value = '';
      setStatus('vaultStatus', 'Saved ' + key);
      loadVault();
    });

    // ---- AI ----
    let providerList = [];

    async function loadProviders() {
      const result = await api('ai:providers');
      if (!result || !result.ok) { setStatus('aiStatus', (result && result.error) || 'Could not load providers', true); return; }
      providerList = result.providers || [];
      renderProviders();
      const select = $('aiProvider');
      const current = select.value;
      select.textContent = '';
      providerList.forEach((provider) => select.append(el('option', { value: provider.id, text: provider.label })));
      if (current) select.value = current;
    }

    function renderProviders() {
      const box = $('providers');
      box.textContent = '';
      providerList.forEach((provider) => {
        const baseUrl = el('input', { type: 'url', value: provider.baseUrl || '', placeholder: 'Base URL' });
        const model = el('input', { type: 'text', value: provider.model || '', placeholder: 'Default model' });
        const key = el('input', { type: 'password', placeholder: provider.hasKey ? 'Key saved — replace' : 'API key' });
        const save = el('button', { class: 'btn primary', text: 'Save' });
        const test = el('button', { class: 'btn', text: 'Test' });
        save.addEventListener('click', async () => {
          const patch = { baseUrl: baseUrl.value.trim(), model: model.value.trim() };
          if (key.value) patch.apiKey = key.value;
          const result = await api('ai:configure', provider.id, patch);
          if (!result || !result.ok) { setStatus('aiStatus', (result && result.error) || 'Save failed', true); return; }
          providerList = result.providers || providerList;
          setStatus('aiStatus', provider.label + ' saved');
          renderProviders();
          loadProviders();
        });
        test.addEventListener('click', async () => {
          setStatus('aiStatus', 'Testing ' + provider.label + '…');
          const result = await api('ai:test', provider.id);
          if (result && result.ok && result.reply) setStatus('aiStatus', provider.label + ': ' + result.reply);
          else setStatus('aiStatus', provider.label + ': ' + ((result && result.error) || 'no reply'), true);
        });
        box.append(el('div', { class: 'provider' }, [
          el('div', { class: 'row', style: 'justify-content:space-between' }, [
            el('div', {}, [
              el('h3', { text: provider.label }),
              el('div', { class: 'tag', text: provider.hint || (provider.local ? 'Local endpoint' : provider.kind) }),
            ]),
            el('span', { class: 'badge', text: provider.hasKey ? 'key saved' : provider.requiresKey ? 'key needed' : 'no key' }),
          ]),
          el('div', { class: 'grid2', style: 'margin-top:8px' }, [baseUrl, model]),
          el('div', { class: 'row', style: 'margin-top:7px' }, [el('div', { class: 'grow' }, key), save, test]),
        ]));
      });
    }

    function logBubble(text, kind) {
      const log = $('aiLog');
      log.append(el('div', { class: 'bubble ' + kind, text }));
      log.scrollTop = log.scrollHeight;
    }

    $('aiSend').addEventListener('click', async () => {
      const prompt = $('aiPrompt').value.trim();
      if (!prompt) return;
      const provider = $('aiProvider').value;
      const model = $('aiModel').value.trim();
      logBubble(prompt, 'user');
      $('aiPrompt').value = '';
      setStatus('aiStatus', 'Thinking…');
      const result = await api('ai:chat', {
        provider,
        model: model || undefined,
        messages: [{ role: 'user', content: prompt }],
      });
      if (!result || !result.ok) {
        const message = (result && result.error) || 'The provider did not answer';
        logBubble(message, 'error');
        setStatus('aiStatus', message, true);
        return;
      }
      logBubble(result.text, 'assistant');
      setStatus('aiStatus', result.model || '');
    });

    $('aiTest').addEventListener('click', async () => {
      setStatus('aiStatus', 'Testing…');
      const result = await api('ai:test', $('aiProvider').value);
      setStatus('aiStatus', result && result.ok ? 'Reply: ' + result.reply : ((result && result.error) || 'failed'), !(result && result.ok));
    });

    // ---- feed ----
    let feeds = [];
    let feedFilter = '';

    async function loadFeeds() {
      const result = await api('feed:list');
      if (!result || !result.ok) { setStatus('feedStatus', (result && result.error) || 'Could not load feeds', true); return; }
      feeds = result.feeds || [];
      renderFeedChips();
      loadFeedItems();
    }

    function renderFeedChips() {
      const box = $('feedChips');
      box.textContent = '';
      const all = el('button', { class: 'chip' + (feedFilter === '' ? ' on' : ''), text: 'All feeds' });
      all.addEventListener('click', () => { feedFilter = ''; renderFeedChips(); loadFeedItems(); });
      box.append(all);
      feeds.forEach((feed) => {
        const chip = el('button', { class: 'chip' + (feedFilter === feed.id ? ' on' : ''), text: feed.title || feed.url });
        chip.title = feed.error ? 'Last error: ' + feed.error : feed.url;
        chip.addEventListener('click', () => { feedFilter = feed.id; renderFeedChips(); loadFeedItems(); });
        const remove = el('button', { class: 'chip', text: '×', title: 'Remove feed' });
        remove.addEventListener('click', async (event) => {
          event.stopPropagation();
          await api('feed:remove', feed.id);
          loadFeeds();
        });
        box.append(chip, remove);
      });
    }

    async function loadFeedItems() {
      const result = await api('feed:items', { feedId: feedFilter, limit: 200 });
      const box = $('feedItems');
      box.textContent = '';
      if (!result || !result.ok) { setStatus('feedStatus', (result && result.error) || 'Could not load items', true); return; }
      const items = result.items || [];
      if (!items.length) {
        box.append(el('div', { class: 'empty', text: feeds.length ? 'No items yet — press Refresh.' : 'Add a feed to start your timeline.' }));
        return;
      }
      items.forEach((item) => {
        const row = el('div', { class: 'item-row' }, [
          item.image ? el('img', { class: 'thumb', src: item.image, alt: '', loading: 'lazy' }) : el('div', { class: 'thumb' }),
          el('div', { class: 'meta' }, [
            el('div', { class: 'title', text: item.title }),
            el('div', { class: 'snippet', text: item.summary || '' }),
            el('div', { class: 'src', text: [item.author, timeAgo(item.published)].filter(Boolean).join(' · ') }),
          ]),
        ]);
        row.addEventListener('click', () => { if (item.link) api('orbit:open-external', item.link); });
        box.append(row);
      });
    }

    $('feedAdd').addEventListener('click', async () => {
      const url = $('feedUrl').value.trim();
      if (!url) return;
      const result = await api('feed:add', { url });
      if (!result || !result.ok) { setStatus('feedStatus', (result && result.error) || 'Could not add that feed', true); return; }
      $('feedUrl').value = '';
      setStatus('feedStatus', 'Added — refreshing…');
      await api('feed:refresh', result.feed.id);
      loadFeeds();
      setStatus('feedStatus', 'Feed added');
    });

    $('feedRefresh').addEventListener('click', async () => {
      if (!feeds.length) { setStatus('feedStatus', 'Add a feed first', true); return; }
      setStatus('feedStatus', 'Refreshing…');
      const result = await api('feed:refresh', feedFilter || undefined);
      if (!result || !result.ok) { setStatus('feedStatus', (result && result.error) || 'Refresh failed', true); return; }
      const failed = (result.summary || []).filter((entry) => !entry.ok);
      setStatus(
        'feedStatus',
        failed.length ? failed.length + ' feed(s) failed: ' + failed.map((entry) => entry.error).join('; ') : 'Up to date',
        failed.length > 0,
      );
      loadFeeds();
    });

    // ---- inbox ----
    let accounts = [];

    async function loadAccounts() {
      const result = await api('inbox:accounts');
      if (!result || !result.ok) { setStatus('inStatus', (result && result.error) || 'Could not load accounts', true); return; }
      accounts = result.accounts || [];
      const list = $('inAccounts');
      list.textContent = '';
      const select = $('inAccount');
      const current = select.value;
      select.textContent = '';
      if (!accounts.length) {
        list.append(el('div', { class: 'empty', text: 'No mail accounts yet.' }));
        return;
      }
      accounts.forEach((account) => {
        select.append(el('option', { value: account.id, text: account.label + ' <' + account.email + '>' }));
        const remove = el('button', { class: 'btn danger', text: 'Remove' });
        remove.addEventListener('click', async () => {
          if (!window.confirm('Remove ' + account.email + '?')) return;
          await api('inbox:remove-account', account.id);
          loadAccounts();
        });
        list.append(el('div', { class: 'item' }, [
          el('div', { class: 'meta' }, [
            el('div', { class: 'name', text: account.label }),
            el('div', { class: 'note', text: account.email + ' · ' + account.host }),
          ]),
          remove,
        ]));
      });
      if (current) select.value = current;
    }

    $('inAdd').addEventListener('click', async () => {
      const payload = {
        label: $('inLabel').value.trim(),
        email: $('inEmail').value.trim(),
        host: $('inHost').value.trim(),
        port: Number($('inPort').value) || 993,
        smtpHost: $('inSmtp').value.trim(),
        smtpPort: Number($('inSmtpPort').value) || 465,
        password: $('inPassword').value,
      };
      if (!payload.email || !payload.host || !payload.password) {
        setStatus('inStatus', 'Email, IMAP host and password are required', true);
        return;
      }
      const result = await api('inbox:add-account', payload);
      if (!result || !result.ok) { setStatus('inStatus', (result && result.error) || 'Could not add the account', true); return; }
      ['inLabel', 'inEmail', 'inHost', 'inPort', 'inSmtp', 'inSmtpPort', 'inPassword'].forEach((id) => { $(id).value = ''; });
      setStatus('inStatus', 'Account added');
      loadAccounts();
    });

    $('inSync').addEventListener('click', async () => {
      const id = $('inAccount').value;
      if (!id) { setStatus('inStatus', 'Add an account first', true); return; }
      setStatus('inStatus', 'Syncing…');
      const result = await api('inbox:sync', id, { limit: 30 });
      if (!result || !result.ok) { setStatus('inStatus', (result && result.error) || 'Sync failed', true); return; }
      setStatus('inStatus', 'Fetched ' + result.added + ' message(s)');
      loadMessages(id);
    });

    $('inAccount').addEventListener('change', () => loadMessages($('inAccount').value));

    async function loadMessages(id) {
      const box = $('inMessages');
      box.textContent = '';
      if (!id) return;
      const result = await api('inbox:messages', id);
      if (!result || !result.ok) { setStatus('inStatus', (result && result.error) || 'Could not read messages', true); return; }
      const messages = result.messages || [];
      if (!messages.length) { box.append(el('div', { class: 'empty', text: 'No messages synced yet.' })); return; }
      messages.forEach((message) => {
        const detail = el('div', { class: 'msg-detail', style: 'display:none' });
        const replyText = el('textarea', { placeholder: 'Reply…', style: 'min-height:52px' });
        const send = el('button', { class: 'btn primary', text: 'Send reply' });
        send.addEventListener('click', async () => {
          if (!replyText.value.trim()) return;
          send.disabled = true;
          const sent = await api('inbox:send', {
            accountId: id,
            to: message.from.address,
            subject: 'Re: ' + message.subject,
            text: replyText.value,
          });
          send.disabled = false;
          if (!sent || !sent.ok) { setStatus('inStatus', (sent && sent.error) || 'Could not send', true); return; }
          setStatus('inStatus', 'Reply sent to ' + message.from.address);
          replyText.value = '';
        });
        detail.append(
          el('pre', { text: message.text || message.snippet || '' }),
          replyText,
          el('div', { class: 'row', style: 'margin-top:6px' }, send),
        );
        const subjectLine = el('div', { class: 'name', text: (message.unread ? '● ' : '') + message.subject });
        if (message.unread) subjectLine.style.fontWeight = '600';
        const row = el('div', { class: 'item', style: 'cursor:pointer' }, [
          el('div', { class: 'meta' }, [
            subjectLine,
            el('div', { class: 'note', text: [message.from.name || message.from.address, timeAgo(message.date)].filter(Boolean).join(' · ') }),
            el('div', { class: 'snippet', text: message.snippet }),
          ]),
        ]);
        let markedRead = !message.unread;
        row.addEventListener('click', async () => {
          detail.style.display = detail.style.display === 'none' ? 'block' : 'none';
          if (markedRead || !message.uid) return;
          markedRead = true;
          subjectLine.textContent = message.subject;
          subjectLine.style.fontWeight = '';
          const read = await api('inbox:mark-read', id, message.uid);
          if (!read || !read.ok) setStatus('inStatus', (read && read.error) || 'Could not mark the message as read', true);
        });
        box.append(row, detail);
      });
    }

    // ---- cloud pool ----
    let poolData = null;
    let poolSyncing = false;
    const POOL_COLORS = {
      Blomp: '#6366f1', TeraBox: '#0ea5e9', Drime: '#f59e0b', 'Google Drive': '#10b981',
      kDrive: '#ef4444', Filen: '#8b5cf6', Icedrive: '#14b8a6', pCloud: '#f43f5e',
    };

    function fmtBytes(bytes) {
      const value = Number(bytes) || 0;
      if (value >= 1024 * 1024 * 1024) return (value / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
      if (value >= 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MB';
      if (value >= 1024) return Math.round(value / 1024) + ' KB';
      return value + ' B';
    }

    async function loadCloudPool() {
      try {
        const result = await api('cloudpool:overview');
        if (!result || result.ok === false) {
          setStatus('poolStatus', (result && result.error) || 'Could not read the pool', true);
          return;
        }
        poolData = result;
        renderCloudPool();
      } catch (error) {
        setStatus('poolStatus', (error && error.message) || 'Could not read the pool', true);
      }
    }

    function renderCloudPool() {
      const data = poolData || {};
      const stats = data.stats || { counts: {}, files: 0, bytes: 0 };
      const providers = data.providers || [];
      const linked = providers.filter((p) => p.linked).length;
      $('poolHeadline').textContent = stats.files
        ? stats.files + ' file' + (stats.files === 1 ? '' : 's') + ' · ' + fmtBytes(stats.bytes)
        : 'Drop files or folders here';
      $('poolSub').textContent = linked
        ? linked + ' of ' + (providers.length || 8) + ' clouds linked · ' + (data.totalGb || 144) + ' GB pool'
        : 'Link a cloud first, then everything you drop syncs to it';

      const chips = $('poolChips');
      chips.textContent = '';
      Object.entries(stats.counts || {}).forEach(([category, count]) => {
        chips.append(el('span', { class: 'chip', text: category + ' · ' + count }));
      });

      const list = $('poolProviders');
      list.textContent = '';
      if (!providers.length) {
        list.append(el('div', { class: 'empty', text: 'No clouds linked yet. Link one below or run the one-click setup in Set Up.' }));
      }
      providers.forEach((provider) => {
        const dotColor = POOL_COLORS[provider.name] || '#8e8e93';
        const info = el('div', { class: 'grow' });
        const title = el('div', { class: 'row', style: 'gap:7px' });
        const dot = el('i', { style: 'width:8px;height:8px;border-radius:50%;flex:0 0 auto;background:' + dotColor + ';opacity:' + (provider.linked ? '1' : '0.35') });
        title.append(dot, el('b', { text: provider.name }));
        info.append(title);
        info.append(el('div', {
          style: 'font-size:11.5px; color:var(--muted); margin-top:1px',
          text: provider.linked ? 'Linked as ' + provider.remote + ':' : provider.gb + ' GB free plan',
        }));
        const acts = el('div', { class: 'row', style: 'gap:6px; flex:0 0 auto' });
        if (provider.backend) {
          acts.append(el('button', {
            class: 'btn',
            text: provider.linked ? 'Re-link' : 'Link',
            onclick: () => linkPoolProvider(provider),
          }));
        }
        acts.append(el('button', {
          class: 'btn',
          text: 'Open ↗',
          onclick: () => api('cloudpool:open-site', provider.url).catch(() => {}),
        }));
        const row = el('div', { class: 'row', style: 'gap:10px; padding:9px 12px' }, [info, acts]);
        list.append(el('div', { class: 'card', style: 'padding:0; margin:0' }, [row]));
      });
      if (data.rclone === false) {
        setStatus('poolStatus', 'rclone is not installed — press One-click setup to install it and link your clouds.', true);
      } else {
        setStatus('poolStatus', linked ? '' : 'Tip: press One-click setup to install the pool and link every cloud.');
      }
    }

    async function linkPoolProvider(provider) {
      try {
        const result = await api('cloudpool:link', provider.key, provider.name, provider.backend || '');
        if (result && result.ok === false) throw new Error(result.error || 'Could not open Terminal');
        setStatus('poolStatus', result && result.webOnly
          ? (result.message || 'That cloud links through the web')
          : 'Terminal opened — finish the sign-in, then press Refresh.');
      } catch (error) {
        setStatus('poolStatus', (error && error.message) || 'Could not link that cloud', true);
      }
    }

    async function addPoolFiles(mode) {
      try {
        const result = await api('cloudpool:add-files', mode || 'files');
        if (result && result.ok === false) throw new Error(result.error || 'Could not add files');
        const count = (result && result.added && result.added.length) || 0;
        setStatus('poolStatus', count
          ? 'Added ' + count + ' item' + (count === 1 ? '' : 's') + ' to the pool.'
          : 'Nothing was added.');
        await loadCloudPool();
      } catch (error) {
        setStatus('poolStatus', (error && error.message) || 'Could not add files', true);
      }
    }

    async function addPoolDropped(files) {
      const list = Array.from(files || []);
      if (!list.length) return;
      let parentApi = null;
      try {
        parentApi = window.parent && window.parent !== window ? window.parent.electronAPI : window.electronAPI;
      } catch (_) {
        parentApi = null;
      }
      if (parentApi && typeof parentApi.getPathForFile === 'function') {
        const paths = list.map((file) => parentApi.getPathForFile(file)).filter(Boolean);
        if (paths.length) {
          try {
            const result = await api('cloudpool:add-paths', paths);
            if (result && result.ok === false) throw new Error(result.error || 'Could not add files');
            setStatus('poolStatus', 'Added ' + paths.length + ' item' + (paths.length === 1 ? '' : 's') + ' to the pool.');
            await loadCloudPool();
            return;
          } catch (_) { /* fall through to streaming */ }
        }
      }
      try {
        for (const file of list) {
          if (!file.size) continue;
          setStatus('poolStatus', 'Adding ' + file.name + '…');
          const begin = await api('cloudpool:drop-begin', { name: file.name, size: file.size });
          if (begin && begin.ok === false) throw new Error(begin.error || 'Could not start the upload');
          const chunkSize = 4 * 1024 * 1024;
          for (let offset = 0; offset < file.size; offset += chunkSize) {
            const slice = file.slice(offset, Math.min(file.size, offset + chunkSize));
            const buffer = await slice.arrayBuffer();
            await api('cloudpool:drop-chunk', begin.id, buffer);
            setStatus('poolStatus', 'Adding ' + file.name + ' — ' + Math.round(((offset + buffer.byteLength) / file.size) * 100) + '%');
          }
          await api('cloudpool:drop-finish', begin.id);
        }
        setStatus('poolStatus', 'Files added to the pool.');
      } catch (error) {
        setStatus('poolStatus', (error && error.message) || 'Could not add those files', true);
      }
      await loadCloudPool();
    }

    async function syncPool() {
      if (poolSyncing) return;
      const remotes = (poolData && poolData.remotes) || [];
      if (!remotes.length) {
        setStatus('poolStatus', 'Link a cloud below first — or press One-click setup.', true);
        return;
      }
      if (!poolData.stats || !poolData.stats.files) {
        setStatus('poolStatus', 'Drop a file into the pool first.', true);
        return;
      }
      poolSyncing = true;
      $('poolSync').disabled = true;
      let ok = 0;
      let bad = 0;
      try {
        for (const remote of remotes) {
          setStatus('poolStatus', 'Syncing to ' + remote + '…');
          try {
            const result = await api('cloudpool:sync-one', remote);
            if (result && result.ok !== false) ok += 1; else bad += 1;
          } catch (_) { bad += 1; }
        }
      } finally {
        poolSyncing = false;
        const button = $('poolSync');
        if (button) button.disabled = false;
      }
      setStatus('poolStatus', bad
        ? ok + ' cloud' + (ok === 1 ? '' : 's') + ' synced · ' + bad + ' had trouble'
        : 'Synced to ' + ok + ' cloud' + (ok === 1 ? '' : 's') + '.', bad > 0);
      await loadCloudPool();
    }

    $('poolAdd').addEventListener('click', (event) => { event.stopPropagation(); addPoolFiles('files'); });
    $('poolAddFolder').addEventListener('click', (event) => { event.stopPropagation(); addPoolFiles('folder'); });
    $('poolRefresh').addEventListener('click', () => loadCloudPool());
    $('poolSync').addEventListener('click', syncPool);
    $('poolFolder').addEventListener('click', () => api('cloudpool:open').catch((error) => setStatus('poolStatus', (error && error.message) || 'Could not open the folder', true)));
    $('poolFull').addEventListener('click', () => api('cloudpool:open-window').catch(() => {}));
    $('poolSetup').addEventListener('click', async () => {
      try {
        const result = await api('cloudpool:one-click');
        if (result && result.ok === false) throw new Error(result.error || 'Could not open Terminal');
        setStatus('poolStatus', 'Terminal opened — follow the prompts, then press Refresh.');
      } catch (error) {
        setStatus('poolStatus', (error && error.message) || 'Could not open Terminal', true);
      }
    });
    const poolDrop = $('poolDrop');
    poolDrop.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      addPoolFiles('files');
    });
    ['dragenter', 'dragover'].forEach((name) => {
      poolDrop.addEventListener(name, (event) => {
        event.preventDefault();
        event.stopPropagation();
        poolDrop.style.borderColor = 'var(--accent)';
        poolDrop.style.background = 'rgba(37, 99, 235, 0.05)';
      });
    });
    ['dragleave', 'dragend'].forEach((name) => {
      poolDrop.addEventListener(name, (event) => {
        event.preventDefault();
        poolDrop.style.borderColor = '';
        poolDrop.style.background = '';
      });
    });
    poolDrop.addEventListener('drop', (event) => {
      event.preventDefault();
      event.stopPropagation();
      poolDrop.style.borderColor = '';
      poolDrop.style.background = '';
      addPoolDropped(event.dataTransfer.files);
    });
    document.addEventListener('dragover', (event) => event.preventDefault());
    document.addEventListener('drop', (event) => {
      if (event.target && event.target.closest && event.target.closest('#poolDrop')) return;
      if (document.getElementById('tab-cloudpool') && document.getElementById('tab-cloudpool').classList.contains('on')) {
        event.preventDefault();
        addPoolDropped(event.dataTransfer.files);
      }
    });

    // ---- FreeLLMAPI dashboard ----
    const LLM_KEY = 'akra:freellmapi:v1';
    const LLM_DEFAULT = 'http://127.0.0.1:31415';
    let llmEndpoint = LLM_DEFAULT;

    function llmNormalize(value) {
      let raw = String(value || '').trim();
      if (!raw) return '';
      if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw.replace(/^\/+/, '');
      try {
        const url = new URL(raw);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        return url.origin;
      } catch (_) {
        return '';
      }
    }

    function llmPaint() {
      $('llmEndpoint').value = llmEndpoint;
      try { localStorage.setItem(LLM_KEY, JSON.stringify({ endpoint: llmEndpoint })); } catch (_) {}
    }

    function llmStatus(kind, text) {
      const node = $('llmStatus');
      node.textContent = text;
      node.className = 'badge' + (kind ? ' ' + kind : '');
    }

    function llmShowFrame(on) {
      $('llmFrame').hidden = !on;
      $('llmEmpty').hidden = on;
    }

    function connectLlm() {
      const base = llmEndpoint;
      const frame = $('llmFrame');
      llmStatus('', 'Checking…');
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ok) {
          llmStatus('on', 'Connected');
          llmShowFrame(true);
          if (frame.getAttribute('src') !== base + '/') frame.src = base + '/';
        } else {
          llmStatus('off', 'Not running');
          llmShowFrame(false);
          frame.removeAttribute('src');
        }
      };
      const timer = setTimeout(() => done(false), 4000);
      // no-cors: any HTTP answer means the server is up, and it needs no CORS
      // headers from the FreeLLMAPI server.
      fetch(base + '/api/auth/status', { mode: 'no-cors', cache: 'no-store' })
        .then(() => done(true))
        .catch(() => done(false));
    }

    function loadLlm() {
      try {
        const data = JSON.parse(localStorage.getItem(LLM_KEY) || '{}') || {};
        const saved = llmNormalize(data.endpoint);
        if (saved) llmEndpoint = saved;
      } catch (_) {}
      llmPaint();
      connectLlm();
    }

    $('llmConnect').addEventListener('click', () => {
      const next = llmNormalize($('llmEndpoint').value);
      if (!next) { $('llmEndpoint').focus(); return; }
      llmEndpoint = next;
      llmPaint();
      $('llmFrame').removeAttribute('src');
      connectLlm();
    });
    $('llmReload').addEventListener('click', () => {
      $('llmFrame').removeAttribute('src');
      connectLlm();
    });
    $('llmOpen').addEventListener('click', () => {
      api('orbit:open-external', llmEndpoint + '/').catch(() => {});
    });

    const loaders = {
      cleaner: loadTargets,
      vault: loadVault,
      ai: loadProviders,
      feed: loadFeeds,
      inbox: loadAccounts,
      cloudpool: loadCloudPool,
      freellmapi: loadLlm,
    };
    (loaders[onlySection] || loadTargets)();
  }

  window.AKRAHubUI = {
    // `options.section` mounts one surface alone, for the single-purpose
    // widgets. Without it the full tabbed Hub is built.
    mount(api, options) {
      const root = document.getElementById('hub-root');
      if (!root) return;
      if (typeof api !== 'function') throw new Error('AKRAHubUI.mount needs an api function');
      const section = options && typeof options.section === 'string' ? options.section : '';
      root.innerHTML = MARKUP;
      const single = section && document.getElementById('tab-' + section) ? section : '';
      if (single) root.classList.add('single');
      // init() wires every section's controls, so the extra sections have to
      // stay in the DOM until it has run; remove them afterwards.
      init(api, single);
      if (single) {
        document.querySelectorAll('main section').forEach((node) => {
          if (node.id === 'tab-' + single) node.classList.add('on');
          else node.remove();
        });
        document.querySelectorAll('nav button[data-tab]').forEach((node) => {
          if (node.dataset.tab === single) node.classList.add('on');
          else node.remove();
        });
      }
    },
    markup: MARKUP,
  };
})();
