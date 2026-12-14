// renderer/modules/drawing.js
// Drawing layer - vector overlay per board

import { dispatch, ActionType, dispatchDrawStroke, dispatchDrawErase, dispatchDrawMove } from './actions.js';

const DRAWING_KEY = 'wb:v1:drawing';

let drawingLayer = null; // Canvas element
let drawingCtx = null; // Canvas 2D context
let drawingState = {
  strokes: [], // { id, points: [{x,y,pressure}], color, width, tool, timestamp }
  shapes: [], // { id, type, x, y, w, h, color, width, fill, timestamp }
  texts: [], // { id, x, y, text, color, size, font, timestamp }
  selectedStrokes: new Set(),
};

let currentTool = 'pen'; // pen, highlighter, rect, ellipse, line, arrow, text, eraser, select
let currentColor = '#10b981';
let currentWidth = 2;
let isDrawing = false;
let currentStroke = null;
let lastPoint = null;
let drawingEnabled = false;

// Tool definitions
const TOOLS = {
  pen: { name: 'Pen', icon: 'pen', cursor: 'crosshair' },
  highlighter: { name: 'Highlighter', icon: 'highlighter', cursor: 'crosshair' },
  rect: { name: 'Rectangle', icon: 'square', cursor: 'crosshair' },
  ellipse: { name: 'Ellipse', icon: 'circle', cursor: 'crosshair' },
  line: { name: 'Line', icon: 'line', cursor: 'crosshair' },
  arrow: { name: 'Arrow', icon: 'arrow-right', cursor: 'crosshair' },
  text: { name: 'Text', icon: 'type', cursor: 'text' },
  eraser: { name: 'Eraser', icon: 'eraser', cursor: 'cell' },
  select: { name: 'Select', icon: 'mouse-pointer', cursor: 'default' },
  connector: { name: 'Connector', icon: 'git-branch', cursor: 'crosshair' },
};

const TOOL_SHORTCUTS = {
  'p': 'pen',
  'h': 'highlighter',
  'r': 'rect',
  'e': 'ellipse',
  'l': 'line',
  'a': 'arrow',
  't': 'text',
  'backspace': 'eraser',
  'v': 'select',
  'c': 'connector',
};

export function initDrawing(context) {
  // context provides: world, camera, view, widgets, notes, frames
  window.drawingContext = context;
  
  createDrawingLayer();
  createToolbar();
  bindEvents();
  loadDrawing();
  // The canvas is in screen space, so it must follow pan/zoom.
  window.addEventListener('akra:camera-changed', () => redrawAll());
}

function createDrawingLayer() {
  drawingLayer = document.createElement('canvas');
  drawingLayer.id = 'drawing-layer';
  drawingLayer.style.position = 'fixed';
  drawingLayer.style.inset = '0';
  // Above #world (z-index 10) so drawing lands on top of every widget, but
  // below the app UI (typing bar 50, draw button 60, toolbar 1000).
  drawingLayer.style.zIndex = '20';
  drawingLayer.style.pointerEvents = 'none'; // We handle pointer events on world
  drawingCtx = drawingLayer.getContext('2d');
  
  // Insert before world
  const world = document.getElementById('world');
  if (world && world.parentNode) {
    world.parentNode.insertBefore(drawingLayer, world);
  }
  
  resizeDrawingLayer();
}

function resizeDrawingLayer() {
  if (!drawingLayer) return;
  const dpr = window.devicePixelRatio || 1;
  drawingLayer.width = Math.round(window.innerWidth * dpr);
  drawingLayer.height = Math.round(window.innerHeight * dpr);
  drawingLayer.style.width = window.innerWidth + 'px';
  drawingLayer.style.height = window.innerHeight + 'px';
  redrawAll();
}

function createToolbar() {
  const toolbar = document.createElement('div');
  toolbar.id = 'drawing-toolbar';
  toolbar.className = 'drawing-toolbar hidden';
  toolbar.innerHTML = `
    <div class="toolbar-tools">
      <button class="tool-btn" data-tool="select" title="Select (V)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/><path d="M13 13l6 6"/></svg>
      </button>
      <button class="tool-btn" data-tool="pen" title="Pen (P)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5"/></svg>
      </button>
      <button class="tool-btn" data-tool="highlighter" title="Highlighter (H)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18"/><path d="M16 3v18"/><path d="M8 3v18"/></svg>
      </button>
      <div class="toolbar-divider"></div>
      <button class="tool-btn" data-tool="rect" title="Rectangle (R)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>
      </button>
      <button class="tool-btn" data-tool="ellipse" title="Ellipse (E)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="12" rx="9" ry="9"/></svg>
      </button>
      <button class="tool-btn" data-tool="line" title="Line (L)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="19" x2="19" y2="5"/></svg>
      </button>
      <button class="tool-btn" data-tool="arrow" title="Arrow (A)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="19" x2="19" y2="5"/><polygon points="19 5 14 5 19 10"/></svg>
      </button>
      <button class="tool-btn" data-tool="connector" title="Connector (C)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 19h14"/><path d="M5 12h14"/><path d="M5 5h14"/><circle cx="19" cy="19" r="3"/><circle cx="19" cy="12" r="3"/><circle cx="19" cy="5" r="3"/></svg>
      </button>
      <div class="toolbar-divider"></div>
      <button class="tool-btn" data-tool="text" title="Text (T)" aria-label="Text tool">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>
      </button>
      <button class="tool-btn" data-sticky title="Sticky note (N)" aria-label="Add sticky note">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v11l-5 5H4z"/><path d="M15 20v-5h5"/></svg>
      </button>
      <div class="toolbar-divider"></div>
      <button class="tool-btn" data-tool="eraser" title="Eraser (Backspace)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 20H7"/><path d="M3 13l8-8 4 4-8 8"/></svg>
      </button>
    </div>
    <div class="toolbar-options">
      <div class="color-picker">
        <input type="color" id="drawing-color" value="${currentColor}" />
      </div>
      <div class="width-picker">
        <input type="range" id="drawing-width" min="1" max="20" value="${currentWidth}" />
        <span id="width-value">${currentWidth}px</span>
      </div>
      <div class="layer-toggle">
        <label>
          <input type="checkbox" id="drawing-over-widgets" checked />
          <span>Over widgets</span>
        </label>
      </div>
      <button class="tool-btn clear-btn" id="clear-drawing" title="Clear all drawings">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
      </button>
    </div>
  `;
  
  document.body.appendChild(toolbar);
  
  // Bind toolbar events
  toolbar.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.tool === currentTool ? 'true' : 'false');
    if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', btn.title.replace(/\s*\(.*\)$/, ''));
    btn.addEventListener('click', () => {
      setTool(btn.dataset.tool);
      toolbar.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
    });
  });
  const stickyBtn = toolbar.querySelector('[data-sticky]');
  if (stickyBtn) {
    stickyBtn.addEventListener('click', () => {
      const ctx = window.drawingContext;
      const cam = ctx && ctx.camera;
      const view = ctx && ctx.view;
      const point = cam && view ? cam.screenToWorld(view.w / 2, view.h / 2) : { x: 0, y: 0 };
      const create = (window.AKRA && window.AKRA.createNote) || (ctx && ctx.createNote);
      if (typeof create === 'function') create('New note', 'amber', { x: point.x - 160, y: point.y - 112 });
    });
  }
  
  document.getElementById('drawing-color').addEventListener('input', (e) => {
    currentColor = e.target.value;
  });
  
  document.getElementById('drawing-width').addEventListener('input', (e) => {
    currentWidth = parseInt(e.target.value, 10);
    document.getElementById('width-value').textContent = currentWidth + 'px';
  });
  
  document.getElementById('drawing-over-widgets').addEventListener('change', (e) => {
    // Over widgets: above #world (10) and below the app UI (50+).
    drawingLayer.style.zIndex = e.target.checked ? '20' : '5';
  });
  
  document.getElementById('clear-drawing').addEventListener('click', () => {
    if (confirm('Clear all drawings on this board?')) {
      clearDrawing();
    }
  });
}

function bindEvents() {
  // Tool shortcuts when drawing is enabled. The D toggle lives in index.html so
  // it is not handled twice (which cancelled itself out).
  document.addEventListener('keydown', (e) => {
    // e.target can be the document itself (no focused element), which has no
    // matches(); guard it so tool shortcuts do not throw.
    if (e.target && e.target.matches && e.target.matches('input, textarea, [contenteditable]')) return;
    if (drawingEnabled) {
      const tool = TOOL_SHORTCUTS[e.key.toLowerCase()];
      if (tool) {
        e.preventDefault();
        setTool(tool);
      }
    }
  });
  
  // Draw on the fixed canvas itself. #world is pointer-events:none, so binding
  // there meant strokes only started on top of a widget.
  if (drawingLayer) {
    drawingLayer.addEventListener('pointerdown', onPointerDown);
    drawingLayer.addEventListener('pointermove', onPointerMove);
    drawingLayer.addEventListener('pointerup', onPointerUp);
    drawingLayer.addEventListener('pointercancel', onPointerUp);
  }
  
  // Resize
  window.addEventListener('resize', resizeDrawingLayer);
}

export function toggleDrawing() {
  drawingEnabled = !drawingEnabled;
  const toolbar = document.getElementById('drawing-toolbar');
  if (toolbar) {
    toolbar.classList.toggle('hidden', !drawingEnabled);
  }
  // Let the dock button mirror the mode when it is switched with the D key.
  window.dispatchEvent(new CustomEvent('akra:drawing-toggle', { detail: { enabled: drawingEnabled, tool: currentTool } }));
  
  // Change cursor
  document.body.style.cursor = drawingEnabled ? 'crosshair' : '';
  
  // Show/hide drawing layer pointer events
  if (drawingLayer) {
    drawingLayer.style.pointerEvents = drawingEnabled ? 'auto' : 'none';
  }
  
  if (drawingEnabled) {
    showToast('Drawing mode: Press V for select, P for pen, H for highlighter');
  }
}

export function isDrawingEnabled() {
  return drawingEnabled;
}

function setTool(tool) {
  if (!TOOLS[tool]) return;
  currentTool = tool;
  
  // Update UI
  document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  
  // Update cursor
  const world = document.getElementById('world');
  if (world) {
    world.style.cursor = TOOLS[tool].cursor;
  }
}

function onPointerDown(e) {
  if (!drawingEnabled) return;
  
  const ctx = window.drawingContext;
  if (!ctx || !ctx.camera) return;
  
  // Get world coordinates
  const worldPos = ctx.camera.screenToWorld(e.clientX, e.clientY);
  const x = worldPos.x;
  const y = worldPos.y;
  
  isDrawing = true;
  lastPoint = { x, y };
  
  if (currentTool === 'pen' || currentTool === 'highlighter') {
    currentStroke = {
      id: 'stroke-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      points: [{ x, y, pressure: e.pressure || 1 }],
      color: currentColor,
      width: currentTool === 'highlighter' ? currentWidth * 3 : currentWidth,
      tool: currentTool,
      timestamp: Date.now(),
    };
  } else if (currentTool === 'rect' || currentTool === 'ellipse' || currentTool === 'line' || currentTool === 'arrow' || currentTool === 'connector') {
    currentStroke = {
      id: 'shape-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      type: currentTool,
      startX: x,
      startY: y,
      endX: x,
      endY: y,
      x,
      y,
      w: 0,
      h: 0,
      color: currentColor,
      width: currentWidth,
      fill: currentTool === 'rect' || currentTool === 'ellipse' ? 'transparent' : 'none',
      timestamp: Date.now(),
    };
  } else if (currentTool === 'text') {
    // Create text at position
    const text = prompt('Enter text:');
    if (text) {
      const textObj = {
        id: 'text-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        x,
        y,
        text,
        color: currentColor,
        size: 16,
        font: 'ui-sans-serif, system-ui',
        timestamp: Date.now(),
      };
      drawingState.texts.push(textObj);
      dispatch({ type: ActionType.DRAW_TEXT, payload: { ids: [textObj.id], objects: [textObj] }, source: 'user' });
      saveDrawing();
      redrawAll();
    }
    isDrawing = false;
  } else if (currentTool === 'eraser') {
    eraseAt(x, y);
  } else if (currentTool === 'select') {
    selectAt(x, y, e.shiftKey);
  }
}

function onPointerMove(e) {
  if (!drawingEnabled || !isDrawing) return;
  
  const ctx = window.drawingContext;
  if (!ctx || !ctx.camera) return;
  
  const worldPos = ctx.camera.screenToWorld(e.clientX, e.clientY);
  const x = worldPos.x;
  const y = worldPos.y;
  
  if (currentTool === 'pen' || currentTool === 'highlighter') {
    if (currentStroke) {
      currentStroke.points.push({ x, y, pressure: e.pressure || 1 });
      redrawAll();
    }
  } else if (currentTool === 'rect' || currentTool === 'ellipse' || currentTool === 'line' || currentTool === 'arrow' || currentTool === 'connector') {
    if (currentStroke) {
      currentStroke.x = Math.min(currentStroke.startX, x);
      currentStroke.y = Math.min(currentStroke.startY, y);
      currentStroke.w = Math.abs(x - currentStroke.startX);
      currentStroke.h = Math.abs(y - currentStroke.startY);
      currentStroke.endX = x;
      currentStroke.endY = y;
      redrawAll();
    }
  }
  
  lastPoint = { x, y };
}

function onPointerUp(e) {
  if (!drawingEnabled || !isDrawing) return;
  
  isDrawing = false;
  
  if (currentTool === 'pen' || currentTool === 'highlighter') {
    if (currentStroke && currentStroke.points.length > 1) {
      // Smooth the stroke
      currentStroke.points = smoothStroke(currentStroke.points);
      drawingState.strokes.push(currentStroke);
      dispatchDrawStroke([currentStroke.id], { strokes: [currentStroke] });
      saveDrawing();
    }
    currentStroke = null;
    redrawAll();
  } else if (currentTool === 'rect' || currentTool === 'ellipse' || currentTool === 'line' || currentTool === 'arrow' || currentTool === 'connector') {
    if (currentStroke && (currentStroke.w > 5 || currentStroke.h > 5)) {
      drawingState.shapes.push(currentStroke);
      dispatch({ type: ActionType.DRAW_SHAPE, payload: { ids: [currentStroke.id], objects: [currentStroke] }, source: 'user' });
      saveDrawing();
    }
    currentStroke = null;
    redrawAll();
  }
}

function smoothStroke(points) {
  if (points.length < 3) return points;
  
  const smoothed = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    
    // Catmull-Rom spline approximation
    const x = (prev.x + curr.x + next.x) / 3;
    const y = (prev.y + curr.y + next.y) / 3;
    const pressure = (prev.pressure + curr.pressure + next.pressure) / 3;
    
    smoothed.push({ x, y, pressure });
  }
  smoothed.push(points[points.length - 1]);
  return smoothed;
}

function eraseAt(x, y) {
  const eraseRadius = currentWidth * 5;
  const removedStrokes = [];
  const removedShapes = [];
  
  // Erase strokes
  const remainingStrokes = [];
  for (const stroke of drawingState.strokes) {
    let keep = true;
    for (const point of stroke.points) {
      const dx = point.x - x;
      const dy = point.y - y;
      if (dx * dx + dy * dy < eraseRadius * eraseRadius) {
        keep = false;
        break;
      }
    }
    if (keep) remainingStrokes.push(stroke);
    else removedStrokes.push(stroke);
  }
  
  // Erase shapes
  const remainingShapes = [];
  for (const shape of drawingState.shapes) {
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    const dx = cx - x;
    const dy = cy - y;
    if (dx * dx + dy * dy >= eraseRadius * eraseRadius) remainingShapes.push(shape);
    else removedShapes.push(shape);
  }
  
  if (removedStrokes.length || removedShapes.length) {
    drawingState.strokes = remainingStrokes;
    drawingState.shapes = remainingShapes;
    // Store the actual removed geometry so undo can put it back.
    dispatchDrawErase([...removedStrokes, ...removedShapes]);
    saveDrawing();
    redrawAll();
  }
}

function selectAt(x, y, add = false) {
  if (!add) {
    drawingState.selectedStrokes.clear();
  }
  
  // Check strokes
  for (const stroke of drawingState.strokes) {
    for (const point of stroke.points) {
      const dx = point.x - x;
      const dy = point.y - y;
      if (dx * dx + dy * dy < 100) { // 10px radius
        drawingState.selectedStrokes.add(stroke.id);
        break;
      }
    }
  }
  
  // Check shapes
  for (const shape of drawingState.shapes) {
    if (x >= shape.x && x <= shape.x + shape.w && y >= shape.y && y <= shape.y + shape.h) {
      drawingState.selectedStrokes.add(shape.id);
    }
  }
  
  redrawAll();
}

function drawStrokePreview(stroke) {
  if (!drawingCtx) return;
  
  drawingCtx.save();
  drawingCtx.strokeStyle = stroke.color;
  drawingCtx.lineWidth = stroke.width;
  drawingCtx.lineCap = 'round';
  drawingCtx.lineJoin = 'round';
  drawingCtx.globalAlpha = stroke.tool === 'highlighter' ? 0.3 : 1;
  
  drawingCtx.beginPath();
  for (let i = 0; i < stroke.points.length; i++) {
    const p = stroke.points[i];
    if (i === 0) drawingCtx.moveTo(p.x, p.y);
    else drawingCtx.lineTo(p.x, p.y);
  }
  drawingCtx.stroke();
  drawingCtx.restore();
}

function shapeEnd(shape) {
  if (Number.isFinite(shape.endX) && Number.isFinite(shape.endY)) {
    return { x: shape.endX, y: shape.endY };
  }
  return {
    x: shape.startX + shape.w * (shape.startX < shape.x ? -1 : 1),
    y: shape.startY + shape.h * (shape.startY < shape.y ? -1 : 1),
  };
}

function drawShapePreview(shape) {
  if (!drawingCtx) return;
  
  drawingCtx.save();
  drawingCtx.strokeStyle = shape.color;
  drawingCtx.lineWidth = shape.width;
  drawingCtx.lineCap = 'round';
  drawingCtx.lineJoin = 'round';
  drawingCtx.setLineDash([5, 5]);
  
  if (shape.type === 'rect') {
    if (shape.fill !== 'transparent') {
      drawingCtx.fillStyle = shape.color;
      drawingCtx.globalAlpha = 0.1;
      drawingCtx.fillRect(shape.x, shape.y, shape.w, shape.h);
      drawingCtx.globalAlpha = 1;
    }
    drawingCtx.strokeRect(shape.x, shape.y, shape.w, shape.h);
  } else if (shape.type === 'ellipse') {
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    const rx = shape.w / 2;
    const ry = shape.h / 2;
    drawingCtx.beginPath();
    drawingCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    if (shape.fill !== 'transparent') {
      drawingCtx.fillStyle = shape.color;
      drawingCtx.globalAlpha = 0.1;
      drawingCtx.fill();
      drawingCtx.globalAlpha = 1;
    }
    drawingCtx.stroke();
  } else if (shape.type === 'line' || shape.type === 'arrow' || shape.type === 'connector') {
    const end = shapeEnd(shape);
    drawingCtx.beginPath();
    drawingCtx.moveTo(shape.startX, shape.startY);
    drawingCtx.lineTo(end.x, end.y);
    drawingCtx.stroke();
    
    if (shape.type === 'arrow' || shape.type === 'connector') {
      // Draw arrowhead
      const endX = end.x;
      const endY = end.y;
      const angle = Math.atan2(endY - shape.startY, endX - shape.startX);
      const headSize = 10;
      drawingCtx.beginPath();
      drawingCtx.moveTo(endX, endY);
      drawingCtx.lineTo(endX - headSize * Math.cos(angle - Math.PI / 6), endY - headSize * Math.sin(angle - Math.PI / 6));
      drawingCtx.moveTo(endX, endY);
      drawingCtx.lineTo(endX - headSize * Math.cos(angle + Math.PI / 6), endY - headSize * Math.sin(angle + Math.PI / 6));
      drawingCtx.stroke();
    }
  }
  
  drawingCtx.restore();
  drawingCtx.setLineDash([]);
}

function redrawAll() {
  if (!drawingCtx || !drawingLayer) return;
  
  const ctx = window.drawingContext;
  if (!ctx || !ctx.camera) return;
  const dpr = window.devicePixelRatio || 1;
  
  // Reset the transform before clearing so repeated resizes never compound it.
  drawingCtx.setTransform(1, 0, 0, 1, 0, 0);
  drawingCtx.clearRect(0, 0, drawingLayer.width, drawingLayer.height);
  
  // Apply camera transform. Canvas is in device pixels, so start with DPR.
  const cam = ctx.camera;
  const scale = cam.scale || 1;
  
  drawingCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawingCtx.save();
  drawingCtx.translate(cam.x, cam.y);
  drawingCtx.scale(scale, scale);
  
  // Draw strokes
  for (const stroke of drawingState.strokes) {
    drawStroke(stroke, stroke.id === drawingState.selectedStrokes);
  }
  
  // Draw shapes
  for (const shape of drawingState.shapes) {
    drawShape(shape, drawingState.selectedStrokes.has(shape.id));
  }
  
  // Draw texts
  for (const text of drawingState.texts) {
    drawText(text, drawingState.selectedStrokes.has(text.id));
  }
  
  // Draw current stroke/shape being drawn
  if (currentStroke) {
    if (currentStroke.points) {
      drawStrokePreview(currentStroke);
    } else {
      drawShapePreview(currentStroke);
    }
  }
  
  drawingCtx.restore();
}

function drawStroke(stroke, selected = false) {
  if (!drawingCtx) return;
  
  drawingCtx.save();
  drawingCtx.strokeStyle = stroke.color;
  drawingCtx.lineWidth = stroke.width;
  drawingCtx.lineCap = 'round';
  drawingCtx.lineJoin = 'round';
  drawingCtx.globalAlpha = stroke.tool === 'highlighter' ? 0.3 : 1;
  
  if (selected) {
    drawingCtx.strokeStyle = '#3b82f6';
    drawingCtx.lineWidth = stroke.width + 2;
    drawingCtx.globalAlpha = 0.5;
  }
  
  drawingCtx.beginPath();
  for (let i = 0; i < stroke.points.length; i++) {
    const p = stroke.points[i];
    if (i === 0) drawingCtx.moveTo(p.x, p.y);
    else drawingCtx.lineTo(p.x, p.y);
  }
  drawingCtx.stroke();
  drawingCtx.restore();
}

function drawShape(shape, selected = false) {
  if (!drawingCtx) return;
  
  drawingCtx.save();
  drawingCtx.strokeStyle = selected ? '#3b82f6' : shape.color;
  drawingCtx.lineWidth = selected ? shape.width + 2 : shape.width;
  drawingCtx.lineCap = 'round';
  drawingCtx.lineJoin = 'round';
  drawingCtx.globalAlpha = selected ? 0.5 : 1;
  
  if (shape.type === 'rect') {
    if (shape.fill !== 'transparent' && !selected) {
      drawingCtx.fillStyle = shape.color;
      drawingCtx.globalAlpha = 0.1;
      drawingCtx.fillRect(shape.x, shape.y, shape.w, shape.h);
      drawingCtx.globalAlpha = 1;
    }
    drawingCtx.strokeRect(shape.x, shape.y, shape.w, shape.h);
  } else if (shape.type === 'ellipse') {
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    const rx = shape.w / 2;
    const ry = shape.h / 2;
    drawingCtx.beginPath();
    drawingCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    if (shape.fill !== 'transparent' && !selected) {
      drawingCtx.fillStyle = shape.color;
      drawingCtx.globalAlpha = 0.1;
      drawingCtx.fill();
      drawingCtx.globalAlpha = 1;
    }
    drawingCtx.stroke();
  } else if (shape.type === 'line' || shape.type === 'arrow' || shape.type === 'connector') {
    const end = shapeEnd(shape);
    drawingCtx.beginPath();
    drawingCtx.moveTo(shape.startX, shape.startY);
    drawingCtx.lineTo(end.x, end.y);
    drawingCtx.stroke();
    
    if (shape.type === 'arrow' || shape.type === 'connector') {
      const endX = end.x;
      const endY = end.y;
      const angle = Math.atan2(endY - shape.startY, endX - shape.startX);
      const headSize = 10;
      drawingCtx.beginPath();
      drawingCtx.moveTo(endX, endY);
      drawingCtx.lineTo(endX - headSize * Math.cos(angle - Math.PI / 6), endY - headSize * Math.sin(angle - Math.PI / 6));
      drawingCtx.moveTo(endX, endY);
      drawingCtx.lineTo(endX - headSize * Math.cos(angle + Math.PI / 6), endY - headSize * Math.sin(angle + Math.PI / 6));
      drawingCtx.stroke();
    }
  }
  
  drawingCtx.restore();
}

function drawText(text, selected = false) {
  if (!drawingCtx) return;
  
  drawingCtx.save();
  drawingCtx.font = `${text.size}px ${text.font}`;
  drawingCtx.fillStyle = selected ? '#3b82f6' : text.color;
  drawingCtx.textBaseline = 'top';
  drawingCtx.fillText(text.text, text.x, text.y);
  
  if (selected) {
    const metrics = drawingCtx.measureText(text.text);
    drawingCtx.strokeStyle = '#3b82f6';
    drawingCtx.lineWidth = 1;
    drawingCtx.strokeRect(text.x - 2, text.y - 2, metrics.width + 4, text.size + 4);
  }
  drawingCtx.restore();
}

function clearDrawing() {
  const removed = [...drawingState.strokes, ...drawingState.shapes, ...drawingState.texts];
  if (!removed.length) return;
  drawingState.strokes = [];
  drawingState.shapes = [];
  drawingState.texts = [];
  drawingState.selectedStrokes.clear();
  saveDrawing();
  redrawAll();
  dispatch({ type: ActionType.DRAW_ERASE, payload: { strokes: removed }, source: 'user' });
}

function saveDrawing() {
  const data = {
    strokes: drawingState.strokes,
    shapes: drawingState.shapes,
    texts: drawingState.texts,
  };
  localStorage.setItem(DRAWING_KEY, JSON.stringify(data));
}

function loadDrawing() {
  try {
    const stored = JSON.parse(localStorage.getItem(DRAWING_KEY) || '{}');
    drawingState.strokes = stored.strokes || [];
    drawingState.shapes = stored.shapes || [];
    drawingState.texts = stored.texts || [];
    redrawAll();
  } catch (_) {}
}

// Get drawing state for board switching
export function getDrawingState() {
  return {
    strokes: [...drawingState.strokes],
    shapes: [...drawingState.shapes],
    texts: [...drawingState.texts],
  };
}

export function setDrawingState(state) {
  drawingState.strokes = state.strokes || [];
  drawingState.shapes = state.shapes || [];
  drawingState.texts = state.texts || [];
  drawingState.selectedStrokes.clear();
  saveDrawing();
  redrawAll();
}

function applyDrawingObject(obj) {
  if (!obj || !obj.id) return;
  if (obj.points) {
    if (!drawingState.strokes.some((s) => s.id === obj.id)) drawingState.strokes.push(obj);
  } else if (obj.type) {
    if (!drawingState.shapes.some((s) => s.id === obj.id)) drawingState.shapes.push(obj);
  } else if (obj.text !== undefined) {
    if (!drawingState.texts.some((s) => s.id === obj.id)) drawingState.texts.push(obj);
  }
}

function removeDrawingIds(ids) {
  const set = new Set(ids || []);
  drawingState.strokes = drawingState.strokes.filter((s) => !set.has(s.id));
  drawingState.shapes = drawingState.shapes.filter((s) => !set.has(s.id));
  drawingState.texts = drawingState.texts.filter((s) => !set.has(s.id));
  set.forEach((id) => drawingState.selectedStrokes.delete(id));
}

// Apply a drawing history entry (or its inverse).
export function applyHistory(action) {
  if (!action || !action.payload) return;
  const p = action.payload;
  const type = action.type;
  if (type === 'draw-stroke') {
    (p.strokes || []).forEach(applyDrawingObject);
  } else if (type === 'draw-shape' || type === 'draw-text') {
    (p.objects || []).forEach(applyDrawingObject);
  } else if (type === 'draw-erase') {
    // An erase removes the strokes/shapes recorded in the payload.
    const removed = p.strokes || [];
    if (removed.length) removeDrawingIds(removed.map((s) => s.id));
    else if (p.strokeIds) removeDrawingIds(p.strokeIds);
  } else if (type === 'create' && p.kind === 'drawing') {
    const items = p.strokes || p.objects || [];
    items.forEach(applyDrawingObject);
  } else if (type === 'delete' && p.kind === 'drawing') {
    removeDrawingIds(p.ids || (p.objects || []).map((o) => o.id));
  } else if (type === 'draw-move') {
    // Geometry is already where it was; ignore here.
    return;
  }
  saveDrawing();
  redrawAll();
}

// Move selected drawing elements
export function moveSelectedDrawing(dx, dy) {
  const ids = Array.from(drawingState.selectedStrokes);
  if (!ids.length) return;
  
  const previous = [];
  
  for (const stroke of drawingState.strokes) {
    if (ids.includes(stroke.id)) {
      previous.push({ id: stroke.id, points: stroke.points.map(p => ({ x: p.x, y: p.y })) });
      stroke.points = stroke.points.map(p => ({ ...p, x: p.x + dx, y: p.y + dy }));
    }
  }
  
  for (const shape of drawingState.shapes) {
    if (ids.includes(shape.id)) {
      previous.push({ id: shape.id, x: shape.x, y: shape.y });
      shape.x += dx;
      shape.y += dy;
    }
  }
  
  for (const text of drawingState.texts) {
    if (ids.includes(text.id)) {
      previous.push({ id: text.id, x: text.x, y: text.y });
      text.x += dx;
      text.y += dy;
    }
  }
  
  if (previous.length) {
    dispatchDrawMove(ids, previous, ids.map(id => {
      const s = drawingState.strokes.find(st => st.id === id);
      if (s) return { x: s.points[0].x, y: s.points[0].y };
      const sh = drawingState.shapes.find(st => st.id === id);
      if (sh) return { x: sh.x, y: sh.y };
      const t = drawingState.texts.find(st => st.id === id);
      return t ? { x: t.x, y: t.y } : { x: 0, y: 0 };
    }));
    saveDrawing();
    redrawAll();
  }
}

// Connector arrows that snap to widgets
let connectorPreview = null;
let connectorStartWidget = null;

export function startConnector(widgetId) {
  connectorStartWidget = widgetId;
  currentTool = 'connector';
  setTool('connector');
  toggleDrawing();
}

function findWidgetAt(x, y) {
  const ctx = window.drawingContext;
  if (!ctx || !ctx.widgets) return null;
  
  for (const id of Object.keys(ctx.widgets)) {
    const w = ctx.widgets[id];
    if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) {
      return id;
    }
  }
  return null;
}

// Update connectors when widgets move
export function updateConnectors() {
  // This would update connector endpoints to follow widgets
  // Implementation depends on connector data structure
}

function showToast(message) {
  if (window.orbToast) {
    window.orbToast(message);
  }
}