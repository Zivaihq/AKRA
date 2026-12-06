// services/process-manager.js
// Main process: widget/agent/wallet process supervision, metrics, and health checks

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const http = require('http');

class ProcessManager extends require('events').EventEmitter {
  constructor() {
    super();
    this.processes = new Map(); // name -> { proc, config, healthCheck, restartCount, lastRestart }
    this.widgetFrames = new Map(); // widgetId -> webContents
    this.pinnedPorts = new Set([54321, 5199, 3020]); // typing bar, agent, MacSai
    this.portRegistry = new Map(); // port -> process name
    this.metricsInterval = null;
    this.healthCheckInterval = null;
  }

  initialize(mainWindow) {
    this.mainWindow = mainWindow;
    this.registerIpcHandlers();
    this.startMetricsCollection();
    this.startHealthChecks();
  }

  registerIpcHandlers() {
    // App metrics
    ipcMain.handle('app:get-metrics', async () => {
      return this.getAppMetrics();
    });

    // Widget metrics
    ipcMain.handle('widget:get-metrics', async (_event, widgetId) => {
      return this.getWidgetMetrics(widgetId);
    });

    ipcMain.handle('widget:suspend', async (_event, widgetId) => {
      return this.suspendWidget(widgetId);
    });

    ipcMain.handle('widget:reload', async (_event, widgetId) => {
      return this.reloadWidget(widgetId);
    });

    ipcMain.handle('widget:kill', async (_event, widgetId) => {
      return this.killWidget(widgetId);
    });

    // Process management
    ipcMain.handle('process:start', async (_event, name, config) => {
      return this.startProcess(name, config);
    });

    ipcMain.handle('process:stop', async (_event, name) => {
      return this.stopProcess(name);
    });

    ipcMain.handle('process:restart', async (_event, name) => {
      return this.restartProcess(name);
    });

    ipcMain.handle('process:list', async () => {
      return this.listProcesses();
    });

    ipcMain.handle('process:check-port', async (_event, port) => {
      return this.checkPort(port);
    });

    ipcMain.handle('process:register-port', async (_event, port, name) => {
      return this.registerPort(port, name);
    });

    ipcMain.handle('process:unregister-port', async (_event, port) => {
      return this.unregisterPort(port);
    });

    // Register widget frame for metrics
    ipcMain.on('widget:register-frame', (_event, widgetId, frameId) => {
      const frame = BrowserWindow.fromId(frameId) || this.mainWindow?.webContents.frames.find(f => f.id === frameId);
      if (frame) {
        this.widgetFrames.set(widgetId, frame);
      }
    });
  }

  // ============================================================
  // METRICS COLLECTION
  // ============================================================
  startMetricsCollection() {
    this.metricsInterval = setInterval(() => {
      this.collectMetrics();
    }, 5000);
  }

  startHealthChecks() {
    this.healthCheckInterval = setInterval(() => {
      this.runHealthChecks();
    }, 30000);
  }

  collectMetrics() {
    // App-level metrics
    const metrics = app.getAppMetrics();
    const cpuUsage = process.cpuUsage();
    const memUsage = process.memoryUsage();
    
    this.lastAppMetrics = {
      timestamp: Date.now(),
      cpu: {
        user: cpuUsage.user,
        system: cpuUsage.system,
        percent: this.calculateCpuPercent(cpuUsage),
      },
      memory: {
        rss: memUsage.rss,
        heapUsed: memUsage.heapUsed,
        heapTotal: memUsage.heapTotal,
        external: memUsage.external,
      },
      chromium: metrics.map(m => ({
        pid: m.pid,
        type: m.type,
        cpu: m.cpu,
        memory: m.memory,
      })),
    };
  }

  calculateCpuPercent(cpuUsage) {
    if (!this.lastCpuUsage) {
      this.lastCpuUsage = cpuUsage;
      return 0;
    }
    
    const userDiff = cpuUsage.user - this.lastCpuUsage.user;
    const systemDiff = cpuUsage.system - this.lastCpuUsage.system;
    const totalDiff = userDiff + systemDiff;
    const timeDiff = 5000 * 1000; // 5 seconds in microseconds
    
    this.lastCpuUsage = cpuUsage;
    return (totalDiff / timeDiff) * 100;
  }

  getAppMetrics() {
    return this.lastAppMetrics || { cpu: { percent: 0 }, memory: { rss: 0 } };
  }

  async getWidgetMetrics(widgetId) {
    const frame = this.widgetFrames.get(widgetId);
    if (!frame) return null;
    
    try {
      // Get process info for this frame's process
      const metrics = await frame.getProcessMetrics();
      if (!metrics.length) return null;
      
      const m = metrics[0];
      return {
        cpu: m.cpu || 0,
        memory: m.memory || 0,
        status: 'running',
      };
    } catch (e) {
      return { cpu: 0, memory: 0, status: 'error' };
    }
  }

  // ============================================================
  // WIDGET PROCESS CONTROL
  // ============================================================
  suspendWidget(widgetId) {
    const frame = this.widgetFrames.get(widgetId);
    if (!frame) return { success: false, error: 'Widget frame not found' };
    
    try {
      // Pause the frame's JavaScript execution
      frame.executeJavaScript(`
        // Pause all timers/intervals
        window.__pausedTimers = [];
        const originalSetTimeout = window.setTimeout;
        const originalSetInterval = window.setInterval;
        window.setTimeout = function(fn, delay) {
          window.__pausedTimers.push(originalSetTimeout(fn, delay));
          return 0;
        };
        window.setInterval = function(fn, delay) {
          window.__pausedTimers.push(originalSetInterval(fn, delay));
          return 0;
        };
        // Pause iframe content
        document.querySelectorAll('iframe').forEach(f => {
          try { f.contentWindow.postMessage({ type: 'suspend' }, '*'); } catch(_) {}
        });
      `);
      
      // Mute audio
      frame.setAudioMuted(true);
      
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  reloadWidget(widgetId) {
    const frame = this.widgetFrames.get(widgetId);
    if (!frame) return { success: false, error: 'Widget frame not found' };
    
    try {
      // Resume timers
      frame.executeJavaScript(`
        if (window.__pausedTimers) {
          window.__pausedTimers.forEach(id => clearTimeout(id));
          window.__pausedTimers = [];
        }
        window.setTimeout = window.setTimeout.__original || window.setTimeout;
        window.setInterval = window.setInterval.__original || window.setInterval;
        document.querySelectorAll('iframe').forEach(f => {
          try { f.contentWindow.postMessage({ type: 'resume' }, '*'); } catch(_) {}
        });
      `);
      
      // Reload the frame
      frame.reload();
      frame.setAudioMuted(false);
      
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  killWidget(widgetId) {
    const frame = this.widgetFrames.get(widgetId);
    if (!frame) return { success: false, error: 'Widget frame not found' };
    
    try {
      // Send kill message to widget
      frame.executeJavaScript(`
        window.dispatchEvent(new CustomEvent('widget:kill'));
      `);
      
      // Remove frame reference
      this.widgetFrames.delete(widgetId);
      
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  // ============================================================
  // PROCESS SUPERVISION
  // ============================================================
  async startProcess(name, config) {
    if (this.processes.has(name)) {
      return { success: false, error: `Process ${name} already running` };
    }
    
    const procConfig = {
      command: config.command,
      args: config.args || [],
      cwd: config.cwd || path.join(__dirname, '..', '..'),
      env: { ...process.env, ...config.env },
      healthCheck: config.healthCheck,
      maxRestarts: config.maxRestarts || 5,
      restartDelay: config.restartDelay || 5000,
      ...config,
    };
    
    // Check port conflicts
    if (procConfig.port) {
      const conflict = await this.checkPort(procConfig.port);
      if (conflict.occupied) {
        if (this.pinnedPorts.has(procConfig.port)) {
          return { success: false, error: `Port ${procConfig.port} is occupied by ${conflict.process}` };
        }
        // Try alternative port
        const altPort = await this.findFreePort(procConfig.port + 1);
        procConfig.port = altPort;
        procConfig.env = { ...procConfig.env, PORT: String(altPort) };
      }
    }
    
    const proc = spawn(procConfig.command, procConfig.args, {
      cwd: procConfig.cwd,
      env: procConfig.env,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    
    const processInfo = {
      proc,
      config: procConfig,
      restartCount: 0,
      lastRestart: Date.now(),
      startTime: Date.now(),
      pid: proc.pid,
    };
    
    this.processes.set(name, processInfo);
    
    if (procConfig.port) {
      this.portRegistry.set(procConfig.port, name);
    }
    
    // Handle output
    proc.stdout?.on('data', (data) => {
      console.log(`[${name}] ${data.toString().trim()}`);
    });
    
    proc.stderr?.on('data', (data) => {
      console.error(`[${name}] ${data.toString().trim()}`);
    });
    
    proc.on('exit', (code, signal) => {
      console.log(`[${name}] exited with code ${code}, signal ${signal}`);
      this.handleProcessExit(name, code, signal);
    });
    
    proc.on('error', (err) => {
      console.error(`[${name}] error:`, err);
    });
    
    // Wait for health check
    if (procConfig.healthCheck) {
      await this.waitForHealthy(name, procConfig.healthCheck);
    }
    
    return { success: true, pid: proc.pid };
  }

  async waitForHealthy(name, healthCheck, timeout = 30000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        const healthy = await this.runHealthCheck(healthCheck);
        if (healthy) return true;
      } catch (e) {
        // Not healthy yet
      }
      await new Promise(r => setTimeout(r, 1000));
    }
    throw new Error(`Health check timeout for ${name}`);
  }

  async runHealthCheck(healthCheck) {
    if (typeof healthCheck === 'string') {
      // HTTP endpoint
      return new Promise((resolve) => {
        const req = http.get(healthCheck, (res) => {
          resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
        req.setTimeout(5000, () => resolve(false));
      });
    } else if (typeof healthCheck === 'function') {
      return healthCheck();
    }
    return false;
  }

  handleProcessExit(name, code, signal) {
    const processInfo = this.processes.get(name);
    if (!processInfo) return;
    
    const { config, restartCount, maxRestarts } = processInfo;
    
    // Clean up port
    if (config.port) {
      this.portRegistry.delete(config.port);
    }
    
    this.processes.delete(name);
    
    // Auto-restart if enabled
    if (restartCount < maxRestarts && config.autoRestart !== false) {
      const delay = config.restartDelay * Math.pow(2, restartCount); // Exponential backoff
      console.log(`Restarting ${name} in ${delay}ms (attempt ${restartCount + 1}/${maxRestarts})`);
      
      setTimeout(() => {
        if (!this.processes.has(name)) { // Still not restarted
          processInfo.restartCount++;
          processInfo.lastRestart = Date.now();
          this.startProcess(name, config).catch(console.error);
        }
      }, delay);
    } else if (restartCount >= maxRestarts) {
      this.emit('process:failed', name, { code, signal, restarts: restartCount });
    }
  }

  async stopProcess(name) {
    const processInfo = this.processes.get(name);
    if (!processInfo) return { success: false, error: 'Process not found' };
    
    const { proc, config } = processInfo;
    
    // Clean up port
    if (config.port) {
      this.portRegistry.delete(config.port);
    }
    
    proc.kill('SIGTERM');
    
    // Force kill after 5s
    setTimeout(() => {
      if (!proc.killed) proc.kill('SIGKILL');
    }, 5000);
    
    this.processes.delete(name);
    return { success: true };
  }

  async restartProcess(name) {
    const processInfo = this.processes.get(name);
    if (!processInfo) return { success: false, error: 'Process not found' };
    
    const config = processInfo.config;
    await this.stopProcess(name);
    return this.startProcess(name, config);
  }

  listProcesses() {
    const result = {};
    for (const [name, info] of this.processes) {
      result[name] = {
        pid: info.pid,
        running: !info.proc.killed,
        startTime: info.startTime,
        restartCount: info.restartCount,
        config: { command: info.config.command, port: info.config.port },
      };
    }
    return result;
  }

  async checkPort(port) {
    return new Promise((resolve) => {
      const server = require('net').createServer();
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          // Try to find which process
          const process = this.portRegistry.get(port) || 'unknown';
          resolve({ occupied: true, process });
        } else {
          resolve({ occupied: false });
        }
      });
      server.once('listening', () => {
        server.close();
        resolve({ occupied: false });
      });
      server.listen(port, '127.0.0.1');
    });
  }

  async findFreePort(startPort) {
    for (let port = startPort; port < startPort + 100; port++) {
      const { occupied } = await this.checkPort(port);
      if (!occupied) return port;
    }
    throw new Error('No free ports available');
  }

  registerPort(port, name) {
    if (this.pinnedPorts.has(port) && !this.portRegistry.has(port)) {
      this.portRegistry.set(port, name);
      return { success: true };
    }
    if (this.portRegistry.has(port)) {
      return { success: false, error: `Port ${port} already registered` };
    }
    this.portRegistry.set(port, name);
    return { success: true };
  }

  unregisterPort(port) {
    this.portRegistry.delete(port);
    return { success: true };
  }

  // ============================================================
  // HEALTH CHECKS
  // ============================================================
  runHealthChecks() {
    for (const [name, info] of this.processes) {
      if (info.config.healthCheck && !info.proc.killed) {
        this.runHealthCheck(info.config.healthCheck)
          .then(healthy => {
            if (!healthy) {
              console.warn(`Health check failed for ${name}, restarting...`);
              this.restartProcess(name);
            }
          })
          .catch(() => {
            this.restartProcess(name);
          });
      }
    }
    
    // Check for orphaned processes
    this.checkOrphans();
  }

  checkOrphans() {
    // In a real implementation, we'd check system processes
    // For now, just verify our tracked processes are alive
    for (const [name, info] of this.processes) {
      if (info.proc.killed || info.proc.exitCode !== null) {
        console.warn(`Orphaned process detected: ${name}`);
        this.processes.delete(name);
      }
    }
  }

  // ============================================================
  // CLEANUP
  // ============================================================
  shutdown() {
    if (this.metricsInterval) clearInterval(this.metricsInterval);
    if (this.healthCheckInterval) clearInterval(this.healthCheckInterval);
    
    // Graceful shutdown of all processes
    for (const [name, info] of this.processes) {
      if (!info.proc.killed) {
        info.proc.kill('SIGTERM');
      }
    }
    
    // Force kill after 3s
    setTimeout(() => {
      for (const [name, info] of this.processes) {
        if (!info.proc.killed) {
          info.proc.kill('SIGKILL');
        }
      }
    }, 3000);
  }
}

// Singleton
const processManager = new ProcessManager();

module.exports = { processManager, ProcessManager };