  import { initPolish } from '../modules/polish.js';
  import { commandPalette } from '../modules/command-palette.js';
  import { actionStack, dispatch, ActionType } from '../modules/actions.js';
  import { initFrames, getFrames, getFrame, getFrameOrder, setFrameOrder, createFrame, deleteFrame, updateFrame, toggleFrameCollapse, moveFrame, resizeFrame, frameSelection, restoreFrames, restoreFrame, removeFrameSilent, applyFrameGeometry, applyHistory as applyFrameHistory, frameMcpTools, setContext, FRAME_COLORS } from '../modules/frames.js';
  import { initSelection, getSelection, selectObject, toggleSelection, clearSelection, selectAll, startMarquee, groupSelection, ungroupSelection, isGroupSelected, alignSelection, distributeSelection, updateSmartGuides, clearSmartGuides, handleSelectionKeydown, loadGroups, onObjectDeleted, moveGroup, resizeGroup, applyHistory as applySelectionHistory, selection, groups, objectToGroup } from '../modules/selection.js';
  import { initBoards, getBoards, getCurrentBoard, getCurrentBoardId, createBoard, deleteBoard, renameBoard, duplicateBoard, reorderBoards, switchBoard, saveCurrentBoardState, loadBoardState, getTemplates, boardMcpTools, SINGLETON_WIDGETS, setBoardContext } from '../modules/boards.js';
  import { initCameraBookmarks, saveCameraBookmark, gotoBookmark, gotoBookmarkByNumber, renameBookmark, deleteBookmark, reorderBookmarks, updateBookmark, getBookmarks, setBookmarks, bookmarkMcpTools, handleBookmarkKeydown } from '../modules/camera-bookmarks.js';
  import { initPresentation, startPresentation, exitPresentation, isPresentationMode, getCurrentFrame } from '../modules/presentation.js';
  import { initDrawing, toggleDrawing, isDrawingEnabled, getDrawingState, setDrawingState, moveSelectedDrawing, updateConnectors, startConnector, applyHistory as applyDrawingHistory } from '../modules/drawing.js';
  import { SHORTCUT_REGISTRY, getShortcutsByCategory, getEffectiveKeys, loadUserShortcuts, saveUserShortcuts, setUserShortcut, resetUserShortcut, userShortcuts } from '../modules/shortcuts.js';
  import { mountShortcutsSheet, renderShortcutsSheet, unmountShortcutsSheet } from '../modules/shortcuts-sheet.js';
  import { initAgentVisual, showAgentCursor, showAgentHighlight, hideAgentCursor, pulseAgentHighlight, logAgentAction, updateAgentActionStatus, setCurrentRunId, getCurrentRunId, getAgentTimeline, getTimelineByRun, requestAgentUndo, getRevertibleActions, getNonRevertibleActions } from '../modules/agent-visual.js';
  import { buildUndoSummary, undoAgentRun, getAgentRunIds, getLatestAgentRunId, hasUndoableAgentRuns, registerAgentAction, createCompoundAgentAction, undoCompoundAgentAction, agentUndoMcpTools } from '../modules/agent-undo.js';
  import { initVoiceInput, startVoiceRecording, stopVoiceRecording, toggleVoiceRecording, setAgentThinking, getVoiceState, updateVoiceSettings, onPushToTalkKeyDown, onPushToTalkKeyUp, cleanupVoiceInput, voiceInput } from '../modules/voice-input.js';
  import { initWidgetRegistry, getAllWidgets, getWidget, isWidgetAllowedForCurrentUser, isWidgetInstalled, installWidget, uninstallWidget, updateWidget, searchWidgets, getWidgetCategories, galleryMcpTools } from '../widgets/registry.js';
  import { mountWidgetGallery, renderWidgetGallery, unmountWidgetGallery } from '../widgets/gallery.js';
  import { handleWidgetInvoke } from '../modules/widget-bridge.js';
  import { initTaskManager } from '../modules/task-manager.js';
  import { initNotchTasks } from '../modules/notch-tasks.js';
  import { initStartupPerf, optimizeCriticalPath } from '../modules/startup-perf.js';
  import { setTheme, setCanvasBg, getTheme as getThemeState } from '../modules/theme.js';
  import { showOnboardingTour } from '../modules/polish.js';
import { initOnboarding, showOnboarding } from '../modules/onboarding.js';
  
  // Board internals live in the classic script's closure; it exposes them on window.AKRA.
  let core = {};
  window.themeModule = { setTheme, setCanvasBg, getTheme: getThemeState };
  window.showOnboardingTour = showOnboardingTour;
  // Make modules globally accessible
  window.actionsModule = { actionStack, dispatch, ActionType };
  window.commandPaletteModule = { commandPalette };
  window.framesModule = { initFrames, getFrames, getFrame, getFrameOrder, setFrameOrder, createFrame, deleteFrame, updateFrame, toggleFrameCollapse, moveFrame, resizeFrame, frameSelection, restoreFrames, restoreFrame, removeFrameSilent, applyFrameGeometry, applyHistory: applyFrameHistory, setContext, FRAME_COLORS };
  window.selectionModule = { initSelection, getSelection, selectObject, toggleSelection, clearSelection, selectAll, startMarquee, groupSelection, ungroupSelection, isGroupSelected, alignSelection, distributeSelection, updateSmartGuides, clearSmartGuides, handleSelectionKeydown, loadGroups, onObjectDeleted, moveGroup, resizeGroup, applyHistory: applySelectionHistory, selection, groups, objectToGroup };
  window.boardsModule = { initBoards, getBoards, getCurrentBoard, getCurrentBoardId, createBoard, deleteBoard, renameBoard, duplicateBoard, reorderBoards, switchBoard, saveCurrentBoardState, loadBoardState, getTemplates, SINGLETON_WIDGETS };
  window.cameraBookmarksModule = { initCameraBookmarks, saveCameraBookmark, gotoBookmark, gotoBookmarkByNumber, renameBookmark, deleteBookmark, reorderBookmarks, updateBookmark, getBookmarks, setBookmarks };
  window.presentationModule = { initPresentation, startPresentation, exitPresentation, isPresentationMode, getCurrentFrame };
  window.drawingModule = { initDrawing, toggleDrawing, isDrawingEnabled, getDrawingState, setDrawingState, moveSelectedDrawing, updateConnectors, startConnector, applyHistory: applyDrawingHistory };
  window.shortcutsModule = { SHORTCUT_REGISTRY, getShortcutsByCategory, getEffectiveKeys, loadUserShortcuts, saveUserShortcuts, setUserShortcut, resetUserShortcut, userShortcuts };
  window.shortcutsSheetModule = { mountShortcutsSheet, renderShortcutsSheet, unmountShortcutsSheet };
  window.agentVisualModule = { initAgentVisual, showAgentCursor, showAgentHighlight, hideAgentCursor, pulseAgentHighlight, logAgentAction, updateAgentActionStatus, setCurrentRunId, getCurrentRunId, getAgentTimeline, getTimelineByRun, requestAgentUndo, getRevertibleActions, getNonRevertibleActions };
  window.agentUndoModule = { buildUndoSummary, undoAgentRun, getAgentRunIds, getLatestAgentRunId, hasUndoableAgentRuns, registerAgentAction, createCompoundAgentAction, undoCompoundAgentAction, agentUndoMcpTools };
  window.voiceInputModule = { initVoiceInput, startVoiceRecording, stopVoiceRecording, toggleVoiceRecording, setAgentThinking, getVoiceState, updateVoiceSettings, onPushToTalkKeyDown, onPushToTalkKeyUp, cleanupVoiceInput, voiceInput };
  window.taskManagerModule = { initTaskManager };
  window.startupPerfModule = { initStartupPerf, optimizeCriticalPath };
  window.widgetRegistryModule = { initWidgetRegistry, getAllWidgets, getWidget, isWidgetAllowedForCurrentUser, isWidgetInstalled, installWidget, uninstallWidget, updateWidget, searchWidgets, getWidgetCategories, galleryMcpTools };
  window.widgetGalleryModule = { mountWidgetGallery, renderWidgetGallery, unmountWidgetGallery };
  // The board's message listener lives in the classic script, so the bridge has
  // to be reachable from window, not just this module's scope.
  window.widgetBridgeModule = { handleWidgetInvoke };
  // Gallery → board bridge: install a first-party widget as a live canvas card.
  window.akraAddWidget = (widgetId, name, size) => {
    const create = (window.AKRA && window.AKRA.createWidget) || core.createWidget;
    if (typeof create !== 'function') return null;
    return create({
      kind: 'widget',
      widgetId: String(widgetId || ''),
      name: name || 'Widget',
      w: size && Number(size.w),
      h: size && Number(size.h),
    });
  };
  
  let modulesBooted = false;
  window.addEventListener('DOMContentLoaded', () => {
    if (modulesBooted) return;
    modulesBooted = true;
    initPolish();
    initOnboarding();
    if (window.electronAPI && typeof window.electronAPI.on === 'function') {
      window.electronAPI.on('menu:onboarding', () => showOnboarding({ force: true }));
      window.electronAPI.on('menu:replay-tour', () => showOnboardingTour());
    }
    initFrames();
    initSelection({ 
      widgets: core.widgets, notes: core.notes, state: core.state, frames: window.framesModule, 
      world: document.getElementById('world'), 
      objectEls: core.objectEls, camera: core.camera, view: core.view,
      applyObject: core.applyObject, deleteWidget: core.deleteWidget, deleteNote: core.deleteNote 
    });
    initBoards();
    initCameraBookmarks();
    initPresentation();
    initDrawing({ world: document.getElementById('world'), camera: core.camera, view: core.view, widgets: core.widgets, notes: core.notes, frames: window.framesModule });
    initNotchTasks({
      getWidgets: () => core.widgets,
      getAgentTimeline,
      getCurrentRunId,
      refreshWidget: (id) => core.refreshWidget(id),
    });
    loadUserShortcuts();
    loadGroups();
    mountShortcutsSheet();
    
    // Set context for board switching
    setBoardContext({
      widgets: core.widgets, notes: core.notes, frames: window.framesModule, camera: core.camera, view: core.view, 
      drawing: { getState: getDrawingState, setState: setDrawingState },
      cameraBookmarks: window.cameraBookmarksModule,
      hiddenObjects: core.hiddenObjects, lodSuspended: core.lodSuspended,
      clearBoard: () => { /* implemented below */ },
      restoreWidgets: core.restoreWidgets, restoreNotes: core.restoreNotes, restoreHidden: core.restoreHidden
    });
    
    // Set frames context
    window.framesModule.setContext({ widgets: core.widgets, world: document.getElementById('world'), objectEls: core.objectEls });
    window.framesModule.restoreFrames();
    
    // Initialize command palette with search provider
    if (window.commandPaletteModule?.commandPalette) {
      window.commandPaletteModule.commandPalette.init();
      window.commandPaletteModule.commandPalette.onSearchRequest((query, callback) => {
        // Provide search results from board
        const results = {
          commands: [],
          widgets: [],
          notes: [],
          orbit: [],
          boards: [],
          bookmarks: [],
        };
        
        // Search widgets
        for (const [id, widget] of Object.entries(core.widgets || {})) {
          const match = widget.name.toLowerCase().includes(query.toLowerCase()) || widget.kind.toLowerCase().includes(query.toLowerCase());
          if (match || !query) {
            results.widgets.push({
              id,
              label: widget.name,
              description: `${widget.kind} widget`,
              icon: 'layout',
              action: () => {
                window.commandPaletteModule.commandPalette.close();
                core.focusObject?.(id);
                core.camera?.flyTo?.(widget.x + widget.w/2, widget.y + widget.h/2, 1);
              },
              shortcut: getEffectiveKeys('new-widget')?.join(' / '),
            });
          }
        }
        
        // Search notes
        for (const [id, note] of Object.entries(core.notes || {})) {
          const text = note.text || note.title || '';
          if (text.toLowerCase().includes(query.toLowerCase()) || !query) {
            results.notes.push({
              id,
              label: note.title || text.slice(0, 40),
              description: 'Note',
              icon: 'file-text',
              action: () => {
                window.commandPaletteModule.commandPalette.close();
                core.focusObject?.(id);
                core.camera?.flyTo?.(note.x + note.w/2, note.y + note.h/2, 1);
              },
            });
          }
        }
        
        // Search frames
        if (window.framesModule) {
          for (const frame of Object.values(window.framesModule.getFrames())) {
            if (frame.title.toLowerCase().includes(query.toLowerCase()) || !query) {
              results.widgets.push({ // Reuse widget group
                id: frame.id,
                label: frame.title,
                description: 'Frame',
                icon: 'layout',
                action: () => {
                  window.commandPaletteModule.commandPalette.close();
                  core.camera?.flyTo?.(frame.x + frame.w/2, frame.y + frame.h/2, 1);
                },
              });
            }
          }
        }
        
        // Search boards
        if (window.boardsModule) {
          for (const board of window.boardsModule.getBoards()) {
            if (board.name.toLowerCase().includes(query.toLowerCase()) || !query) {
              results.boards.push({
                id: board.id,
                label: board.name,
                description: board.id === window.boardsModule.getCurrentBoardId() ? 'Current' : 'Board',
                icon: 'layout',
                action: () => {
                  window.commandPaletteModule.commandPalette.close();
                  window.boardsModule.switchBoard(board.id);
                },
              });
            }
          }
        }
        
        // Search bookmarks
        if (window.cameraBookmarksModule) {
          for (const bookmark of window.cameraBookmarksModule.getBookmarks()) {
            if (bookmark.name.toLowerCase().includes(query.toLowerCase()) || !query) {
              results.bookmarks.push({
                id: bookmark.id,
                label: bookmark.name,
                description: `Bookmark (${bookmark.scale.toFixed(2)}x)`,
                icon: 'bookmark',
                action: () => {
                  window.commandPaletteModule.commandPalette.close();
                  window.cameraBookmarksModule.gotoBookmark(bookmark.id);
                },
              });
            }
          }
        }
        
        callback(results);
      });
      
      window.commandPaletteModule.commandPalette.onAction((action) => {
        handlePaletteAction(action);
      });
    }
  });
  
  // Command palette action handler
  function exportBoard() {
    try {
      const boards = window.boardsModule;
      boards?.saveCurrentBoardState?.();
      const board = boards?.getCurrentBoard?.();
      if (!board) return;
      const payload = JSON.stringify({ format: 'akra', version: 1, exportedAt: Date.now(), board }, null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${(board.name || 'board').replace(/[^\w-]+/g, '-')}.akra`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      if (typeof core.toast === 'function') core.toast('Board exported as .akra');
    } catch (error) {
      console.error('Export failed:', error);
    }
  }

  // The drawer palette lives in another module scope, so expose the export
  // entry point explicitly instead of relying on lexical scope.
  window.AKRA_EXPORT_BOARD = exportBoard;

  function handlePaletteAction(action) {
    const { dispatch, ActionType } = window.actionsModule || {};
    
    switch (action.type) {
      case 'new-widget':
        // Open widget studio
        const wsEl = document.getElementById('widgetStudio');
        if (wsEl) wsEl.classList.add('on');
        break;
      case 'browse-widgets':
        // Open widget gallery
        window.widgetGalleryModule?.renderWidgetGallery(true, () => {});
        break;
      case 'new-note':
        core.createNote?.('New note', 'amber', { x: core.camera.screenToWorld(core.view.w/2, core.view.h/2).x, y: core.camera.screenToWorld(core.view.w/2, core.view.h/2).y });
        break;
      case 'new-frame':
        window.framesModule?.createFrame(
          core.camera.screenToWorld(core.view.w/2, core.view.h/2).x - 200,
          core.camera.screenToWorld(core.view.w/2, core.view.h/2).y - 150,
          400, 300, 'New Frame'
        );
        break;
      case 'new-board':
        window.boardsModule?.createBoard('New Board');
        break;
      case 'board-switcher':
        // Open board switcher in drawer
        const drawer = document.getElementById('drawer');
        if (drawer) drawer.classList.add('open');
        // Switch to boards tab
        document.querySelectorAll('[data-drawer-tab]').forEach(btn => {
          if (btn.dataset.drawerTab === 'boards') btn.click();
        });
        break;
      case 'duplicate-board':
        const currentId = window.boardsModule?.getCurrentBoardId();
        if (currentId) window.boardsModule?.duplicateBoard(currentId);
        break;
      case 'export-board':
        exportBoard();
        break;
      case 'toggle-theme':
        window.themeModule?.setTheme(window.themeModule.getTheme().mode === 'dark' ? 'light' : 'dark');
        break;
      case 'presentation':
        window.presentationModule?.startPresentation();
        break;
      case 'lock-view':
        core.toggleLayoutLock?.();
        break;
      case 'open-onboarding':
        window.showOnboarding?.({ force: true });
        break;
      case 'replay-tour':
        window.showOnboardingTour?.();
        break;
      case 'undo':
        if (dispatch) {
          const inverse = window.actionsModule.actionStack.undo();
          if (inverse) {
            window.AKRA_APPLY_HISTORY?.(inverse);
            if (typeof core.toast === 'function') core.toast(`Undid: ${inverse.description || 'Action'}`);
          }
        }
        break;
      case 'redo':
        if (dispatch) {
          const replayed = window.actionsModule.actionStack.redo();
          if (replayed) {
            window.AKRA_APPLY_HISTORY?.(replayed);
            if (typeof core.toast === 'function') core.toast(`Redid: ${replayed.description || 'Action'}`);
          }
        }
        break;
      case 'settings':
        document.querySelector('[data-open-settings],#settingsBtn,#openSettings')?.click();
        break;
      case 'task-manager':
        window.taskManagerModule?.openTaskManager?.();
        break;
      case 'save-bookmark':
        window.cameraBookmarksModule?.saveCameraBookmark();
        break;
      case 'ask-agent':
        // Send to agent via typing bar
        if (action.query && core.getTbFrame?.()?.contentWindow) {
          core.getTbFrame().contentWindow.postMessage({ type: 'tb-prompt', prompt: action.query }, '*');
        }
        break;
    }
  }
  
  // Initialize Phase 3: Agent Visual
  window.agentVisualModule?.initAgentVisual();
  
  // Initialize Phase 3: Voice Input
  window.voiceInputModule?.initVoiceInput();
  
  // Initialize Phase 4: Widget Registry & Gallery
  window.widgetRegistryModule?.initWidgetRegistry();
  window.widgetGalleryModule?.mountWidgetGallery();
  
  // Initialize Phase 5: Task Manager, Startup Perf
  window.taskManagerModule?.initTaskManager();
  window.startupPerfModule?.initStartupPerf();
  window.startupPerfModule?.optimizeCriticalPath();
  
  // Listen for agent run events from MCP
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'agent:run') return;
    
    if (d.payload?.status === 'start') {
      window.agentVisualModule?.setCurrentRunId(d.payload.runId);
      window.voiceInputModule?.setAgentThinking(true);
    } else if (d.payload?.status === 'done') {
      window.voiceInputModule?.setAgentThinking(false);
      window.agentVisualModule?.setCurrentRunId(null);
    }
  });
  
  // Listen for agent actions from MCP
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'agent:action') return;
    
    const { tool, targetId, description, status, duration, runId } = d.payload || {};
    if (tool && runId) {
      window.agentVisualModule?.setCurrentRunId(runId);
      
      // Show visual feedback
      if (targetId) {
        const targetEl = document.getElementById(targetId);
        if (targetEl) {
          if (status === 'start') {
            window.agentVisualModule?.showAgentCursor(targetEl, runId);
          } else if (status === 'done' || status === 'failed') {
            window.agentVisualModule?.pulseAgentHighlight(targetEl, status === 'done');
            setTimeout(() => window.agentVisualModule?.hideAgentCursor(), 500);
          }
        }
      }
      
      window.agentVisualModule?.logAgentAction({ tool, targetId, description, status, duration, runId });
    }
  });
  
  // Global keyboard handlers for voice push-to-talk
  document.addEventListener('keydown', (e) => {
    if (e.key === ' ' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey) {
      // ⌥⇧Space - hold-to-talk
      e.preventDefault();
      window.voiceInputModule?.onPushToTalkKeyDown();
    }
  });
  
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey) {
      // ⌥⇧Space release
      e.preventDefault();
      window.voiceInputModule?.onPushToTalkKeyUp();
    }
  });

// Called by the React root after the shell is mounted and the board engine has
// filled window.AKRA. Fires the same startup path the old DOMContentLoaded used.
export function initBoardModules() {
  core = window.AKRA || {};
  window.dispatchEvent(new Event('DOMContentLoaded'));
}
