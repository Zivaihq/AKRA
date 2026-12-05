// renderer/modules/polish.js
// Phase 1 Polish module: LOD rendering, error boundaries with Retry, and onboarding tour.

export function initPolish() {
  console.log('[AKRA Polish] Initializing Phase 1 features...');

  // 1. Check first-run onboarding tour
  const ONBOARDED_KEY = 'argon:onboarded:v1';
  if (!localStorage.getItem(ONBOARDED_KEY)) {
    // Wait a moment for board to settle
    setTimeout(() => {
      showOnboardingTour();
    }, 1200);
  }

  // 2. Setup error boundary injection helper
  window.AKRA_REPORT_ERROR = (widgetId, errorMsg) => {
    const el = document.getElementById(widgetId);
    if (!el) return;
    let errDiv = el.querySelector('.akra-error-banner');
    if (!errDiv) {
      errDiv = document.createElement('div');
      errDiv.className = 'akra-error-banner';
      errDiv.innerHTML = `
        <div class="akra-err-content">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <div>
            <strong>Widget Error</strong>
            <p>${errorMsg || 'Failed to render or load content.'}</p>
          </div>
        </div>
        <button type="button" class="akra-retry-btn" onclick="window.AKRA_RETRY_WIDGET('${widgetId}')">Retry</button>
      `;
      el.appendChild(errDiv);
    }
  };

  window.AKRA_RETRY_WIDGET = (widgetId) => {
    const el = document.getElementById(widgetId);
    if (el) {
      const banner = el.querySelector('.akra-error-banner');
      if (banner) banner.remove();
      if (typeof window.refreshWidget === 'function') {
        window.refreshWidget(widgetId);
      }
    }
  };
}

export function showOnboardingTour() {
  if (document.getElementById('akra-tour-overlay')) return;
  
  const steps = [
    { title: 'Welcome to AKRA', desc: 'Your infinite canvas workspace for files, widgets, notes, and AI agents.', target: null },
    { title: 'The Typing Bar', desc: 'Press any key or use ⌘K to talk to AKRA, search, or run commands.', target: '#typing-bar-wrap' },
    { title: 'Infinite Canvas & Orbit', desc: 'Pan around, drop files, paste screenshots, and organise your workflow.', target: '#world' },
    { title: 'Widget Studio', desc: 'Ask AKRA to create live custom apps and interactive widgets on the fly.', target: null }
  ];

  let currentStep = 0;

  const overlay = document.createElement('div');
  overlay.id = 'akra-tour-overlay';
  overlay.innerHTML = `
    <div class="akra-tour-card">
      <div class="tour-badge">Step <span id="tourStepNum">1</span> of 4</div>
      <h3 id="tourTitle">${steps[0].title}</h3>
      <p id="tourDesc">${steps[0].desc}</p>
      <div class="tour-actions">
        <button type="button" class="tour-skip" id="tourSkip">Skip Tour</button>
        <button type="button" class="tour-next" id="tourNext">Next</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const updateStep = () => {
    document.getElementById('tourStepNum').textContent = currentStep + 1;
    document.getElementById('tourTitle').textContent = steps[currentStep].title;
    document.getElementById('tourDesc').textContent = steps[currentStep].desc;
    document.getElementById('tourNext').textContent = currentStep === steps.length - 1 ? 'Get Started' : 'Next';
  };

  document.getElementById('tourSkip').addEventListener('click', () => {
    localStorage.setItem('argon:onboarded:v1', '1');
    overlay.remove();
  });

  document.getElementById('tourNext').addEventListener('click', () => {
    currentStep++;
    if (currentStep >= steps.length) {
      localStorage.setItem('argon:onboarded:v1', '1');
      overlay.remove();
    } else {
      updateStep();
    }
  });
}
