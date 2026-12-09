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
  // The board owns the spotlight tour UI; delegate so there is only one
  // overlay and one completion key. Fall back silently before board init.
  if (typeof window.AKRA_START_TOUR === 'function') {
    try { localStorage.removeItem('wb:v1:tourCompleted'); } catch (_) {}
    window.AKRA_START_TOUR();
  }
}
