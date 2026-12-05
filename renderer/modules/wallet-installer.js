// renderer/modules/wallet-installer.js
// Wallet add-on installer with progress, health checks, and retry

const WALLET_INSTALLER_KEY = 'wb:v1:wallet-installer';

let walletState = {
  status: 'not-installed', // not-installed, downloading, extracting, starting, running, error
  progress: 0,
  error: null,
  version: null,
  installPath: null,
};

export async function initWalletInstaller() {
  await loadState();
  
  // Check for existing wallet installation
  await checkExistingInstallation();
  
  // Expose API
  window.walletInstaller = {
    getState: () => ({ ...walletState }),
    install: installWallet,
    uninstall: uninstallWallet,
    retry: retryInstall,
    getHealth: checkWalletHealth,
  };
  
  // Register palette command
  if (window.commandPaletteModule?.commandPalette) {
    window.commandPaletteModule.commands.push({
      id: 'wallet-install',
      label: 'Install AKRA Wallet',
      icon: 'download',
      group: 'Wallet',
      keywords: 'wallet install crypto ethereum',
      action: () => window.walletInstaller?.install(),
    });
  }
}

async function loadState() {
  try {
    const stored = localStorage.getItem(WALLET_INSTALLER_KEY);
    if (stored) {
      walletState = { ...walletState, ...JSON.parse(stored) };
    }
  } catch (_) {}
}

async function saveState() {
  localStorage.setItem(WALLET_INSTALLER_KEY, JSON.stringify(walletState));
}

async function checkExistingInstallation() {
  try {
    // Check if wallet service is running on port 3020
    const response = await fetch('http://127.0.0.1:3020/health', { 
      method: 'GET', 
      timeout: 2000 
    });
    if (response.ok) {
      const data = await response.json();
      walletState = {
        status: 'running',
        version: data.version,
        progress: 100,
        error: null,
      };
    }
  } catch (_) {
    // Not running
  }
  
  // Check for existing installation in userData
  if (window.electronAPI?.invoke) {
    try {
      const info = await window.electronAPI.invoke('wallet:get-install-info');
      if (info?.installed) {
        walletState.status = 'not-running';
        walletState.installPath = info.path;
        walletState.version = info.version;
      }
    } catch (_) {}
  }
  
  await saveState();
}

async function installWallet() {
  if (walletState.status === 'downloading' || walletState.status === 'extracting') {
    return { success: false, error: 'Installation in progress' };
  }
  
  walletState = {
    status: 'downloading',
    progress: 0,
    error: null,
    version: null,
  };
  await saveState();
  notifyStateChange();
  
  try {
    // Show install UI
    showInstallUI();
    
    // Download wallet package
    await downloadWalletPackage();
    
    // Extract and install
    walletState.status = 'extracting';
    await saveState();
    notifyStateChange();
    
    await extractAndInstall();
    
    // Start wallet service
    walletState.status = 'starting';
    await saveState();
    notifyStateChange();
    
    await startWalletService();
    
    // Verify health
    const healthy = await waitForHealthy(30000);
    if (!healthy) throw new Error('Wallet service failed health check');
    
    walletState = {
      status: 'running',
      progress: 100,
      error: null,
    };
    await saveState();
    notifyStateChange();
    
    if (window.orbToast) {
      window.orbToast('AKRA Wallet installed successfully!', 'Open Wallet', () => {
        openWalletWidget();
      });
    }
    
    closeInstallUI();
    return { success: true };
  } catch (e) {
    walletState = {
      status: 'error',
      progress: walletState.progress,
      error: e.message,
    };
    await saveState();
    notifyStateChange();
    
    showErrorUI(e.message);
    return { success: false, error: e.message };
  }
}

async function downloadWalletPackage() {
  // In production, this would download from GitHub Releases
  // For now, simulate download with progress
  const totalSteps = 10;
  for (let i = 1; i <= totalSteps; i++) {
    walletState.progress = Math.round((i / totalSteps) * 50); // 0-50% for download
    await saveState();
    notifyStateChange();
    await new Promise(r => setTimeout(r, 500));
  }
  
  // In real implementation:
  // const response = await fetch('https://github.com/.../wallet-v1.0.0-darwin-arm64.tar.gz');
  // const stream = response.body;
  // const total = parseInt(response.headers.get('content-length'));
  // let downloaded = 0;
  // for await (const chunk of stream) { downloaded += chunk.length; walletState.progress = Math.round((downloaded/total)*50); }
}

async function extractAndInstall() {
  walletState.progress = 50;
  await saveState();
  notifyStateChange();
  
  // In real implementation, extract tar.gz to <userData>/services/e-wallet
  // using tar-stream or similar
  
  for (let i = 1; i <= 5; i++) {
    walletState.progress = 50 + i * 10; // 50-100% for extraction
    await saveState();
    notifyStateChange();
    await new Promise(r => setTimeout(r, 800));
  }
  
  if (window.electronAPI?.invoke) {
    await window.electronAPI.invoke('wallet:install-complete', {
      path: '<userData>/services/e-wallet',
      version: '1.0.0',
    });
  }
}

async function startWalletService() {
  if (window.electronAPI?.invoke) {
    await window.electronAPI.invoke('wallet:start-service');
  }
}

async function waitForHealthy(timeout) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const response = await fetch('http://127.0.0.1:3020/health', { timeout: 2000 });
      if (response.ok) {
        const data = await response.json();
        walletState.version = data.version;
        return true;
      }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

async function checkWalletHealth() {
  try {
    const response = await fetch('http://127.0.0.1:3020/health', { timeout: 2000 });
    if (response.ok) return await response.json();
    return { healthy: false };
  } catch (e) {
    return { healthy: false, error: e.message };
  }
}

async function retryInstall() {
  closeErrorUI();
  return installWallet();
}

async function uninstallWallet() {
  if (window.electronAPI?.invoke) {
    await window.electronAPI.invoke('wallet:uninstall');
  }
  walletState = { status: 'not-installed', progress: 0, error: null };
  await saveState();
  notifyStateChange();
}

// UI Functions
let installUI = null;
let errorUI = null;

function showInstallUI() {
  if (installUI) return;
  
  installUI = document.createElement('div');
  installUI.id = 'wallet-install-ui';
  installUI.className = 'wallet-install-overlay';
  installUI.innerHTML = `
    <div class="wallet-install-modal">
      <div class="install-header">
        <div class="install-icon">👛</div>
        <h2>Installing AKRA Wallet</h2>
        <p class="install-step" id="install-step">Preparing download...</p>
      </div>
      <div class="install-progress">
        <div class="progress-bar">
          <div class="progress-fill" id="progress-fill" style="width: 0%"></div>
        </div>
        <div class="progress-text" id="progress-text">0%</div>
      </div>
      <div class="install-details" id="install-details"></div>
      <div class="install-actions">
        <button class="install-cancel" id="install-cancel">Cancel</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(installUI);
  
  installUI.querySelector('#install-cancel').addEventListener('click', () => {
    walletState.status = 'not-installed';
    saveState();
    closeInstallUI();
  });
  
  // Update UI from state
  const updateUI = setInterval(() => {
    if (!installUI) {
      clearInterval(updateUI);
      return;
    }
    document.getElementById('progress-fill').style.width = walletState.progress + '%';
    document.getElementById('progress-text').textContent = walletState.progress + '%';
    
    const steps = [
      'Downloading wallet package...',
      'Extracting files...',
      'Starting wallet service...',
      'Running health checks...',
    ];
    const stepIndex = Math.min(Math.floor(walletState.progress / 25), steps.length - 1);
    document.getElementById('install-step').textContent = steps[stepIndex];
    
    if (walletState.status === 'running' || walletState.status === 'error') {
      clearInterval(updateUI);
    }
  }, 200);
  
  installUI._updateInterval = updateUI;
}

function closeInstallUI() {
  if (installUI) {
    if (installUI._updateInterval) clearInterval(installUI._updateInterval);
    document.body.removeChild(installUI);
    installUI = null;
  }
}

function showErrorUI(error) {
  if (errorUI) return;
  
  errorUI = document.createElement('div');
  errorUI.id = 'wallet-error-ui';
  errorUI.className = 'wallet-error-overlay';
  errorUI.innerHTML = `
    <div class="wallet-error-modal">
      <div class="error-icon">⚠️</div>
      <h2>Installation Failed</h2>
      <p class="error-message">${escapeHtml(error)}</p>
      <div class="error-actions">
        <button class="error-retry" id="error-retry">Retry Installation</button>
        <button class="error-dismiss" id="error-dismiss">Dismiss</button>
      </div>
      <details class="error-details">
        <summary>Troubleshooting</summary>
        <ul>
          <li>Check internet connection for download</li>
          <li>Ensure <code>127.0.0.1:3020</code> is not blocked</li>
          <li>Try running <code>Install Wallet</code> from command palette again</li>
          <li>Check <code>~/Library/Logs/AKRA/wallet.log</code> for details</li>
        </ul>
      </details>
    </div>
  `;
  
  document.body.appendChild(errorUI);
  
  errorUI.querySelector('#error-retry').addEventListener('click', () => {
    closeErrorUI();
    installWallet();
  });
  
  errorUI.querySelector('#error-dismiss').addEventListener('click', closeErrorUI);
}

function closeErrorUI() {
  if (errorUI) {
    document.body.removeChild(errorUI);
    errorUI = null;
  }
}

function openWalletWidget() {
  // Create wallet widget if not exists
  if (window.framesModule?.createFrame) {
    window.framesModule.createFrame(100, 100, 500, 600, 'AKRA Wallet', { colorIndex: 4 });
  }
}

function notifyStateChange() {
  window.dispatchEvent(new CustomEvent('wallet:state-changed', { detail: walletState }));
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Wallet widget empty state (for when not installed)
export function createWalletEmptyState(container) {
  container.innerHTML = `
    <div class="wallet-empty-state">
      <div class="empty-icon">👛</div>
      <h3>AKRA Wallet Not Installed</h3>
      <p>The wallet add-on provides Ethereum/EVM support with hardware wallet integration, token management, and DeFi interactions.</p>
      <button class="empty-install-btn" id="wallet-empty-install">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
        Install AKRA Wallet
      </button>
      <p class="empty-note">Downloads ~150MB (JRE 17 + Spring Boot). Requires internet.</p>
    </div>
  `;
  
  container.querySelector('#wallet-empty-install').addEventListener('click', () => {
    window.walletInstaller?.install();
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', initWalletInstaller);
}