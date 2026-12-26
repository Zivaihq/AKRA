// renderer/modules/voice-input.js
// Voice input + push-to-talk global hotkey
// Uses Web Speech API in Electron, with pluggable transcription fallback

let recognition = null;
let isRecording = false;
let isProcessing = false;
let interimText = '';
let finalTranscript = '';
let micStream = null;
let voiceGlow = null;
let globalShortcutRegistered = false;
let pushToTalkMode = false; // hold-to-talk vs toggle
let micPermissionGranted = false;

// Settings
const VOICE_SETTINGS_KEY = 'wb:v1:voice-settings';
let voiceSettings = {
  enabled: true,
  transcriptionService: 'web-speech', // 'web-speech', 'whisper-api', 'whisper-cpp'
  whisperApiKey: null, // From vault
  whisperCppPath: null,
  language: 'en-US',
  continuous: false,
  interimResults: true,
  pushToTalk: false,
  globalShortcut: 'Alt+Space',
  holdShortcut: 'Alt+Shift+Space',
  autoSend: true,
  muteSounds: false,
};

// Initialize voice input
export async function initVoiceInput() {
  await loadVoiceSettings();
  await requestMicPermission();
  setupWebSpeechRecognition();
  registerGlobalShortcuts();
  createVoiceUI();
  
  // Listen for typing bar messages
  window.addEventListener('message', handleTypingBarMessage);
}

// Load voice settings
async function loadVoiceSettings() {
  try {
    const stored = localStorage.getItem(VOICE_SETTINGS_KEY);
    if (stored) {
      voiceSettings = { ...voiceSettings, ...JSON.parse(stored) };
    }
    
    // Load API key from vault if available
    if (window.electronAPI?.invoke) {
      try {
        const key = await window.electronAPI.invoke('vault:get', 'whisper-api-key');
        if (key) voiceSettings.whisperApiKey = key;
      } catch (_) {}
    }
  } catch (_) {}
}

async function saveVoiceSettings() {
  localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(voiceSettings));
}

// Request microphone permission
async function requestMicPermission() {
  try {
    if (window.electronAPI?.invoke) {
      // On macOS, use systemPreferences
      const granted = await window.electronAPI.invoke('mic:request-permission');
      micPermissionGranted = granted;
    } else {
      // Fallback: try getUserMedia
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
      micPermissionGranted = true;
    }
  } catch (e) {
    console.warn('Microphone permission denied:', e);
    micPermissionGranted = false;
    showMicPermissionHelp();
  }
  return micPermissionGranted;
}

function showMicPermissionHelp() {
  if (window.orbToast) {
    window.orbToast('Microphone access denied. Enable in System Settings → Privacy & Security → Microphone', 'Open Settings', () => {
      if (window.electronAPI?.invoke) {
        window.electronAPI.invoke('system:open-mic-settings');
      }
    });
  }
}

// Setup Web Speech API recognition
function setupWebSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  
  if (!SpeechRecognition) {
    console.warn('Web Speech API not available');
    return;
  }
  
  recognition = new SpeechRecognition();
  recognition.continuous = voiceSettings.continuous;
  recognition.interimResults = voiceSettings.interimResults;
  recognition.lang = voiceSettings.language;
  recognition.maxAlternatives = 1;
  
  recognition.onstart = () => {
    isRecording = true;
    updateVoiceUI('recording');
    emitVoiceEvent('start');
  };
  
  recognition.onresult = (event) => {
    interimText = '';
    finalTranscript = '';
    
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcript;
      } else {
        interimText += transcript;
      }
    }
    
    const displayText = finalTranscript + interimText;
    updateTypingBarInput(displayText);
    emitVoiceEvent('interim', { text: displayText, final: finalTranscript, interim: interimText });
  };
  
  recognition.onend = () => {
    isRecording = false;
    
    if (finalTranscript.trim() && voiceSettings.autoSend) {
      sendToAgent(finalTranscript.trim());
    }
    
    updateVoiceUI('idle');
    emitVoiceEvent('end', { text: finalTranscript });
    
    // Reset for next recording
    finalTranscript = '';
    interimText = '';
  };
  
  recognition.onerror = (event) => {
    console.error('Speech recognition error:', event.error);
    isRecording = false;
    updateVoiceUI('error');
    emitVoiceEvent('error', { error: event.error });
    
    // Handle specific errors
    if (event.error === 'not-allowed') {
      showMicPermissionHelp();
    }
  };
}

// Start voice recognition
export function startVoiceRecording() {
  if (!micPermissionGranted) {
    requestMicPermission().then(granted => {
      if (granted) startVoiceRecording();
    });
    return;
  }
  
  if (voiceSettings.transcriptionService === 'whisper-api') {
    startWhisperRecording();
    return;
  }
  if (voiceSettings.transcriptionService === 'whisper-cpp') {
    startWhisperCppRecording();
    return;
  }
  if (recognition) {
    try {
      recognition.start();
    } catch (e) {
      console.error('Failed to start recognition:', e);
    }
  }

  // Start mic stream for voice glow
  startMicStream();
}

// Stop voice recognition
export function stopVoiceRecording() {
  const mode = activeMode;
  activeMode = null;
  if (mode === 'whisper-api' || mode === 'whisper-cpp') {
    finishWhisper(mode);
    return;
  }
  if (recognition) {
    try {
      recognition.stop();
    } catch (_) {}
  }

  stopMicStream();
}

// Toggle recording (for global shortcut toggle mode)
export function toggleVoiceRecording() {
  if (isRecording) {
    stopVoiceRecording();
  } else {
    startVoiceRecording();
  }
}

// Start mic stream for voice glow effect
async function startMicStream() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ 
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      } 
    });
    emitVoiceEvent('stream', { stream: micStream });
  } catch (e) {
    console.warn('Could not get mic stream for glow:', e);
  }
}

function stopMicStream() {
  if (micStream) {
    micStream.getTracks().forEach(t => t.stop());
    micStream = null;
  }
  emitVoiceEvent('stream', { stream: null });
}

/* ----------------------------------------------------------------
   Whisper transcription: OpenAI API and local whisper.cpp.
   Audio is captured with MediaRecorder, so both services work from the
   same microphone path as the Web Speech engine.
   ---------------------------------------------------------------- */
let mediaRecorder = null;
let recordedChunks = [];
let recordingStream = null;
let activeMode = null;

function pickRecorderMime() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const type of types) {
    try {
      if (window.MediaRecorder && window.MediaRecorder.isTypeSupported(type)) return type;
    } catch (_) {}
  }
  return '';
}

async function beginCapture() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error('No microphone is available');
  }
  if (typeof window.MediaRecorder !== 'function') {
    throw new Error('This system cannot record audio');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  recordingStream = stream;
  recordedChunks = [];
  const mimeType = pickRecorderMime();
  mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  mediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size) recordedChunks.push(event.data);
  };
  mediaRecorder.start(250);
  isRecording = true;
  updateVoiceUI('recording');
  emitVoiceEvent('start');
}

function endCapture() {
  return new Promise((resolve) => {
    const recorder = mediaRecorder;
    const stream = recordingStream;
    const finish = (blob) => {
      mediaRecorder = null;
      recordingStream = null;
      if (stream) stream.getTracks().forEach((track) => { try { track.stop(); } catch (_) {} });
      resolve(blob);
    };
    if (!recorder) { finish(new Blob([])); return; }
    recorder.onstop = () => {
      const blob = new Blob(recordedChunks, { type: recorder.mimeType || 'audio/webm' });
      recordedChunks = [];
      finish(blob);
    };
    try { recorder.stop(); } catch (_) { finish(new Blob(recordedChunks)); }
  });
}

async function blobToWav(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const samples = decoded.getChannelData(0);
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeAscii = (offset, text) => {
      for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, decoded.sampleRate, true);
    view.setUint32(28, decoded.sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i += 1, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buffer;
  } finally {
    try { ctx.close(); } catch (_) {}
  }
}

async function ensureWhisperServer() {
  const api = window.electronAPI;
  if (!api || !api.invoke) return { ok: false, error: 'Local whisper needs the AKRA desktop app' };
  const status = await api.invoke('ow:whisperServerStatus');
  if (status && status.running) return { ok: true };
  const models = await api.invoke('ow:listWhisperModels');
  const ready = ((models && models.models) || []).find((model) => model.downloaded);
  if (!ready) return { ok: false, error: 'Download a whisper model in OpenWhispr first' };
  const started = await api.invoke('ow:whisperServerStart', { modelName: ready.name });
  if (started && started.running) return { ok: true };
  return { ok: false, error: (started && started.error) || 'The whisper server did not start' };
}

async function transcribeWithApi(blob) {
  const key = voiceSettings.whisperApiKey;
  if (!key) throw new Error('Add an OpenAI key in the Vault to use the Whisper API');
  const form = new FormData();
  const ext = blob.type && blob.type.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
  form.append('file', blob, 'speech.' + ext);
  form.append('model', voiceSettings.whisperApiModel || 'whisper-1');
  if (voiceSettings.language) form.append('language', String(voiceSettings.language).split('-')[0]);
  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key },
    body: form,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Whisper API error ' + response.status + (detail ? ': ' + detail.slice(0, 120) : ''));
  }
  const data = await response.json();
  return data && data.text ? data.text : '';
}

async function transcribeWithLocalWhisper(blob) {
  const ready = await ensureWhisperServer();
  if (!ready.ok) throw new Error(ready.error);
  const wav = await blobToWav(blob);
  if (!wav) throw new Error('This audio could not be decoded');
  const result = await window.electronAPI.invoke('ow:transcribeLocalWhisper', wav);
  if (!result || !result.success) throw new Error((result && result.error) || 'Local whisper failed');
  return result.text || '';
}

function failVoice(err) {
  isRecording = false;
  updateVoiceUI('error');
  const message = err && err.message ? err.message : String(err || 'Voice input failed');
  emitVoiceEvent('error', { error: message });
  if (window.orbToast) window.orbToast(message);
}

async function startWhisperRecording() {
  try {
    await beginCapture();
    activeMode = 'whisper-api';
  } catch (err) {
    failVoice(err);
  }
}

async function startWhisperCppRecording() {
  try {
    await beginCapture();
    activeMode = 'whisper-cpp';
  } catch (err) {
    failVoice(err);
  }
}

async function finishWhisper(mode) {
  isRecording = false;
  isProcessing = true;
  updateVoiceUI('processing');
  try {
    const blob = await endCapture();
    if (!blob || !blob.size) throw new Error('No audio was recorded');
    const text = mode === 'whisper-api' ? await transcribeWithApi(blob) : await transcribeWithLocalWhisper(blob);
    finalTranscript = String(text || '').trim();
    if (finalTranscript) {
      updateTypingBarInput(finalTranscript);
      if (voiceSettings.autoSend) sendToAgent(finalTranscript);
    }
    emitVoiceEvent('end', { text: finalTranscript });
  } catch (err) {
    failVoice(err);
  } finally {
    isProcessing = false;
    finalTranscript = '';
    interimText = '';
    updateVoiceUI('idle');
  }
}

// Send transcript to agent via typing bar
function sendToAgent(text) {
  try {
    window.postMessage({ type: 'tb-prompt', prompt: text }, '*');
  } catch (_) {}
  
  // Clear input
  updateTypingBarInput('');
}

// Update typing bar input
function updateTypingBarInput(text) {
  try {
    window.postMessage({ type: 'tb-set-input', text }, '*');
  } catch (_) {}
}

// Handle messages from typing bar
function handleTypingBarMessage(e) {
  const d = e.data;
  if (!d || !d.type) return;
  
  if (d.type === 'tb-voice-start') {
    startVoiceRecording();
  } else if (d.type === 'tb-voice-stop') {
    stopVoiceRecording();
  } else if (d.type === 'tb-voice-toggle') {
    toggleVoiceRecording();
  } else if (d.type === 'tb-agent-thinking') {
    setAgentThinking(d.thinking);
  }
}

// Set agent thinking state for voice glow
export function setAgentThinking(thinking) {
  isProcessing = thinking;
  emitVoiceEvent('processing', { processing: thinking });
  updateVoiceUI(thinking ? 'processing' : 'idle');
}

// Create voice UI elements (mic button in typing bar)
function createVoiceUI() {
  // The actual mic button lives in the typing bar React app
  // We just provide the API and state management
  window.voiceInput = {
    start: startVoiceRecording,
    stop: stopVoiceRecording,
    toggle: toggleVoiceRecording,
    isRecording: () => isRecording,
    isProcessing: () => isProcessing,
    getSettings: () => ({ ...voiceSettings }),
    updateSettings: updateVoiceSettings,
  };
}

// Update voice settings
export async function updateVoiceSettings(newSettings) {
  voiceSettings = { ...voiceSettings, ...newSettings };
  await saveVoiceSettings();
  
  if (recognition) {
    recognition.lang = voiceSettings.language;
    recognition.continuous = voiceSettings.continuous;
    recognition.interimResults = voiceSettings.interimResults;
  }
  
  // Re-register global shortcuts if changed
  if (newSettings.globalShortcut || newSettings.holdShortcut) {
    registerGlobalShortcuts();
  }
  
  // Notify typing bar
  try {
    window.postMessage({ type: 'tb-voice-settings', settings: voiceSettings }, '*');
  } catch (_) {}
}

// Register global shortcuts
function registerGlobalShortcuts() {
  if (!window.electronAPI?.invoke) return;
  
  // Unregister existing
  if (globalShortcutRegistered) {
    window.electronAPI.invoke('globalShortcut:unregister', voiceSettings.globalShortcut);
    window.electronAPI.invoke('globalShortcut:unregister', voiceSettings.holdShortcut);
  }
  
  // Register summon shortcut (toggle)
  window.electronAPI.invoke('globalShortcut:register', {
    accelerator: voiceSettings.globalShortcut,
    action: 'summon',
  });
  
  // Register hold-to-talk shortcut
  window.electronAPI.invoke('globalShortcut:register', {
    accelerator: voiceSettings.holdShortcut,
    action: 'hold-to-talk',
  });
  
  globalShortcutRegistered = true;
  
  // Listen for global shortcut events
  window.electronAPI.on('global-shortcut', (action) => {
    handleGlobalShortcut(action);
  });
}

function handleGlobalShortcut(action) {
  if (action === 'summon') {
    summonWindow();
  } else if (action === 'hold-to-talk') {
    // For hold-to-talk, we need keydown/keyup
    // This is handled by the native module
  }
}

// Summon window from tray/global shortcut
export function summonWindow() {
  if (window.electronAPI?.invoke) {
    window.electronAPI.invoke('window:summon');
  }
}

// Emit voice events for UI components
function emitVoiceEvent(type, data) {
  window.dispatchEvent(new CustomEvent('voice:event', { detail: { type, ...data } }));
}

// Get current state
export function getVoiceState() {
  return {
    isRecording,
    isProcessing,
    micPermissionGranted,
    settings: voiceSettings,
  };
}

// Check if Web Speech API is available
export function isWebSpeechAvailable() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// Get available transcription services
export function getTranscriptionServices() {
  const services = [
    { id: 'web-speech', name: 'Web Speech API (On-device)', available: isWebSpeechAvailable() },
  ];
  
  if (voiceSettings.whisperApiKey) {
    services.push({ id: 'whisper-api', name: 'OpenAI Whisper API', available: true });
  }
  
  // Check for whisper.cpp
  if (window.electronAPI?.invoke) {
    // Could check for binary
  }
  
  return services;
}

// Handle push-to-talk keydown/keyup
export function onPushToTalkKeyDown() {
  if (voiceSettings.pushToTalk && !isRecording) {
    startVoiceRecording();
  }
}

export function onPushToTalkKeyUp() {
  if (voiceSettings.pushToTalk && isRecording) {
    stopVoiceRecording();
  }
}

// Update voice UI in typing bar
function updateVoiceUI(state) {
  try {
    window.postMessage({ type: 'tb-voice-state', state, isRecording, isProcessing }, '*');
  } catch (_) {}
}

// Cleanup
export function cleanupVoiceInput() {
  stopVoiceRecording();
  stopMicStream();
  
  if (globalShortcutRegistered && window.electronAPI?.invoke) {
    window.electronAPI.invoke('globalShortcut:unregister', voiceSettings.globalShortcut);
    window.electronAPI.invoke('globalShortcut:unregister', voiceSettings.holdShortcut);
  }
}

// Public state snapshot (read-only) for consumers of window.voiceInputModule.voiceInput
export const voiceInput = {
  get isRecording() { return isRecording; },
  get isProcessing() { return isProcessing; },
  get interimText() { return interimText; },
  get finalTranscript() { return finalTranscript; },
  get settings() { return { ...voiceSettings }; },
  get state() { return getVoiceState(); },
};