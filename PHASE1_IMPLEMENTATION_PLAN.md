# Phase 1 Implementation Plan: Fix "feels unfinished" gaps

## Overview

This plan addresses three user-experience gaps in the WhiteboardApp (AKRA) renderer:

1. **LOD rendering** - Below 35% zoom, replace live content with LOD cards; suspend timers/polling/iframes; expose LOD status
2. **Loading/empty/error states** - Skeleton shimmer, illustrated empty states, error boundary per widget with Retry
3. **Onboarding + 4-step tour** - Guided first-time user experience

---

## Part 1: LOD Rendering (below 35% zoom → LOD cards)

### Current state analysis
- `CONFIG.minScale=0.08, CONFIG.maxScale=24` defined at line 2987
- `camera.scale` tracked, render() called via requestAnimationFrame at line 3175
- `LODManager` class exists in `renderer/modules/lod.js` (lines 1-44) but is **not used** in the renderer
- `buildWidgetElement(id)` at line 5981 creates widget elements
- `mountWidgetFrame(id)` at line 6024 mounts/loads widget content
- `widgets[id]` holds metadata including `name, kind, url, html, pageId, accent, native, createdAt`
- `state[id]` holds geometry `x, y, w, h, z`

### Changes needed

#### 1.1.1 Add CONFIG.lodThreshold to renderer/index.html
- **Line range**: After line 2996 (after `pinchSens: 0.01,`)
- **Add**: `lodThreshold: 0.35,`

#### 1.1.2 Wire LODManager into the render loop
- **Line range**: In the `render()` function, around line 3175-3190
- **What**: After `const s = camera.scale;`, add LOD check and class toggle
- **New JS**: Check if `scale < CONFIG.lodThreshold` and add/remove `lod-low` class on world/wrapper

#### 1.1.3 Modify `buildWidgetElement()` to support LOD card mode
- **Line range**: Lines 5981-6022
- **What**: Add `data-lod="true"` and `data-lod-url` attributes; create LOD card HTML structure
- **New HTML template**: Below the existing innerHTML, add LOD card variant

#### 1.1.4 Modify `mountWidgetFrame()` to respect LOD state
- **Line range**: Lines 6024-6088
- **What**: When widget is in LOD mode (below threshold), skip iframe loading; show LOD card instead
- **Add**: Check `camera.scale < CONFIG.lodThreshold` early and show LOD card

#### 1.1.5 Add LOD status to widgets_list exposure
- **What**: Add `lod` field to widget metadata objects in `widgets[id]`
- **Line range**: Around line 6924 in `restoreWidgets()` where widgets are reconstructed from localStorage
- **Add**: `lod: scale < CONFIG.lodThreshold` 

#### 1.1.6 Expose LOD status via widgets_list
- **What**: The widgets_list should show LOD status (already have widgets metadata)
- **Line range**: Check where `widgets_list` or similar UI displays widget info
- **Add**: Badge showing "LOD" when below threshold

#### 1.1.7 Suspend timers/polling for LOD widgets
- **What**: When a widget is in LOD mode, suspend any active timers/polling
- **Line range**: In `mountWidgetFrame()`, add check: if LOD mode, call `clearInterval` on any native loops
- **Reference**: `nativeLoops` Map already exists at line 6094

### Testing LOD
- **Manual test**: Load board, zoom out past 35% (use zoomOut button), verify widgets show LOD cards instead of iframes
- **Automated test**: Set `camera.scale = 0.3` and verify ` lod-low` class is applied

---

## Part 2: Loading/Empty/Error States

### Current state analysis
- `app-loading` class exists at line 424 with `.off { display: none; }`
- Native widgets have status indicators at line 5927 (`nativeWidgetMarkup`)
- Error handling is minimal; `show('Unknown widget type.')` at line 6087
- No skeleton shimmer or illustrated empty states

### Changes needed

#### 2.2.1 Add skeleton shimmer CSS classes
- **Line range**: After line 440 (end of current CSS), add before `/* ---------------- Infinite canvas */`
- **New CSS**: 
  - `.skeleton` - base skeleton shape with shimmer animation
  - `.skeleton-text` - skeleton for text lines
  - `.shimmer` - moving highlight effect

#### 2.2.2 Add illustrated empty state CSS/HTML
- **Line range**: In the widget body template (around line 5999-6020)
- **What**: Add empty state placeholder with illustrated icon and text for when widget has no content
- **New CSS classes**: `.widget-empty`, `.empty-icon`, `.empty-title`, `.empty-description`

#### 2.2.3 Add error boundary per widget with Retry
- **Line range**: Modify `buildWidgetElement()` at lines 5981-6022
- **What**: Add error state DOM structure with:
  - `.app-error` container
  - Error message display
  - `.app-retry` button
- **New JS function**: `showWidgetError(id, errorMessage)` 
- **New JS function**: `retryWidget(id)` - reloads the widget frame

#### 2.2.4 Update mountWidgetFrame error handling
- **Line range**: Lines 6024-6088
- **What**: When iframe/error state is shown, display error boundary UI instead of just "Loading…"
- **Add**: Catch fetch errors and show `.app-error` with Retry button

#### 2.2.5 Add loading state improvements
- **What**: Replace simple "Loading…" spinner with skeleton shimmer during initial load
- **Line range**: In `mountWidgetFrame()`, modify the loading div to use skeleton class

### Testing Loading/Empty/Error
- **Manual test**: Create a widget, set it to URL kind, verify skeleton shows during initial load
- **Manual test**: Force an error state (e.g., invalid URL), verify error boundary with Retry appears
- **Manual test**: Widget with no content shows illustrated empty state

---

## Part 3: Onboarding + 4-step tour

### Current state analysis
- No onboarding tour exists
- Widget Studio accessible but not guided
- No first-time user experience

### Changes needed

#### 3.3.1 Create onboarding tour state machine
- **Line range**: Add new JS module or section in renderer/index.html
- **What**: Tour steps that guide user through:
  1. Adding first widget
  2. Moving/resizing widgets  
  3. Zooming and LOD behavior
  4. Using Widget Studio

#### 3.3.2 Add tour CSS overlay
- **Line range**: Add new `<style>` block or CSS classes
- **What**: `.tour-overlay`, `.tour-step`, `.tour-nav` styles

#### 3.3.3 Implement 4-step tour steps
- **Step 1**: "Welcome! Let's add your first widget"
  - Show floating button or highlight "+" area
- **Step 2**: "Drag widgets to rearrange them"
  - Highlight drag handles
- **Step 3**: "Zoom in and out to see LOD cards"
  - Highlight zoom controls and LOD threshold
- **Step 4**: "Open Widget Studio to create custom widgets"
  - Highlight Widget Studio button

#### 3.3.4 Add tour persistence (skip on subsequent launches)
- **What**: Store `hasCompletedTour` in localStorage
- **Line range**: Around line 3269-3294 where layout version is handled
- **Add**: Check `localStorage.getItem('hasCompletedTour')` at startup

#### 3.3.5 Add tour skip/close UI
- **What**: "X" button and "Skip" link on each tour step
- **Line range**: Tour overlay component

### Testing Onboarding
- **Manual test**: Fresh launch, tour should auto-start; progress through all 4 steps
- **Manual test**: Second launch, tour should be skipped
- **Manual test**: "Skip" button advances through or ends tour

---

## Summary of File Changes

### renderer/index.html modifications:

1. **Lines 2987-2996**: Add `lodThreshold: 0.35` to CONFIG
2. **Lines ~3175-3190**: In `render()`, add LOD class toggling based on `camera.scale`
3. **Lines 5981-6022**: Modify `buildWidgetElement()` - add LOD card template, error boundary, skeleton loading
4. **Lines 6024-6088**: Modify `mountWidgetFrame()` - respect LOD mode, show error states
5. **Lines ~6920-6940**: In `restoreWidgets()`, add `lod` field to widget metadata
6. **After line 440**: Add skeleton shimmer CSS classes
7. **New CSS classes**: `.skeleton`, `.skeleton-text`, `.shimmer`, `.widget-empty`, `.empty-icon`, `.empty-title`, `.empty-description`, `.app-error`, `.app-retry`
8. **New JS functions**: `showWidgetError(id, message)`, `retryWidget(id)`, `toggleWidgetLOD(id)`
9. **Onboarding tour**: New section with CSS overlay and step logic
10. **localStorage**: Store `hasCompletedTour` flag

### renderer/modules/lod.js
- Already exists but needs to be imported/wired into the render loop

### Testing approach:
- **LOD**: Zoom past 35%, verify LOD cards appear, timers suspended
- **Loading/Empty/Error**: Various widget states, verify appropriate UI
- **Onboarding**: Fresh install flow, step progression, skip persistence