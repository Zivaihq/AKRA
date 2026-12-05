// renderer/modules/theme.js
// Theme system with Light/Dark/System modes and canvas backgrounds

const THEME_KEY = 'wb:v1:theme';
const CANVAS_BG_KEY = 'wb:v1:canvas-bg';

let currentTheme = 'system'; // 'light', 'dark', 'system'
let currentCanvasBg = 'dots'; // 'dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3'
let resolvedTheme = 'light';

// Theme tokens for light and dark modes
export const ThemeTokens = {
  light: {
    // Canvas
    '--bg': '#f2f2f4',
    '--bg-secondary': '#e8e8ec',
    '--bg-tertiary': '#dedede',
    '--ink': '#18181b',
    '--ink-secondary': '#3f3f46',
    '--ink-muted': '#71717a',
    '--line': 'rgba(24, 24, 27, 0.08)',
    '--line-strong': 'rgba(24, 24, 27, 0.16)',
    
    // Surfaces
    '--surface': 'rgba(255, 255, 255, 0.82)',
    '--surface-solid': '#ffffff',
    '--surface-hover': 'rgba(255, 255, 255, 0.95)',
    '--surface-pressed': 'rgba(255, 255, 255, 0.7)',
    
    // Glass (for dark drawer)
    '--glass': 'rgba(16, 18, 24, 0.9)',
    '--glass-border': 'rgba(255, 255, 255, 0.12)',
    '--glass-hover': 'rgba(16, 18, 24, 0.95)',
    
    // Accents
    '--accent': '#3b82f6',
    '--accent-hover': '#2563eb',
    '--accent-muted': 'rgba(59, 130, 246, 0.15)',
    '--accent-border': 'rgba(59, 130, 246, 0.3)',
    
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
    '--canvas-dots': '#18181b',
    '--canvas-lines': 'rgba(24,24,27,0.06)',
    '--canvas-gradient-1': 'linear-gradient(135deg, #f2f2f4 0%, #e8e8ec 100%)',
    '--canvas-gradient-2': 'linear-gradient(135deg, #fafafa 0%, #f0f0f4 100%)',
    '--canvas-gradient-3': 'linear-gradient(180deg, #f5f5f7 0%, #ececef 100%)',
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
    '--accent': '#60a5fa',
    '--accent-hover': '#93c5fd',
    '--accent-muted': 'rgba(96, 165, 250, 0.15)',
    '--accent-border': 'rgba(96, 165, 250, 0.3)',
    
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
      wash.style.backgroundSize = '32px 32px';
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
    getAvailableThemes: () => ['light', 'dark', 'system'],
    getAvailableCanvasBgs: () => ['dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3'],
  };
}

export function setTheme(theme) {
  if (!['light', 'dark', 'system'].includes(theme)) return false;
  currentTheme = theme;
  saveTheme();
  resolveTheme();
  return true;
}

export function setCanvasBg(bg) {
  const valid = ['dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3'];
  if (!valid.includes(bg)) return false;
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