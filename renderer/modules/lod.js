// renderer/modules/lod.js
// Per-widget Level-of-Detail management: below 35% zoom widgets render as
// clean LOD cards; above that they run live content. Offscreen widgets are
// culled (suspended) regardless of zoom.

class LODManager {
  constructor() {
    this.threshold = 0.35; // zoom factor below which we show LOD cards
    this.isPaused = false;
    this.culled = new Set(); // widget ids suspended via viewport culling
    this.lastUpdated = new Map(); // widget id -> timestamp
  }

  updateZoom(scale) {
    this.isPaused = scale < this.threshold;
  }

  pauseWidget(widgetId) {
    this.culled.add(widgetId);
  }

  unpauseWidget(widgetId) {
    this.culled.delete(widgetId);
  }

  isWidgetCulled(widgetId) {
    return this.culled.has(widgetId);
  }

  setLastUpdated(widgetId) {
    this.lastUpdated.set(widgetId, Date.now());
  }

  getLastUpdated(widgetId) {
    return this.lastUpdated.get(widgetId) || 0;
  }

  // Suspend/resume all live content
  pauseAllWidgets() {
    this.culled.clear();
  }
}

export default LODManager;
