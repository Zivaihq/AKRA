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

export function startPresentation() {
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
      // Prompt to create frames
      if (confirm('No frames or bookmarks found. Create frames for presentation?')) {
        // Open frame creation
        window.dispatchEvent(new CustomEvent('akra:create-frame'));
      }
      return;
    }
  }
  
  currentFrameIndex = 0;
  presentationMode = true;
  
  // Create presentation UI
  createPresentationUI();
  
  // Enter fullscreen-like mode
  document.body.classList.add('presentation-mode');
  
  // Hide chrome
  hideChrome();
  
  // Go to first frame
  gotoFrame(0);
  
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
  
  window.dispatchEvent(new CustomEvent('akra:presentation-ended'));
}

function createPresentationUI() {
  presentationEl = document.createElement('div');
  presentationEl.id = 'presentation-overlay';
  presentationEl.innerHTML = `
    <div class="presentation-controls">
      <div class="presentation-progress" role="progressbar" aria-label="Presentation progress">
        ${presentationFrames.map((_, i) => `<span class="progress-dot" data-index="${i}"></span>`).join('')}
      </div>
      <div class="presentation-info">
        <span class="frame-counter">${currentFrameIndex + 1} / ${presentationFrames.length}</span>
        <span class="frame-title">${presentationFrames[0]?.title || 'Frame 1'}</span>
      </div>
      <div class="presentation-hints">
        <kbd>←</kbd><kbd>→</kbd> Navigate &nbsp;
        <kbd>Space</kbd> Next &nbsp;
        <kbd>L</kbd> Laser &nbsp;
        <kbd>A</kbd> Auto-advance &nbsp;
        <kbd>Esc</kbd> Exit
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
    // Fly to frame
    const ctx = window.boardContext;
    if (ctx && ctx.camera && ctx.camera.flyTo) {
      // Fly to frame center with padding
      const padding = 100;
      ctx.camera.flyTo(
        frame.x - padding,
        frame.y - padding,
        Math.min(
          (ctx.view?.w || window.innerWidth) / (frame.w + padding * 2),
          (ctx.view?.h || window.innerHeight) / (frame.h + padding * 2)
        )
      );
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
  });
  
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
    '#drawer',
    '#widget-studio',
    '#settings-panel',
    '.obj-name',
    '.minimap',
    '#orb-toast',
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