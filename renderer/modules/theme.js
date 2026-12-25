// renderer/modules/theme.js
// Theme system with Light/Dark/System modes and canvas backgrounds

const THEME_KEY = 'wb:v1:theme';
const CANVAS_BG_KEY = 'wb:v1:canvas-bg';

const THEMES = ['light', 'dark', 'system', 'glass'];
const CANVAS_BACKGROUNDS = ['dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3', 'glass'];

// The studio backdrop of the glass tabs reference: teal-grey, lit from the bottom.
const GLASS_BACKDROP =
  'linear-gradient(30deg, rgba(180,200,200,0.54) 0%, rgba(180,200,200,0.457) 8.3%, rgba(180,200,200,0.37) 16.7%, rgba(180,200,200,0.272) 25%, rgba(180,200,200,0.188) 33.3%, rgba(180,200,200,0.117) 41.7%, rgba(180,200,200,0.069) 50%, rgba(180,200,200,0.044) 58.3%, rgba(180,200,200,0.023) 66.7%, rgba(180,200,200,0.003) 75%, rgba(180,200,200,0) 83.3%), ' +
  'linear-gradient(0deg, rgb(78,101,109) 0%, rgb(80,104,111) 8.3%, rgb(79,104,110) 16.7%, rgb(73,98,105) 25%, rgb(64,88,96) 33.3%, rgb(55,79,87) 41.7%, rgb(48,70,79) 50%, rgb(41,61,72) 58.3%, rgb(34,53,63) 66.7%, rgb(28,47,57) 75%, rgb(23,40,50) 83.3%, rgb(19,35,44) 91.7%, rgb(16,30,39) 100%)';

let currentTheme = 'system'; // 'light', 'dark', 'system', 'glass'
let currentCanvasBg = 'dots'; // 'dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3', 'glass'
let resolvedTheme = 'light';

// Theme tokens for light and dark modes
export const ThemeTokens = {
  light: {
    // Canvas
    '--bg': '#f2ede3',
    '--bg-secondary': '#FFFFFF',
    '--bg-tertiary': '#dedede',
    '--ink': '#1f1c16',
    '--ink-secondary': '#3f3f46',
    '--ink-muted': '#71717a',
    '--line': 'rgba(31, 28, 22, 0.10)',
    '--line-strong': 'rgba(24, 24, 27, 0.16)',
    
    // Surfaces
    '--surface': 'rgba(255, 253, 248, 0.86)',
    '--surface-solid': '#ffffff',
    '--surface-hover': 'rgba(255, 255, 255, 0.95)',
    '--surface-pressed': 'rgba(255, 255, 255, 0.7)',
    
    // Glass (for dark drawer)
    '--glass': 'rgba(27, 25, 21, 0.94)',
    '--glass-border': 'rgba(255, 255, 255, 0.10)',
    '--glass-hover': 'rgba(16, 18, 24, 0.95)',
    
    // Accents
    '--accent': '#a1a1aa',
    '--accent-hover': '#d4d4d8',
    '--accent-muted': 'rgba(192, 192, 192, 0.25)',
    '--accent-border': 'rgba(255, 255, 255, 0.5)',
    
    // Success
    '--success': '#10b981',
    '--success-hover': '#059669',
    '--success-muted': 'rgba(16, 185, 129, 0.15)',
    '--success-border': 'rgba(16, 185, 129, 0.3)',
    
    // Warning
    '--warning': '#f59e0b',
    '--warning-hover': '#d97706',
    '--warning-muted': 'rgba(245, 158, 11, 0.15)',
    '--warning-border': 'rgba(245, 158, 11, 0.3)',
    
    // Error
    '--error': '#ef4444',
    '--error-hover': '#dc2626',
    '--error-muted': 'rgba(239, 68, 68, 0.15)',
    '--error-border': 'rgba(239, 68, 68, 0.3)',
    
    // Shadows
    '--shadow-sm': '0 1px 2px rgba(0,0,0,0.05)',
    '--shadow': '0 4px 12px -4px rgba(24,24,27,0.15), 0 2px 4px -2px rgba(24,24,27,0.1)',
    '--shadow-lg': '0 12px 28px -8px rgba(24,24,27,0.2), 0 4px 8px -4px rgba(24,24,27,0.1)',
    '--shadow-xl': '0 20px 40px -12px rgba(24,24,27,0.25), 0 8px 16px -8px rgba(24,24,27,0.15)',
    
    // Elevation shadows
    '--elev-1': '0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06)',
    '--elev-2': '0 4px 12px rgba(0,0,0,0.1), 0 2px 4px rgba(0,0,0,0.06)',
    '--elev-3': '0 12px 28px rgba(0,0,0,0.12), 0 4px 8px rgba(0,0,0,0.08)',
    '--elev-4': '0 20px 40px rgba(0,0,0,0.15), 0 8px 16px rgba(0,0,0,0.1)',
    
    // Canvas backgrounds
    '--canvas-dots': 'rgba(31, 28, 22, 0.22)',
    '--canvas-lines': 'rgba(24,24,27,0.06)',
    '--canvas-gradient-1': 'linear-gradient(135deg, #ffffff 0%, #c0c0c0 100%)',
    '--canvas-gradient-2': 'linear-gradient(135deg, #ffffff 0%, #d4d4d8 100%)',
    '--canvas-gradient-3': 'linear-gradient(180deg, #c0c0c0 0%, #ffffff 100%)',
    '--canvas-glass': GLASS_BACKDROP,
  },
  
  dark: {
    // Canvas
    '--bg': '#18181b',
    '--bg-secondary': '#1f1f23',
    '--bg-tertiary': '#27272a',
    '--ink': '#fafafa',
    '--ink-secondary': '#e4e4e7',
    '--ink-muted': '#a1a1aa',
    '--line': 'rgba(255, 255, 255, 0.06)',
    '--line-strong': 'rgba(255, 255, 255, 0.12)',
    
    // Surfaces
    '--surface': 'rgba(24, 24, 27, 0.82)',
    '--surface-solid': '#1f1f23',
    '--surface-hover': 'rgba(24, 24, 27, 0.95)',
    '--surface-pressed': 'rgba(24, 24, 27, 0.7)',
    
    // Glass
    '--glass': 'rgba(255, 255, 255, 0.08)',
    '--glass-border': 'rgba(255, 255, 255, 0.1)',
    '--glass-hover': 'rgba(255, 255, 255, 0.12)',
    
    // Accents
    '--accent': '#c0c0c0',
    '--accent-hover': '#ffffff',
    '--accent-muted': 'rgba(192, 192, 192, 0.2)',
    '--accent-border': 'rgba(192, 192, 192, 0.45)',
    
    // Success
    '--success': '#34d399',
    '--success-hover': '#6ee7b7',
    '--success-muted': 'rgba(52, 211, 153, 0.15)',
    '--success-border': 'rgba(52, 211, 153, 0.3)',
    
    // Warning
    '--warning': '#fbbf24',
    '--warning-hover': '#fcd34d',
    '--warning-muted': 'rgba(251, 191, 36, 0.15)',
    '--warning-border': 'rgba(251, 191, 36, 0.3)',
    
    // Error
    '--error': '#f87171',
    '--error-hover': '#fca5a5',
    '--error-muted': 'rgba(248, 113, 113, 0.15)',
    '--error-border': 'rgba(248, 113, 113, 0.3)',
    
    // Shadows
    '--shadow-sm': '0 1px 2px rgba(0,0,0,0.2)',
    '--shadow': '0 4px 12px -4px rgba(0,0,0,0.4), 0 2px 4px -2px rgba(0,0,0,0.3)',
    '--shadow-lg': '0 12px 28px -8px rgba(0,0,0,0.5), 0 4px 8px -4px rgba(0,0,0,0.4)',
    '--shadow-xl': '0 20px 40px -12px rgba(0,0,0,0.6), 0 8px 16px -8px rgba(0,0,0,0.5)',
    
    // Elevation shadows
    '--elev-1': '0 1px 3px rgba(0,0,0,0.3), 0 1px 2px rgba(0,0,0,0.2)',
    '--elev-2': '0 4px 12px rgba(0,0,0,0.4), 0 2px 4px rgba(0,0,0,0.3)',
    '--elev-3': '0 12px 28px rgba(0,0,0,0.5), 0 4px 8px rgba(0,0,0,0.4)',
    '--elev-4': '0 20px 40px rgba(0,0,0,0.6), 0 8px 16px rgba(0,0,0,0.5)',
    
    // Canvas backgrounds
    '--canvas-dots': '#3f3f46',
    '--canvas-lines': 'rgba(255,255,255,0.04)',
    '--canvas-gradient-1': 'linear-gradient(135deg, #18181b 0%, #1f1f23 100%)',
    '--canvas-gradient-2': 'linear-gradient(135deg, #111113 0%, #1a1a1d 100%)',
    '--canvas-gradient-3': 'linear-gradient(180deg, #0f0f11 0%, #18181b 100%)',
    '--canvas-glass': GLASS_BACKDROP,
  },

  // Glass studio: the teal-grey reference surface, with frosted panels on it.
  glass: {
    '--bg': '#39555f',
    '--bg-secondary': '#2f4954',
    '--bg-tertiary': '#274049',
    '--ink': '#f2f8fa',
    '--ink-secondary': '#e1f0f5',
    '--ink-muted': 'rgba(225, 240, 245, 0.62)',
    '--line': 'rgba(190, 220, 225, 0.12)',
    '--line-strong': 'rgba(190, 220, 225, 0.22)',

    '--surface': 'rgba(255, 255, 255, 0.06)',
    '--surface-solid': 'rgba(23, 40, 50, 0.94)',
    '--surface-hover': 'rgba(255, 255, 255, 0.12)',
    '--surface-pressed': 'rgba(255, 255, 255, 0.04)',

    '--glass': 'rgba(255, 255, 255, 0.08)',
    '--glass-border': 'rgba(190, 220, 225, 0.18)',
    '--glass-hover': 'rgba(255, 255, 255, 0.14)',

    '--accent': '#8fd8e8',
    '--accent-hover': '#b6e7f2',
    '--accent-muted': 'rgba(143, 216, 232, 0.18)',
    '--accent-border': 'rgba(143, 216, 232, 0.35)',

    '--success': '#6ee7b7',
    '--success-hover': '#a7f3d0',
    '--success-muted': 'rgba(110, 231, 183, 0.16)',
    '--success-border': 'rgba(110, 231, 183, 0.32)',

    '--warning': '#fcd34d',
    '--warning-hover': '#fde68a',
    '--warning-muted': 'rgba(252, 211, 77, 0.16)',
    '--warning-border': 'rgba(252, 211, 77, 0.32)',

    '--error': '#fca5a5',
    '--error-hover': '#fecaca',
    '--error-muted': 'rgba(252, 165, 165, 0.16)',
    '--error-border': 'rgba(252, 165, 165, 0.32)',

    '--shadow-sm': '0 1px 2px rgba(5, 20, 28, 0.3)',
    '--shadow': '0 4px 12px -4px rgba(5, 20, 28, 0.45), 0 2px 4px -2px rgba(5, 20, 28, 0.35)',
    '--shadow-lg': '0 12px 28px -8px rgba(5, 20, 28, 0.55), 0 4px 8px -4px rgba(5, 20, 28, 0.4)',
    '--shadow-xl': '0 20px 40px -12px rgba(5, 20, 28, 0.65), 0 8px 16px -8px rgba(5, 20, 28, 0.5)',

    '--elev-1': '0 1px 3px rgba(5, 20, 28, 0.35), 0 1px 2px rgba(5, 20, 28, 0.25)',
    '--elev-2': '0 4px 12px rgba(5, 20, 28, 0.4), 0 2px 4px rgba(5, 20, 28, 0.3)',
    '--elev-3': '0 12px 28px rgba(5, 20, 28, 0.45), 0 4px 8px rgba(5, 20, 28, 0.35)',
    '--elev-4': '0 20px 40px rgba(5, 20, 28, 0.5), 0 8px 16px rgba(5, 20, 28, 0.4)',

    '--canvas-dots': 'rgba(225, 240, 245, 0.16)',
    '--canvas-lines': 'rgba(225, 240, 245, 0.1)',
    '--canvas-gradient-1': GLASS_BACKDROP,
    '--canvas-gradient-2': GLASS_BACKDROP,
    '--canvas-gradient-3': GLASS_BACKDROP,
    '--canvas-glass': GLASS_BACKDROP,
  },
};

function loadTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored) currentTheme = stored;
  } catch (_) {}
  
  try {
    const stored = localStorage.getItem(CANVAS_BG_KEY);
    if (stored) currentCanvasBg = stored;
  } catch (_) {}
  
  resolveTheme();
}

function saveTheme() {
  localStorage.setItem(THEME_KEY, currentTheme);
  localStorage.setItem(CANVAS_BG_KEY, currentCanvasBg);
}

function resolveTheme() {
  if (currentTheme === 'system') {
    resolvedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } else {
    resolvedTheme = currentTheme;
  }
  applyTheme();
  applyCanvasBackground();
}

function applyTheme() {
  const tokens = ThemeTokens[resolvedTheme];
  const root = document.documentElement;
  
  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(key, value);
  }
  
  root.setAttribute('data-theme', resolvedTheme);
  
  // Notify listeners
  window.dispatchEvent(new CustomEvent('akra:theme-changed', { 
    detail: { theme: resolvedTheme, mode: currentTheme } 
  }));
}

function applyCanvasBackground() {
  const board = document.getElementById('board');
  const wash = document.getElementById('wash');
  if (!board || !wash) return;
  
  const root = document.documentElement;
  
  // Clear existing
  board.style.background = '';
  wash.style.background = '';
  wash.style.backgroundImage = '';
  
  switch (currentCanvasBg) {
    case 'dots':
      board.style.background = 'var(--bg)';
      wash.style.backgroundImage = `radial-gradient(var(--canvas-dots) 1px, transparent 1px)`;
      wash.style.backgroundSize = '30px 30px';
      break;
    case 'lines':
      board.style.background = 'var(--bg)';
      wash.style.backgroundImage = `
        linear-gradient(var(--canvas-lines) 1px, transparent 1px),
        linear-gradient(90deg, var(--canvas-lines) 1px, transparent 1px)
      `;
      wash.style.backgroundSize = '64px 64px';
      break;
    case 'plain':
      board.style.background = 'var(--bg)';
      break;
    case 'gradient-1':
      board.style.background = 'var(--canvas-gradient-1)';
      break;
    case 'gradient-2':
      board.style.background = 'var(--canvas-gradient-2)';
      break;
    case 'gradient-3':
      board.style.background = 'var(--canvas-gradient-3)';
      break;
    case 'glass':
      board.style.background = 'var(--canvas-glass)';
      break;
  }
}

// Public API
export function initTheme() {
  loadTheme();
  
  // Listen for system theme changes
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (currentTheme === 'system') {
      resolveTheme();
    }
  });
  
  // Expose API
  window.themeAPI = {
    getTheme: () => currentTheme,
    getResolvedTheme: () => resolvedTheme,
    setTheme: setTheme,
    getCanvasBg: () => currentCanvasBg,
    setCanvasBg: setCanvasBg,
    getAvailableThemes: () => THEMES.slice(),
    getAvailableCanvasBgs: () => CANVAS_BACKGROUNDS.slice(),
  };
}

export function setTheme(theme) {
  if (!THEMES.includes(theme)) return false;
  currentTheme = theme;
  saveTheme();
  resolveTheme();
  return true;
}

export function setCanvasBg(bg) {
  if (!CANVAS_BACKGROUNDS.includes(bg)) return false;
  currentCanvasBg = bg;
  saveTheme();
  applyCanvasBackground();
  return true;
}

export function getTheme() {
  return { mode: currentTheme, resolved: resolvedTheme, canvasBg: currentCanvasBg };
}

// Initialize on load
if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', initTheme);
}