// renderer/modules/sounds.js
// Sound system with custom patches and audio mixer
// Three layers: custom signature sounds, cuelume interactions, sensory UI dialogs

let audioContext = null;
let masterGain = null;
let interfaceGain = null;
let signatureGain = null;
let isInitialized = false;
let isMuted = false;
let interfaceVolume = 0.7;
let signatureVolume = 0.8;
let concurrentSounds = 0;
const MAX_CONCURRENT = 4;

// Initialize audio context on first user gesture
export function initAudio() {
  if (isInitialized) return;
  
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioContext.createGain();
    masterGain.connect(audioContext.destination);
    masterGain.gain.value = 1;
    
    // Separate gains for interface and signature sounds
    interfaceGain = audioContext.createGain();
    interfaceGain.connect(masterGain);
    interfaceGain.gain.value = interfaceVolume;
    
    signatureGain = audioContext.createGain();
    signatureGain.connect(masterGain);
    signatureGain.gain.value = signatureVolume;
    
    isInitialized = true;
  } catch (e) {
    console.warn('Audio initialization failed:', e);
  }
}

// Resume audio context (needed after user gesture)
export async function resumeAudio() {
  if (!audioContext) initAudio();
  if (audioContext && audioContext.state === 'suspended') {
    await audioContext.resume();
  }
}

// Sound patches - custom signature sounds
const Patches = {
  // Startup: soft rising shimmer chord with reverb
  startup: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const reverb = ctx.createConvolver();
    
    osc1.frequency.value = 261.63; // C4
    osc2.frequency.value = 329.63; // E4
    osc3.frequency.value = 392.0; // G4
    
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc3.type = 'triangle';
    
    filter.type = 'lowpass';
    filter.frequency.value = 2000;
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.3, time + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 1.2);
    
    osc1.connect(filter);
    osc2.connect(filter);
    osc3.connect(filter);
    filter.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time);
    osc3.start(time);
    osc1.stop(time + 1.2);
    osc2.stop(time + 1.2);
    osc3.stop(time + 1.2);
  },
  
  // Send: quick, satisfying click
  send: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(800, time);
    osc.frequency.exponentialRampToValueAtTime(400, time + 0.1);
    
    gain.gain.setValueAtTime(0.3, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.1);
  },
  
  // Agent start: soft ascending two-note
  agentStart: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 392.0; // G4
    osc2.frequency.value = 523.25; // C5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.4);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc1.stop(time + 0.4);
    osc2.stop(time + 0.4);
  },
  
  // Agent done: resolving two-note
  agentDone: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 523.25; // C5
    osc2.frequency.value = 392.0; // G4
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.5);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.1);
    osc1.stop(time + 0.5);
    osc2.stop(time + 0.5);
  },
  
  // Agent error: dissonant descending
  agentError: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(200, time);
    osc.frequency.linearRampToValueAtTime(150, time + 0.3);
    
    gain.gain.setValueAtTime(0.2, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.3);
  },
  
  // Widget spawn: scale-in with slight overshoot
  widgetSpawn: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    
    osc.frequency.setValueAtTime(400, time);
    osc.frequency.exponentialRampToValueAtTime(600, time + 0.15);
    
    filter.type = 'lowpass';
    filter.frequency.value = 3000;
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.25, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
    
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.3);
  },
  
  // Widget delete: fade + shrink
  widgetDelete: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(300, time);
    osc.frequency.exponentialRampToValueAtTime(150, time + 0.2);
    
    gain.gain.setValueAtTime(0.2, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.2);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.2);
  },
  
  // Widget restore: pop back
  widgetRestore: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(200, time);
    osc.frequency.exponentialRampToValueAtTime(400, time + 0.1);
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.25, time + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.2);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.2);
  },
  
  // Snap: tiny tick
  snap: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 1200;
    
    gain.gain.setValueAtTime(0.15, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.05);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.05);
  },
  
  // Align: soft click
  align: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 600;
    
    gain.gain.setValueAtTime(0.12, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.08);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.08);
  },
  
  // Group: ascending chime
  group: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 440.0; // A4
    osc2.frequency.value = 554.37; // C#5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc1.stop(time + 0.3);
    osc2.stop(time + 0.3);
  },
  
  // Ungroup: descending chime
  ungroup: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 554.37; // C#5
    osc2.frequency.value = 440.0; // A4
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc1.stop(time + 0.3);
    osc2.stop(time + 0.3);
  },
  
  // Frame create: soft thud
  frameCreate: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(100, time + 0.2);
    
    gain.gain.setValueAtTime(0.25, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.2);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.2);
  },
  
  // Zoom tick: very quiet
  zoomTick: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 800;
    
    gain.gain.setValueAtTime(0.08, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.03);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.03);
  },
  
  // Fly-to: airy whoosh
  flyTo: (ctx, time) => {
    const noise = ctx.createBufferSource();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    
    const bufferSize = ctx.sampleRate * 0.4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noise.buffer = buffer;
    
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(400, time);
    filter.frequency.linearRampToValueAtTime(2000, time + 0.4);
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.15, time + 0.1);
    gain.gain.linearRampToValueAtTime(0, time + 0.4);
    
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(signatureGain);
    
    noise.start(time);
  },
  
  // Undo: soft descending
  undo: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(400, time);
    osc.frequency.exponentialRampToValueAtTime(300, time + 0.15);
    
    gain.gain.setValueAtTime(0.2, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.15);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.15);
  },
  
  // Redo: soft ascending
  redo: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(300, time);
    osc.frequency.exponentialRampToValueAtTime(400, time + 0.15);
    
    gain.gain.setValueAtTime(0.2, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.15);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.15);
  },
  
  // Toggle on
  toggleOn: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 600;
    
    gain.gain.setValueAtTime(0.15, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.1);
  },
  
  // Toggle off
  toggleOff: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 400;
    
    gain.gain.setValueAtTime(0.15, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.1);
  },
  
  // Lock
  lock: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(500, time);
    osc.frequency.exponentialRampToValueAtTime(300, time + 0.15);
    
    gain.gain.setValueAtTime(0.18, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.15);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.15);
  },
  
  // Unlock
  unlock: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(300, time);
    osc.frequency.exponentialRampToValueAtTime(500, time + 0.15);
    
    gain.gain.setValueAtTime(0.18, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.15);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.15);
  },
  
  // Notification
  notification: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 523.25; // C5
    osc2.frequency.value = 659.25; // E5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.4);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc1.stop(time + 0.4);
    osc2.stop(time + 0.4);
  },
  
  // Error
  error: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.linearRampToValueAtTime(100, time + 0.2);
    
    gain.gain.setValueAtTime(0.25, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.2);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.2);
  },
  
  // Success
  success: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 523.25; // C5
    osc2.frequency.value = 783.99; // G5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.25, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.4);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc1.stop(time + 0.4);
    osc2.stop(time + 0.4);
  },
  
  // Palette open
  paletteOpen: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(300, time);
    osc.frequency.exponentialRampToValueAtTime(500, time + 0.15);
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.15, time + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.15);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.15);
  },
  
  // Palette select
  paletteSelect: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 700;
    
    gain.gain.setValueAtTime(0.1, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.05);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.05);
  },
  
  // Voice start
  voiceStart: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 400;
    
    gain.gain.setValueAtTime(0.15, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.1);
  },
  
  // Voice stop
  voiceStop: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 300;
    
    gain.gain.setValueAtTime(0.15, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.1);
  },
  
  // Update ready
  updateReady: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 392.0; // G4
    osc2.frequency.value = 493.88; // B4
    osc3.frequency.value = 587.33; // D5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.5);
    
    osc1.connect(gain);
    osc2.connect(gain);
    osc3.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc3.start(time + 0.1);
    osc1.stop(time + 0.5);
    osc2.stop(time + 0.5);
    osc3.stop(time + 0.5);
  },
  
  // Purchase success
  purchaseSuccess: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 523.25; // C5
    osc2.frequency.value = 659.25; // E5
    osc3.frequency.value = 783.99; // G5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.3, time + 0.2);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.8);
    
    osc1.connect(gain);
    osc2.connect(gain);
    osc3.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc3.start(time + 0.1);
    osc1.stop(time + 0.8);
    osc2.stop(time + 0.8);
    osc3.stop(time + 0.8);
  },
  
  // Ultra unlock: most celebratory
  ultraUnlock: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const osc4 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 392.0; // G4
    osc2.frequency.value = 493.88; // B4
    osc3.frequency.value = 587.33; // D5
    osc4.frequency.value = 783.99; // G5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.35, time + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 1.2);
    
    osc1.connect(gain);
    osc2.connect(gain);
    osc3.connect(gain);
    osc4.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc3.start(time + 0.1);
    osc4.start(time + 0.15);
    osc1.stop(time + 1.2);
    osc2.stop(time + 1.2);
    osc3.stop(time + 1.2);
    osc4.stop(time + 1.2);
  },
  
  // Presentation start
  presentationStart: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(300, time);
    osc.frequency.exponentialRampToValueAtTime(600, time + 0.3);
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.2, time + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.3);
  },
  
  // Presentation next
  presentationNext: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.value = 500;
    
    gain.gain.setValueAtTime(0.12, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.08);
    
    osc.connect(gain);
    gain.connect(interfaceGain);
    
    osc.start(time);
    osc.stop(time + 0.08);
  },
  
  // Sign in success
  signinSuccess: (ctx, time) => {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc1.frequency.value = 440.0; // A4
    osc2.frequency.value = 554.37; // C#5
    
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.25, time + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.5);
    
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(signatureGain);
    
    osc1.start(time);
    osc2.start(time + 0.05);
    osc1.stop(time + 0.5);
    osc2.stop(time + 0.5);
  },
  
  // Sign out
  signout: (ctx, time) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.frequency.setValueAtTime(400, time);
    osc.frequency.exponentialRampToValueAtTime(300, time + 0.2);
    
    gain.gain.setValueAtTime(0.18, time);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.2);
    
    osc.connect(gain);
    gain.connect(signatureGain);
    
    osc.start(time);
    osc.stop(time + 0.2);
  },
};

// Play a sound by name
export function play(name, options = {}) {
  if (isMuted) return;
  if (concurrentSounds >= MAX_CONCURRENT) return;
  
  const patch = Patches[name];
  if (!patch) {
    console.warn(`Sound patch not found: ${name}`);
    return;
  }
  
  if (!audioContext) {
    initAudio();
    if (!audioContext) return;
  }
  
  if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
  
  const time = audioContext.currentTime;
  const isSignature = options.signature !== false;
  
  concurrentSounds++;
  patch(audioContext, time);
  
  setTimeout(() => {
    concurrentSounds--;
  }, 1000);
}

// Set volumes
export function setInterfaceVolume(value) {
  interfaceVolume = Math.max(0, Math.min(1, value));
  if (interfaceGain) interfaceGain.gain.value = interfaceVolume;
}

export function setSignatureVolume(value) {
  signatureVolume = Math.max(0, Math.min(1, value));
  if (signatureGain) signatureGain.gain.value = signatureVolume;
}

export function setMasterVolume(value) {
  if (masterGain) masterGain.gain.value = Math.max(0, Math.min(1, value));
}

// Mute/unmute
export function mute() {
  isMuted = true;
}

export function unmute() {
  isMuted = false;
}

export function toggleMute() {
  isMuted = !isMuted;
}

// Get current state
export function getSoundState() {
  return {
    isInitialized,
    isMuted,
    interfaceVolume,
    signatureVolume,
    concurrentSounds,
  };
}

// Duck low-priority sounds when signature plays
function duckInterface(duration = 0.5) {
  if (!interfaceGain) return;
  const now = audioContext.currentTime;
  interfaceGain.gain.cancelScheduledValues(now);
  interfaceGain.gain.setValueAtTime(interfaceVolume * 0.3, now);
  interfaceGain.gain.linearRampToValueAtTime(interfaceVolume, now + duration);
}

// Lazy init on first user gesture
export function setupLazyInit() {
  ['click', 'keydown', 'touchstart'].forEach(event => {
    document.addEventListener(event, () => {
      if (!isInitialized) initAudio();
      resumeAudio();
    }, { once: true, capture: true });
  });
}

// Initialize
if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', setupLazyInit);
}

// Export for global access
if (typeof window !== 'undefined') {
  window.soundAPI = {
    play,
    setInterfaceVolume,
    setSignatureVolume,
    setMasterVolume,
    mute,
    unmute,
    toggleMute,
    getState: getSoundState,
  };
}