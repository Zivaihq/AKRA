// services/supabase.js
// Main process Supabase client and sync engine

const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const { safeStorage } = require('electron');
const fs = require('fs/promises');
const path = require('path');

let supabase = null;
let syncEngine = null;

class SupabaseService {
  constructor() {
    this.url = process.env.SUPABASE_URL;
    this.anonKey = process.env.SUPABASE_ANON_KEY;
    this.serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY; // Never in client
    this.client = null;
    this.authClient = null; // User-specific client with access token
    this.currentUser = null;
    this.session = null;
  }

  async initialize() {
    if (!this.url || !this.anonKey) {
      console.warn('Supabase credentials not configured');
      return false;
    }

    this.client = createClient(this.url, this.anonKey, {
      auth: {
        persistSession: false, // We manage sessions ourselves
        autoRefreshToken: false,
      },
    });

    // Listen for auth state changes
    this.client.auth.onAuthStateChange((event, session) => {
      this.handleAuthChange(event, session);
    });

    return true;
  }

  // Create a user-scoped client with their access token
  getUserClient(accessToken) {
    return createClient(this.url, this.anonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  async handleAuthChange(event, session) {
    this.session = session;
    if (session?.user) {
      this.currentUser = session.user;
      this.authClient = this.getUserClient(session.access_token);
      
      // Fetch profile
      const { data: profile } = await this.authClient
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single();
      
      // Emit to renderer
      global.mainWindow?.webContents.send('supabase:auth-changed', {
        event,
        user: session.user,
        profile,
        session: session ? { access_token: session.access_token, expires_at: session.expires_at } : null,
      });
    } else {
      this.currentUser = null;
      this.authClient = null;
      
      global.mainWindow?.webContents.send('supabase:auth-changed', {
        event,
        user: null,
        profile: null,
        session: null,
      });
    }
  }

  // OAuth providers
  async signInWithOAuth(provider) {
    const redirectUrl = `http://127.0.0.1:45871/callback`;
    
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: redirectUrl,
        scopes: this.getOAuthScopes(provider),
      },
    });
    
    return { data, error };
  }

  getOAuthScopes(provider) {
    switch (provider) {
      case 'google':
        return 'openid email profile https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events';
      case 'github':
        return 'read:user user:email';
      case 'apple':
        return 'name email';
      default:
        return '';
    }
  }

  // Local-only sign in (no sync)
  async signInLocal(identifier) {
    // Create a local profile without Supabase auth
    const localId = 'local-' + crypto.randomUUID();
    const profile = {
      id: localId,
      username: identifier,
      display_name: identifier,
      plan: 'free',
      is_local: true,
    };
    
    this.currentUser = { id: localId, is_local: true };
    
    global.mainWindow?.webContents.send('supabase:auth-changed', {
      event: 'SIGNED_IN',
      user: this.currentUser,
      profile,
      session: null,
    });
    
    return { data: { user: this.currentUser, profile }, error: null };
  }

  async signOut() {
    if (this.authClient) {
      await this.authClient.auth.signOut();
    }
    this.currentUser = null;
    this.authClient = null;
  }

  // Board sync operations
  async uploadBoard(boardId, ciphertext, nonce, version, vectorClock, changeSummary) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('boards')
      .upsert({
        id: boardId,
        owner_id: this.currentUser.id,
        ciphertext,
        nonce,
        version,
        vector_clock: vectorClock,
        size_bytes: ciphertext.length,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: 'id',
      })
      .select()
      .single();
    
    if (!error && changeSummary) {
      // Create version history entry
      await this.authClient
        .from('board_versions')
        .insert({
          board_id: boardId,
          ciphertext,
          nonce,
          version,
          vector_clock: vectorClock,
          change_summary: changeSummary,
          created_by: this.currentUser.id,
        });
    }
    
    return { data, error };
  }

  async downloadBoard(boardId) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('boards')
      .select('ciphertext, nonce, version, vector_clock, updated_at')
      .eq('id', boardId)
      .eq('owner_id', this.currentUser.id)
      .single();
    
    return { data, error };
  }

  async listBoards() {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('boards')
      .select('id, name, version, size_bytes, updated_at, created_at')
      .eq('owner_id', this.currentUser.id)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false });
    
    return { data, error };
  }

  async deleteBoard(boardId) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { error } = await this.authClient
      .from('boards')
      .update({ is_deleted: true })
      .eq('id', boardId)
      .eq('owner_id', this.currentUser.id);
    
    return { error };
  }

  // Share links
  async createShare(boardId, options = {}) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('shares')
      .insert({
        board_id: boardId,
        password_hash: options.password ? await this.hashPassword(options.password) : null,
        expires_at: options.expiresAt || null,
        max_views: options.maxViews || null,
        created_by: this.currentUser.id,
      })
      .select()
      .single();
    
    return { data, error };
  }

  async listShares(boardId) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('shares')
      .select('*')
      .eq('board_id', boardId)
      .order('created_at', { ascending: false });
    
    return { data, error };
  }

  async revokeShare(shareId) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { error } = await this.authClient
      .from('shares')
      .update({ is_revoked: true })
      .eq('id', shareId)
      .eq('created_by', this.currentUser.id);
    
    return { error };
  }

  // Subscription (via Whop webhook updates this)
  async getSubscription() {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('subscriptions')
      .select('*')
      .eq('user_id', this.currentUser.id)
      .eq('status', 'active')
      .order('current_period_end', { ascending: false })
      .limit(1)
      .single();
    
    return { data, error };
  }

  // Device management
  async registerDevice(deviceInfo) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('devices')
      .upsert({
        user_id: this.currentUser.id,
        device_name: deviceInfo.name,
        device_type: deviceInfo.type,
        platform: deviceInfo.platform,
        app_version: deviceInfo.version,
        last_ip: deviceInfo.ip,
        is_current: true,
      }, {
        onConflict: 'user_id,device_name',
      })
      .select()
      .single();
    
    return { data, error };
  }

  async listDevices() {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('devices')
      .select('*')
      .eq('user_id', this.currentUser.id)
      .order('last_active_at', { ascending: false });
    
    return { data, error };
  }

  async revokeDevice(deviceId) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { error } = await this.authClient
      .from('devices')
      .delete()
      .eq('id', deviceId)
      .eq('user_id', this.currentUser.id);
    
    return { error };
  }

  // Audit log
  async logAuditEvent(eventType, metadata = {}) {
    if (!this.authClient) return;
    
    await this.authClient
      .from('audit_events')
      .insert({
        user_id: this.currentUser.id,
        event_type: eventType,
        metadata,
      });
  }

  async getAuditLog(limit = 100) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data, error } = await this.authClient
      .from('audit_events')
      .select('*')
      .eq('user_id', this.currentUser.id)
      .order('created_at', { ascending: false })
      .limit(limit);
    
    return { data, error };
  }

  // Orbit assets
  async uploadAsset(boardId, filePath, metadata) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const fileName = crypto.randomUUID() + path.extname(filePath);
    const storagePath = `${this.currentUser.id}/${boardId}/${fileName}`;
    
    const { data: uploadData, error: uploadError } = await this.authClient.storage
      .from('orbit-assets')
      .upload(storagePath, await fs.readFile(filePath), {
        contentType: metadata.mimeType,
        upsert: false,
      });
    
    if (uploadError) return { error: uploadError };
    
    const { data, error } = await this.authClient
      .from('orbit_assets')
      .insert({
        user_id: this.currentUser.id,
        board_id: boardId,
        storage_path: storagePath,
        original_name: metadata.originalName,
        mime_type: metadata.mimeType,
        size_bytes: metadata.size,
        ciphertext_hash: metadata.hash,
      })
      .select()
      .single();
    
    return { data, error };
  }

  async downloadAsset(assetId, destPath) {
    if (!this.authClient) throw new Error('Not authenticated');
    
    const { data: asset, error: assetError } = await this.authClient
      .from('orbit_assets')
      .select('storage_path')
      .eq('id', assetId)
      .eq('user_id', this.currentUser.id)
      .single();
    
    if (assetError) return { error: assetError };
    
    const { data, error } = await this.authClient.storage
      .from('orbit-assets')
      .download(asset.storage_path);
    
    if (error) return { error };
    
    await fs.writeFile(destPath, Buffer.from(await data.arrayBuffer()));
    return { data: { path: destPath } };
  }

  // Utility
  async hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512');
    return '$pbkdf2$' + salt.toString('base64') + '$' + hash.toString('base64');
  }

  verifyPassword(password, hash) {
    const [, saltB64, hashB64] = hash.split('$');
    const salt = Buffer.from(saltB64, 'base64');
    const expectedHash = Buffer.from(hashB64, 'base64');
    const computedHash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512');
    return crypto.timingSafeEqual(expectedHash, computedHash);
  }

  getCurrentUser() {
    return this.currentUser;
  }

  isAuthenticated() {
    return !!this.currentUser;
  }

  isLocalMode() {
    return this.currentUser?.is_local === true;
  }
}

// Sync engine for board synchronization
class SyncEngine {
  constructor(supabaseService) {
    this.supabase = supabaseService;
    this.pendingChanges = new Map(); // boardId -> { ciphertext, nonce, version, vectorClock, timestamp }
    this.syncInterval = null;
    this.isOnline = navigator?.onLine !== false;
    this.conflictCallbacks = new Map();
  }

  start() {
    // Listen for online/offline
    window?.addEventListener?.('online', () => {
      this.isOnline = true;
      this.flush();
    });
    window?.addEventListener?.('offline', () => {
      this.isOnline = false;
    });

    // Periodic flush
    this.syncInterval = setInterval(() => this.flush(), 30000);
  }

  stop() {
    if (this.syncInterval) clearInterval(this.syncInterval);
  }

  // Queue a board change for sync
  queueChange(boardId, change) {
    const existing = this.pendingChanges.get(boardId) || { changes: [] };
    existing.changes.push({ ...change, timestamp: Date.now() });
    this.pendingChanges.set(boardId, existing);
    
    // Immediate flush for important changes
    if (change.priority === 'high') {
      this.flushBoard(boardId);
    }
  }

  async flush() {
    if (!this.isOnline || !this.supabase.isAuthenticated()) return;
    
    for (const boardId of this.pendingChanges.keys()) {
      await this.flushBoard(boardId);
    }
  }

  async flushBoard(boardId) {
    const pending = this.pendingChanges.get(boardId);
    if (!pending || pending.changes.length === 0) return;
    
    // Merge changes (last-write-wins per object with vector clock)
    const merged = this.mergeChanges(pending.changes);
    
    try {
      await this.supabase.uploadBoard(
        boardId,
        merged.ciphertext,
        merged.nonce,
        merged.version,
        merged.vectorClock,
        merged.changeSummary
      );
      
      this.pendingChanges.delete(boardId);
      
      // Notify renderer
      global.mainWindow?.webContents.send('sync:board-synced', { boardId });
    } catch (error) {
      console.error('Sync failed for board:', boardId, error);
      global.mainWindow?.webContents.send('sync:board-error', { boardId, error: error.message });
      
      // Check for conflicts
      if (error.message?.includes('conflict') || error.code === '23505') {
        await this.handleConflict(boardId, pending);
      }
    }
  }

  mergeChanges(changes) {
    // Sort by timestamp
    changes.sort((a, b) => a.timestamp - b.timestamp);
    
    // For now, take the latest (in real implementation, merge at object level)
    const latest = changes[changes.length - 1];
    return {
      ciphertext: latest.ciphertext,
      nonce: latest.nonce,
      version: latest.version,
      vectorClock: latest.vectorClock,
      changeSummary: latest.changeSummary || `Synced ${changes.length} changes`,
    };
  }

  async handleConflict(boardId, pending) {
    // Get server version
    const { data: serverBoard } = await this.supabase.downloadBoard(boardId);
    
    if (serverBoard) {
      const conflict = {
        boardId,
        local: pending.changes[pending.changes.length - 1],
        remote: serverBoard,
      };
      
      // Notify renderer for user resolution
      global.mainWindow?.webContents.send('sync:conflict', conflict);
      
      // Wait for user decision
      const resolution = await new Promise(resolve => {
        this.conflictCallbacks.set(boardId, resolve);
      });
      
      if (resolution === 'local') {
        // Force push local
        await this.flushBoard(boardId);
      } else if (resolution === 'remote') {
        // Accept remote, update local
        global.mainWindow?.webContents.send('sync:accept-remote', { boardId, data: serverBoard });
        this.pendingChanges.delete(boardId);
      }
    }
  }

  resolveConflict(boardId, choice) {
    const callback = this.conflictCallbacks.get(boardId);
    if (callback) {
      callback(choice);
      this.conflictCallbacks.delete(boardId);
    }
  }

  onConflict(boardId, callback) {
    this.conflictCallbacks.set(boardId, callback);
  }
}

// Export singleton
const supabaseService = new SupabaseService();
const syncEngine = new SyncEngine(supabaseService);

module.exports = { supabaseService, syncEngine, SupabaseService, SyncEngine };