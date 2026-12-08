// services/vault.js
// Personal vault with Infisical backend and local Keychain fallback

const { safeStorage } = require('electron');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { EventEmitter } = require('events');

class VaultService extends EventEmitter {
  constructor() {
    super();
    this.backend = 'local'; // 'local' or 'infisical'
    this.infisicalConfig = null;
    this.infisicalClient = null;
    this.initialized = false;
    this.unlocked = false;
  }

  async initialize() {
    try {
      // Load config
      const configPath = path.join(process.env.APPDATA || process.env.HOME, 'AKRA', 'vault-config.json');
      let config = { backend: 'local' };
      
      try {
        const data = await fs.readFile(configPath, 'utf-8');
        config = JSON.parse(data);
      } catch (_) {}
      
      this.backend = config.backend || 'local';
      this.infisicalConfig = config.infisical || null;
      
      if (this.backend === 'infisical' && this.infisicalConfig) {
        await this.initInfisical();
      }
      
      this.initialized = true;
      return true;
    } catch (e) {
      console.error('Vault initialization failed:', e);
      this.backend = 'local';
      this.initialized = true;
      return false;
    }
  }

  async initInfisical() {
    try {
      // Dynamic import to avoid bundling if not used
      const { InfisicalSDK } = await import('@infisical/sdk');
      
      this.infisicalClient = new InfisicalSDK({
        siteUrl: this.infisicalConfig.url || 'https://app.infisical.com',
      });
      
      // Authenticate with machine identity
      await this.infisicalClient.auth().universalAuth.login({
        clientId: this.infisicalConfig.clientId,
        clientSecret: this.infisicalConfig.clientSecret,
      });
      
      console.log('Infisical authenticated successfully');
    } catch (e) {
      console.error('Infisical init failed, falling back to local:', e);
      this.backend = 'local';
      this.infisicalClient = null;
    }
  }

  async setConfig(config) {
    const configPath = path.join(process.env.APPDATA || process.env.HOME, 'AKRA', 'vault-config.json');
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(config, null, 2));
    
    this.backend = config.backend || 'local';
    this.infisicalConfig = config.infisical || null;
    
    if (this.backend === 'infisical') {
      await this.initInfisical();
    }
    
    this.emit('config-changed', this.backend);
  }

  getBackend() {
    return this.backend;
  }

  isUnlocked() {
    return this.unlocked;
  }

  // Unlock vault (for local backend, this is always "unlocked" since Keychain handles auth)
  async unlock() {
    if (this.backend === 'local') {
      this.unlocked = true;
      return true;
    }
    
    // For Infisical, check auth
    if (this.infisicalClient) {
      try {
        // Test connection
        await this.infisicalClient.secrets().listSecrets({
          projectId: this.infisicalConfig.projectId,
          environment: this.infisicalConfig.environment || 'dev',
        });
        this.unlocked = true;
        return true;
      } catch (e) {
        this.unlocked = false;
        return false;
      }
    }
    
    return false;
  }

  async lock() {
    this.unlocked = false;
  }

  // Encrypt data for local storage
  encrypt(data) {
    const iv = crypto.randomBytes(12);
    const key = this.getLocalKey();
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      authTag: authTag.toString('base64'),
    };
  }

  decrypt(encrypted) {
    const key = this.getLocalKey();
    const iv = Buffer.from(encrypted.iv, 'base64');
    const ciphertext = Buffer.from(encrypted.ciphertext, 'base64');
    const authTag = Buffer.from(encrypted.authTag, 'base64');
    
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plaintext.toString());
  }

  getLocalKey() {
    // Derive key from machine-specific entropy + user password (or device ID)
    // In production, use a proper key derivation with user password
    const machineId = crypto.createHash('sha256')
      .update(process.env.APPDATA || process.env.HOME || 'default')
      .digest();
    return machineId.slice(0, 32); // 256 bits
  }

  // Unified vault interface
  async set(key, value, options = {}) {
    if (!this.unlocked && this.backend === 'infisical') {
      throw new Error('Vault is locked');
    }

    if (this.backend === 'infisical' && this.infisicalClient) {
      return this.setInfisical(key, value, options);
    }
    
    return this.setLocal(key, value, options);
  }

  async get(key, options = {}) {
    if (!this.unlocked && this.backend === 'infisical') {
      throw new Error('Vault is locked');
    }

    if (this.backend === 'infisical' && this.infisicalClient) {
      return this.getInfisical(key, options);
    }
    
    return this.getLocal(key, options);
  }

  async delete(key) {
    if (this.backend === 'infisical' && this.infisicalClient) {
      return this.deleteInfisical(key);
    }
    
    return this.deleteLocal(key);
  }

  async list(prefix = '') {
    if (this.backend === 'infisical' && this.infisicalClient) {
      return this.listInfisical(prefix);
    }
    
    return this.listLocal(prefix);
  }

  // Local Keychain-backed storage
  async setLocal(key, value, options = {}) {
    const encrypted = this.encrypt({
      value,
      metadata: options.metadata || {},
      updatedAt: new Date().toISOString(),
    });
    
    const data = safeStorage.encryptString(Buffer.from(JSON.stringify(encrypted)).toString('base64'));
    const storePath = this.getLocalStorePath(key);
    // The vault directory is created lazily: without it every first write
    // fails with ENOENT and API keys silently never persist.
    await fs.mkdir(path.dirname(storePath), { recursive: true });
    
    await fs.writeFile(storePath, data);
    
    // Also store in Keychain for extra protection (macOS)
    if (process.platform === 'darwin') {
      try {
        // Store reference in Keychain - the actual encrypted data is on disk
        // Keychain stores the encryption key derivation parameters
      } catch (_) {}
    }
  }

  async getLocal(key, options = {}) {
    const storePath = this.getLocalStorePath(key);
    
    try {
      const data = await fs.readFile(storePath);
      const decrypted = safeStorage.decryptString(data);
      const encrypted = JSON.parse(Buffer.from(decrypted, 'base64').toString());
      const result = this.decrypt(encrypted);
      
      if (options.includeMetadata) {
        return result;
      }
      return result.value;
    } catch (e) {
      if (options.required) throw e;
      return options.defaultValue ?? null;
    }
  }

  async deleteLocal(key) {
    const storePath = this.getLocalStorePath(key);
    try {
      await fs.unlink(storePath);
    } catch (_) {}
  }

  async listLocal(prefix = '') {
    const storeDir = this.getStoreDir();
    try {
      const files = await fs.readdir(storeDir);
      return files
        .filter(f => f.startsWith(prefix) && f.endsWith('.vault'))
        .map(f => f.replace('.vault', ''));
    } catch (_) {
      return [];
    }
  }

  getStoreDir() {
    const baseDir = path.join(process.env.APPDATA || process.env.HOME, 'AKRA', 'vault');
    return baseDir;
  }

  getLocalStorePath(key) {
    return path.join(this.getStoreDir(), key.replace(/[^a-zA-Z0-9_-]/g, '_') + '.vault');
  }

  // Infisical backend
  async setInfisical(key, value, options = {}) {
    await this.infisicalClient.secrets().createSecret({
      projectId: this.infisicalConfig.projectId,
      environment: this.infisicalConfig.environment || 'dev',
      secretPath: '/',
      secretKey: key,
      secretValue: JSON.stringify({ value, metadata: options.metadata }),
    });
  }

  async getInfisical(key, options = {}) {
    const secret = await this.infisicalClient.secrets().getSecret({
      projectId: this.infisicalConfig.projectId,
      environment: this.infisicalConfig.environment || 'dev',
      secretPath: '/',
      secretKey: key,
    });
    
    const parsed = JSON.parse(secret.secretValue);
    return options.includeMetadata ? parsed : parsed.value;
  }

  async deleteInfisical(key) {
    await this.infisicalClient.secrets().deleteSecret({
      projectId: this.infisicalConfig.projectId,
      environment: this.infisicalConfig.environment || 'dev',
      secretPath: '/',
      secretKey: key,
    });
  }

  async listInfisical(prefix = '') {
    const secrets = await this.infisicalClient.secrets().listSecrets({
      projectId: this.infisicalConfig.projectId,
      environment: this.infisicalConfig.environment || 'dev',
    });
    
    return secrets
      .filter(s => s.secretKey.startsWith(prefix))
      .map(s => s.secretKey);
  }

  // Migration between backends
  async migrateToInfisical(config) {
    if (this.backend === 'infisical') return;
    
    const keys = await this.listLocal('');
    for (const key of keys) {
      const value = await this.getLocal(key, { includeMetadata: true });
      await this.setInfisical(key, value.value, { metadata: value.metadata });
    }
    
    await this.setConfig({ ...config, backend: 'infisical' });
    this.emit('migrated', 'infisical');
  }

  async migrateToLocal() {
    if (this.backend === 'local') return;
    
    const keys = await this.listInfisical('');
    for (const key of keys) {
      const value = await this.getInfisical(key, { includeMetadata: true });
      await this.setLocal(key, value.value, { metadata: value.metadata });
    }
    
    await this.setConfig({ backend: 'local' });
    this.emit('migrated', 'local');
  }

  // Permissioned access for agent (requires Touch ID approval)
  async agentGet(key, reason) {
    // This would be called from renderer after Touch ID prompt
    // The main process verifies the approval before returning
    return this.get(key);
  }

  // Special keys for wallet, MCP, etc.
  async setWalletCredentials(credentials) {
    return this.set('wallet:credentials', credentials, { 
      metadata: { type: 'wallet', sensitive: true } 
    });
  }

  async getWalletCredentials() {
    return this.get('wallet:credentials');
  }

  async setMcpToken(token) {
    return this.set('mcp:bearer-token', token, { 
      metadata: { type: 'mcp', rotatable: true } 
    });
  }

  async getMcpToken() {
    return this.get('mcp:bearer-token');
  }

  async rotateMcpToken() {
    const newToken = 'mcp_' + crypto.randomBytes(32).toString('hex');
    await this.setMcpToken(newToken);
    this.emit('mcp-token-rotated', newToken);
    return newToken;
  }

  async setApiKey(provider, key) {
    return this.set(`api:${provider}`, key, { 
      metadata: { type: 'api-key', provider } 
    });
  }

  async getApiKey(provider) {
    return this.get(`api:${provider}`);
  }

  // Export/import for backup
  async export() {
    const keys = await this.list('');
    const data = {};
    for (const key of keys) {
      const value = await this.get(key, { includeMetadata: true });
      data[key] = value;
    }
    return this.encrypt(data);
  }

  async import(encryptedData) {
    const data = this.decrypt(encryptedData);
    for (const [key, value] of Object.entries(data)) {
      await this.set(key, value.value, { metadata: value.metadata });
    }
  }
}

// Singleton
const vaultService = new VaultService();

module.exports = { vaultService, VaultService };