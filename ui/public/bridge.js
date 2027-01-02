/* Orbit bridge for the prebuilt Spotlight typing bar.
 *
 * Two jobs:
 *  1. Forward Enter to the canvas (the compiled bar never told its host that a
 *     prompt was submitted).
 *  2. Put the board controls that used to float on the right side (view map,
 *     zoom, view/move locks) inside the drawer, and hide the bar's own drawer
 *     header/settings so the drawer is Board controls only.
 *
 * The bar runs on its own origin, so everything crosses via postMessage.
 */
(() => {
  if (window.__orbitBridge) return;
  window.__orbitBridge = true;

  // Apply the full-window / bottom-anchored layout before React mounts so the
  // prompt row never flashes at the top of the tall iframe.
  (() => {
    if (document.getElementById('orbitAnchorStyle')) return;
    const style = document.createElement('style');
    style.id = 'orbitAnchorStyle';
    style.textContent = `
      html, body, #root { height: 100% !important; }
      #root { display: flex !important; flex-direction: column !important; justify-content: flex-end !important; }
      #root > div { padding-bottom: 26px !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  })();

  const post = (message) => {
    try {
      window.parent.postMessage(message, '*');
    } catch (_) {}
  };

  function currentInput() {
    // The prompt field is a textarea so pasted code keeps its newlines; older
    // builds used a single-line input.
    const fields = document.querySelectorAll('#root textarea, #root input[type="text"]');
    return fields.length ? fields[fields.length - 1] : null;
  }

  let attachments = [];

  function submit(text) {
    const value = String(text || '').trim();
    if (!value && attachments.length === 0) return false;
    post({ type: 'tb-submit', text: value, files: attachments });
    attachments = [];
    renderAttachments();
    return true;
  }

  function clearInput(input) {
    if (!input) return;
    const proto = Object.getPrototypeOf(input);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value') && Object.getOwnPropertyDescriptor(proto, 'value').set;
    if (setter) setter.call(input, '');
    else input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* ---------------- prompt submission ---------------- */
  window.addEventListener('keydown', (event) => {
    // The palette input owns Enter and the arrow keys while it is open.
    if (palette.open && event.target && event.target.closest && event.target.closest('#orbitPalette')) return;
    if (event.key !== 'Enter' || event.shiftKey) return;
    // Do not preventDefault: the bar should still clear itself and play its sound.
    const input = currentInput();
    if (!input) return;
    if (submit(input.value)) event.preventDefault();
  }, true);

  /* ---------------- drawer controls ---------------- */
  const STATE = {
    zoom: 100,
    zoomLocked: false,
    layoutLocked: false,
    hidden: 0,
    limit: 0,
    rakazo: false,
    running: false,
    account: null,
    authForm: false,
    authBusy: false,
    authError: '',
    authEntries: [],
    authSeq: 0,
    access: null,
    accessOpen: false,
    accessLoading: false,
    accessError: '',
    devicesOpen: false,
    update: null,
    updateBusy: false,
    settingsOpen: false,
    app: {
      sound: true,
      amber: true,
      model: 'flash',
      theme: 'system',
      canvasBg: 'dots',
      voice: {},
    },
  };
  let mapSrc = '';
  let injecting = false;
  let lastOpen = null;
  let lastHeight = 0;
  let mapDragging = false;

  const ICONS = {
    view: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/></svg>',
    arrange: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    device: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
    screen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
  };

  const DRAWER_CSS = `
    /* One drawer: React's glass panel wraps the board controls through
       #orbitDrawerMount, so this block adds no second surface of its own. */
    .orbit-drawer-host { display: flex; flex-direction: column; align-items: center; }
    .orbit-drawer {
      width: fit-content;
      max-width: 100%;
      overflow: visible;
      padding: 0 8px 4px;
      margin-top: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      color: rgba(255, 255, 255, 0.9);
      text-align: left;
    }
    /* The drawer now keeps its own React contents (attachments, settings,
       notch) and the board controls are appended after them. */
    .orbit-account[hidden],
    .orbit-auth[hidden],
    .orbit-signout[hidden],
    .orbit-auth-x[hidden] { display: none !important; }
    .orbit-account {
      display: flex;
      align-items: center;
      gap: 9px;
      margin-bottom: 6px;
      padding: 6px 8px;
      border: 1px solid rgba(255, 255, 255, 0.11);
      border-radius: 13px;
      background: rgba(255, 255, 255, 0.055);
    }
    .orbit-avatar {
      width: 30px;
      height: 30px;
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: #d9ff6a;
      color: #16180f;
      font-size: 12.5px;
      font-weight: 800;
      letter-spacing: 0;
    }
    .orbit-account-text {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
      flex: 1;
    }
    .orbit-account-text strong {
      font-size: 11.5px;
      font-weight: 650;
      color: rgba(255, 255, 255, 0.94);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .orbit-account-text span {
      font-size: 10px;
      color: rgba(255, 255, 255, 0.42);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .orbit-account-btn {
      flex: 0 0 auto;
      height: 26px;
      padding: 0 10px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.82);
      font: inherit;
      font-size: 10.5px;
      font-weight: 650;
      cursor: pointer;
      transition: background var(--duration-quick, 150ms) ease;
    }
    .orbit-account-btn:hover { background: rgba(255, 255, 255, 0.17); }
    .orbit-signout {
      width: 26px;
      padding: 0;
      display: grid;
      place-items: center;
      color: rgba(255, 255, 255, 0.6);
    }
    .orbit-signout svg { width: 13px; height: 13px; }
    .orbit-signout:hover { color: #f4f2ea; }
    /* Sign in keeps the drawer's dark glass language: one inset card for the
       contact rows and a single lime action underneath. */
    .orbit-auth {
      position: relative;
      margin: 2px 0 12px;
      padding: 0;
      border: 0;
      background: transparent;
    }
    .orbit-auth[hidden] { display: none !important; }
    .orbit-auth-wrap { position: relative; width: 100%; display: flex; flex-direction: column; gap: 7px; }
    .orbit-auth-card {
      position: relative;
      z-index: 1;
      width: 100%;
      padding: 6px 9px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.045);
      color: rgba(255, 255, 255, 0.9);
      text-align: left;
      transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
    }
    .orbit-auth-card.has-error {
      border-color: rgba(244, 63, 94, 0.6);
      box-shadow: 0 0 0 2px rgba(244, 63, 94, 0.14);
    }
    .orbit-auth-card:focus-within {
      border-color: rgba(255, 255, 255, 0.26);
      background: rgba(255, 255, 255, 0.065);
      box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.05);
    }
    .orbit-auth-card.has-error:focus-within {
      border-color: rgba(244, 63, 94, 0.7);
      box-shadow: 0 0 0 2px rgba(244, 63, 94, 0.18);
    }
    .orbit-auth-rows { display: flex; flex-direction: column; }
    .orbit-auth-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      padding: 5px 0;
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    }
    .orbit-auth-row:first-child { padding-top: 1px; }
    .orbit-auth-row:last-child { padding-bottom: 1px; border-bottom: 0; }
    .orbit-auth-channel,
    .orbit-auth-cc {
      flex: 0 0 auto;
      height: 23px;
      padding: 0 17px 0 8px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 999px;
      background-color: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.88);
      font: inherit;
      font-size: 10.5px;
      font-weight: 600;
      appearance: none;
      cursor: pointer;
      outline: none;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%23ffffff'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 5px center;
      background-size: 8px;
    }
    .orbit-auth-channel:hover, .orbit-auth-cc:hover { background-color: rgba(255, 255, 255, 0.13); }
    .orbit-auth-cc { padding-right: 16px; background-position: right 4px center; background-size: 7px; }
    .orbit-auth-social {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      gap: 1px;
      padding: 1px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
    }
    .orbit-auth-social button {
      display: grid;
      place-items: center;
      width: 17px;
      height: 17px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: rgba(255, 255, 255, 0.5);
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .orbit-auth-social button:hover { color: #fff; }
    .orbit-auth-social button.on { background: rgba(217, 255, 106, 0.9); color: #16180f; }
    .orbit-auth-social svg { width: 10px; height: 10px; }
    .orbit-auth-input {
      flex: 1;
      min-width: 0;
      padding: 2px 3px;
      border: 0;
      background: transparent;
      color: #fff;
      font: inherit;
      font-size: 12px;
      outline: none;
    }
    .orbit-auth-input::placeholder { color: rgba(255, 255, 255, 0.38); }
    .orbit-auth-add {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 21px;
      padding: 0 7px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      color: rgba(255, 255, 255, 0.62);
      font: inherit;
      font-size: 10px;
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
    }
    .orbit-auth-add:hover { background: rgba(255, 255, 255, 0.13); color: #fff; }
    .orbit-auth-add svg { width: 9px; height: 9px; }
    .orbit-auth-remove {
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      width: 19px;
      height: 19px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: rgba(255, 255, 255, 0.42);
      cursor: pointer;
    }
    .orbit-auth-remove:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
    .orbit-auth-remove svg { width: 10px; height: 10px; }
    .orbit-auth-error {
      display: none;
      margin: 2px 3px 0;
      padding: 0 0 2px;
      font-size: 10.5px;
      line-height: 1.35;
      color: #ff8d85;
    }
    .orbit-auth-error.on { display: block; }
    .orbit-auth-notch {
      position: static;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding: 0 2px;
      border: 0;
      border-radius: 0;
      background: transparent;
      transform: none;
    }
    .orbit-auth-notch.has-error { border-color: transparent; }
    .orbit-auth-notch::before { display: none; }
    .orbit-auth-notch-curve { display: none; }
    .orbit-auth-continue {
      position: relative;
      z-index: 1;
      height: 27px;
      padding: 0 16px;
      border: 0;
      border-radius: 999px;
      background: #d9ff6a;
      color: #16180f;
      font: inherit;
      font-size: 10.5px;
      font-weight: 750;
      letter-spacing: 0.01em;
      white-space: nowrap;
      cursor: pointer;
      transition: background 140ms ease, transform 140ms ease;
    }
    .orbit-auth-continue:hover { background: #e4ff8d; }
    .orbit-auth-continue:active { transform: scale(0.98); }
    .orbit-auth-continue:disabled { opacity: 0.55; cursor: default; }
    .orbit-auth-cancel {
      display: block;
      margin: 4px auto 0;
      padding: 2px 8px;
      border: 0;
      background: transparent;
      color: rgba(255, 255, 255, 0.55);
      font: inherit;
      font-size: 10px;
      cursor: pointer;
    }
    .orbit-auth-cancel:hover { color: rgba(255, 255, 255, 0.85); }
    .orbit-auth-cancel[hidden] { display: none !important; }
    .orbit-access { margin-bottom: 10px; }
    .orbit-access[hidden], .orbit-access-body[hidden] { display: none !important; }
    .orbit-access-toggle {
      width: 100%;
      height: 32px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      border: 1px solid rgba(255, 255, 255, 0.11);
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.05);
      color: rgba(255, 255, 255, 0.86);
      font: inherit;
      font-size: 11px;
      font-weight: 650;
      cursor: pointer;
    }
    .orbit-access-toggle:hover { background: rgba(255, 255, 255, 0.09); }
    .orbit-access-glyph { display: grid; place-items: center; color: rgba(217, 255, 106, 0.8); }
    .orbit-access-glyph svg { width: 14px; height: 14px; }
    .orbit-access-count[hidden] { display: none !important; }
    .orbit-access-count {
      min-width: 17px;
      height: 16px;
      padding: 0 5px;
      border-radius: 999px;
      background: rgba(217, 255, 106, 0.16);
      color: #d9ff6a;
      font-size: 9.5px;
      line-height: 16px;
      text-align: center;
    }
    .orbit-access-chev { width: 13px; height: 13px; margin-left: auto; opacity: 0.5; transition: transform 150ms ease; }
    .orbit-access.open .orbit-access-chev { transform: rotate(180deg); }
    .orbit-access-body {
      margin-top: 6px;
      padding: 8px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.22);
    }
    .orbit-access-meta { font-size: 9.5px; color: rgba(255, 255, 255, 0.46); margin-bottom: 6px; }
    .orbit-access-list { max-height: 178px; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 5px; }
    .orbit-person {
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 6px 7px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.045);
    }
    .orbit-person-dot { width: 6px; height: 6px; border-radius: 50%; background: #7ee787; flex: 0 0 auto; }
    .orbit-person.revoked .orbit-person-dot { background: #ff8d85; }
    .orbit-person-text { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
    .orbit-person-text strong { font-size: 10.5px; font-weight: 650; color: rgba(255, 255, 255, 0.92); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .orbit-person-text span { font-size: 9px; color: rgba(255, 255, 255, 0.42); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .orbit-person-role { font-size: 8.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #d9ff6a; }
    .orbit-person button {
      flex: 0 0 auto;
      height: 22px;
      padding: 0 8px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 6px;
      background: transparent;
      color: rgba(255, 255, 255, 0.78);
      font: inherit;
      font-size: 9px;
      font-weight: 650;
      cursor: pointer;
    }
    .orbit-person button:hover { background: rgba(255, 255, 255, 0.12); }
    .orbit-person button.danger { border-color: rgba(255, 120, 110, 0.4); color: #ffa39a; }
    .orbit-person button.danger:hover { background: rgba(255, 120, 110, 0.14); }
    .orbit-access-foot {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 7px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .orbit-access-foot span { flex: 1; font-size: 9px; color: rgba(255, 255, 255, 0.46); }
    .orbit-access-foot button {
      height: 22px;
      padding: 0 9px;
      border: 1px solid rgba(217, 255, 106, 0.34);
      border-radius: 6px;
      background: rgba(217, 255, 106, 0.1);
      color: #d9ff6a;
      font: inherit;
      font-size: 9px;
      font-weight: 700;
      cursor: pointer;
    }
    .orbit-access-error { min-height: 11px; margin: 5px 0 0; font-size: 9px; color: #ffa39a; }
    .orbit-update {
      display: flex;
      align-items: center;
      gap: 9px;
      width: 100%;
      margin-top: 10px;
      padding: 9px 11px;
      border: 1px solid rgba(190, 242, 100, 0.4);
      border-radius: 13px;
      background: linear-gradient(100deg, rgba(190, 242, 100, 0.2), rgba(190, 242, 100, 0.07));
      color: #f4ffe0;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background var(--duration-quick, 150ms) ease, transform var(--duration-quick, 150ms) ease;
    }
    .orbit-update[hidden] { display: none; }
    .orbit-update:hover { background: linear-gradient(100deg, rgba(190, 242, 100, 0.3), rgba(190, 242, 100, 0.12)); }
    .orbit-update:active { transform: scale(0.99); }
    .orbit-update.busy { pointer-events: none; opacity: 0.7; }
    .orbit-update-dot {
      width: 7px;
      height: 7px;
      flex: 0 0 auto;
      border-radius: 50%;
      background: #bef264;
      box-shadow: 0 0 0 4px rgba(190, 242, 100, 0.16);
      animation: orbitPulse 1.8s ease-in-out infinite;
    }
    @keyframes orbitPulse {
      0%, 100% { box-shadow: 0 0 0 3px rgba(190, 242, 100, 0.14); }
      50% { box-shadow: 0 0 0 7px rgba(190, 242, 100, 0.04); }
    }
    .orbit-update-text {
      display: flex;
      flex-direction: column;
      gap: 1px;
      flex: 1;
      min-width: 0;
    }
    .orbit-update-text strong { font-size: 11.5px; font-weight: 700; letter-spacing: 0.01em; }
    .orbit-update-text > span { font-size: 10px; color: rgba(244, 255, 224, 0.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .orbit-update-cta {
      flex: 0 0 auto;
      padding: 5px 9px;
      border-radius: 7px;
      background: #d9ff6a;
      color: #16180f;
      font-size: 10px;
      font-weight: 750;
      letter-spacing: 0.01em;
    }
    .orbit-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.11em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.42);
    }
    .orbit-head strong {
      color: rgba(255, 255, 255, 0.82);
      font-weight: 700;
      letter-spacing: 0.01em;
      text-transform: none;
      font-size: 11px;
    }
    .orbit-grid { display: flex; gap: 8px; align-items: stretch; }
    .orbit-viewer {
      flex: 0 0 208px;
      width: 208px;
      display: flex;
      flex-direction: column;
      border-radius: 13px;
      border: 1px solid rgba(255, 255, 255, 0.11);
      background: rgba(16, 16, 20, 0.4);
      overflow: hidden;
    }
    .orbit-mapwrap {
      position: relative;
      flex: 1;
      min-height: 76px;
      background: #2c2c31;
      overflow: hidden;
    }
    .orbit-mapwrap img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-drag: none;
    }
    .orbit-mapwrap img[hidden] { display: none !important; }
    .orbit-mapwrap img.dragging { cursor: grabbing; }
    .orbit-mapempty {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      color: rgba(255, 255, 255, 0.35);
      pointer-events: none;
    }
    .orbit-nav {
      display: flex;
      align-items: center;
      gap: 3px;
      padding: 5px 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .orbit-nav button {
      height: 25px;
      min-width: 25px;
      padding: 0 7px;
      border: 0;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.09);
      color: rgba(255, 255, 255, 0.8);
      font: inherit;
      font-size: 11px;
      font-weight: 650;
      cursor: pointer;
      transition: background var(--duration-quick, 150ms) ease;
    }
    .orbit-nav button:hover { background: rgba(255, 255, 255, 0.18); }
    .orbit-nav button:active { transform: scale(0.96); }
    .orbit-nav #orbitZoom { min-width: 46px; font-variant-numeric: tabular-nums; }
    .orbit-nav .grow { flex: 1; }
    .orbit-side { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 5px; }
    .orbit-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
    .orbit-devices { position: relative; }
    .orbit-devices-toggle { width: 100%; }
    .orbit-devices-chev { width: 13px; height: 13px; margin-left: auto; opacity: 0.55; transition: transform 150ms ease; }
    .orbit-devices-toggle.open .orbit-devices-chev { transform: rotate(180deg); }
    .orbit-devices-menu {
      position: absolute;
      left: 0;
      right: 0;
      bottom: calc(100% + 6px);
      z-index: 8;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 5px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 11px;
      background: #141418;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55);
    }
    .orbit-devices-menu[hidden] { display: none !important; }
    .orbit-devices-menu button {
      width: 100%;
      height: 30px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 8px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: rgba(255, 255, 255, 0.84);
      font: inherit;
      font-size: 10.5px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .orbit-devices-menu button:hover { background: rgba(255, 255, 255, 0.1); }
    .orbit-act {
      height: 34px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: 1px solid rgba(255, 255, 255, 0.13);
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.075);
      color: rgba(255, 255, 255, 0.82);
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: background var(--duration-quick, 150ms) ease, color var(--duration-quick, 150ms) ease, border-color var(--duration-quick, 150ms) ease;
    }
    .orbit-act.wide { grid-column: 1 / -1; }
    .orbit-act svg { width: 13px; height: 13px; flex: 0 0 auto; }
    .orbit-act-ico { display: inline-flex; align-items: center; }
    .orbit-act-ico svg { width: 13px; height: 13px; }
    .orbit-devices-menu button svg { width: 13px; height: 13px; flex: 0 0 auto; }
    .orbit-act:hover { background: rgba(255, 255, 255, 0.15); color: #fff; }
    .orbit-act:active { transform: scale(0.98); }
    .orbit-act.on {
      background: #fff;
      border-color: #fff;
      color: #18181b;
    }
    .orbit-drawer {
      scrollbar-width: thin;
      scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
    }
    .orbit-drawer::-webkit-scrollbar { width: 6px; }
    .orbit-drawer::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.22);
      border-radius: 999px;
    }
    .orbit-drawer::-webkit-scrollbar-track { background: transparent; }
    /* The host drawer's own height/scale transition is neutralised by
       normalizeDrawer(). The motion below is the whole opening: the panel
       lifts out from behind the input bar (clip reveal) while its blocks
       cascade in. */
    .orbit-drawer {
      transform-origin: 50% 100%;
      will-change: opacity, transform, clip-path;
    }
    .orbit-drawer.orbit-drawer-in {
      animation: orbitDrawerIn var(--duration-slow, 400ms) var(--ease-smooth-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
    }
    .orbit-drawer.orbit-drawer-out {
      animation: orbitDrawerOut var(--duration-medium, 350ms) var(--ease-smooth-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
    }
    @keyframes orbitDrawerIn {
      0% {
        opacity: 0;
        transform: translateY(16px) scale(0.98);
        clip-path: inset(100% 0 0 0 round 22px);
      }
      55% { opacity: 1; }
      100% {
        opacity: 1;
        transform: translateY(0) scale(1);
        clip-path: inset(0 0 0 0 round 22px);
      }
    }
    @keyframes orbitDrawerOut {
      0% {
        opacity: 1;
        transform: translateY(0) scale(1);
        clip-path: inset(0 0 0 0 round 22px);
      }
      100% {
        opacity: 0;
        transform: translateY(14px) scale(0.98);
        clip-path: inset(100% 0 0 0 round 22px);
      }
    }
    /* Blocks follow the panel a beat later so the reveal reads as a cascade. */
    .orbit-drawer.orbit-drawer-in .orbit-head,
    .orbit-drawer.orbit-drawer-in .orbit-viewer,
    .orbit-drawer.orbit-drawer-in .orbit-side {
      animation: orbitContentIn var(--duration-fast, 250ms) var(--ease-smooth-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
    }
    .orbit-drawer.orbit-drawer-in .orbit-head { animation-delay: var(--duration-stagger, 40ms); }
    .orbit-drawer.orbit-drawer-in .orbit-viewer { animation-delay: calc(var(--duration-stagger, 40ms) * 2.75); }
    .orbit-drawer.orbit-drawer-in .orbit-side { animation-delay: calc(var(--duration-stagger, 40ms) * 3.75); }
    @keyframes orbitContentIn {
      from { opacity: 0; transform: translateY(9px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @media (prefers-reduced-motion: reduce) {
      .orbit-drawer.orbit-drawer-in,
      .orbit-drawer.orbit-drawer-out,
      .orbit-drawer.orbit-drawer-in .orbit-head,
      .orbit-drawer.orbit-drawer-in .orbit-viewer,
      .orbit-drawer.orbit-drawer-in .orbit-side {
        animation-duration: 1ms !important;
        animation-delay: 0ms !important;
      }
    }

    /* Settings: every app preference lives here, so the drawer is the one
       place to configure the app. The bar's own Settings button/panel is a
       duplicate of this section and is hidden. */
    #root button[aria-label="Open settings"],
    #root button[aria-label="Close settings"] { display: none !important; }
    .orbit-settings {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .orbit-settings-toggle {
      width: 100%;
      height: 32px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      border: 1px solid rgba(255, 255, 255, 0.11);
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.05);
      color: rgba(255, 255, 255, 0.86);
      font: inherit;
      font-size: 11px;
      font-weight: 650;
      cursor: pointer;
    }
    .orbit-settings-toggle:hover { background: rgba(255, 255, 255, 0.09); }
    .orbit-settings-glyph { display: grid; place-items: center; color: rgba(217, 255, 106, 0.8); }
    .orbit-settings-glyph svg { width: 14px; height: 14px; }
    .orbit-settings-chev { width: 13px; height: 13px; margin-left: auto; opacity: 0.5; transition: transform 150ms ease; }
    .orbit-settings.open .orbit-settings-chev { transform: rotate(180deg); }
    .orbit-settings-body {
      margin-top: 7px;
      padding: 2px 2px 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .orbit-settings-body[hidden] { display: none !important; }
    .orbit-set-group {
      margin: 7px 2px 3px;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.38);
    }
    .orbit-set-group:first-child { margin-top: 2px; }
    .orbit-set-row { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 2px; }
    .orbit-set-label {
      flex: 1;
      min-width: 0;
      font-size: 11px;
      color: rgba(255, 255, 255, 0.84);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .orbit-seg {
      display: flex;
      gap: 1px;
      padding: 1px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
    }
    .orbit-seg button {
      height: 24px;
      padding: 0 8px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: rgba(255, 255, 255, 0.62);
      font: inherit;
      font-size: 10.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .orbit-seg button:hover { color: rgba(255, 255, 255, 0.9); }
    .orbit-seg button.on { background: #fff; color: #18181b; }
    .orbit-set-select {
      max-width: 150px;
      height: 28px;
      padding: 0 22px 0 8px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 8px;
      background-color: rgba(255, 255, 255, 0.06);
      color: rgba(255, 255, 255, 0.86);
      font: inherit;
      font-size: 10.5px;
      font-weight: 600;
      appearance: none;
      cursor: pointer;
      outline: none;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%23ffffff'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 6px center;
      background-size: 8px;
    }
    .orbit-set-select option { background: #141418; color: #fff; }
    .orbit-switch {
      position: relative;
      flex: 0 0 auto;
      width: 34px;
      height: 20px;
      display: inline-block;
      cursor: pointer;
    }
    .orbit-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
    .orbit-switch span {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.16);
      transition: background 150ms ease, border-color 150ms ease;
    }
    .orbit-switch span::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.65);
      transition: transform 150ms ease, background 150ms ease;
    }
    .orbit-switch input:checked + span {
      background: rgba(217, 255, 106, 0.32);
      border-color: rgba(217, 255, 106, 0.5);
    }
    .orbit-switch input:checked + span::after { transform: translateX(14px); background: #d9ff6a; }
    .orbit-set-actions { display: flex; gap: 6px; margin-top: 6px; }
    .orbit-set-actions button {
      flex: 1;
      height: 30px;
      border: 1px solid rgba(255, 255, 255, 0.13);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.07);
      color: rgba(255, 255, 255, 0.8);
      font: inherit;
      font-size: 10.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .orbit-set-actions button:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }

    /* Command palette lives at the top of this drawer. */
    .orbit-palette-launch {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      margin: 0 0 10px;
      padding: 9px 11px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 13px;
      background: rgba(255, 255, 255, 0.055);
      color: rgba(255, 255, 255, 0.52);
      font: inherit;
      font-size: 11.5px;
      text-align: left;
      cursor: pointer;
      transition: background 150ms ease, color 150ms ease;
    }
    .orbit-palette-launch:hover { background: rgba(255, 255, 255, 0.11); color: rgba(255, 255, 255, 0.8); }
    .orbit-palette-launch svg { width: 14px; height: 14px; flex: 0 0 auto; }
    .orbit-palette-launch > span:first-of-type { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .orbit-palette { margin: 0; }
    .orbit-palette[hidden] { display: none !important; }
    /* While the palette is open the drawer is a search surface only. The
       account, board controls and settings step aside, so no result row is
       cut in half and nothing crowds the search field. */
    .orbit-drawer.orbit-palette-open {
      padding-top: 0;
      background: rgba(22, 22, 27, 0.94);
    }
    /* Long result lists scroll inside the drawer. The fade says "more below"
       so the last visible row never looks chopped off. */
    .orbit-drawer.orbit-palette-open.orbit-palette-scroll {
      -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 30px), transparent);
      mask-image: linear-gradient(to bottom, #000 calc(100% - 30px), transparent);
    }
    .orbit-drawer.orbit-palette-open > .orbit-account,
    .orbit-drawer.orbit-palette-open > .orbit-auth,
    .orbit-drawer.orbit-palette-open > .orbit-access,
    .orbit-drawer.orbit-palette-open > .orbit-head,
    .orbit-drawer.orbit-palette-open > .orbit-grid,
    .orbit-drawer.orbit-palette-open > .orbit-update,
    .orbit-drawer.orbit-palette-open > .orbit-settings { display: none !important; }
    .orbit-palette-bar {
      position: sticky;
      top: 0;
      z-index: 3;
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 -14px 8px;
      padding: 12px 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 22px 22px 0 0;
      background: rgba(24, 24, 29, 0.98);
      -webkit-backdrop-filter: blur(18px);
      backdrop-filter: blur(18px);
    }
    .orbit-palette-bar > svg { width: 14px; height: 14px; flex: 0 0 auto; opacity: 0.6; }
    .orbit-palette-input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: #fff;
      font: inherit;
      font-size: 12.5px;
    }
    .orbit-palette-input::placeholder { color: rgba(255, 255, 255, 0.38); }
    .orbit-palette-kbd {
      flex: 0 0 auto;
      padding: 2px 5px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 5px;
      color: rgba(255, 255, 255, 0.45);
      font-size: 9px;
      font-weight: 650;
    }
    .orbit-palette-list {
      margin-top: 2px;
      padding-bottom: 2px;
    }
    .orbit-palette-group {
      padding: 7px 8px 3px;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.36);
    }
    .orbit-palette-item {
      display: flex;
      align-items: center;
      gap: 9px;
      width: 100%;
      padding: 7px 9px;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: rgba(255, 255, 255, 0.86);
      text-align: left;
      font: inherit;
      cursor: pointer;
    }
    .orbit-palette-item:hover { background: rgba(255, 255, 255, 0.08); }
    .orbit-palette-item.on { background: #fff; color: #18181b; }
    .orbit-palette-item .ico { width: 16px; height: 16px; flex: 0 0 auto; display: grid; place-items: center; opacity: 0.8; }
    .orbit-palette-item .ico svg { width: 14px; height: 14px; }
    .orbit-palette-item .txt { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
    .orbit-palette-item .lbl { font-size: 11.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .orbit-palette-item .sub { font-size: 10px; color: rgba(255, 255, 255, 0.42); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .orbit-palette-item.on .sub { color: rgba(24, 24, 27, 0.62); }
    .orbit-palette-item .kbd { flex: 0 0 auto; font-size: 9.5px; color: rgba(255, 255, 255, 0.42); }
    .orbit-palette-item.on .kbd { color: rgba(24, 24, 27, 0.55); }
    .orbit-palette-empty { padding: 12px 9px; font-size: 11px; color: rgba(255, 255, 255, 0.45); }
    .orbit-palette-foot {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 8px;
      padding: 8px 9px 2px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
      font-size: 9.5px;
      color: rgba(255, 255, 255, 0.38);
    }
    .orbit-palette-foot b {
      display: inline-block;
      min-width: 15px;
      margin-right: 3px;
      padding: 1px 4px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 4px;
      color: rgba(255, 255, 255, 0.6);
      font-size: 9px;
      font-weight: 650;
      text-align: center;
    }

    @media (max-width: 620px) {
      .orbit-grid { flex-direction: column; }
      .orbit-viewer { width: 100%; flex: 0 0 auto; }
      .orbit-mapwrap { height: 80px; }
      .orbit-actions { grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); }
    }
  `;

  function findDrawer() {
    // Only the animated drawer, never the input row (which also uses overflow-hidden).
    return document.querySelector('#root .origin-bottom.overflow-hidden');
  }

  function drawerIsOpen() {
    return !!document.querySelector('[title="Close drawer"]');
  }

  // The canvas asks for the drawer (first run, a covered widget, or a sign-in
  // prompt) but only the bar can press its own toggle.
  function openDrawer() {
    if (drawerIsOpen()) return true;
    const toggle = document.querySelector('[title="Open drawer"], [aria-label="Open drawer"]');
    if (!toggle) return false;
    toggle.click();
    return true;
  }

  // The prebuilt drawer animates its own height, but our controls are added
  // after that measurement. While it is open, let it size to its content.
  function normalizeDrawer() {
    if (!drawerIsOpen() || !document.getElementById('orbitDrawer')) return;
    const drawer = findDrawer();
    if (!drawer) return;
    if (drawer.style.opacity !== '1') drawer.style.opacity = '1';
    if (drawer.style.transform !== 'none') drawer.style.transform = 'none';

    // Measure at natural height first, then cap it when the host window is
    // too short. The input row must always stay visible, so only the controls
    // scroll inside the drawer.
    if (drawer.style.height !== 'auto') drawer.style.height = 'auto';
    const natural = drawer.scrollHeight;
    const maxDrawer = STATE.limit ? Math.max(120, STATE.limit - 104) : 0;
    if (maxDrawer && natural > maxDrawer) {
      drawer.style.height = maxDrawer + 'px';
      drawer.style.overflowY = 'auto';
      drawer.style.overscrollBehavior = 'contain';
    } else {
      drawer.style.height = 'auto';
      if (drawer.style.overflowY) drawer.style.overflowY = '';
      if (drawer.style.overscrollBehavior) drawer.style.overscrollBehavior = '';
    }
    updatePaletteScroll();
  }

  const ACTIONS_CSS = `
    .tb-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      flex: 0 0 auto;
      border: 0;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.12);
      color: rgba(255, 255, 255, 0.92);
      cursor: pointer;
      transition: background 160ms ease, transform 160ms ease, opacity 160ms ease;
    }
    .tb-action:hover { background: rgba(255, 255, 255, 0.22); }
    .tb-action:active { transform: scale(0.94); }
    .tb-action svg { width: 17px; height: 17px; display: block; }
    .tb-attach { margin-right: 10px; }
    .tb-attach { position: relative; }
    /* The avatar is mirrored to the page bubble, so its empty slot goes away. */
    #root div[title="AI Robot Assistant"] {
      width: 0 !important;
      min-width: 0 !important;
      margin-right: 0 !important;
      overflow: hidden !important;
    }
    .tb-call { margin-right: 8px; }
    .tb-call.on { background: rgba(16, 185, 129, 0.92); color: #04140d; }
    .tb-call.on:hover { background: #10b981; }
    .tb-count {
      position: absolute;
      top: -3px;
      right: -3px;
      min-width: 15px;
      height: 15px;
      padding: 0 3px;
      border-radius: 999px;
      background: #205bff;
      color: #fff;
      font: 700 9px/15px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      text-align: center;
      display: none;
    }
    .tb-count.on { display: block; }
    .tb-stop {
      display: none;
      background: rgba(255, 255, 255, 0.16);
      color: #fff;
    }
    .tb-stop.on { display: inline-flex; }
    .tb-stop:hover { background: rgba(255, 255, 255, 0.26); }
  `;

  function barInput() {
    return currentInput();
  }

  function barPill() {
    const input = barInput();
    if (!input) return null;
    const wrap = input.parentElement;
    return wrap ? wrap.parentElement : null;
  }

  function syncAttachments() {
    try {
      window.dispatchEvent(new CustomEvent('tb-attachments', { detail: attachments.slice() }));
    } catch (_) {}
  }

  function renderAttachments() {
    const attach = document.getElementById('tbAttachBtn');
    if (attach) {
      let badge = attach.querySelector('.tb-count');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'tb-count';
        attach.appendChild(badge);
      }
      badge.textContent = String(attachments.length);
      badge.classList.toggle('on', attachments.length > 0);
    }
    syncAttachments();
  }

  function updateStopState() {
    const stop = document.getElementById('tbStopBtn');
    if (!stop) return;
    stop.classList.toggle('on', STATE.rakazo && STATE.running);
  }

  window.addEventListener('tb-attachments-request', syncAttachments);
  window.addEventListener('tb-attach-remove', (event) => {
    const index = Number(event && event.detail && event.detail.index);
    if (!Number.isInteger(index) || index < 0 || index >= attachments.length) return;
    attachments = attachments.filter((_, i) => i !== index);
    renderAttachments();
  });
  window.addEventListener('tb-attach-clear', () => {
    if (!attachments.length) return;
    attachments = [];
    renderAttachments();
  });

  const ATTACH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  const CALL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.7a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.4 1.8.6 2.7.7a2 2 0 0 1 1.9 2.2z"/></svg>';
  const STOP_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';

  function ensureBarActions() {
    if (!document.getElementById('tbActionsStyle')) {
      const style = document.createElement('style');
      style.id = 'tbActionsStyle';
      style.textContent = ACTIONS_CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    const input = barInput();
    const pill = barPill();
    if (!input || !pill) return;

    let attach = document.getElementById('tbAttachBtn');
    if (!attach || !attach.isConnected) {
      attach = document.createElement('button');
      attach.type = 'button';
      attach.id = 'tbAttachBtn';
      attach.className = 'tb-action tb-attach';
      attach.title = 'Attach a file';
      attach.setAttribute('aria-label', 'Attach a file');
      attach.innerHTML = ATTACH_ICON;
      attach.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        post({ type: 'tb-attach-request' });
      });
      pill.insertBefore(attach, input.parentElement);
    }

    // Live call: sits left of the plus button and opens the call strip on the
    // board. The board answers with orbit-call so the button stays in step.
    let call = document.getElementById('tbCallBtn');
    if (!call || !call.isConnected) {
      call = document.createElement('button');
      call.type = 'button';
      call.id = 'tbCallBtn';
      call.className = 'tb-action tb-call';
      call.title = 'Live call';
      call.setAttribute('aria-label', 'Live call');
      call.innerHTML = CALL_ICON;
      call.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const next = !call.classList.contains('on');
        call.classList.toggle('on', next);
        post({ type: 'tb-call', active: next });
      });
      pill.insertBefore(call, attach);
    }

    let stop = document.getElementById('tbStopBtn');
    if (!stop || !stop.isConnected) {
      stop = document.createElement('button');
      stop.type = 'button';
      stop.id = 'tbStopBtn';
      stop.className = 'tb-action tb-stop';
      stop.title = 'Stop response';
      stop.setAttribute('aria-label', 'Stop response');
      stop.innerHTML = STOP_ICON;
      stop.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        post({ type: 'tb-stop' });
      });
      // The pill's last child is the drawer trigger. The stop button belongs in
      // the right-hand controls cluster just before it, not on the drawer.
      const drawer = pill.lastElementChild;
      const cluster = drawer && drawer.previousElementSibling;
      if (cluster) cluster.insertBefore(stop, cluster.firstElementChild);
      else pill.appendChild(stop);
    }

    renderAttachments();
    updateStopState();
  }

  /* ---------------- virtual device starters ---------------- */
  const SIMS = [
    { provider: 'duorex', label: 'Virtual devices simulators', icon: '📱' },
    { provider: 'terminal-phone', label: 'iPhone', icon: '📲' },
    { provider: 'terminal-mac', label: 'macOS VM', icon: '🖥' },
    { provider: 'atlas', label: 'Atlas', icon: '🌐' },
    { provider: 'zivaibot', label: 'ZivaiBot widget', icon: '🤖' },
  ];

  const SIMS_CSS = `
    .tb-sims {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      margin: 0 0 8px;
      padding: 0 6px;
    }
    .tb-sims-label {
      font: 600 9.5px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.38);
      margin-right: 2px;
      white-space: nowrap;
    }
    .tb-sim {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 10px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.86);
      font: 600 11px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      cursor: pointer;
      white-space: nowrap;
      transition: background 150ms ease, border-color 150ms ease, opacity 150ms ease;
    }
    .tb-sim span.ico { font-size: 11px; }
    .tb-sim:hover { background: rgba(255, 255, 255, 0.18); border-color: rgba(255, 255, 255, 0.28); }
    .tb-sim:active { transform: scale(0.96); }
    .tb-sim.busy { opacity: 0.62; cursor: default; }
    .tb-sim.done { border-color: rgba(52, 211, 153, 0.5); }
  `;

  function ensureSimButtons() {
    const pill = barPill();
    if (!pill || !pill.parentElement) return;
    if (!document.getElementById('tbSimsStyle')) {
      const style = document.createElement('style');
      style.id = 'tbSimsStyle';
      style.textContent = SIMS_CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    let row = document.getElementById('tbSims');
    if (!row || !row.isConnected) {
      row = document.createElement('div');
      row.id = 'tbSims';
      row.className = 'tb-sims';
      row.innerHTML = '<span class="tb-sims-label">Virtual devices simulators</span>' + SIMS.map((sim) =>
        '<button type="button" class="tb-sim" data-sim="' + sim.provider + '" title="Start ' + sim.label + ' with one press">' +
        '<span class="ico">' + sim.icon + '</span><span class="txt">' + sim.label + '</span></button>').join('');
      pill.parentElement.insertBefore(row, pill);
      row.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-sim]');
        if (!btn) return;
        event.preventDefault();
        event.stopPropagation();
        if (btn.classList.contains('busy')) return;
        const provider = btn.getAttribute('data-sim');
        markSim(provider, 'starting');
        post({ type: 'tb-start-sim', provider });
        setTimeout(() => {
          if (btn.classList.contains('busy')) markSim(provider, 'idle');
        }, 12000);
      });
    }
  }

  function markSim(provider, state) {
    const btn = document.querySelector('[data-sim="' + provider + '"]');
    if (!btn) return;
    const sim = SIMS.find((item) => item.provider === provider) || { label: 'simulator' };
    const txt = btn.querySelector('.txt');
    btn.classList.toggle('busy', state === 'starting');
    btn.classList.toggle('done', state === 'running');
    if (txt) txt.textContent = state === 'starting' ? 'Starting…' : state === 'running' ? sim.label + ' · on' : sim.label;
  }

  function updateBarPlaceholder() {
    const input = barInput();
    if (!input) return;
    // Never overwrite the live prompt overlay (typed text + caret).
    if (input.value) return;
    const fake = input.parentElement && input.parentElement.firstElementChild;
    if (!fake || fake.querySelector('.tb-prompt-scroll')) return;
    const label = fake.lastElementChild;
    if (!label || label.tagName !== 'SPAN' || !label.textContent) return;
    // Let SpotlightBar's own target placeholder show when an OpenMausBot chat is active.
    try {
      const bus = window.__AKRA_OMB_BUS__;
      const st = bus && typeof bus.getState === 'function' ? bus.getState() : null;
      if (st && st.active && st.targetName) return;
    } catch (_) {}
    const next = STATE.rakazo ? 'Message AKRA' : 'Search or Ask';
    if (label.textContent !== next) label.textContent = next;
  }

  /* ---------------- command palette (⌘K, home = this drawer) ---------------- */
  const palette = { open: false, query: '', groups: [], items: [], index: 0 };
  const PALETTE_ICONS = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
    frame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>',
    board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2 3 14h8l-1 8 10-12h-8z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>',
  };

  function paletteIcon(name) {
    return PALETTE_ICONS[name] || PALETTE_ICONS.search;
  }

  function paletteEscape(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function renderPalette() {
    const list = document.getElementById('orbitPaletteList');
    if (!list) return;
    palette.items = [];
    palette.groups.forEach((group) => {
      (group.items || []).forEach((item) => palette.items.push(item));
    });
    if (!palette.items.length) {
      list.innerHTML = '<div class="orbit-palette-empty">No matches</div>';
      return;
    }
    if (palette.index >= palette.items.length) palette.index = palette.items.length - 1;
    if (palette.index < 0) palette.index = 0;
    let html = '';
    let flat = 0;
    palette.groups.forEach((group) => {
      if (!group.items || !group.items.length) return;
      html += '<div class="orbit-palette-group">' + paletteEscape(group.group) + '</div>';
      group.items.forEach((item) => {
        const index = flat++;
        item.__index = index;
        html += '<button type="button" role="option" aria-selected="' + (index === palette.index) + '" class="orbit-palette-item' + (index === palette.index ? ' on' : '') + '" data-palette-index="' + index + '">'
          + '<span class="ico">' + paletteIcon(item.icon) + '</span>'
          + '<span class="txt"><span class="lbl">' + paletteEscape(item.label) + '</span>'
          + (item.description ? '<span class="sub">' + paletteEscape(item.description) + '</span>' : '')
          + '</span>'
          + (item.shortcut ? '<span class="kbd">' + paletteEscape(item.shortcut) + '</span>' : '')
          + '</button>';
      });
    });
    list.innerHTML = html;
    const active = list.querySelector('.orbit-palette-item.on');
    if (active) active.scrollIntoView({ block: 'nearest' });
    updatePaletteScroll();
  }

  function updatePaletteScroll() {
    const wrap = document.getElementById('orbitDrawer');
    if (!wrap) return;
    const scrolls = wrap.classList.contains('orbit-palette-open') && wrap.scrollHeight > wrap.clientHeight + 4;
    wrap.classList.toggle('orbit-palette-scroll', scrolls);
  }

  function paletteSelect(index) {
    if (!palette.items.length) return;
    const next = Math.max(0, Math.min(palette.items.length - 1, index));
    if (next === palette.index) return;
    palette.index = next;
    const list = document.getElementById('orbitPaletteList');
    if (!list) return;
    list.querySelectorAll('.orbit-palette-item').forEach((el) => {
      const on = Number(el.dataset.paletteIndex) === next;
      el.classList.toggle('on', on);
      el.setAttribute('aria-selected', String(on));
    });
    const active = list.querySelector('.orbit-palette-item.on');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function paletteRun(index) {
    const item = palette.items[index];
    if (!item) return;
    post({ type: 'tb-palette-run', id: item.id, kind: item.kind, targetId: item.targetId || '' });
    closePalette();
    closeDrawer();
  }

  function openPalette() {
    const el = document.getElementById('orbitPalette');
    if (!el) return;
    const launch = document.getElementById('orbitPaletteOpen');
    if (launch) launch.hidden = true;
    palette.open = true;
    palette.query = '';
    palette.index = 0;
    el.hidden = false;
    const wrap = document.getElementById('orbitDrawer');
    if (wrap) {
      wrap.classList.add('orbit-palette-open');
      wrap.scrollTop = 0;
    }
    const input = document.getElementById('orbitPaletteInput');
    if (input) {
      input.value = '';
      setTimeout(() => { try { input.focus(); } catch (_) {} }, 40);
    }
    post({ type: 'tb-palette-search', query: '' });
    normalizeDrawer();
    updatePaletteScroll();
  }

  function closePalette() {
    const launch = document.getElementById('orbitPaletteOpen');
    if (launch) launch.hidden = false;
    if (!palette.open) return;
    palette.open = false;
    const el = document.getElementById('orbitPalette');
    if (el) el.hidden = true;
    const wrap = document.getElementById('orbitDrawer');
    if (wrap) {
      wrap.classList.remove('orbit-palette-open');
      wrap.classList.remove('orbit-palette-scroll');
    }
    const input = document.getElementById('orbitPaletteInput');
    if (input && document.activeElement === input) input.blur();
    normalizeDrawer();
  }

  function closeDrawer() {
    const toggle = document.querySelector('[title="Close drawer"], [aria-label="Close drawer"]');
    if (toggle) toggle.click();
  }

  function bindPalette(wrap) {
    const input = wrap.querySelector('#orbitPaletteInput');
    const list = wrap.querySelector('#orbitPaletteList');
    if (!input || !list) return;
    const launch = wrap.querySelector('#orbitPaletteOpen');
    if (launch) {
      launch.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPalette();
      });
    }
    input.addEventListener('input', () => {
      palette.query = input.value;
      palette.index = 0;
      post({ type: 'tb-palette-search', query: palette.query });
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        paletteSelect(palette.index + 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        paletteSelect(palette.index - 1);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        paletteRun(palette.index);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        // Close only the palette, so the board controls stay in the drawer.
        closePalette();
      }
    });
    list.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-palette-index]');
      if (!btn) return;
      event.preventDefault();
      event.stopPropagation();
      paletteRun(Number(btn.dataset.paletteIndex));
    });
  }

  function ensureControls() {
    // Orbit moved fully into the OpenMausBot widget; the typing bar no longer
    // mounts an Orbit drawer or its controls.
    return;
    if (injecting) return;
    // The React drawer renders this slot inside its own glass panel; without
    // the slot the drawer is closed and there is nowhere to mount controls.
    const mount = document.getElementById('orbitDrawerMount');
    if (!mount) return;
    mount.classList.add('orbit-drawer-host');
    const existing = document.getElementById('orbitDrawer');
    if (existing) {
      if (existing.parentElement !== mount) mount.appendChild(existing);
      return;
    }
    injecting = true;
    try {
      if (!document.getElementById('orbitDrawerStyle')) {
        const style = document.createElement('style');
        style.id = 'orbitDrawerStyle';
        style.textContent = DRAWER_CSS;
        document.head.appendChild(style);
      }

      const wrap = document.createElement('div');
      wrap.id = 'orbitDrawer';
      wrap.className = 'orbit-drawer';
      wrap.innerHTML = `
        <div class="orbit-palette" id="orbitPalette" hidden>
          <div class="orbit-palette-bar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
            <input id="orbitPaletteInput" class="orbit-palette-input" type="text" placeholder="Search widgets, notes and commands…" autocomplete="off" spellcheck="false" aria-label="Command palette search" />
            <span class="orbit-palette-kbd">esc</span>
          </div>
          <div class="orbit-palette-list" id="orbitPaletteList" role="listbox" aria-label="Command palette results"></div>
          <div class="orbit-palette-foot">
            <span><b>↑</b><b>↓</b> move</span>
            <span><b>↵</b> run</span>
            <span><b>esc</b> close</span>
          </div>
        </div>
        <button type="button" class="orbit-palette-launch" id="orbitPaletteOpen" title="Search widgets, notes and commands">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
          <span>Search or run a command</span>
          <span class="orbit-palette-kbd">⌘K</span>
        </button>
        <div class="orbit-account" id="orbitAccount">
          <div class="orbit-avatar" id="orbitAvatar">A</div>
          <div class="orbit-account-text">
            <strong id="orbitAccountName">Sign in to AKRA</strong>
            <span id="orbitAccountId">One account for every widget</span>
          </div>
          <button type="button" class="orbit-account-btn orbit-signout" id="orbitSignOut" data-o="sign-out" title="Sign out" aria-label="Sign out" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3"/><path d="M16 8l4 4-4 4"/><path d="M20 12H9"/></svg>
          </button>
          <button type="button" class="orbit-account-btn" id="orbitAccountBtn">Sign in</button>
        </div>
        <form class="orbit-auth" id="orbitAuthForm" novalidate hidden aria-label="Sign in to AKRA">
          <div class="orbit-auth-wrap">
            <div class="orbit-auth-card" id="orbitAuthCard">
              <div class="orbit-auth-rows" id="orbitAuthRows"></div>
              <p class="orbit-auth-error" id="orbitAuthError" role="alert"></p>
            </div>
            <div class="orbit-auth-notch" id="orbitAuthNotch">
              <svg class="orbit-auth-notch-curve left" viewBox="0 0 16 16" aria-hidden="true">
                <path class="fill" d="M 0 0 C 8.837 0 16 7.163 16 16 V 0 H 0 Z" />
                <path class="line" d="M 0 0 C 8.837 0 16 7.163 16 16" />
              </svg>
              <svg class="orbit-auth-notch-curve right" viewBox="0 0 16 16" aria-hidden="true">
                <path class="fill" d="M 0 16 C 0 7.163 7.163 0 16 0 H 0 V 16 Z" />
                <path class="line" d="M 0 16 C 0 7.163 7.163 0 16 0" />
              </svg>
              <button type="submit" class="orbit-auth-continue" id="orbitAuthGo">Continue</button>
            </div>
          </div>
          <button type="button" class="orbit-auth-cancel" id="orbitAuthCancel" hidden>Cancel</button>
        </form>
        <div class="orbit-access" id="orbitAccess" hidden>
          <button type="button" class="orbit-access-toggle" id="orbitAccessToggle">
            <span class="orbit-access-glyph" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2a5 5 0 0 1 3 4.8"/></svg>
            </span>
            <span>People</span>
            <span class="orbit-access-count" id="orbitAccessCount">0</span>
            <svg class="orbit-access-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="orbit-access-body" id="orbitAccessBody" hidden>
            <div class="orbit-access-meta" id="orbitAccessMeta">Loading people…</div>
            <div class="orbit-access-list" id="orbitAccessList"></div>
            <div class="orbit-access-foot">
              <span id="orbitAccessSheet">Sheet: not connected</span>
              <button type="button" id="orbitAccessSync">Sync now</button>
            </div>
            <p class="orbit-access-error" id="orbitAccessError"></p>
          </div>
        </div>
        <div class="orbit-head"><strong>Board</strong><span id="orbitHeadMeta">100% view</span></div>
        <div class="orbit-grid">
          <div class="orbit-viewer">
            <div class="orbit-mapwrap" id="orbitMapWrap">
              <img id="orbitMap" alt="Board map" draggable="false" hidden />
              <div class="orbit-mapempty" id="orbitMapEmpty">No objects yet</div>
            </div>
            <div class="orbit-nav">
              <button type="button" data-o="zoom-out" title="Zoom out">−</button>
              <button type="button" data-o="zoom-reset" id="orbitZoom" title="Reset to 100%">100%</button>
              <button type="button" data-o="zoom-in" title="Zoom in">+</button>
              <span class="grow"></span>
              <button type="button" data-o="fit" title="Fit everything">Fit</button>
            </div>
          </div>
          <div class="orbit-side">
            <div class="orbit-actions">
              <button type="button" class="orbit-act" data-o="view-lock" id="orbitViewLock" title="Lock the view">${ICONS.view}<span>View lock</span></button>
              <button type="button" class="orbit-act" data-o="move-lock" id="orbitMoveLock" title="Lock widget movement">${ICONS.move}<span>Move lock</span></button>
              <button type="button" class="orbit-act" data-o="new-widget" title="Create a widget">${ICONS.plus}<span>New widget</span></button>
              <button type="button" class="orbit-act" data-o="arrange" title="Auto arrange every widget in a tidy grid">${ICONS.arrange}<span>Arrange</span></button>
            </div>
            <div class="orbit-devices" id="orbitDevices">
              <button type="button" class="orbit-act wide orbit-devices-toggle" id="orbitDevicesToggle" aria-expanded="false" aria-controls="orbitDevicesMenu" title="Open device options">
                <span class="orbit-act-ico">${ICONS.device}</span><span>Virtual devices</span>
                <svg class="orbit-devices-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
              </button>
              <div class="orbit-devices-menu" id="orbitDevicesMenu" hidden role="menu">
                <button type="button" role="menuitem" data-o="virtual-devices" title="Open Virtual devices simulators">${ICONS.screen}<span>Virtual devices</span></button>
                <button type="button" role="menuitem" data-o="remove-virtual-devices" title="Remove the Virtual devices simulator widget from the board">${ICONS.trash}<span>Remove Virtual devices</span></button>
                <button type="button" role="menuitem" data-o="live-screen" title="Start the live screen and grant screen access">${ICONS.eye}<span>Live screen</span></button>
                <button type="button" role="menuitem" data-sim="duorex" title="Start the iPhone Duo simulator">${ICONS.phone}<span>iPhone Duo</span></button>
                <button type="button" role="menuitem" data-sim="terminal-phone" title="Start the iPhone simulator">${ICONS.phone}<span>iPhone</span></button>
                <button type="button" role="menuitem" data-sim="terminal-mac" title="Start the macOS VM">${ICONS.screen}<span>macOS VM</span></button>
                <button type="button" role="menuitem" data-sim="atlas" title="Install and open Atlas, the hidden desktop for agents">${ICONS.screen}<span>Atlas</span></button>
              </div>
            </div>
          </div>
        </div>
        <button type="button" class="orbit-update" id="updateBtn" hidden>
          <span class="orbit-update-dot"></span>
          <span class="orbit-update-text"><strong>Update ready</strong><span id="updateNote">A newer AKRA build is available</span></span>
          <span class="orbit-update-cta" id="updateCta">Restart &amp; update</span>
        </button>
        <div class="orbit-settings" id="orbitSettings">
          <button type="button" class="orbit-settings-toggle" id="orbitSettingsToggle" aria-expanded="false" aria-controls="orbitSettingsBody" title="Open app settings">
            <span class="orbit-settings-glyph" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6h.09A1.7 1.7 0 0 0 10 3.05V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>
            </span>
            <span>App settings</span>
            <svg class="orbit-settings-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="orbit-settings-body" id="orbitSettingsBody" hidden>
            <div class="orbit-set-group">Appearance</div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Theme</span>
              <div class="orbit-seg" data-seg="theme" role="group" aria-label="Theme">
                <button type="button" data-pref="theme" data-value="light">Light</button>
                <button type="button" data-pref="theme" data-value="dark">Dark</button>
                <button type="button" data-pref="theme" data-value="system">Auto</button>
                <button type="button" data-pref="theme" data-value="glass">Glass</button>
              </div>
            </div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Canvas</span>
              <select class="orbit-set-select" id="orbitPrefCanvas" data-pref="canvasBg" aria-label="Canvas background">
                <option value="dots">Dots</option>
                <option value="lines">Lines</option>
                <option value="plain">Plain</option>
                <option value="gradient-1">Gradient 1</option>
                <option value="gradient-2">Gradient 2</option>
                <option value="gradient-3">Gradient 3</option>
                <option value="glass">Glass studio</option>
              </select>
            </div>
            <div class="orbit-set-group">Prompt bar</div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Sound feedback</span>
              <label class="orbit-switch"><input type="checkbox" id="orbitPrefSound" data-pref="sound" aria-label="Sound feedback"><span></span></label>
            </div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Caret glow</span>
              <label class="orbit-switch"><input type="checkbox" id="orbitPrefAmber" data-pref="amber" aria-label="Caret glow"><span></span></label>
            </div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Model engine</span>
              <div class="orbit-seg" data-seg="model" role="group" aria-label="Model engine">
                <button type="button" data-pref="model" data-value="flash">Flash</button>
                <button type="button" data-pref="model" data-value="pro">Pro</button>
                <button type="button" data-pref="model" data-value="claude">Claude</button>
              </div>
            </div>
            <div class="orbit-set-group">Voice</div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Push to talk</span>
              <label class="orbit-switch"><input type="checkbox" id="orbitPrefPTT" data-pref="voice.pushToTalk" aria-label="Push to talk"><span></span></label>
            </div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Auto-send dictation</span>
              <label class="orbit-switch"><input type="checkbox" id="orbitPrefAutoSend" data-pref="voice.autoSend" aria-label="Auto-send dictation"><span></span></label>
            </div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Language</span>
              <select class="orbit-set-select" id="orbitPrefLang" data-pref="voice.language" aria-label="Dictation language">
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="es-ES">Spanish</option>
                <option value="fr-FR">French</option>
                <option value="de-DE">German</option>
                <option value="pt-BR">Portuguese</option>
                <option value="hi-IN">Hindi</option>
                <option value="ar-SA">Arabic</option>
                <option value="zh-CN">Chinese</option>
                <option value="ja-JP">Japanese</option>
                <option value="ko-KR">Korean</option>
                <option value="ru-RU">Russian</option>
              </select>
            </div>
            <div class="orbit-set-row">
              <span class="orbit-set-label">Transcription</span>
              <select class="orbit-set-select" id="orbitPrefService" data-pref="voice.transcriptionService" aria-label="Transcription service">
                <option value="web-speech">Browser</option>
                <option value="whisper-api">Whisper API</option>
                <option value="whisper-cpp">Whisper local</option>
              </select>
            </div>
            <div class="orbit-set-group">Workspace</div>
            <div class="orbit-set-actions">
              <button type="button" data-pref-action="replay-tour">Replay welcome tour</button>
              <button type="button" data-pref-action="shortcuts">Keyboard shortcuts</button>
            </div>
            <div class="orbit-set-group">Updates</div>
            <div class="orbit-set-row">
              <span class="orbit-set-label" id="orbitPrefVersion">Version —</span>
            </div>
            <div class="orbit-set-actions">
              <button type="button" data-pref-update="check" id="orbitPrefUpdateBtn">Check for updates</button>
            </div>
            <div class="orbit-access-meta" id="orbitPrefUpdateStatus">AKRA checks GitHub for new versions.</div>
          </div>
        </div>`;
      mount.appendChild(wrap);
      mapSrc = '';
      bindPalette(wrap);

      wrap.addEventListener('click', (event) => {
        const devToggle = event.target.closest('#orbitDevicesToggle');
        if (devToggle) {
          event.preventDefault();
          event.stopPropagation();
          setDevicesOpen(!STATE.devicesOpen);
          return;
        }
        if (STATE.devicesOpen && !event.target.closest('#orbitDevices')) {
          setDevicesOpen(false);
        }
        if (event.target.closest('#orbitDevicesMenu')) {
          setDevicesOpen(false);
        }
        const updateBtn = event.target.closest('#updateBtn');
        if (updateBtn) {
          event.preventDefault();
          event.stopPropagation();
          if (STATE.updateBusy) return;
          STATE.updateBusy = true;
          renderUpdate();
          post({ type: 'tb-update-apply' });
          return;
        }
        const simBtn = event.target.closest('[data-sim]');
        if (simBtn) {
          event.preventDefault();
          event.stopPropagation();
          const provider = simBtn.getAttribute('data-sim');
          simBtn.classList.add('busy');
          const txt = simBtn.querySelector('span');
          if (txt) txt.textContent = 'Starting…';
          post({ type: 'tb-start-sim', provider });
          setTimeout(() => {
            if (simBtn.classList.contains('busy')) {
              simBtn.classList.remove('busy');
              const s = SIMS.find((x) => x.provider === provider);
              const t = simBtn.querySelector('span');
              if (t && s) t.textContent = s.label;
            }
          }, 12000);
          return;
        }
        const accessBtn = event.target.closest('[data-access]');
        if (accessBtn) {
          event.preventDefault();
          event.stopPropagation();
          const status = accessBtn.dataset.access === 'restore' ? 'active' : 'revoked';
          accessBtn.disabled = true;
          accessBtn.textContent = status === 'revoked' ? 'Revoking…' : 'Restoring…';
          STATE.accessLoading = true;
          STATE.accessError = '';
          renderAccess();
          post({ type: 'tb-access-status', key: accessBtn.dataset.key, status });
          return;
        }
        const btn = event.target.closest('[data-o]');
        if (!btn) return;
        event.preventDefault();
        event.stopPropagation();
        post({ type: 'tb-control', action: btn.dataset.o });
      });

      const settingsEl = wrap.querySelector('#orbitSettings');
      if (settingsEl) {
        settingsEl.addEventListener('click', (event) => {
          const toggle = event.target.closest('#orbitSettingsToggle');
          if (toggle) {
            event.preventDefault();
            event.stopPropagation();
            setSettingsOpen(!STATE.settingsOpen);
            return;
          }
          const prefBtn = event.target.closest('button[data-pref]');
          if (prefBtn) {
            event.preventDefault();
            event.stopPropagation();
            setPref(prefBtn.getAttribute('data-pref'), prefBtn.getAttribute('data-value'));
            return;
          }
          const updateBtn = event.target.closest('[data-pref-update]');
          if (updateBtn) {
            event.preventDefault();
            event.stopPropagation();
            STATE.updateChecking = true;
            renderUpdate();
            post({ type: 'tb-update-check', force: true });
            return;
          }
          const action = event.target.closest('[data-pref-action]');
          if (action) {
            event.preventDefault();
            event.stopPropagation();
            post({ type: 'tb-pref', key: action.getAttribute('data-pref-action'), value: true });
          }
        });
        settingsEl.addEventListener('change', (event) => {
          const field = event.target.closest('[data-pref]');
          if (!field) return;
          setPref(field.getAttribute('data-pref'), field.type === 'checkbox' ? field.checked : field.value);
        });
      }

      const accountBtn = wrap.querySelector('#orbitAccountBtn');
      if (accountBtn) {
        accountBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          openAuthForm();
        });
      }
      const authCancel = wrap.querySelector('#orbitAuthCancel');
      if (authCancel) {
        authCancel.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeAuthForm();
        });
      }
      const authForm = wrap.querySelector('#orbitAuthForm');
      if (authForm) {
        authForm.addEventListener('submit', (event) => {
          event.preventDefault();
          event.stopPropagation();
          submitAuth();
        });
      }

      const accessToggle = wrap.querySelector('#orbitAccessToggle');
      if (accessToggle) {
        accessToggle.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          STATE.accessOpen = !STATE.accessOpen;
          if (STATE.accessOpen) {
            STATE.accessLoading = true;
            post({ type: 'tb-access-list' });
          }
          renderAccess();
          normalizeDrawer();
        });
      }
      const accessSync = wrap.querySelector('#orbitAccessSync');
      if (accessSync) {
        accessSync.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          STATE.accessLoading = true;
          STATE.accessError = '';
          renderAccess();
          post({ type: 'tb-access-sync' });
        });
      }

      const img = wrap.querySelector('#orbitMap');
      if (img) {
        const sendMap = (event) => {
          const rect = img.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          post({
            type: 'tb-map',
            nx: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
            ny: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
          });
        };
        img.addEventListener('pointerdown', (event) => {
          if (event.button !== 0) return;
          mapDragging = true;
          img.classList.add('dragging');
          try { img.setPointerCapture(event.pointerId); } catch (_) {}
          sendMap(event);
          event.preventDefault();
          event.stopPropagation();
        });
        img.addEventListener('pointermove', (event) => {
          if (!mapDragging) return;
          sendMap(event);
          event.preventDefault();
        });
        const endMap = (event) => {
          mapDragging = false;
          img.classList.remove('dragging');
          try { img.releasePointerCapture(event.pointerId); } catch (_) {}
        };
        img.addEventListener('pointerup', endMap);
        img.addEventListener('pointercancel', endMap);
        img.addEventListener('error', () => {
          img.hidden = true;
          img.style.display = 'none';
          img.removeAttribute('src');
          mapSrc = STATE.map;
          const empty = document.getElementById('orbitMapEmpty');
          if (empty) empty.style.display = '';
        });
      }
      wireAuthRows();
      renderAuthRows();
      normalizeDrawer();
      renderAccount();
      renderSettings();
      [40, 140, 320].forEach((delay) => setTimeout(normalizeDrawer, delay));
    } finally {
      injecting = false;
    }
  }

  /* ---------------- multi-contact sign-in (notched bar) ---------------- */
  const AUTH_COUNTRY_CODES = [
    '+1', '+7', '+20', '+27', '+31', '+32', '+33', '+34', '+39', '+41', '+43', '+44',
    '+45', '+46', '+47', '+48', '+49', '+52', '+54', '+55', '+60', '+61', '+62', '+63',
    '+64', '+65', '+66', '+81', '+82', '+84', '+86', '+90', '+91', '+92', '+94', '+98',
    '+212', '+213', '+216', '+218', '+220', '+221', '+234', '+254', '+255', '+256',
    '+260', '+263', '+264', '+265', '+266', '+267', '+268', '+269', '+351', '+352',
    '+353', '+354', '+355', '+356', '+357', '+358', '+359', '+370', '+371', '+372',
    '+373', '+374', '+375', '+376', '+377', '+378', '+380', '+381', '+382', '+385',
    '+386', '+387', '+389', '+420', '+421', '+423', '+852', '+853', '+855', '+856',
    '+880', '+886', '+960', '+961', '+962', '+963', '+964', '+965', '+966', '+967',
    '+968', '+970', '+971', '+972', '+973', '+974', '+975', '+976', '+977', '+992',
    '+993', '+994', '+995', '+996', '+998',
  ];
  const AUTH_SOCIAL = [
    {
      id: 'Insta', label: 'Instagram',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" stroke="none"/></svg>',
    },
    {
      id: 'X', label: 'X',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l16 16"/><path d="M20 4L4 20"/></svg>',
    },
    {
      id: 'Telegram', label: 'Telegram',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 3.5 2.8 10.6l5.2 1.9 1.9 5.4 2.9-3.6 4.3 3.1 4.4-13.9z"/><path d="m8 12.5 9.5-6.4"/></svg>',
    },
    {
      id: 'Other', label: 'Other social',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>',
    },
  ];
  const AUTH_ICON_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  const AUTH_ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

  function authEsc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
  }

  function newAuthEntry(channel, socialPlatform) {
    STATE.authSeq += 1;
    return {
      id: 'entry-' + Date.now().toString(36) + '-' + STATE.authSeq,
      channel: channel || 'Email',
      value: '',
      countryCode: '+1',
      socialPlatform: socialPlatform || 'Insta',
    };
  }

  function resetAuthEntries() {
    STATE.authEntries = [newAuthEntry('Email')];
    STATE.authError = '';
  }

  function authEntryById(id) {
    return STATE.authEntries.find((entry) => entry.id === id) || null;
  }

  function authUpdateEntry(id, patch) {
    const entry = authEntryById(id);
    if (!entry) return;
    Object.assign(entry, patch);
  }

  function authEntryIdentifier(entry) {
    const value = String(entry.value || '').trim();
    if (!value) return '';
    if (entry.channel === 'Email') return value;
    if (entry.channel === 'WhatsApp' || entry.channel === 'Phone') {
      return entry.countryCode + value.replace(/\D/g, '');
    }
    if (entry.channel === 'Social') {
      const handle = value.replace(/^@+/, '');
      if (entry.socialPlatform === 'Insta') return 'instagram:' + handle;
      if (entry.socialPlatform === 'X') return 'x:' + handle;
      return '@' + handle;
    }
    return '';
  }

  function validateAuthEntry(entry) {
    const value = String(entry.value || '').trim();
    if (!value) {
      return 'Enter ' + (entry.channel === 'Social' ? 'social username' : entry.channel.toLowerCase()) + '.';
    }
    if (entry.channel === 'Email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return 'Enter a valid email address.';
    }
    if ((entry.channel === 'WhatsApp' || entry.channel === 'Phone') && value.replace(/\D/g, '').length < 5) {
      return 'Enter a valid ' + entry.channel.toLowerCase() + ' number.';
    }
    if (entry.channel === 'Social' && value.replace(/^@/, '').length < 2) {
      return 'Enter a valid social handle.';
    }
    if (entry.channel === 'Name' && value.length < 2) {
      return 'Enter a full name.';
    }
    return null;
  }

  function renderAuthRows(focusId) {
    const host = document.getElementById('orbitAuthRows');
    if (!host) return;
    if (!STATE.authEntries.length) resetAuthEntries();
    host.innerHTML = STATE.authEntries.map((entry, index) => {
      const phone = entry.channel === 'WhatsApp' || entry.channel === 'Phone';
      const social = entry.channel === 'Social';
      const placeholder = entry.channel === 'Email' ? 'you@domain.com'
        : entry.channel === 'WhatsApp' ? 'WhatsApp number...'
        : entry.channel === 'Phone' ? 'Phone number...'
        : entry.channel === 'Name' ? 'Full name...'
        : entry.socialPlatform + ' @handle...';
      return '<div class="orbit-auth-row" data-entry="' + authEsc(entry.id) + '">' +
        '<select class="orbit-auth-channel" data-role="channel" aria-label="Contact channel">' +
          '<option value="Email"' + (entry.channel === 'Email' ? ' selected' : '') + '>Email</option>' +
          '<option value="WhatsApp"' + (entry.channel === 'WhatsApp' ? ' selected' : '') + '>WA</option>' +
          '<option value="Phone"' + (entry.channel === 'Phone' ? ' selected' : '') + '>Tel</option>' +
          '<option value="Social"' + (entry.channel === 'Social' ? ' selected' : '') + '>Social</option>' +
          '<option value="Name"' + (entry.channel === 'Name' ? ' selected' : '') + '>Name</option>' +
        '</select>' +
        (phone
          ? '<select class="orbit-auth-cc" data-role="cc" aria-label="Country code">' +
              AUTH_COUNTRY_CODES.map((code) => '<option value="' + code + '"' + (entry.countryCode === code ? ' selected' : '') + '>' + code + '</option>').join('') +
            '</select>'
          : '') +
        (social
          ? '<div class="orbit-auth-social" role="group" aria-label="Social platform">' +
              AUTH_SOCIAL.map((platform) => '<button type="button" data-role="platform" data-platform="' + platform.id + '" title="' + platform.label + '" aria-label="' + platform.label + '" aria-pressed="' + (entry.socialPlatform === platform.id) + '" class="' + (entry.socialPlatform === platform.id ? 'on' : '') + '">' + platform.icon + '</button>').join('') +
            '</div>'
          : '') +
        '<input class="orbit-auth-input" data-role="value" type="' + (entry.channel === 'Email' ? 'email' : 'text') + '" value="' + authEsc(entry.value) + '" placeholder="' + authEsc(placeholder) + '" autocomplete="' + (index === 0 ? 'username' : 'off') + '" spellcheck="false" />' +
        (STATE.authEntries.length > 1
          ? '<button type="button" class="orbit-auth-remove" data-role="remove" aria-label="Remove ' + authEsc(entry.channel) + ' entry" title="Remove">' + AUTH_ICON_X + '</button>'
          : '') +
        (index === 0
          ? '<button type="button" class="orbit-auth-add" data-role="add" title="Add another email, phone, WhatsApp, or social">' + AUTH_ICON_PLUS + '<span>Add</span></button>'
          : '') +
      '</div>';
    }).join('');
    if (focusId) {
      requestAnimationFrame(() => {
        const input = host.querySelector('[data-entry="' + focusId + '"] [data-role="value"]');
        if (!input) return;
        input.focus();
        const length = input.value.length;
        try { input.setSelectionRange(length, length); } catch (_) {}
      });
    }
  }

  function renderAuthDisplay() {
    const error = document.getElementById('orbitAuthError');
    const card = document.getElementById('orbitAuthCard');
    const notch = document.getElementById('orbitAuthNotch');
    const go = document.getElementById('orbitAuthGo');
    const cancel = document.getElementById('orbitAuthCancel');
    if (error) {
      error.textContent = STATE.authError || '';
      error.classList.toggle('on', !!STATE.authError);
    }
    if (card) card.classList.toggle('has-error', !!STATE.authError);
    if (notch) notch.classList.toggle('has-error', !!STATE.authError);
    if (go) {
      go.disabled = STATE.authBusy;
      go.textContent = STATE.authBusy ? 'Signing in…' : 'Continue';
    }
    if (cancel) cancel.hidden = !STATE.account;
  }

  function wireAuthRows() {
    const host = document.getElementById('orbitAuthRows');
    if (!host || host.dataset.wired === '1') return;
    host.dataset.wired = '1';

    host.addEventListener('change', (event) => {
      const row = event.target.closest('[data-entry]');
      if (!row) return;
      const id = row.getAttribute('data-entry');
      const entry = authEntryById(id);
      if (!entry) return;
      if (event.target.matches('[data-role="channel"]')) {
        authUpdateEntry(id, { channel: event.target.value, value: '' });
        STATE.authError = '';
        renderAuthRows(id);
        renderAuthDisplay();
        normalizeDrawer();
        return;
      }
      if (event.target.matches('[data-role="cc"]')) {
        authUpdateEntry(id, { countryCode: event.target.value });
        STATE.authError = '';
        renderAuthDisplay();
      }
    });

    host.addEventListener('input', (event) => {
      if (!event.target.matches('[data-role="value"]')) return;
      const row = event.target.closest('[data-entry]');
      if (!row) return;
      const entry = authEntryById(row.getAttribute('data-entry'));
      if (!entry) return;
      const value = event.target.value;
      entry.value = (entry.channel === 'WhatsApp' || entry.channel === 'Phone')
        ? (/^[0-9\s+-]*$/.test(value) ? value : entry.value)
        : value;
      if (event.target.value !== entry.value) event.target.value = entry.value;
      if (STATE.authError) {
        STATE.authError = '';
        renderAuthDisplay();
      }
    });

    host.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-role]');
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const row = button.closest('[data-entry]');
      if (!row) return;
      const id = row.getAttribute('data-entry');
      const entry = authEntryById(id);
      if (!entry) return;
      const role = button.getAttribute('data-role');

      if (role === 'platform') {
        authUpdateEntry(id, { socialPlatform: button.getAttribute('data-platform') || 'Insta' });
        STATE.authError = '';
        renderAuthRows(id);
        renderAuthDisplay();
        normalizeDrawer();
        return;
      }
      if (role === 'remove') {
        if (STATE.authEntries.length <= 1) return;
        STATE.authEntries = STATE.authEntries.filter((item) => item.id !== id);
        STATE.authError = '';
        renderAuthRows(STATE.authEntries[0] && STATE.authEntries[0].id);
        renderAuthDisplay();
        normalizeDrawer();
        return;
      }
      if (role === 'add') {
        const targetChannel = STATE.authEntries[STATE.authEntries.length - 1]
          ? STATE.authEntries[STATE.authEntries.length - 1].channel
          : 'Email';
        const nextSocial = targetChannel === 'Social' &&
          STATE.authEntries.some((item) => item.channel === 'Social' && item.socialPlatform === 'Insta')
          ? 'X' : 'Insta';
        const created = newAuthEntry(targetChannel, nextSocial);
        STATE.authEntries.push(created);
        STATE.authError = '';
        renderAuthRows(created.id);
        renderAuthDisplay();
        normalizeDrawer();
      }
    });
  }

  function renderAccount() {
    const account = STATE.account;
    const row = document.getElementById('orbitAccount');
    const form = document.getElementById('orbitAuthForm');
    const showForm = STATE.authForm || !account;
    if (row) row.hidden = showForm;
    if (form) form.hidden = !showForm;

    if (showForm) {
      if (!STATE.authEntries.length) resetAuthEntries();
      renderAuthDisplay();
      renderAccess();
      return;
    }

    const name = document.getElementById('orbitAccountName');
    const identifier = document.getElementById('orbitAccountId');
    const avatar = document.getElementById('orbitAvatar');
    const button = document.getElementById('orbitAccountBtn');
    if (name) name.textContent = account && account.name ? account.name : 'Sign in to AKRA';
    if (identifier) identifier.textContent = account && account.identifier ? account.identifier : 'One account for every widget';
    if (avatar) {
      const label = account && account.name ? String(account.name).trim() : 'A';
      avatar.textContent = (label[0] || 'A').toUpperCase();
      avatar.style.background = account ? '#d9ff6a' : 'rgba(255,255,255,0.16)';
      avatar.style.color = account ? '#16180f' : 'rgba(255,255,255,0.72)';
    }
    if (button) button.textContent = account ? 'Switch' : 'Sign in';
    const signOut = document.getElementById('orbitSignOut');
    if (signOut) signOut.hidden = !account;
    renderAccess();
  }

  function setSettingsOpen(open) {
    STATE.settingsOpen = !!open;
    const wrap = document.getElementById('orbitSettings');
    const body = document.getElementById('orbitSettingsBody');
    const toggle = document.getElementById('orbitSettingsToggle');
    if (wrap) wrap.classList.toggle('open', STATE.settingsOpen);
    if (body) body.hidden = !STATE.settingsOpen;
    if (toggle) toggle.setAttribute('aria-expanded', STATE.settingsOpen ? 'true' : 'false');
    normalizeDrawer();
    setTimeout(normalizeDrawer, 60);
  }

  // Every control reports its new value to the canvas, which owns persistence
  // and applies it to the real modules; state is mirrored here for instant UI.
  function setPref(key, value) {
    const name = String(key || '');
    if (!name) return;
    if (name.indexOf('voice.') === 0) {
      const field = name.slice(6);
      STATE.app.voice = Object.assign({}, STATE.app.voice, { [field]: value });
      post({ type: 'tb-pref', key: 'voice', value: Object.assign({}, STATE.app.voice) });
    } else {
      STATE.app[name] = value;
      post({ type: 'tb-pref', key: name, value });
    }
    // Sound, caret glow and the model live inside the bar itself.
    if (['sound', 'amber', 'model'].indexOf(name) !== -1) {
      try {
        window.postMessage({
          type: 'tb-config',
          sound: !!STATE.app.sound,
          amberCaret: !!STATE.app.amber,
          model: STATE.app.model,
        }, '*');
      } catch (_) {}
    }
    renderSettings();
  }

  function renderSettings() {
    const app = STATE.app || {};
    const seg = (name, value) => {
      const buttons = document.querySelectorAll('[data-seg="' + name + '"] [data-value]');
      for (let i = 0; i < buttons.length; i += 1) {
        buttons[i].classList.toggle('on', buttons[i].getAttribute('data-value') === value);
      }
    };
    seg('theme', app.theme || 'system');
    seg('model', app.model || 'flash');
    const canvas = document.getElementById('orbitPrefCanvas');
    if (canvas) canvas.value = app.canvasBg || 'dots';
    const sound = document.getElementById('orbitPrefSound');
    if (sound) sound.checked = !!app.sound;
    const amber = document.getElementById('orbitPrefAmber');
    if (amber) amber.checked = !!app.amber;
    const voice = app.voice || {};
    const ptt = document.getElementById('orbitPrefPTT');
    if (ptt) ptt.checked = !!voice.pushToTalk;
    const autoSend = document.getElementById('orbitPrefAutoSend');
    if (autoSend) autoSend.checked = !!voice.autoSend;
    const lang = document.getElementById('orbitPrefLang');
    if (lang && voice.language) lang.value = voice.language;
    const service = document.getElementById('orbitPrefService');
    if (service && voice.transcriptionService) service.value = voice.transcriptionService;
  }

  function setDevicesOpen(open) {
    STATE.devicesOpen = !!open;
    const menu = document.getElementById('orbitDevicesMenu');
    const toggle = document.getElementById('orbitDevicesToggle');
    if (menu) menu.hidden = !STATE.devicesOpen;
    if (toggle) {
      toggle.classList.toggle('open', STATE.devicesOpen);
      toggle.setAttribute('aria-expanded', STATE.devicesOpen ? 'true' : 'false');
    }
    if (typeof normalizeDrawer === 'function') normalizeDrawer();
  }

  function renderAccess() {
    const account = STATE.account;
    const host = document.getElementById('orbitAccess');
    if (!host) return;
    // Access & Billing belongs only to the owner email account.
    const emails = account
      ? [account.email, account.identifier, account.key].map((value) => String(value || '').trim().toLowerCase())
      : [];
    const isOwner = !!(account && account.role === 'owner' && emails.includes('aamas1577@gmail.com'));
    host.hidden = !isOwner;
    if (!isOwner) {
      STATE.accessOpen = false;
      return;
    }
    host.classList.toggle('open', STATE.accessOpen);
    const body = document.getElementById('orbitAccessBody');
    if (body) body.hidden = !STATE.accessOpen;

    const data = STATE.access;
    const users = data && Array.isArray(data.users) ? data.users : [];
    const active = users.filter((u) => u.status !== 'revoked').length;
    const count = document.getElementById('orbitAccessCount');
    if (count) {
      count.textContent = data ? String(users.length) : '';
      count.hidden = !data;
    }
    const meta = document.getElementById('orbitAccessMeta');
    if (meta) {
      meta.textContent = !data
        ? (STATE.accessLoading ? 'Loading people…' : 'Open to load people')
        : `${users.length} account${users.length === 1 ? '' : 's'} · ${active} active`;
    }

    const list = document.getElementById('orbitAccessList');
    if (list && data) {
      list.innerHTML = '';
      users.forEach((user) => {
        const row = document.createElement('div');
        row.className = 'orbit-person' + (user.status === 'revoked' ? ' revoked' : '');
        const dot = document.createElement('span');
        dot.className = 'orbit-person-dot';
        const text = document.createElement('div');
        text.className = 'orbit-person-text';
        const name = document.createElement('strong');
        name.textContent = user.name || 'AKRA User';
        const detail = document.createElement('span');
        detail.textContent = (user.identifier || '') +
          (user.signIns ? ' · ' + user.signIns + ' sign-in' + (user.signIns === 1 ? '' : 's') : '') +
          (user.status === 'revoked' ? ' · revoked' : '');
        text.appendChild(name);
        text.appendChild(detail);
        row.appendChild(dot);
        row.appendChild(text);
        if (user.role === 'owner') {
          const role = document.createElement('span');
          role.className = 'orbit-person-role';
          role.textContent = 'Owner';
          row.appendChild(role);
        } else {
          const action = document.createElement('button');
          action.type = 'button';
          action.dataset.access = user.status === 'revoked' ? 'restore' : 'revoke';
          action.dataset.key = user.key;
          action.textContent = user.status === 'revoked' ? 'Restore' : 'Revoke';
          if (user.status !== 'revoked') action.className = 'danger';
          row.appendChild(action);
        }
        list.appendChild(row);
      });
      if (!users.length) {
        const empty = document.createElement('div');
        empty.className = 'orbit-access-meta';
        empty.textContent = 'No accounts recorded yet.';
        list.appendChild(empty);
      }
    }

    const sheet = data && data.sheet;
    const sheetEl = document.getElementById('orbitAccessSheet');
    if (sheetEl) {
      if (!sheet) {
        sheetEl.textContent = 'Sheet: checking…';
      } else if (!sheet.configured) {
        sheetEl.textContent = 'Sheet: not connected · ' + (sheet.pending || 0) + ' queued';
      } else {
        const when = sheet.lastAt ? new Date(sheet.lastAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'not yet';
        sheetEl.textContent = 'Sheet: connected · ' + (sheet.pending || 0) + ' queued · ' + when;
      }
    }
    const sync = document.getElementById('orbitAccessSync');
    if (sync) {
      sync.disabled = !!STATE.accessLoading;
      sync.textContent = STATE.accessLoading ? 'Syncing…' : 'Sync now';
    }
    const error = document.getElementById('orbitAccessError');
    if (error) error.textContent = STATE.accessError || '';
  }

  function openAuthForm() {
    STATE.authForm = true;
    STATE.authBusy = false;
    resetAuthEntries();
    renderAuthRows(STATE.authEntries[0].id);
    renderAccount();
    normalizeDrawer();
    setTimeout(() => {
      const field = document.querySelector('#orbitAuthRows [data-role="value"]');
      if (field) field.focus();
    }, 80);
  }

  function closeAuthForm() {
    if (!STATE.account) return;
    STATE.authForm = false;
    STATE.authError = '';
    renderAccount();
    normalizeDrawer();
  }

  function submitAuth() {
    if (!STATE.authEntries.length) resetAuthEntries();
    for (const entry of STATE.authEntries) {
      const error = validateAuthEntry(entry);
      if (error) {
        STATE.authError = error;
        renderAuthDisplay();
        normalizeDrawer();
        return;
      }
    }
    // The first non-name entry becomes the account identity. Name entries
    // contribute the display name but cannot identify an account on their own.
    const primary = STATE.authEntries.find((entry) => entry.channel !== 'Name');
    if (!primary) {
      STATE.authError = 'Add an email, phone number, or social handle.';
      renderAuthDisplay();
      normalizeDrawer();
      return;
    }
    const identifier = authEntryIdentifier(primary);
    if (!identifier) {
      STATE.authError = 'Add a valid contact to continue.';
      renderAuthDisplay();
      normalizeDrawer();
      return;
    }
    const nameEntry = STATE.authEntries.find((entry) => entry.channel === 'Name' && entry.value.trim());
    STATE.authBusy = true;
    STATE.authError = '';
    renderAuthDisplay();
    normalizeDrawer();
    post({
      type: 'tb-auth-submit',
      identifier,
      name: nameEntry ? nameEntry.value.trim() : '',
      primaryChannel: primary.channel,
      contacts: STATE.authEntries.map((entry) => ({
        channel: entry.channel,
        value: entry.value.trim(),
        countryCode: entry.countryCode,
        socialPlatform: entry.socialPlatform,
      })),
    });
  }

  const UPDATE_BANNER_CSS = `
    .tb-update-row {
      display: flex;
      align-items: center;
      width: 100%;
      margin: 0 0 8px;
      padding: 0 6px;
    }
    .tb-update-row[hidden] { display: none; }
    .tb-update-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      max-width: 100%;
      height: 30px;
      padding: 0 12px;
      border: 1px solid #111111;
      border-radius: 0;
      background: #111111;
      color: #ffffff;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.16);
      font: 600 11px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
      cursor: pointer;
      transition: background 150ms ease, transform 150ms ease, opacity 150ms ease;
    }
    .tb-update-btn[hidden] { display: none; }
    .tb-update-btn:hover { background: #27272a; }
    .tb-update-btn:active { transform: scale(0.97); }
    .tb-update-btn.busy { opacity: 0.7; pointer-events: none; }
    .tb-update-dot {
      width: 7px;
      height: 7px;
      flex: 0 0 auto;
      border-radius: 0;
      background: #bef264;
    }
    .tb-update-copy {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .tb-update-copy strong { font-size: 11px; font-weight: 700; white-space: nowrap; color: #ffffff; }
    .tb-update-copy span {
      font-size: 10px;
      font-weight: 500;
      color: rgba(255, 255, 255, 0.78);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `;

  function updatePending() {
    const update = STATE.update;
    return !!(update && (update.pending || update.status === 'available' || update.status === 'ready'));
  }

  function updateIsBusy() {
    const update = STATE.update;
    return !!STATE.updateBusy || !!(update && (
      update.status === 'updating' ||
      update.status === 'building' ||
      update.status === 'downloading'
    ));
  }

  function updateDetail() {
    const update = STATE.update || {};
    if (update.phase) return update.phase;
    if (update.error) return update.error;
    if (update.nextCommit) return 'GitHub has ' + update.nextCommit + ' · one press to update';
    if (update.nextVersion) return 'Version ' + update.nextVersion + ' · one press to update';
    return 'New changes are on GitHub';
  }

  let lastUpdateRender = '';

  function renderUpdate() {
    const pending = updatePending();
    const busy = updateIsBusy();
    const detail = updateDetail();
    const failed = !!(STATE.update && STATE.update.status === 'error');
    const ctaLabel = busy ? 'Updating…' : failed ? 'Retry update' : 'Update now';
    const update = STATE.update || {};
    const currentVersion = update.currentVersion || (window.electronAPI && window.electronAPI.appVersion) || '';
    const settingsStatus = STATE.updateChecking
      ? 'Checking for updates…'
      : busy
        ? 'Installing the new version…'
        : pending
          ? (update.writable === false
            ? 'Update ' + (update.nextVersion || '') + ' is available. Move AKRA to a folder you can write to.'
            : 'Version ' + (update.nextVersion || '') + ' is available.')
          : failed
            ? String(update.error || 'Update check failed.')
            : update.status === 'current'
              ? 'You have the newest version.'
              : 'AKRA checks GitHub for new versions.';
    const signature = [pending, busy, detail, ctaLabel, currentVersion, settingsStatus, !!STATE.updateChecking].join('|');
    if (signature === lastUpdateRender) return;
    lastUpdateRender = signature;

    const versionEl = document.getElementById('orbitPrefVersion');
    if (versionEl) versionEl.textContent = 'Version ' + (currentVersion || '—');
    const settingsStatusEl = document.getElementById('orbitPrefUpdateStatus');
    if (settingsStatusEl) settingsStatusEl.textContent = settingsStatus;
    const settingsBtn = document.getElementById('orbitPrefUpdateBtn');
    if (settingsBtn) {
      settingsBtn.disabled = !!STATE.updateChecking || busy;
      settingsBtn.textContent = STATE.updateChecking ? 'Checking…' : pending ? 'Update available' : 'Check for updates';
    }

    const row = document.getElementById('tbUpdateRow');
    if (row) row.hidden = !pending;

    const button = document.getElementById('updateBtn');
    if (button) {
      button.hidden = !pending;
      button.classList.toggle('busy', busy);
      const note = document.getElementById('updateNote');
      const cta = document.getElementById('updateCta');
      if (note) note.textContent = detail;
      if (cta) cta.textContent = ctaLabel;
    }

    const banner = document.getElementById('tbUpdateBtn');
    if (banner) {
      banner.hidden = !pending;
      banner.classList.toggle('busy', busy);
      const label = document.getElementById('tbUpdateLabel');
      const note = document.getElementById('tbUpdateNote');
      if (label) label.textContent = ctaLabel;
      if (note) note.textContent = detail;
    }
  }

  // The drawer button is easy to miss while the drawer is closed, so an
  // available update also grows a one-press button above the prompt row.
  function ensureUpdateBanner() {
    const pill = barPill();
    if (!pill || !pill.parentElement) return;
    if (!document.getElementById('tbUpdateStyle')) {
      const style = document.createElement('style');
      style.id = 'tbUpdateStyle';
      style.textContent = UPDATE_BANNER_CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    let row = document.getElementById('tbUpdateRow');
    if (!row || !row.isConnected) {
      row = document.createElement('div');
      row.id = 'tbUpdateRow';
      row.className = 'tb-update-row';
      row.innerHTML = '<button type="button" class="tb-update-btn" id="tbUpdateBtn" hidden title="Update AKRA from GitHub">' +
        '<span class="tb-update-dot"></span>' +
        '<span class="tb-update-copy"><strong id="tbUpdateLabel">Update now</strong>' +
        '<span id="tbUpdateNote">New changes are on GitHub</span></span></button>';
      pill.parentElement.insertBefore(row, pill);
      row.addEventListener('click', (event) => {
        const btn = event.target.closest('#tbUpdateBtn');
        if (!btn) return;
        event.preventDefault();
        event.stopPropagation();
        if (STATE.updateBusy) return;
        STATE.updateBusy = true;
        renderUpdate();
        post({ type: 'tb-update-apply' });
      });
    }
    renderUpdate();
  }

  function renderState() {
    const zoom = document.getElementById('orbitZoom');
    const headMeta = document.getElementById('orbitHeadMeta');
    const viewLock = document.getElementById('orbitViewLock');
    const moveLock = document.getElementById('orbitMoveLock');
    const map = document.getElementById('orbitMap');
    const empty = document.getElementById('orbitMapEmpty');

    if (zoom) zoom.textContent = Math.round(STATE.zoom) + '%';
    if (headMeta) {
      headMeta.textContent = Math.round(STATE.zoom) + '% view' +
        (STATE.layoutLocked ? ' · locked' : '') +
        (STATE.hidden ? ' · ' + STATE.hidden + ' hidden' : '');
    }
    if (viewLock) {
      viewLock.classList.toggle('on', STATE.zoomLocked);
      const label = viewLock.querySelector('span');
      if (label) label.textContent = STATE.zoomLocked ? 'View locked' : 'View lock';
    }
    if (moveLock) {
      moveLock.classList.toggle('on', STATE.layoutLocked);
      const label = moveLock.querySelector('span');
      if (label) label.textContent = STATE.layoutLocked ? 'Move locked' : 'Move lock';
    }
    if (map) {
      const validMap = typeof STATE.map === 'string' && STATE.map.indexOf('data:image') === 0 && STATE.map.length > 64;
      if (validMap) {
        if (STATE.map !== mapSrc || !map.getAttribute('src')) {
          mapSrc = STATE.map;
          map.src = STATE.map;
        }
        map.hidden = false;
        map.style.display = '';
        if (empty) empty.style.display = 'none';
      } else {
        map.hidden = true;
        map.style.display = 'none';
        if (empty) empty.style.display = '';
      }
    }
    renderAccount();
    renderUpdate();
  }

  window.addEventListener('message', (event) => {
    const d = event.data;
    if (d && d.type === 'orbit-call') {
      const btn = document.getElementById('tbCallBtn');
      if (btn) btn.classList.toggle('on', !!d.active);
      return;
    }
    if (d && d.type === 'tb-limit') {
      STATE.limit = Number(d.max) || 0;
      normalizeDrawer();
      return;
    }
    if (d && d.type === 'tb-running') {
      STATE.running = !!d.running;
      updateStopState();
      return;
    }
    if (d && d.type === 'tb-robot-takeover') {
      // The board page can draw the avatar above the whole canvas, where it is
      // not clipped to the bar's 122px strip. Keep the local float until the
      // first frame actually reaches the page (see startRobotRelay).
      robotRelay = true;
      startRobotRelay();
      return;
    }
    if (d && d.type === 'tb-robot-click') {
      const node = document.querySelector(ROBOT_SELECTOR);
      if (node) node.click();
      // The avatar node is hidden here, and its own handler does not always
      // fire while hidden, so a click on the page-level head falls back to the
      // drawer toggle and always opens the assistant.
      setTimeout(() => {
        if (drawerIsOpen()) return;
        if (openDrawer()) {
          renderAccount();
          normalizeDrawer();
        }
      }, 140);
      return;
    }
    if (d && d.type === 'tb-robot-frame-ack') {
      // The board page is drawing the head now, so the in-bar copy can go.
      dropRobotFloat();
      return;
    }
    if (d && d.type === 'tb-sim-state') {
      markSim(String(d.provider || ''), String(d.state || 'idle'));
      return;
    }
    if (d && d.type === 'tb-attachment') {
      const incoming = Array.isArray(d.files) ? d.files : [];
      if (incoming.length) {
        attachments = attachments.concat(incoming);
        renderAttachments();
      }
      return;
    }
    if (d && d.type === 'tb-reset') {
      if (attachments.length) {
        attachments = [];
        renderAttachments();
      }
      return;
    }
    if (d && d.type === 'update-status') {
      STATE.update = d.update || null;
      STATE.updateBusy = !!d.busy;
      STATE.updateChecking = false;
      renderUpdate();
      return;
    }
    if (d && d.type === 'tb-palette-open') {
      const opened = openDrawer();
      if (opened) openPalette();
      else setTimeout(() => { if (openDrawer()) openPalette(); normalizeDrawer(); }, 180);
      return;
    }
    if (d && d.type === 'tb-palette-results') {
      palette.groups = Array.isArray(d.groups) ? d.groups : [];
      if (d.query !== undefined && d.query !== palette.query) palette.query = String(d.query);
      palette.index = 0;
      renderPalette();
      normalizeDrawer();
      return;
    }
    if (d && d.type === 'tb-palette-close') {
      closePalette();
      return;
    }
    if (d && d.type === 'tb-close-drawer') {
      closePalette();
      closeDrawer();
      return;
    }
    if (d && d.type === 'tb-open-drawer') {
      if (d.auth) STATE.authForm = true;
      const opened = openDrawer();
      renderAccount();
      if (!opened) setTimeout(() => { openDrawer(); renderAccount(); normalizeDrawer(); }, 180);
      if (d.auth) setTimeout(() => { renderAccount(); normalizeDrawer(); }, 260);
      return;
    }
    if (d && d.type === 'access-list') {
      STATE.accessLoading = false;
      STATE.accessError = d.ok === false ? String(d.error || 'Could not load people.') : '';
      if (d.ok !== false) {
        STATE.access = {
          owner: d.owner || null,
          users: Array.isArray(d.users) ? d.users : [],
          sheet: d.sheet || null,
        };
      }
      renderAccess();
      normalizeDrawer();
      return;
    }
    if (d && d.type === 'access-error') {
      STATE.accessLoading = false;
      STATE.accessError = String(d.error || 'Could not update access.');
      renderAccess();
      return;
    }
    if (d && d.type === 'auth-result') {
      STATE.authBusy = false;
      if (d.ok) {
        STATE.authForm = false;
        STATE.authError = '';
        resetAuthEntries();
        renderAuthRows();
      } else {
        STATE.authError = String(d.error || 'Could not sign in. Try again.');
      }
      renderAccount();
      normalizeDrawer();
      return;
    }
    if (!d || d.type !== 'orbit-state') return;
    if (typeof d.rakazo === 'boolean') STATE.rakazo = d.rakazo;
    if (typeof d.zoom === 'number') STATE.zoom = d.zoom;
    STATE.zoomLocked = !!d.zoomLocked;
    STATE.layoutLocked = !!d.layoutLocked;
    STATE.hidden = Number(d.hidden) || 0;
    STATE.map = typeof d.map === 'string' ? d.map : '';
    if (d.settings && typeof d.settings === 'object') {
      const next = d.settings;
      STATE.app = Object.assign({}, STATE.app, next, {
        voice: Object.assign({}, STATE.app.voice, next.voice || {}),
      });
      renderSettings();
    }
    if (d.account !== undefined) {
      const previousKey = STATE.account && STATE.account.key;
      const nextKey = d.account && d.account.key;
      STATE.account = d.account || null;
      STATE.authBusy = false;
      if (STATE.account) {
        // A routine orbit-state broadcast must not close the "Switch account"
        // form. Only reset it when the signed-in identity actually changes.
        if (!previousKey || previousKey !== nextKey) {
          STATE.authForm = false;
          STATE.authError = '';
        }
      } else {
        STATE.authForm = true;
        STATE.access = null;
        STATE.accessOpen = false;
      }
    }
    renderState();
  });

  /* The column (drawer + prompt row) is the content the host window must
     reveal. #root itself is full-height, so it can't be used for reporting. */
  function barHeightNode() {
    const root = document.getElementById('root');
    return root ? root.firstElementChild : null;
  }

  const sizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
        const node = barHeightNode();
        if (!node) return;
        const height = Math.ceil(node.getBoundingClientRect().height);
        if (height > 0 && Math.abs(height - lastHeight) > 1) {
          lastHeight = height;
          post({ type: 'tb-height', height });
        }
      })
    : null;

  function reportHeight() {
    const node = barHeightNode();
    if (!node) return;
    const height = Math.ceil(node.getBoundingClientRect().height);
    if (height > 0 && Math.abs(height - lastHeight) > 1) {
      lastHeight = height;
      post({ type: 'tb-height', height });
    }
  }

  let tickCount = 0;
  function playDrawerAnimation(open) {
    const wrap = document.getElementById('orbitDrawer');
    if (!wrap) return;
    // Restart the animation on every open/close transition.
    wrap.classList.remove('orbit-drawer-in', 'orbit-drawer-out');
    void wrap.offsetWidth;
    wrap.classList.add(open ? 'orbit-drawer-in' : 'orbit-drawer-out');
  }
  function tick() {
    ensureControls();
    ensureBarActions();
    ensureUpdateBanner();
    updateStopState();
    updateBarPlaceholder();
    normalizeDrawer();
    // The robot head lives inside the typing bar at its original spot. No
    // page-level mirror float is created, so no head sits on the board.
    reportHeight();
    const open = drawerIsOpen();
    if (open !== lastOpen) {
      lastOpen = open;
      playDrawerAnimation(open);
      post({ type: 'tb-drawer', open });
      if (open) post({ type: 'tb-update-check' });
      if (!open) {
        if (palette.open) closePalette();
        // If the exit animation is interrupted (or the window is not visible),
        // make sure the host iframe can shrink back to the bare bar.
        setTimeout(() => {
          if (drawerIsOpen()) return;
          const drawer = findDrawer();
          if (!drawer) return;
          drawer.style.height = '0px';
          drawer.style.opacity = '0';
          drawer.style.transform = 'translateY(20px) scale(0.85)';
        }, 320);
      }
    }
    // Ask the canvas for zoom, lock and minimap state a few times
    // per second, but not on every layout tick.
    if (open && (tickCount += 1) % 2 === 0) post({ type: 'tb-state-request' });
  }

  /* ---------------- floating robot avatar ---------------- */
  // The prebuilt bar renders its AI robot head inside the prompt row, whose
  // glass panel clips descendants, so the avatar cannot be moved out of that
  // row with CSS alone. Reparenting React's own node would break its
  // reconciliation, so the original stays mounted (hidden in place) and we
  // mirror its canvas into a body-level, draggable bubble.
  const ROBOT_SELECTOR = '[title="AI Robot Assistant"]';
  const ROBOT_POS_KEY = 'argon:typingbar-robot-pos';
  let robotFloat = null;
  let robotCanvas = null;
  let robotSource = null;
  let robotDrag = null;
  let robotDragged = false;
  let robotRelay = false;
  let robotRelayPending = false;
  let robotRelayTimer = 0;
  let robotMirrorTimer = 0;
  let robotMirrorCanvas = null;
  let robotMirrorCtx = null;

  function savedRobotPos() {
    try {
      const saved = JSON.parse(localStorage.getItem(ROBOT_POS_KEY) || 'null');
      if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') return saved;
    } catch (_) {}
    return null;
  }

  function ensureFloatingRobot() {
    const node = document.querySelector(ROBOT_SELECTOR);
    if (!node) return;
    const source = node.querySelector('canvas');
    if (!source) return;
    robotSource = source;
    if (node.style.opacity !== '0') {
      node.style.opacity = '0';
      node.style.pointerEvents = 'none';
    }
    if (robotRelay) {
      startRobotRelay();
      return;
    }
    if (!robotFloat) {
      const rect = source.getBoundingClientRect();
      const size = Math.round(rect.width || 62);
      robotFloat = document.createElement('div');
      robotFloat.id = 'orbitRobotFloat';
      robotFloat.title = 'AI Robot Assistant';
      robotFloat.style.cssText = [
        'position: fixed',
        'z-index: 2147483000',
        'width: ' + size + 'px',
        'height: ' + size + 'px',
        'cursor: grab',
        'touch-action: none',
        'display: flex',
        'align-items: center',
        'justify-content: center',
        'transition: transform 0.15s ease',
        'filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.45))',
      ].join(';');
      robotCanvas = document.createElement('canvas');
      robotCanvas.width = source.width;
      robotCanvas.height = source.height;
      robotCanvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
      robotFloat.appendChild(robotCanvas);
      document.body.appendChild(robotFloat);
      const saved = savedRobotPos();
      if (saved) {
        const pad = 8;
        const left = Math.min(Math.max(saved.left, pad), Math.max(pad, window.innerWidth - size - pad));
        const top = Math.min(Math.max(saved.top, pad), Math.max(pad, window.innerHeight - size - pad));
        robotFloat.style.left = left + 'px';
        robotFloat.style.top = top + 'px';
      } else {
        robotFloat.style.right = '18px';
        robotFloat.style.bottom = '18px';
      }
      robotFloat.addEventListener('pointerdown', onRobotPointerDown);
      robotFloat.addEventListener('click', onRobotClick);
      startRobotMirror();
    }
    if (robotCanvas && (robotCanvas.width !== source.width || robotCanvas.height !== source.height)) {
      robotCanvas.width = source.width;
      robotCanvas.height = source.height;
    }
  }

  // Streaming the head to the board page: small (about 62px) ImageBitmaps at
  // roughly 20fps, transferred rather than copied. A timer is used instead of
  // a requestAnimationFrame loop so the work stops on its own when the relay
  // is off or the window is hidden. The local float is dropped only after the
  // page has received a frame, so a page that never answers keeps the in-bar
  // avatar it had before.
  function startRobotRelay() {
    if (robotRelayTimer) return;
    const frame = () => {
      robotRelayTimer = 0;
      if (!robotRelay) return;
      if (robotRelayPending) { robotRelayTimer = setTimeout(frame, 50); return; }
      if (document.hidden) { robotRelayTimer = setTimeout(frame, 250); return; }
      const source = robotSource;
      if (!source || !source.width || !source.height) { robotRelayTimer = setTimeout(frame, 250); return; }
      robotRelayPending = true;
      const done = () => { robotRelayPending = false; };
      try {
        createImageBitmap(source).then((bitmap) => {
          done();
          try {
            window.parent.postMessage(
              { type: 'tb-robot-frame', width: bitmap.width, height: bitmap.height, bitmap },
              '*',
              [bitmap]
            );
          } catch (_) {
            try { bitmap.close(); } catch (_) {}
          }
        }, done);
      } catch (_) { done(); }
      robotRelayTimer = setTimeout(frame, 50);
    };
    frame();
  }

  function dropRobotFloat() {
    if (robotMirrorTimer) { clearTimeout(robotMirrorTimer); robotMirrorTimer = 0; }
    if (!robotFloat) return;
    if (robotFloat.parentNode) robotFloat.parentNode.removeChild(robotFloat);
    robotFloat = null;
    robotCanvas = null;
    robotMirrorCanvas = null;
    robotMirrorCtx = null;
    robotDrag = null;
  }

  // Mirror the bar's robot canvas into the floating bubble at 20fps. Stops
  // when the bubble is gone or the window is hidden.
  function startRobotMirror() {
    if (robotMirrorTimer) return;
    const frame = () => {
      robotMirrorTimer = 0;
      const canvas = robotCanvas;
      const source = robotSource;
      if (!robotFloat || !canvas || !source || !canvas.width) return;
      if (!document.hidden) {
        if (robotMirrorCanvas !== canvas) {
          robotMirrorCanvas = canvas;
          robotMirrorCtx = canvas.getContext('2d');
        }
        const ctx = robotMirrorCtx;
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          try { ctx.drawImage(source, 0, 0); } catch (_) {}
        }
      }
      robotMirrorTimer = setTimeout(frame, 50);
    };
    frame();
  }

  function onRobotClick(event) {
    if (robotDragged) {
      robotDragged = false;
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    // Forward a plain click to the real avatar so its panel still opens.
    const node = document.querySelector(ROBOT_SELECTOR);
    if (node) node.click();
  }

  function onRobotPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    const rect = robotFloat.getBoundingClientRect();
    robotDrag = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
    };
    robotFloat.style.left = rect.left + 'px';
    robotFloat.style.top = rect.top + 'px';
    robotFloat.style.right = 'auto';
    robotFloat.style.bottom = 'auto';
    robotFloat.style.cursor = 'grabbing';
    robotFloat.style.transition = 'none';
  }

  document.addEventListener('pointermove', (event) => {
    if (!robotDrag || !robotFloat) return;
    const dx = event.clientX - robotDrag.startX;
    const dy = event.clientY - robotDrag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 4) robotDragged = true;
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - robotFloat.offsetWidth - pad);
    const maxTop = Math.max(pad, window.innerHeight - robotFloat.offsetHeight - pad);
    const left = Math.min(Math.max(event.clientX - robotDrag.offsetX, pad), maxLeft);
    const top = Math.min(Math.max(event.clientY - robotDrag.offsetY, pad), maxTop);
    robotFloat.style.left = left + 'px';
    robotFloat.style.top = top + 'px';
  }, true);

  document.addEventListener('pointerup', () => {
    if (!robotDrag || !robotFloat) return;
    robotFloat.style.cursor = 'grab';
    robotFloat.style.transition = 'transform 0.15s ease';
    if (robotDragged) {
      try {
        localStorage.setItem(ROBOT_POS_KEY, JSON.stringify({ left: robotFloat.offsetLeft, top: robotFloat.offsetTop }));
      } catch (_) {}
    }
    robotDrag = null;
  }, true);
  function start() {
    ensureControls();
    if (sizeObserver) {
      const node = barHeightNode();
      if (node) sizeObserver.observe(node);
    }
    reportHeight();
    if (document.body && typeof MutationObserver === 'function') {
      new MutationObserver(() => ensureControls()).observe(document.body, { childList: true, subtree: true });
    }
    setInterval(tick, 400);
    tick();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  // Update checker: the board owns the Electron IPC, so this side only asks
  // and renders whatever status comes back. A newer build on disk shows the
  // one-press button; otherwise it stays out of the drawer entirely.
  function checkUpdate() {
    post({ type: 'tb-update-check' });
  }
  setInterval(checkUpdate, 60000);
  checkUpdate();

  // Drag, drop and paste files from the typing bar. The bar cannot touch the
  // file system, so files are read here and handed to the board, which saves
  // them where OpenMausBot can read them and adds them as attachment chips.
  (function wireAttachments() {
    function readFile(file) {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ name: file.name || 'attachment', type: file.type || '', size: file.size || 0, dataUrl: String(reader.result || '') });
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
    }
    async function handleFiles(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length) return;
      const tooBig = files.filter((f) => (f.size || 0) > 20 * 1024 * 1024);
      if (tooBig.length) post({ type: 'tb-notify', message: 'File too large (max 20 MB): ' + tooBig.map((f) => f.name).join(', ') });
      const ok = files.filter((f) => (f.size || 0) <= 20 * 1024 * 1024);
      const saved = await Promise.all(ok.map(readFile));
      const valid = saved.filter(Boolean);
      if (valid.length) post({ type: 'tb-attach-dropped', files: valid });
    }
    document.addEventListener('dragover', (e) => {
      const dt = e && e.dataTransfer;
      const hasFiles = dt && ((dt.files && dt.files.length) || (dt.types && Array.from(dt.types).includes('Files')));
      if (hasFiles) { try { e.preventDefault(); } catch (_) {} }
    }, true);
    document.addEventListener('drop', (e) => {
      const dt = e && e.dataTransfer;
      if (dt && dt.files && dt.files.length) {
        try { e.preventDefault(); } catch (_) {}
        handleFiles(dt.files);
      }
    }, true);
    document.addEventListener('paste', (e) => {
      const cd = e && e.clipboardData;
      if (!cd || !cd.items) return;
      const files = [];
      for (let i = 0; i < cd.items.length; i += 1) {
        const item = cd.items[i];
        if (item && item.kind === 'file') {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) {
        try { e.preventDefault(); } catch (_) {}
        handleFiles(files);
      }
    }, true);
  })();
})();
