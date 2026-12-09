// renderer/modules/startup-perf.js
// Startup performance optimization: lazy loading, deferred initialization, timing logs

const STARTUP_TIMINGS = {};
const LAZY_MODULES = new Map();
const DEFERRED_INIT = [];

function mark(name) {
  STARTUP_TIMINGS[name] = performance.now();
  console.log(`[Startup] ${name}: ${STARTUP_TIMINGS[name].toFixed(2)}ms`);
}

function measure(name, startMark) {
  const duration = performance.now() - (STARTUP_TIMINGS[startMark] || 0);
  console.log(`[Startup] ${name}: ${duration.toFixed(2)}ms (since ${startMark})`);
  return duration;
}

export function initStartupPerf() {
  mark('navigation-start');
  
  // Patch module loading to track timing
  const originalImport = window.importShim || (() => {});
  
  // Record the load milestones as they happen, so the report shows times
  // instead of "pending" for every run.
  mark('renderer-start');
  document.addEventListener('DOMContentLoaded', () => mark('interactive'), { once: true });
  window.addEventListener('load', () => mark('fully-loaded'), { once: true });
  if (document.readyState !== 'loading') mark('interactive');
  if (document.readyState === 'complete') mark('fully-loaded');
  requestAnimationFrame(() => mark('window-visible'));

  // Schedule deferred initializations
  scheduleDeferredInit();
  
  // Expose API
  window.startupPerf = {
    mark,
    measure,
    getTimings: () => ({ ...STARTUP_TIMINGS }),
    registerLazyModule: registerLazyModule,
    loadLazyModule: loadLazyModule,
    deferInit: deferInit,
    flushDeferred: flushDeferred,
    getReport: getReport,
  };
  
  // Log final report when interactive
  if (document.readyState === 'interactive' || document.readyState === 'complete') {
    logReport();
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(logReport, 100);
    });
  }
}

function registerLazyModule(name, loader) {
  LAZY_MODULES.set(name, { loader, loaded: false, promise: null });
}

async function loadLazyModule(name) {
  const module = LAZY_MODULES.get(name);
  if (!module) throw new Error(`Lazy module not registered: ${name}`);
  
  if (module.loaded) return module.exports;
  
  if (!module.promise) {
    mark(`lazy-load-${name}-start`);
    module.promise = module.loader().then(exports => {
      module.exports = exports;
      module.loaded = true;
      measure(`lazy-load-${name}`, `lazy-load-${name}-start`);
      return exports;
    });
  }
  
  return module.promise;
}

function deferInit(fn, priority = 'normal') {
  DEFERRED_INIT.push({ fn, priority, timestamp: performance.now() });
}

function scheduleDeferredInit() {
  // Sort by priority: critical > normal > low
  const priorityOrder = { critical: 0, normal: 1, low: 2 };
  DEFERRED_INIT.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
  
  // Use requestIdleCallback for non-critical work
  if ('requestIdleCallback' in window) {
    requestIdleCallback(flushDeferred, { timeout: 5000 });
  } else {
    setTimeout(flushDeferred, 0);
  }
}

function flushDeferred(deadline) {
  const timeBudget = deadline?.timeRemaining() || 50;
  const start = performance.now();
  
  while (DEFERRED_INIT.length && (performance.now() - start < timeBudget)) {
    const item = DEFERRED_INIT.shift();
    if (item) {
      try {
        item.fn();
      } catch (e) {
        console.error('Deferred init error:', e);
      }
    }
  }
  
  if (DEFERRED_INIT.length) {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(flushDeferred, { timeout: 5000 });
    } else {
      setTimeout(flushDeferred, 0);
    }
  }
}

function getReport() {
  const timings = { ...STARTUP_TIMINGS };
  const now = performance.now();
  
  return {
    timings,
    milestones: {
      'window-visible': timings['window-visible'] || 'pending',
      'interactive': timings['interactive'] || 'pending',
      'fully-loaded': timings['fully-loaded'] || 'pending',
    },
    lazyModules: Array.from(LAZY_MODULES.entries()).map(([name, m]) => ({
      name,
      loaded: m.loaded,
    })),
    deferredCount: DEFERRED_INIT.length,
    totalTime: now - (timings['navigation-start'] || now),
  };
}

function logReport() {
  const report = getReport();
  console.group('[Startup Performance Report]');
  console.log(`Total time: ${report.totalTime.toFixed(2)}ms`);
  console.log(`Window visible: ${report.milestones['window-visible']}`);
  console.log(`Interactive: ${report.milestones['interactive']}`);
  console.log(`Fully loaded: ${report.milestones['fully-loaded']}`);
  console.log(`Lazy modules: ${report.lazyModules.filter(m => m.loaded).length}/${report.lazyModules.length} loaded`);
  console.log(`Deferred initializations pending: ${report.deferredCount}`);
  console.groupEnd();
  
  // Send to main process for diagnostics
  if (window.electronAPI?.invoke) {
    window.electronAPI.invoke('diagnostics:startup-report', report);
  }
  
  STARTUP_TIMINGS['interactive'] = performance.now();
}

// Critical path optimization: defer non-essential work
export function optimizeCriticalPath() {
  // 1. Defer widget studio initialization
  if (document.getElementById('widgetStudio')) {
    deferInit(() => {
      // Widget studio initialization happens on first open
    }, 'low');
  }
  
  // 2. Defer heavy widget iframe loading
  deferInit(() => {
    // Only load visible widgets' iframes initially
    const visibleWidgets = document.querySelectorAll('.obj:not(.lod-suspended) iframe');
    visibleWidgets.forEach(iframe => {
      if (!iframe.src && iframe.dataset.src) {
        iframe.src = iframe.dataset.src;
      }
    });
  }, 'normal');
  
  // 3. Defer gallery/heavy modules
  registerLazyModule('widget-gallery', () => import('./widgets/gallery.js'));
  registerLazyModule('shortcuts-sheet', () => import('./modules/shortcuts-sheet.js'));
  registerLazyModule('shortcuts', () => import('./modules/shortcuts.js'));
  
  // 4. Cap initial iframe loading
  const MAX_INITIAL_IFRAMES = 3;
  let loadedIframes = 0;
  
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting && loadedIframes < 3) {
        const iframe = entry.target;
        if (iframe.dataset.src && !iframe.src) {
          iframe.src = iframe.dataset.src;
          loadedIframes++;
        }
      }
    });
  }, { rootMargin: '200px' });
  
  document.querySelectorAll('iframe[data-src]').forEach(iframe => {
    observer.observe(iframe);
  });
  
  // 5. Preload critical resources
  const criticalResources = [
    '/renderer/modules/polish.js',
    '/renderer/modules/shortcuts.js',
    '/renderer/modules/actions.js',
  ];
  
  criticalResources.forEach(href => {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'script';
    link.href = href;
    document.head.appendChild(link);
  });
}

// Call on startup
if (typeof window !== 'undefined') {
  // Run immediately for critical path
  optimizeCriticalPath();
  
  // Initialize perf tracking
  document.addEventListener('DOMContentLoaded', () => {
    initStartupPerf();
  });
}