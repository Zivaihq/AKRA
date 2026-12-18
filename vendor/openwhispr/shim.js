(function () {
  window.__owShim = true;
  try {
    localStorage.setItem('onboardingCompleted', 'true');
    localStorage.setItem('authenticationSkipped', 'true');
    localStorage.setItem('skipAuth', 'true');
  } catch (_) {}

  // OpenWhispr's cloud auth session check would call the public auth service
  // from a browser origin it does not allow. Inside AKRA the app runs without
  // an account, so answer with an empty session locally.
  try {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && (input.url || input.href)) || String(input || '');
      if (/^https?:\/\/auth\.openwhispr\.com\//i.test(url)) {
        return Promise.resolve(new Response('null', { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      return nativeFetch(input, init);
    };
  } catch (_) {}

  // ---------------------------------------------------------------------
  // Local notes database (localStorage-backed). Mirrors the data shapes of
  // OpenWhispr's Electron main-process SQLite store closely enough for the
  // Notes, Chat history and folder UI to work inside the embedded browser.
  // ---------------------------------------------------------------------
  const DB_KEY = '__ow_local_db_v1';

  function iso(offset) {
    return new Date(Date.now() + (offset || 0)).toISOString();
  }

  function makeSpace(id, name) {
    const now = iso();
    return {
      id,
      client_space_id: 'local-space-' + id,
      cloud_space_id: null,
      workspace_id: null,
      account_id: 'local',
      is_default_private: 1,
      kind: 'private',
      name: name || 'Private',
      emoji: null,
      sort_order: 0,
      my_role: null,
      member_count: null,
      teams: [],
      sync_status: 'synced',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
  }

  function makeFolder(id, name, spaceId, isDefault, parentFolderId) {
    const now = iso();
    return {
      id,
      name,
      is_default: isDefault ? 1 : 0,
      sort_order: 0,
      space_id: spaceId,
      parent_folder_id: parentFolderId == null ? null : parentFolderId,
      created_at: now,
      updated_at: now,
      client_folder_id: 'local-folder-' + id,
      cloud_id: null,
      sync_status: 'synced',
      deleted_at: null,
      account_id: 'local',
    };
  }

  function freshDb() {
    const space = makeSpace(1, 'Private');
    const folder = makeFolder(2, 'My Notes', 1, true, null);
    return { nextId: 3, spaces: [space], folders: [folder], notes: [] };
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const db = JSON.parse(raw);
        if (db && Array.isArray(db.spaces) && Array.isArray(db.folders) && Array.isArray(db.notes)) {
          return db;
        }
      }
    } catch (_) {}
    const db = freshDb();
    saveDb(db);
    return db;
  }

  function saveDb(db) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch (_) {}
  }

  function nextId(db) {
    db.nextId = (db.nextId || 1) + 1;
    return db.nextId;
  }

  function defaultSpace(db) {
    return db.spaces.find((s) => s.kind === 'private' && !s.deleted_at) || db.spaces[0] || makeSpace(1, 'Private');
  }

  function defaultFolder(db, spaceId) {
    const folders = db.folders.filter((f) => f.space_id === spaceId && !f.deleted_at);
    return folders.find((f) => f.is_default === 1) || folders[0] || null;
  }

  function makeNote(db, args) {
    const now = iso();
    const id = nextId(db);
    const title = args.title || '';
    const content = args.content || '';
    return {
      id,
      title: title || 'Untitled note',
      content,
      enhanced_content: null,
      enhancement_prompt: null,
      enhancement_template_id: null,
      enhanced_at_content_hash: null,
      note_type: args.noteType || 'personal',
      source_file: args.sourceFile == null ? null : args.sourceFile,
      audio_duration_seconds: args.audioDuration == null ? null : args.audioDuration,
      folder_id: args.folderId == null ? null : args.folderId,
      space_id: args.spaceId,
      transcript: args.transcript == null ? null : args.transcript,
      calendar_event_id: null,
      participants: null,
      diarization_enabled: null,
      expected_speaker_count: null,
      cloud_id: null,
      is_shared: 0,
      share_token: null,
      created_at: now,
      updated_at: now,
      client_note_id: 'local-note-' + id,
      sync_status: 'synced',
      deleted_at: null,
      content_edit_generation: 0,
      enhanced_content_edit_generation: 0,
    };
  }

  // ---------------------------------------------------------------------
  // ElectronAPI shim
  // ---------------------------------------------------------------------
  const listeners = {};
  function on(name) {
    return (cb) => {
      (listeners[name] = listeners[name] || []).push(cb);
      return () => {
        listeners[name] = (listeners[name] || []).filter((x) => x !== cb);
      };
    };
  }
  function emit(name, payload) {
    (listeners[name] || []).slice().forEach((cb) => {
      try { cb(payload); } catch (_) {}
    });
  }

  function notesQuery(db, noteType, limit, folderId, spaceId, spaceIds) {
    let items = db.notes.filter((n) => !n.deleted_at);
    if (noteType) items = items.filter((n) => n.note_type === noteType);
    if (folderId != null) items = items.filter((n) => n.folder_id === folderId);
    else if (spaceId != null) items = items.filter((n) => n.space_id === spaceId);
    else if (Array.isArray(spaceIds)) items = items.filter((n) => spaceIds.includes(n.space_id));
    items = items.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    if (limit != null) items = items.slice(0, limit);
    return items;
  }

  function findNote(db, id) {
    return db.notes.find((n) => n.id === Number(id) && !n.deleted_at) || null;
  }

  function folderNameClash(db, spaceId, name, parentFolderId, exceptId) {
    const lower = String(name || '').trim().toLowerCase();
    const clash = db.folders.some((f) => !f.deleted_at && f.space_id === spaceId &&
      (f.parent_folder_id == null ? null : f.parent_folder_id) === (parentFolderId == null ? null : parentFolderId) &&
      f.id !== exceptId && String(f.name || '').trim().toLowerCase() === lower);
    return clash;
  }

  const overrides = {
    getPlatform: () => 'darwin',
    platform: 'darwin',
    arch: 'arm64',
    osVersion: '25.0.0',
    initialModelRegistrySnapshot: null,
    getPostMigrationState: () => Promise.resolve({ justMigrated: false }),
    getActiveAccountScope: () => Promise.resolve({ accountId: null, authGeneration: 0 }),
    getDatabaseAccountScope: () => Promise.resolve({ accountId: null, visibleAccountId: null }),
    authGetTokenState: () => Promise.resolve({ token: null, generation: 0 }),
    getMainWindowHorizontalDirection: () => 'ltr',
    getUiLanguage: () => Promise.resolve('en'),
    getAppVersion: () => Promise.resolve({ version: '1.12.7' }),
    getDeviceNotes: () => Promise.resolve({ folders: [], notes: [] }),
    getModelRegistry: () => Promise.resolve({}),
    getModelRegistryUpdates: () => Promise.resolve(false),
    getEffectivePolicy: undefined,
    getNoteWriteGuard: () => Promise.resolve({ accountId: 'local', authGeneration: 0 }),
    setActiveAccountScope: () => Promise.resolve({ success: true }),
    setActiveWorkspaceScope: () => Promise.resolve({ success: true }),
    getPrivateSpaceId: () => Promise.resolve(1),
    getDefaultPrivateSpaceId: () => Promise.resolve(1),
    getNoteUndos: () => Promise.resolve([]),

    // Spaces & folders
    getSpaces: () => {
      const db = loadDb();
      if (!db.spaces.some((s) => !s.deleted_at)) {
        const space = makeSpace(nextId(db), 'Private');
        db.spaces.push(space);
        saveDb(db);
      }
      return Promise.resolve(db.spaces.filter((s) => !s.deleted_at));
    },
    getFolders: (spaceId) => {
      const db = loadDb();
      const items = db.folders.filter((f) => !f.deleted_at && (spaceId == null || f.space_id === spaceId));
      return Promise.resolve(items);
    },
    getFolderNoteCounts: () => {
      const db = loadDb();
      const counts = {};
      const live = db.notes.filter((n) => !n.deleted_at);
      for (const n of live) {
        if (n.folder_id != null) {
          const key = 'f' + n.folder_id;
          counts[key] = counts[key] || { folder_id: n.folder_id, space_id: n.space_id, count: 0 };
          counts[key].count += 1;
        } else {
          const key = 's' + n.space_id;
          counts[key] = counts[key] || { folder_id: null, space_id: n.space_id, count: 0 };
          counts[key].count += 1;
        }
      }
      return Promise.resolve(Object.values(counts));
    },
    createFolder: (name, spaceId, writeGuard, parentFolderId) => {
      const db = loadDb();
      const clean = String(name || '').trim();
      if (!clean) return Promise.resolve({ success: false, error: 'Folder name is required' });
      const sid = spaceId == null ? defaultSpace(db).id : spaceId;
      const pid = parentFolderId == null ? null : parentFolderId;
      if (folderNameClash(db, sid, clean, pid, null)) {
        return Promise.resolve({ success: false, error: 'A folder with that name already exists', nameClash: true });
      }
      const folder = makeFolder(nextId(db), clean, sid, false, pid);
      db.folders.push(folder);
      saveDb(db);
      emit('onFolderCreated', folder);
      return Promise.resolve({ success: true, folder });
    },
    renameFolder: (id, name) => {
      const db = loadDb();
      const folder = db.folders.find((f) => f.id === Number(id) && !f.deleted_at);
      if (!folder) return Promise.resolve({ success: false, error: 'Folder not found' });
      const clean = String(name || '').trim();
      if (!clean) return Promise.resolve({ success: false, error: 'Folder name is required' });
      if (folderNameClash(db, folder.space_id, clean, folder.parent_folder_id, folder.id)) {
        return Promise.resolve({ success: false, error: 'A folder with that name already exists', nameClash: true });
      }
      folder.name = clean;
      folder.updated_at = iso();
      saveDb(db);
      emit('onFolderRenamed', folder);
      return Promise.resolve({ success: true, folder });
    },
    setFolderParent: (id, parentFolderId) => {
      const db = loadDb();
      const folder = db.folders.find((f) => f.id === Number(id) && !f.deleted_at);
      if (!folder) return Promise.resolve({ success: false, error: 'Folder not found' });
      folder.parent_folder_id = parentFolderId == null ? null : parentFolderId;
      folder.updated_at = iso();
      saveDb(db);
      emit('onFolderRenamed', folder);
      return Promise.resolve({ success: true, folder });
    },
    deleteFolder: (id) => {
      const db = loadDb();
      const folder = db.folders.find((f) => f.id === Number(id) && !f.deleted_at);
      if (!folder) return Promise.resolve({ success: false, error: 'Folder not found' });
      const now = iso();
      const noteIds = [];
      for (const n of db.notes) {
        if (!n.deleted_at && n.folder_id === folder.id) {
          n.deleted_at = now;
          n.updated_at = now;
          noteIds.push(n.id);
        }
      }
      folder.deleted_at = now;
      folder.updated_at = now;
      saveDb(db);
      emit('onFolderDeleted', { id: folder.id, noteIds });
      for (const noteId of noteIds) emit('onNoteDeleted', { id: noteId });
      return Promise.resolve({ success: true, noteIds });
    },
    moveFolderToSpace: (id, spaceId) => {
      const db = loadDb();
      const folder = db.folders.find((f) => f.id === Number(id) && !f.deleted_at);
      if (!folder) return Promise.resolve({ success: false, error: 'Folder not found' });
      folder.space_id = spaceId;
      folder.updated_at = iso();
      for (const n of db.notes) if (n.folder_id === folder.id) n.space_id = spaceId;
      saveDb(db);
      emit('onFolderRenamed', folder);
      return Promise.resolve({ success: true, folder });
    },
    updateSpace: (id, updates) => {
      const db = loadDb();
      const space = db.spaces.find((s) => s.id === Number(id) && !s.deleted_at);
      if (!space) return Promise.resolve({ success: false, error: 'Space not found' });
      if (updates && typeof updates.name === 'string' && updates.name.trim()) space.name = updates.name.trim();
      if (updates && 'emoji' in updates) space.emoji = updates.emoji;
      space.updated_at = iso();
      saveDb(db);
      return Promise.resolve({ success: true, space });
    },
    purgeSpace: () => Promise.resolve({ success: true, relocatedCount: 0 }),

    // Notes
    getNotes: (noteType, limit, folderId, spaceId, spaceIds) => {
      const db = loadDb();
      return Promise.resolve(notesQuery(db, noteType, limit, folderId, spaceId, spaceIds));
    },
    getSpaceNotes: (spaceId, limit) => {
      const db = loadDb();
      return Promise.resolve(notesQuery(db, null, limit, null, spaceId, null));
    },
    getNote: (id) => {
      const db = loadDb();
      const note = findNote(db, id);
      return Promise.resolve(note ? Object.assign({}, note) : null);
    },
    saveNote: (title, content, noteType, sourceFile, audioDuration, folderId, spaceId, transcript) => {
      const db = loadDb();
      const space = spaceId == null
        ? defaultSpace(db)
        : (db.spaces.find((s) => s.id === Number(spaceId) && !s.deleted_at) || defaultSpace(db));
      let folder = null;
      if (folderId != null) {
        folder = db.folders.find((f) => f.id === Number(folderId) && !f.deleted_at) || null;
      }
      if (!folder) folder = defaultFolder(db, space.id);
      const note = makeNote(db, {
        title,
        content,
        noteType,
        sourceFile,
        audioDuration,
        folderId: folder ? folder.id : null,
        spaceId: space.id,
        transcript,
      });
      db.notes.push(note);
      saveDb(db);
      const copy = Object.assign({}, note);
      emit('onNoteAdded', copy);
      return Promise.resolve({ success: true, note: copy });
    },
    updateNote: (id, updates) => {
      const db = loadDb();
      const note = findNote(db, id);
      if (!note) return Promise.resolve({ success: false, error: 'Note not found' });
      if (updates && typeof updates === 'object') {
        for (const key of Object.keys(updates)) {
          if (key === 'id' || key === 'created_at') continue;
          note[key] = updates[key];
        }
      }
      note.updated_at = iso();
      saveDb(db);
      const copy = Object.assign({}, note);
      emit('onNoteUpdated', copy);
      return Promise.resolve({ success: true, note: copy });
    },
    deleteNote: (id) => {
      const db = loadDb();
      const note = findNote(db, id);
      if (!note) return Promise.resolve({ success: false, error: 'Note not found' });
      note.deleted_at = iso();
      note.updated_at = note.deleted_at;
      saveDb(db);
      emit('onNoteDeleted', { id: note.id });
      return Promise.resolve({ success: true });
    },
    updateNoteShareState: (id, state) => {
      const db = loadDb();
      const note = findNote(db, id);
      if (!note) return Promise.resolve({ success: false, error: 'Note not found' });
      if (state && typeof state === 'object') Object.assign(note, state);
      saveDb(db);
      return Promise.resolve({ success: true, note: Object.assign({}, note) });
    },
    updateNoteCloudId: () => Promise.resolve({ success: true }),
    searchNotes: (query, limit, spaceId, folderId, spaceIds) => {
      const db = loadDb();
      const q = String(query || '').trim().toLowerCase();
      if (!q) return Promise.resolve([]);
      let items = notesQuery(db, null, null, folderId, spaceId, spaceIds);
      items = items.filter((n) => String(n.title || '').toLowerCase().includes(q) ||
        String(n.content || '').toLowerCase().includes(q) ||
        String(n.transcript || '').toLowerCase().includes(q));
      if (limit != null) items = items.slice(0, limit);
      return Promise.resolve(items);
    },
    semanticSearchNotes: () => Promise.resolve([]),
    getNoteByClientId: (clientId) => {
      const db = loadDb();
      return Promise.resolve(db.notes.find((n) => n.client_note_id === clientId && !n.deleted_at) || null);
    },
    exportNote: () => Promise.resolve({ success: false, error: 'Export is not available in the embedded panel' }),
    exportTranscript: () => Promise.resolve({ success: false, error: 'Export is not available in the embedded panel' }),
  };

  const defaults = {
    getAction: null,
    getAgentConversation: null,
    checkAccessibilityPermission: false,
    checkAccessibilityTrusted: false,
    checkMicrophoneAccess: 'not-determined',
    checkScreenRecordingAccess: false,
    checkFFmpegAvailability: false,
    getUpdateStatus: null,
    getUpdateInfo: null,
    getOAuthProtocol: null,
    getModelRegistry: null,
    getAppVersion: null,
  };

  const arrayNames = new Set([
    'getDictionary', 'getSnippets', 'getTranscriptions', 'getActions',
    'getAgentConversations', 'getAgentMessages',
    'getPendingAnalyticsEvents', 'getPendingAnalyticsDeletes', 'getPendingNoteDeletes',
    'getPendingFolders', 'getPendingConversations', 'getPendingConversationDeletes',
    'getPendingTranscriptionDeletes', 'getPendingDictionaryDeletes', 'getPendingSnippetDeletes',
    'getAgentConversationsWithPreview', 'searchAgentConversations', 'semanticSearchConversations',
    'getSpeakerProfiles', 'getSpeakerMappings', 'getConversationsForNote', 'getConversationsForContainer',
    'getTransformHotkeys', 'listWhisperModels', 'listParakeetModels', 'listGpus',
    'gcalGetCalendars', 'gcalGetUpcomingEvents', 'calendarGetLinkableEvents', 'searchContacts',
    'getPendingNotes', 'getFolderByCloudId', 'getAgentMessages', 'grouped', 'getAnalyticsSummary',
  ]);

  const api = {};
  for (const key of Object.keys(overrides)) api[key] = overrides[key];
  const proxy = new Proxy(api, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop in target) return target[prop];
      if (prop === 'then' || prop === 'toJSON') return undefined;
      if (/^on[A-Z]/.test(prop)) return (target[prop] = on(prop));
      if (arrayNames.has(prop)) return (target[prop] = () => Promise.resolve([]));
      if (prop in defaults) return (target[prop] = () => Promise.resolve(defaults[prop]));
      return (target[prop] = (...a) => {
        try { (window.__owCalls = window.__owCalls || []).push(prop + '(' + a.map((x) => typeof x).join(',') + ')'); } catch (_) {}
        return Promise.resolve(undefined);
      });
    },
  });
  window.electronAPI = proxy;
})();
