import React from 'react';

/* React views for the board chrome and dialogs. The board engine binds to the
   same ids it used before, so all handlers keep working unchanged. */

export function Dock() {
  return (
    <>
      <div id="dock">
        <div id="zoom">
          <button type="button" id="zoomOut" aria-label="Zoom out">−</button>
          <button type="button" id="zoomPct" title="Reset to 100%">100%</button>
          <button type="button" id="zoomIn" aria-label="Zoom in">+</button>
          <div className="sep" />
          <button type="button" id="zoomFit" title="Fit all objects" aria-label="Fit all objects">
            <svg className="icon" viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" /><path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></svg>
          </button>
          <div className="sep" />
          <button type="button" id="zoomLock" title="Lock zoom" aria-label="Lock zoom" aria-pressed="false">
            <svg className="icon" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
          </button>
        </div>
        <div id="layoutRoot">
          <button type="button" id="layoutBtn" aria-label="Lock widget positions" aria-pressed="false" title="Lock widget positions">
            <svg className="icon ico-move" viewBox="0 0 24 24"><polyline points="5 9 2 12 5 15" /><polyline points="9 5 12 2 15 5" /><polyline points="15 19 12 22 9 19" /><polyline points="19 9 22 12 19 15" /><line x1="2" y1="12" x2="22" y2="12" /><line x1="12" y1="2" x2="12" y2="22" /></svg>
            <svg className="icon ico-lock" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            <span id="layoutLabel">Move widgets</span>
          </button>
        </div>
      </div>
    </>
  );
}

export function AgentConsole() {
  return (
    <div id="agentConsole" role="status" aria-live="polite">
      <div className="ac-head">
        <div className="ac-orb">✦</div>
        <div className="ac-title">AKRA Agent</div>
        <div className="ac-spacer" />
        <button type="button" className="ac-btn" id="acClose" title="Dismiss">✕</button>
      </div>
      <div className="ac-body" id="acBody" />
    </div>
  );
}

export function CameraPanel() {
  return (
    <div id="cameraPanel">
      <div id="camMap"><canvas id="miniMap" /></div>
      <div id="camFoot">
        <button type="button" id="camFit" title="Fit everything">Fit</button>
        <span id="camZoom">100%</span>
      </div>
    </div>
  );
}

export function CallStrip() {
  return (
    <div id="call" className="panel-call call-strip" data-no-drag>
      <div className="call-head">
        <span className="eq"><i /><i /><i /><i /><i /></span>
        <span>ARGON live call</span>
        <b id="callStatus" className="ok">Idle</b>
      </div>
      <div className="call-body">
        <div className="call-main">
          <div className="call-meta">
            <div className="call-state" id="callState">Ready to talk</div>
            <div className="call-sub" id="callSub">Start a live voice session with ARGON</div>
          </div>
        </div>
        <div className="call-actions">
          <button type="button" className="cbtn" id="callMute" hidden aria-label="Mute microphone" />
          <button type="button" className="cbtn primary" id="callToggle">Start Call</button>
        </div>
      </div>
    </div>
  );
}

export function TypingBarMount() {
  return (
    <div id="typing-bar-wrap">
      <div id="root" />
    </div>
  );
}

export function TourOverlay() {
  return (
    <div id="tourOverlay" className="tour-overlay">
      <div className="tour-backdrop" />
      <div id="tourHighlight" className="tour-highlight" />
      <div id="tourStep" className="tour-step">
        <div id="tourTitle" className="tour-step-title">Welcome!</div>
        <div id="tourDesc" className="tour-step-desc">Let&apos;s show you around.</div>
        <div className="tour-step-nav">
          <button type="button" className="tour-btn tour-btn-secondary tour-skip" id="tourSkip">Skip</button>
          <button type="button" className="tour-btn tour-btn-primary tour-next" id="tourNext">Next</button>
        </div>
      </div>
    </div>
  );
}

export function WidgetStudio() {
  return (
    <div id="widgetStudio" className="ws" role="dialog" aria-modal="true" aria-labelledby="wsTitle" aria-hidden="true">
      <div className="ws-card">
        <div className="ws-head">
          <div className="ws-ico">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M17.5 14v7M14 17.5h7" /></svg>
          </div>
          <div className="ws-titles">
            <div className="ws-title" id="wsTitle">Widget Studio</div>
            <div className="ws-sub">Add My Computer, virtual devices simulators, an AKRA page, a website or your own HTML — or ask AKRA to build one.</div>
          </div>
          <button type="button" className="ws-close" id="wsClose" aria-label="Close Widget Studio">✕</button>
        </div>

        <div className="ws-tabs" role="tablist">
          <button type="button" className="ws-tab on" data-ws-tab="page" role="tab" aria-selected="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 7v10l8 4 8-4V7l-8-4z" /><path d="M4 7l8 4 8-4" /><path d="M12 11v10" /></svg>
            AKRA page
          </button>
          <button type="button" className="ws-tab" data-ws-tab="url" role="tab" aria-selected="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
            Website
          </button>
          <button type="button" className="ws-tab" data-ws-tab="html" role="tab" aria-selected="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>
            HTML
          </button>
        </div>

        <div className="ws-body">
          <div className="ws-pane on" data-ws-pane="page">
            <div className="ws-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="ws-status" id="wsPageStatus" style={{ padding: 0 }}>Looking for AKRA pages…</div>
              <button type="button" className="ws-btn" id="wsPageRefresh">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>
                Refresh
              </button>
            </div>
            <div className="ws-quick" />
            <div className="ws-list" id="wsPageList" />
            <div className="ws-brief" id="wsBrief" hidden />
            <div className="ws-row" style={{ marginTop: 12 }}>
              <button type="button" className="ws-btn dark" id="wsAskAKRA">Ask AKRA to build one</button>
              <span className="ws-hint">Describe it in the AKRA widget, then refresh this list.</span>
            </div>
          </div>

          <div className="ws-pane" data-ws-pane="url">
            <div className="ws-field">
              <label htmlFor="wsUrlName">Widget name</label>
              <input type="text" id="wsUrlName" placeholder="e.g. Market dashboard" autoComplete="off" />
            </div>
            <div className="ws-field">
              <label htmlFor="wsUrlValue">Website URL</label>
              <input type="text" id="wsUrlValue" placeholder="https://example.com" autoComplete="off" spellCheck="false" />
            </div>
            <div className="ws-hint">The site fills the widget and reflows at any size. Sites that block embedding will show their own error page.</div>
            <div className="ws-row" style={{ marginTop: 14 }}>
              <button type="button" className="ws-btn dark" id="wsUrlAdd">Add website widget</button>
            </div>
          </div>

          <div className="ws-pane" data-ws-pane="html">
            <div className="ws-field">
              <label htmlFor="wsHtmlName">Widget name</label>
              <input type="text" id="wsHtmlName" placeholder="e.g. Habit tracker" autoComplete="off" />
            </div>
            <div className="ws-field">
              <label htmlFor="wsHtmlValue">HTML, CSS &amp; JS</label>
              <textarea id="wsHtmlValue" spellCheck="false" placeholder={'<div class="card">Hello widget</div>\n<style>body{display:grid;place-items:center;font-family:system-ui}</style>'} />
            </div>
            <div className="ws-row" style={{ marginBottom: 12 }}>
              <button type="button" className="ws-btn" id="wsHtmlFile">Import .html file</button>
              <input type="file" id="wsHtmlFileInput" accept=".html,.htm,text/html" hidden />
              <button type="button" className="ws-btn" id="wsHtmlPreviewBtn">Refresh preview</button>
            </div>
            <div className="ws-preview"><div id="wsHtmlPreview" className="native-w-frame" role="group" aria-label="Widget preview" /></div>
            <div className="ws-row" style={{ marginTop: 14 }}>
              <button type="button" className="ws-btn dark" id="wsHtmlAdd">Add HTML widget</button>
            </div>
          </div>
        </div>

        <div className="ws-foot">
          <div className="ws-hint">Widgets are sandboxed and saved on this device. Click a widget&apos;s name to move it; resize from the bottom-right grip.</div>
          <button type="button" className="ws-btn" id="wsDone">Done</button>
        </div>
      </div>
    </div>
  );
}

export function TipLayer() {
  return (
    <>
      <div id="tlTip">
        <div className="tip-top">
          <span className="tip-date" />
          <span className="tip-time" />
        </div>
        <span className="tip-sender" />
        <div className="tip-text" />
      </div>
      <div id="measure" />
    </>
  );
}
