// renderer/modules/bus.js
class Bus {
  constructor() {
    this.listeners = new Map();
    this.actions = [];
  }

  on(channel, listener) {
    if (!this.listeners.has(channel)) {
      this.listeners.set(channel, new Set());
    }
    this.listeners.get(channel).add(listener);
  }

  off(channel, listener) {
    if (this.listeners.has(channel)) {
      this.listeners.get(channel).delete(listener);
      if (this.listeners.get(channel).size === 0) {
        this.listeners.delete(channel);
      }
    }
  }

  emit(channel, payload) {
    if (this.listeners.has(channel)) {
      this.listeners.get(channel).forEach(listener => {
        try {
          listener(payload);
        } catch (error) {
          console.error(`[Bus] ${channel} listener error:`, error);
        }
      });
    }
  }

  onAction(action) {
    this.actions.push(action);
  }

  getActions() {
    return [...this.actions];
  }
}

// Export a singleton instance
const bus = new Bus();
export default bus;
