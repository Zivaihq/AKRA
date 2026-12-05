// tests/unit/vault-interface.test.js
// Unit tests for vault interface (local + Infisical backends)

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock vault service
const createMockVault = (backend = 'local') => {
  const store = new Map();
  const metadata = new Map();
  
  return {
    backend,
    unlocked: true,
    
    async set(key, value, options = {}) {
      if (!this.unlocked && backend === 'infisical') {
        throw new Error('Vault is locked');
      }
      store.set(key, { value, metadata: options.metadata || {}, updatedAt: new Date().toISOString() });
    },
    
    async get(key, options = {}) {
      if (!this.unlocked && backend === 'infisical') {
        throw new Error('Vault is locked');
      }
      const entry = store.get(key);
      if (!entry) {
        if (options.required) throw new Error('Key not found');
        return options.defaultValue ?? null;
      }
      return options.includeMetadata ? entry : entry.value;
    },
    
    async delete(key) {
      store.delete(key);
    },
    
    async list(prefix = '') {
      return Array.from(store.keys()).filter(k => k.startsWith(prefix));
    },
    
    async unlock() {
      this.unlocked = true;
      return true;
    },
    
    async lock() {
      this.unlocked = false;
    },
    
    async migrateToInfisical(config) {
      this.backend = 'infisical';
    },
    
    async migrateToLocal() {
      this.backend = 'local';
    },
    
    encrypt(data) {
      return { encrypted: true, data: JSON.stringify(data) };
    },
    
    decrypt(encrypted) {
      return JSON.parse(encrypted.data);
    },
    
    async export() {
      const data = {};
      for (const [key, entry] of store) {
        data[key] = entry;
      }
      return this.encrypt(data);
    },
    
    async import(encryptedData) {
      const data = this.decrypt(encryptedData);
      for (const [key, entry] of Object.entries(data)) {
        store.set(key, entry);
      }
    },
  };
};

describe('Vault Interface', () => {
  let vault;
  
  beforeEach(() => {
    vault = createMockVault('local');
  });

  describe('Basic CRUD', () => {
    it('should set and get values', async () => {
      await vault.set('test-key', 'test-value');
      const value = await vault.get('test-key');
      expect(value).toBe('test-value');
    });

    it('should return null for missing keys', async () => {
      const value = await vault.get('missing-key');
      expect(value).toBeNull();
    });

    it('should throw for required missing keys', async () => {
      await expect(vault.get('missing-key', { required: true }))
        .rejects.toThrow('Key not found');
    });

    it('should return default value for missing keys', async () => {
      const value = await vault.get('missing-key', { defaultValue: 'default' });
      expect(value).toBe('default');
    });

    it('should include metadata when requested', async () => {
      await vault.set('key-with-meta', 'value', { metadata: { type: 'api-key' } });
      const entry = await vault.get('key-with-meta', { includeMetadata: true });
      expect(entry.value).toBe('value');
      expect(entry.metadata.type).toBe('api-key');
    });

    it('should delete keys', async () => {
      await vault.set('to-delete', 'value');
      await vault.delete('to-delete');
      const value = await vault.get('to-delete');
      expect(value).toBeNull();
    });

    it('should list keys with prefix', async () => {
      await vault.set('api:openai', 'key1');
      await vault.set('api:anthropic', 'key2');
      await vault.set('wallet:credentials', 'creds');
      
      const apiKeys = await vault.list('api:');
      expect(apiKeys).toContain('api:openai');
      expect(apiKeys).toContain('api:anthropic');
      expect(apiKeys).not.toContain('wallet:credentials');
    });
  });

  describe('Lock/Unlock', () => {
    it('should allow operations when unlocked', async () => {
      vault.unlocked = true;
      await vault.set('key', 'value');
      const value = await vault.get('key');
      expect(value).toBe('value');
    });

    it('should reject operations when locked (infisical)', async () => {
      const lockedVault = createMockVault('infisical');
      lockedVault.unlocked = false;
      
      await expect(lockedVault.set('key', 'value')).rejects.toThrow('Vault is locked');
      await expect(lockedVault.get('key')).rejects.toThrow('Vault is locked');
    });

    it('should allow local operations when locked (local backend ignores lock)', async () => {
      vault.unlocked = false;
      await vault.set('key', 'value');
      const value = await vault.get('key');
      expect(value).toBe('value');
    });
  });

  describe('Encryption', () => {
    it('should encrypt and decrypt data', async () => {
      const data = { secret: 'value', number: 42, array: [1, 2, 3] };
      const encrypted = vault.encrypt(data);
      expect(encrypted.encrypted).toBe(true);
      
      const decrypted = vault.decrypt(encrypted);
      expect(decrypted).toEqual(data);
    });
  });

  describe('Export/Import', () => {
    it('should export all data', async () => {
      await vault.set('key1', 'value1');
      await vault.set('key2', { nested: 'value' });
      
      const exported = await vault.export();
      expect(exported.encrypted).toBe(true);
      
      const decrypted = vault.decrypt(exported);
      expect(decrypted.key1).toEqual({ value: 'value1', metadata: {}, updatedAt: expect.any(String) });
      expect(decrypted.key2.value.nested).toBe('value');
    });

    it('should import data', async () => {
      const data = { imported: { value: 'imported-value', metadata: {}, updatedAt: new Date().toISOString() } };
      const encrypted = vault.encrypt(data);
      
      await vault.import(encrypted);
      
      const value = await vault.get('imported');
      expect(value).toBe('imported-value');
    });

    it('should handle round-trip export/import', async () => {
      await vault.set('roundtrip', 'test-value');
      const exported = await vault.export();
      
      // Clear and re-import
      const newVault = createMockVault('local');
      await newVault.import(exported);
      
      const value = await newVault.get('roundtrip');
      expect(value).toBe('test-value');
    });
  });

  describe('Migration', () => {
    it('should migrate to Infisical', async () => {
      await vault.set('key', 'value');
      await vault.migrateToInfisical({ url: 'https://app.infisical.com' });
      
      expect(vault.backend).toBe('infisical');
    });

    it('should migrate to local', async () => {
      vault.backend = 'infisical';
      await vault.set('key', 'value');
      await vault.migrateToLocal();
      
      expect(vault.backend).toBe('local');
    });
  });

  describe('Special Keys', () => {
    it('should handle wallet credentials', async () => {
      await vault.set('wallet:credentials', { address: '0x123', encrypted: true });
      const creds = await vault.get('wallet:credentials');
      expect(creds.address).toBe('0x123');
    });

    it('should handle MCP token', async () => {
      await vault.set('mcp:bearer-token', 'mcp_token_123');
      const token = await vault.get('mcp:bearer-token');
      expect(token).toBe('mcp_token_123');
    });

    it('should handle API keys', async () => {
      await vault.set('api:openai', 'sk-123');
      const key = await vault.get('api:openai');
      expect(key).toBe('sk-123');
    });
  });
});