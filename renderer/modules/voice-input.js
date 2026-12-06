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
  
  if (voiceSettings.transcriptionService === 'web-speech' && recognition) {
    try {
      recognition.start();
    } catch (e) {
      console.error('Failed to start recognition:', e);
    }
  } else if (voiceSettings.transcriptionService === 'whisper-api') {
    startWhisperRecording();
  } else if (voiceSettings.transcriptionService === 'whisper-cpp') {
    startWhisperCppRecording();
  }
  
  // Start mic stream for voice glow
  startMicStream();
}

// Stop voice recognition
export function stopVoiceRecording() {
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

// Whisper API transcription (fallback)
async function startWhisperRecording() {
  // This would use MediaRecorder to capture audio, then send to Whisper API
  // Implementation depends on the specific API
  console.log('Whisper API recording not yet implemented');
}

async function startWhisperCppRecording() {
  // This would use whisper.cpp via native module or child process
  console.log('whisper.cpp recording not yet implemented');
}

// Send transcript to agent via typing bar
function sendToAgent(text) {
  const tbFrame = document.getElementById('typingBar');
  if (tbFrame?.contentWindow) {
    tbFrame.contentWindow.postMessage({ 
      type: 'tb-prompt', 
      prompt: text 
    }, '*');
  }
  
  // Clear input
  updateTypingBarInput('');
}

// Update typing bar input
function updateTypingBarInput(text) {
  const tbFrame = document.getElementById('typingBar');
  if (tbFrame?.contentWindow) {
    tbFrame.contentWindow.postMessage({ 
      type: 'tb-set-input', 
      text 
    }, '*');
  }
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
  const tbFrame = document.getElementById('typingBar');
  if (tbFrame?.contentWindow) {
    tbFrame.contentWindow.postMessage({ 
      type: 'tb-voice-settings', 
      settings: voiceSettings 
    }, '*');
  }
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
  const tbFrame = document.getElementById('typingBar');
  if (tbFrame?.contentWindow) {
    tbFrame.contentWindow.postMessage({ 
      type: 'tb-voice-state', 
      state,
      isRecording,
      isProcessing,
    }, '*');
  }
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