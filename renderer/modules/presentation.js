// renderer/modules/presentation.js
// Presentation mode - fly through frames/bookmarks

import { getFrames, getFrameOrder } from './frames.js';
import { getBookmarks, gotoBookmark } from './camera-bookmarks.js';

let presentationMode = false;
let presentationFrames = [];
let currentFrameIndex = 0;
let presentationEl = null;
let autoAdvanceTimer = null;
let autoAdvanceDelay = 0; // 0 = disabled
let laserPointer = null;

export function initPresentation() {
  // Keyboard handlers for presentation mode
  document.addEventListener('keydown', handlePresentationKeydown);
  window.addEventListener('akra:presentation-start', (e) => {
    const startFrame = e.detail && e.detail.startFrame;
    startPresentation(startFrame);
  });
  window.addEventListener('akra:create-frame', () => {
    const ctx = window.boardContext;
    if (ctx && ctx.frames && ctx.frames.createFrame) {
      const cam = ctx.camera;
      const point = cam && ctx.view ? cam.screenToWorld(ctx.view.w / 2, ctx.view.h / 2) : { x: 0, y: 0 };
      ctx.frames.createFrame(point.x - 300, point.y - 200, 600, 400, 'Frame');
    }
  });
}

function handlePresentationKeydown(e) {
  if (!presentationMode) return;
  
  switch (e.key) {
    case 'ArrowRight':
    case ' ':
    case 'PageDown':
      e.preventDefault();
      nextFrame();
      break;
    case 'ArrowLeft':
    case 'PageUp':
      e.preventDefault();
      prevFrame();
      break;
    case 'Escape':
      e.preventDefault();
      exitPresentation();
      break;
    case 'l':
    case 'L':
      e.preventDefault();
      toggleLaserPointer();
      break;
    case 'a':
    case 'A':
      e.preventDefault();
      toggleAutoAdvance();
      break;
  }
}

export function startPresentation(startFrame = null) {
  if (presentationMode) return;
  
  // Get frames in order
  const frames = getFrames();
  const order = getFrameOrder();
  
  presentationFrames = order.map(id => frames[id]).filter(Boolean);
  
  if (presentationFrames.length === 0) {
    // Fall back to bookmarks
    const bookmarks = getBookmarks();
    if (bookmarks.length > 0) {
      presentationFrames = bookmarks.map(b => ({ ...b, kind: 'bookmark' }));
    } else {
      showToast('Add frames or camera bookmarks first');
      return;
    }
  }
  
  currentFrameIndex = 0;
  if (startFrame) {
    const index = presentationFrames.findIndex((f) => f.id === startFrame);
    if (index >= 0) currentFrameIndex = index;
  }
  presentationMode = true;
  
  // Create presentation UI
  createPresentationUI();
  
  // Enter fullscreen-like mode
  document.body.classList.add('presentation-mode');
  
  // Hide chrome
  hideChrome();
  
  // Go to first frame
  gotoFrame(currentFrameIndex);
  
  // Notify
  window.dispatchEvent(new CustomEvent('akra:presentation-started'));
}

export function exitPresentation() {
  if (!presentationMode) return;
  
  presentationMode = false;
  currentFrameIndex = 0;
  presentationFrames = [];
  
  // Clean up
  if (autoAdvanceTimer) {
    clearInterval(autoAdvanceTimer);
    autoAdvanceTimer = null;
  }
  
  if (presentationEl) {
    presentationEl.remove();
    presentationEl = null;
  }
  
  if (laserPointer) {
    laserPointer.remove();
    laserPointer = null;
  }
  
  document.body.classList.remove('presentation-mode');
  showChrome();
  document.removeEventListener('click', onPresentationClick);
  
  window.dispatchEvent(new CustomEvent('akra:presentation-ended'));
}

function createPresentationUI() {
  presentationEl = document.createElement('div');
  presentationEl.id = 'presentation-overlay';
  presentationEl.setAttribute('role', 'region');
  presentationEl.setAttribute('aria-label', 'Presentation controls');
  presentationEl.innerHTML = `
    <div class="presentation-controls">
      <div class="presentation-progress" role="progressbar" aria-label="Presentation progress" aria-valuemin="1" aria-valuemax="${presentationFrames.length}" aria-valuenow="${currentFrameIndex + 1}">
        ${presentationFrames.map((_, i) => `<button type="button" class="progress-dot" data-index="${i}" aria-label="Go to slide ${i + 1}"></button>`).join('')}
      </div>
      <div class="presentation-info" aria-live="polite">
        <span class="frame-counter">${currentFrameIndex + 1} / ${presentationFrames.length}</span>
        <span class="frame-title">${presentationFrames[currentFrameIndex]?.title || 'Frame 1'}</span>
      </div>
      <div class="presentation-hints">
        <span><kbd>←</kbd><kbd>→</kbd> Navigate</span>
        <span><kbd>Space</kbd> Next</span>
        <span><kbd>L</kbd> Laser</span>
        <span><kbd>A</kbd> Auto-advance</span>
        <span><kbd>Esc</kbd> Exit</span>
      </div>
    </div>
  `;
  
  document.body.appendChild(presentationEl);
  
  // Click on progress dots
  presentationEl.querySelectorAll('.progress-dot').forEach(dot => {
    dot.addEventListener('click', () => {
      const index = parseInt(dot.dataset.index, 10);
      gotoFrame(index);
    });
  });
  
  // Click anywhere to advance (except controls)
  document.addEventListener('click', onPresentationClick);
}

function onPresentationClick(e) {
  if (!presentationMode) return;
  if (e.target.closest('.presentation-controls')) return;
  
  // Right click or left click on right half = next
  const rect = document.body.getBoundingClientRect();
  if (e.clientX > rect.width / 2 || e.button === 2) {
    nextFrame();
  } else {
    prevFrame();
  }
}

function gotoFrame(index) {
  if (index < 0 || index >= presentationFrames.length) return;
  
  currentFrameIndex = index;
  const frame = presentationFrames[index];
  
  if (frame.kind === 'bookmark') {
    gotoBookmark(frame.id);
  } else {
    // Fly the camera so the frame is centred and fully visible.
    const ctx = window.boardContext;
    if (ctx && ctx.camera && ctx.camera.flyTo) {
      const padding = 80;
      const vw = (ctx.view && ctx.view.w) || window.innerWidth;
      const vh = (ctx.view && ctx.view.h) || window.innerHeight;
      const scale = Math.max(0.08, Math.min(2.4, Math.min(vw / (frame.w + padding * 2), vh / (frame.h + padding * 2))));
      ctx.camera.flyTo(frame.x + frame.w / 2, frame.y + frame.h / 2, scale);
    }
  }
  
  updatePresentationUI();
  
  // Reset auto-advance timer
  if (autoAdvanceDelay > 0) {
    resetAutoAdvance();
  }
}

function nextFrame() {
  if (currentFrameIndex < presentationFrames.length - 1) {
    gotoFrame(currentFrameIndex + 1);
  } else if (autoAdvanceDelay > 0) {
    // Loop or exit
    exitPresentation();
  }
}

function prevFrame() {
  if (currentFrameIndex > 0) {
    gotoFrame(currentFrameIndex - 1);
  }
}

function updatePresentationUI() {
  if (!presentationEl) return;
  
  // Update progress dots
  presentationEl.querySelectorAll('.progress-dot').forEach((dot, i) => {
    dot.classList.toggle('active', i === currentFrameIndex);
    dot.classList.toggle('visited', i < currentFrameIndex);
    dot.setAttribute('aria-current', i === currentFrameIndex ? 'true' : 'false');
  });
  const progress = presentationEl.querySelector('.presentation-progress');
  if (progress) progress.setAttribute('aria-valuenow', String(currentFrameIndex + 1));
  
  // Update counter and title
  presentationEl.querySelector('.frame-counter').textContent = 
    `${currentFrameIndex + 1} / ${presentationFrames.length}`;
  presentationEl.querySelector('.frame-title').textContent = 
    presentationFrames[currentFrameIndex]?.title || `Frame ${currentFrameIndex + 1}`;
}

function toggleLaserPointer() {
  if (laserPointer) {
    laserPointer.remove();
    laserPointer = null;
  } else {
    laserPointer = document.createElement('div');
    laserPointer.id = 'laser-pointer';
    laserPointer.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2">
        <circle cx="12" cy="12" r="8" stroke-dasharray="4 4"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    `;
    document.body.appendChild(laserPointer);
    
    // Track mouse
    document.addEventListener('mousemove', onLaserMove);
  }
}

function onLaserMove(e) {
  if (laserPointer) {
    laserPointer.style.left = (e.clientX - 12) + 'px';
    laserPointer.style.top = (e.clientY - 12) + 'px';
  }
}

function toggleAutoAdvance() {
  if (autoAdvanceDelay > 0) {
    autoAdvanceDelay = 0;
    if (autoAdvanceTimer) {
      clearInterval(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }
    showToast('Auto-advance disabled');
  } else {
    const delay = prompt('Auto-advance delay (seconds):', '10');
    const seconds = parseFloat(delay);
    if (!isNaN(seconds) && seconds > 0) {
      autoAdvanceDelay = seconds * 1000;
      resetAutoAdvance();
      showToast(`Auto-advance every ${seconds}s`);
    }
  }
}

function resetAutoAdvance() {
  if (autoAdvanceTimer) clearInterval(autoAdvanceTimer);
  autoAdvanceTimer = setInterval(() => {
    nextFrame();
  }, autoAdvanceDelay);
}

function hideChrome() {
  // Hide all UI chrome
  const chromeSelectors = [
    '#typing-bar',
    '#typing-bar-wrap',
    '#drawer',
    '#widget-studio',
    '#settings-panel',
    '.obj-name',
    '.minimap',
    '#cameraPanel',
    '#orbit',
    '#zoom',
    '#layoutBtn',
    '#orb-toast',
    '#drawing-toolbar',
  ];
  
  for (const selector of chromeSelectors) {
    const els = document.querySelectorAll(selector);
    els.forEach(el => {
      el.dataset.presentationHidden = 'true';
      el.style.display = 'none';
    });
  }
}

function showChrome() {
  const hidden = document.querySelectorAll('[data-presentation-hidden="true"]');
  hidden.forEach(el => {
    el.style.display = '';
    delete el.dataset.presentationHidden;
  });
}

function showToast(message) {
  if (window.orbToast) {
    window.orbToast(message);
  }
}

// Check if in presentation mode
export function isPresentationMode() {
  return presentationMode;
}

// Get current frame info
export function getCurrentFrame() {
  if (!presentationMode) return null;
  return presentationFrames[currentFrameIndex];
}