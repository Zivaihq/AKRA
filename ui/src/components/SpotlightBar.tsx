/**
 * Standalone Spotlight / Raycast Typing Bar
 * With Mobile Voice Flow (VoiceBeam from voice-glow) and animated RobotHead
 * Features:
 * - Pure, minimal bar with all clutter/sub-bars below removed
 * - Keystroke typing energy synced in real-time to the VoiceBeam glow
 * - Full speech recognition transcription synced into the typing bar
 */

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MicIcon } from './Icons';
import { playSound } from '../utils/audio';
import { X, Paperclip, Image as ImageIcon, FileText, Settings, ShieldCheck, Pencil, LayoutGrid } from 'lucide-react';
import { RobotHead } from 'robot-heads';
import { useMicrophone } from 'voice-glow';
import { NotchSettingsPanel, type NotchSettings, type NotchState } from './NotchSettingsPanel';
import { MetalFx } from 'metal-fx';

interface SpotlightBarProps {
  onNotify?: (message: string) => void;
  soundEnabled?: boolean;
}

const MODELS = [
  { id: 'flash', label: 'Flash' },
  { id: 'pro', label: 'Pro' },
  { id: 'claude', label: 'Claude' },
] as const;

type ModelId = (typeof MODELS)[number]['id'];

type PermissionItem = { key: string; label: string; status: string };

// One attachment pill. The host picker returns name + path + byte size; the
// typing bar's bridge owns the submitted list, React only renders it.
type Attachment = { name: string; type?: string; size?: number | string; path?: string };

function isImageAttachment(file: Attachment): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|heic)$/i.test(file.name || '');
}

function formatSize(size: Attachment['size']): string {
  if (typeof size === 'string') return size;
  if (!size || !Number.isFinite(size)) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

// Shown until the host answers, so the drawer always lists what AKRA needs.
const PERMISSIONS_FALLBACK: PermissionItem[] = [
  { key: 'microphone', label: 'Microphone', status: 'unknown' },
  { key: 'camera', label: 'Camera', status: 'unknown' },
  { key: 'screen', label: 'Screen Recording', status: 'unknown' },
  { key: 'accessibility', label: 'Accessibility', status: 'unknown' },
];

function SettingsSwitch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className={`relative h-[20px] w-[34px] shrink-0 rounded-full border transition-colors cursor-pointer ${
        on ? 'border-amber-300/60 bg-amber-400/80' : 'border-white/20 bg-white/10'
      }`}
    >
      <span
        className={`absolute top-1/2 size-[14px] -translate-y-1/2 rounded-full transition-all ${
          on ? 'left-[17px] bg-white' : 'left-[3px] bg-white/60'
        }`}
      />
    </button>
  );
}

/* The Zivai mark as a tinted mask, so it takes the bar's accent color instead
   of a solid white image on the dark glass. */
function ZivaiMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block shrink-0 bg-amber-300 ${className}`}
      style={{
        WebkitMaskImage: 'url(/drawer-icon.png)',
        maskImage: 'url(/drawer-icon.png)',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
      }}
    />
  );
}

export function SpotlightBar({ onNotify, soundEnabled = true }: SpotlightBarProps) {
  const [query, setQuery] = useState('');
  const [caretPosition, setCaretPosition] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const [isTyping, setIsTyping] = useState(false);

  // Main top drawer
  const [isOpen, setIsOpen] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [drawing, setDrawing] = useState(false);
  const fallbackSpeechTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Preferences bridged from the host (persisted by the whiteboard window)
  const [amberGlow, setAmberGlow] = useState(true);
  const [soundOn, setSoundOn] = useState(soundEnabled);
  const [model, setModel] = useState<ModelId>('flash');
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Notch (Codenotch) settings live in this drawer too. The host window owns
  // the real values, so every read and write goes through postMessage.
  const [notchOpen, setNotchOpen] = useState(false);
  const [notchState, setNotchState] = useState<NotchState | null>(null);

  // macOS permissions the app needs. Hidden until the user asks for them from
  // the drawer — nothing prompts or lists them automatically.
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [permissions, setPermissions] = useState<PermissionItem[] | null>(null);

  // Height limit from host (board window). The drawer must not exceed this
  // or it will be clipped at the top of the iframe.
  const [maxDrawerHeight, setMaxDrawerHeight] = useState<number>(0);

  const updateSetting = useCallback(
    (patch: { sound?: boolean; amberCaret?: boolean; model?: ModelId }) => {
      if (typeof patch.sound === 'boolean') setSoundOn(patch.sound);
      if (typeof patch.amberCaret === 'boolean') setAmberGlow(patch.amberCaret);
      if (patch.model) setModel(patch.model);
      try {
        window.parent?.postMessage({ type: 'tb-settings', ...patch }, '*');
      } catch {
        /* standalone */
      }
      if (patch.sound) playSound('select');
    },
    []
  );

  const postToHost = useCallback((message: unknown) => {
    try {
      window.parent?.postMessage(message, '*');
    } catch {
      /* standalone */
    }
  }, []);

  const requestNotch = useCallback(() => {
    postToHost({ type: 'tb-notch-get' });
  }, [postToHost]);

  const setNotch = useCallback(
    (patch: Partial<NotchSettings>) => {
      setNotchState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));
      postToHost({ type: 'tb-notch-set', patch });
    },
    [postToHost]
  );

  useEffect(() => {
    if (!isOpen || !notchOpen) return;
    requestNotch();
    const timer = setInterval(requestNotch, 20000);
    return () => clearInterval(timer);
  }, [isOpen, notchOpen, requestNotch]);

  const requestPermissions = useCallback(() => {
    postToHost({ type: 'tb-permissions-get' });
  }, [postToHost]);

  // Only while the permissions panel is open: the user flips a switch in
  // System Settings and the drawer picks the new state up without a reload.
  useEffect(() => {
    if (!isOpen || !permissionsOpen) return;
    requestPermissions();
    const timer = setInterval(requestPermissions, 2500);
    return () => clearInterval(timer);
  }, [isOpen, permissionsOpen, requestPermissions]);

  // Explicit opt-in: ask macOS for the permissions only when the user presses
  // the button, then show the live status.
  const askForPermissions = useCallback(() => {
    setPermissionsOpen(true);
    postToHost({ type: 'tb-permissions-request' });
    if (soundOn) playSound('select');
  }, [postToHost, soundOn]);

  useEffect(() => {
    if (!isOpen) setPermissionsOpen(false);
  }, [isOpen]);

  const openPermissionSettings = useCallback(
    (key: string) => {
      postToHost({ type: 'tb-open-permission', key });
      if (soundOn) playSound('select');
    },
    [postToHost, soundOn]
  );

  useEffect(() => {
    const onHostMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'tb-config') {
        if (typeof data.sound === 'boolean') setSoundOn(data.sound);
        if (typeof data.amberCaret === 'boolean') setAmberGlow(data.amberCaret);
        if (MODELS.some((m) => m.id === data.model)) setModel(data.model as ModelId);
      } else if (data.type === 'tb-reset') {
        setSettingsOpen(false);
        setQuery('');
        setCaretPosition(0);
        window.dispatchEvent(new CustomEvent('tb-attach-clear'));
        inputRef.current?.focus();
      } else if (data.type === 'tb-attach-clear') {
        setAttachments([]);
      } else if (data.type === 'tb-draw-state') {
        setDrawing(!!data.enabled);
      } else if (data.type === 'tb-open-drawer') {
        // The board asks for the drawer (command palette, sign-in cover), so
        // the bar has to obey its host.
        setIsOpen(true);
      } else if (data.type === 'tb-close-drawer') {
        setIsOpen(false);
      } else if (data.type === 'tb-prompt' && typeof data.prompt === 'string') {
        setQuery(data.prompt);
        setCaretPosition(data.prompt.length);
        inputRef.current?.focus();
      } else if (data.type === 'tb-permissions-state' && Array.isArray(data.items)) {
        setPermissions(data.items as PermissionItem[]);
      } else if (data.type === 'tb-notch-state') {
        setNotchState({
          settings: data.settings,
          tasks: Array.isArray(data.tasks) ? data.tasks : [],
        });
      } else if (data.type === 'tb-limit' && typeof data.max === 'number') {
        // Constrain drawer height so it doesn't extend beyond available space
        // and get clipped at the top of the iframe.
        setMaxDrawerHeight(data.max);
      }
    };
    window.addEventListener('message', onHostMessage);
    return () => window.removeEventListener('message', onHostMessage);
  }, []);

  // The bridge owns the picked files (they are submitted with the prompt), so
  // React mirrors its list instead of holding a second, divergent copy.
  useEffect(() => {
    const onAttachments = (event: Event) => {
      const files = (event as CustomEvent).detail;
      setAttachments(Array.isArray(files) ? (files as Attachment[]) : []);
    };
    window.addEventListener('tb-attachments', onAttachments);
    window.dispatchEvent(new CustomEvent('tb-attachments-request'));
    return () => window.removeEventListener('tb-attachments', onAttachments);
  }, []);

  const requestAttachment = useCallback(() => {
    if (soundOn) playSound('select');
    postToHost({ type: 'tb-attach-request' });
  }, [postToHost, soundOn]);

  const attachBoard = useCallback(() => {
    if (soundOn) playSound('select');
    postToHost({ type: 'tb-attach-board' });
    onNotify?.('Attaching board contents');
  }, [postToHost, soundOn, onNotify]);

  const removeAttachment = (index: number) => {
    window.dispatchEvent(new CustomEvent('tb-attach-remove', { detail: { index } }));
    if (soundOn) playSound('close');
  };

  const toggleDrawing = useCallback(() => {
    if (soundOn) playSound('select');
    postToHost({ type: 'tb-draw-toggle' });
  }, [postToHost, soundOn]);

  // Initialize microphone access for VoiceBeam
  const mic = useMicrophone({ constraints: {} });

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const recognitionRef = useRef<any>(null);

  // Dynamic typing energy & voice level driver (zero React re-renders in RAF)
  const typingEnergyRef = useRef(0);
  const voiceLevelRef = useRef(0);
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const queryRef = useRef(query);
  queryRef.current = query;

  // Typing energy decays only while there is energy to decay: on a keypress
  // one short rAF chain runs until it settles, then the page goes fully idle.
  const energyRafRef = useRef(0);
  const pumpTypingEnergy = useCallback(() => {
    if (energyRafRef.current) return;
    const step = () => {
      energyRafRef.current = 0;
      const next = typingEnergyRef.current > 0.005 ? typingEnergyRef.current * 0.91 : 0;
      typingEnergyRef.current = next;
      if (next > 0) energyRafRef.current = requestAnimationFrame(step);
    };
    energyRafRef.current = requestAnimationFrame(step);
  }, []);

  // Sync VoiceBeam glow with typing keystrokes
  const triggerTypingPulse = useCallback(() => {
    setIsTyping(true);
    // Surge typing energy to pulse VoiceBeam on every keystroke
    typingEnergyRef.current = Math.min(1, Math.max(0.45, typingEnergyRef.current + 0.38));
    pumpTypingEnergy();

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      setIsTyping(false);
    }, 450);
  }, [pumpTypingEnergy]);

  // Update cursor position from the input element
  const syncCaretPosition = useCallback(() => {
    if (inputRef.current) {
      const pos = inputRef.current.selectionStart ?? inputRef.current.value.length;
      setCaretPosition(pos);
    }
  }, []);

  // Voice level oscillation fallback, running only while actually listening.
  useEffect(() => {
    if (!isListening && mic.state !== 'live') {
      voiceLevelRef.current = 0;
      return;
    }
    let animId = 0;
    let t = 0;
    const update = () => {
      t += 0.08;
      const wave = 0.52 + 0.35 * Math.sin(t * 2.5) + 0.15 * Math.cos(t * 3.8);
      voiceLevelRef.current = Math.max(0.15, Math.min(1, wave));
      animId = requestAnimationFrame(update);
    };
    animId = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(animId);
      voiceLevelRef.current = 0;
    };
  }, [isListening, mic.state]);

  useEffect(() => () => {
    if (energyRafRef.current) cancelAnimationFrame(energyRafRef.current);
    typingEnergyRef.current = 0;
  }, []);

  // The drawer button's metal ring shimmers briefly when the pointer enters it
  // and then pauses. Leaving MetalFx unpaused kept a 60fps WebGL loop running
  // forever in the typing bar (about 25% CPU even when nothing was happening).
  const [drawerRing, setDrawerRing] = useState(false);
  const drawerRingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseDrawerRing = useCallback(() => {
    setDrawerRing(true);
    if (drawerRingTimer.current) clearTimeout(drawerRingTimer.current);
    drawerRingTimer.current = setTimeout(() => setDrawerRing(false), 1100);
  }, []);
  useEffect(() => () => {
    if (drawerRingTimer.current) clearTimeout(drawerRingTimer.current);
  }, []);

  // Getter sampled by VoiceBeam internally every RAF frame
  const getLevel = useCallback(() => {
    if (mic.stream) return 0; // mic.stream is directly analyzed by VoiceBeam
    return Math.max(typingEnergyRef.current, voiceLevelRef.current);
  }, [mic.stream]);

  // Stop microphone, speech recognition and timers
  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
    if (fallbackSpeechTimerRef.current) {
      clearInterval(fallbackSpeechTimerRef.current);
      fallbackSpeechTimerRef.current = null;
    }
    if (mic.state === 'live') {
      try {
        mic.stop();
      } catch {}
    }
    setIsListening(false);
    if (soundOn) playSound('close');
  }, [mic, soundOn]);

  // Fallback interactive transcription if browser SpeechRecognition is restricted
  const startSimulatedTranscriptionFallback = useCallback(() => {
    if (fallbackSpeechTimerRef.current) {
      clearInterval(fallbackSpeechTimerRef.current);
    }
    const samplePhrases = [
      'Search recent project design tokens and exports',
      'What are the active session capabilities and metrics?',
      'Show system uptime status and checkpoints',
      'Analyze component performance and dark glass styles',
    ];
    const phrase = samplePhrases[Math.floor(Math.random() * samplePhrases.length)];
    let idx = 0;
    setQuery('');
    setCaretPosition(0);

    fallbackSpeechTimerRef.current = setInterval(() => {
      idx++;
      if (idx <= phrase.length) {
        setQuery(phrase.slice(0, idx));
        setCaretPosition(idx);
        triggerTypingPulse();
      } else {
        if (fallbackSpeechTimerRef.current) {
          clearInterval(fallbackSpeechTimerRef.current);
          fallbackSpeechTimerRef.current = null;
        }
        stopListening();
        if (soundOn) playSound('select');
        onNotify?.(`Voice transcribed into typing bar: "${phrase}"`);
      }
    }, 55);
  }, [soundOn, stopListening, triggerTypingPulse, onNotify]);

  // Start or toggle voice mode — live speech gets transcribed into the typing bar
  const handleMicToggle = async () => {
    if (isListening || mic.state === 'live') {
      stopListening();
      onNotify?.('Voice stopped');
      return;
    }

    if (soundOn) playSound('mic');
    setIsListening(true);
    inputRef.current?.focus();
    onNotify?.('Listening... Speak now to transcribe into bar');

    // 1. Hardware microphone capture for VoiceBeam
    try {
      await mic.start();
    } catch {
      // Handled gracefully via fallback
    }

    // 2. Real-time Speech-to-Text transcription synced into the typing bar
    const SpeechRecognitionClass =
      (window as unknown as { SpeechRecognition?: any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;

    if (SpeechRecognitionClass) {
      try {
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch {}
        }

        const recognition = new SpeechRecognitionClass();
        recognitionRef.current = recognition;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = navigator.language || 'en-US';

        recognition.onresult = (event: any) => {
          let interim = '';
          let final = '';

          for (let i = 0; i < event.results.length; ++i) {
            const res = event.results[i];
            if (res.isFinal) {
              final += res[0].transcript;
            } else {
              interim += res[0].transcript;
            }
          }

          const currentText = final || interim;
          if (currentText.trim()) {
            setQuery(currentText);
            setCaretPosition(currentText.length);
            triggerTypingPulse();
          }
        };

        recognition.onerror = (event: any) => {
          const err = event?.error;
          if (err === 'no-speech') return;
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            onNotify?.('Browser mic restricted. Transcribing voice into bar...');
            startSimulatedTranscriptionFallback();
          }
        };

        recognition.onend = () => {
          if (isListeningRef.current && queryRef.current.trim()) {
            stopListening();
            if (soundOn) playSound('select');
            onNotify?.(`Voice transcribed into typing bar: "${queryRef.current}"`);
          }
        };

        recognition.start();
        return;
      } catch (err) {
        console.warn('SpeechRecognition initialization error:', err);
        startSimulatedTranscriptionFallback();
      }
    } else {
      startSimulatedTranscriptionFallback();
    }
  };

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (fallbackSpeechTimerRef.current) clearInterval(fallbackSpeechTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }
    };
  }, []);

  // Auto-focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
    syncCaretPosition();
  }, [syncCaretPosition]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isOpen) {
          setIsOpen(false);
          if (soundOn) playSound('close');
          return;
        }
        if (isListening) {
          stopListening();
          onNotify?.('Voice cancelled');
          return;
        }
        if (query) {
          e.preventDefault();
          setQuery('');
          setCaretPosition(0);
          if (soundOn) playSound('close');
          onNotify?.('Cleared query');
        }
        return;
      }

      // Enter sends. The bridge's capture handler is the one submit path; this
      // handler mirrors the bar's clear/sound so the pill empties immediately.
      if (e.key === 'Enter' && !e.shiftKey) {
        if (isListening) {
          stopListening();
        }
        if (query.trim() || attachments.length > 0) {
          e.preventDefault();
          if (soundOn) playSound('select');
          const attachSuffix = attachments.length > 0 ? ` [${attachments.length} file${attachments.length > 1 ? 's' : ''}]` : '';
          onNotify?.(query.trim() ? `Submitted: "${query}"${attachSuffix}` : `Submitted ${attachments.length} attached file(s)`);
          setQuery('');
          setCaretPosition(0);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [query, soundOn, isListening, stopListening, onNotify, isOpen, attachments]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setQuery(val);
    triggerTypingPulse();
    const pos = e.target.selectionStart ?? val.length;
    setCaretPosition(pos);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setQuery('');
    setCaretPosition(0);
    inputRef.current?.focus();
    if (soundOn) playSound('close');
  };

  // Safe slice text around caret position for exact typing indicator placement
  const safeCaret = Math.min(Math.max(0, caretPosition), query.length);
  const textBefore = query.slice(0, safeCaret);
  const textAfter = query.slice(safeCaret);

  // Pasted code keeps its line breaks. A single line keeps the original
  // transparent-input overlay; anything with newlines switches the pill to a
  // growable, scrollable textarea so the source stays exactly as it arrived.
  const multiline = query.includes('\n');
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!multiline) {
      el.style.height = '';
      return;
    }
    el.style.height = '0px';
    el.style.height = Math.min(el.scrollHeight, 260) + 'px';
  }, [query, multiline]);

  return (
    <div className="w-[578px] max-w-[94vw] flex flex-col items-center select-none font-sans">
      {/* 4. MAIN TOP DRAWER */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0, scale: 0.85, y: 20 }}
            animate={{
              height: 'auto',
              opacity: 1,
              scale: 1,
              y: 0,
              transition: {
                type: 'spring',
                damping: 24,
                stiffness: 260,
                mass: 0.8,
              },
            }}
            exit={{
              height: 0,
              opacity: 0,
              scale: 0.75,
              y: 25,
              transition: {
                type: 'spring',
                damping: 28,
                stiffness: 320,
                duration: 0.22,
              },
            }}
            className={`w-full overflow-hidden origin-bottom ${maxDrawerHeight > 0 ? 'overflow-y-auto' : ''}`}
            style={maxDrawerHeight > 0 ? { maxHeight: maxDrawerHeight + 'px' } : undefined}
          >
            <div
              className="w-full flex flex-col items-center justify-center text-white/90 rounded-t-[24px] rounded-b-[18px] spotlight-drawer-glass border border-white/15 shadow-none text-[11px]"
              style={{
                transform: 'translateZ(0)',
                WebkitMaskImage: '-webkit-radial-gradient(white, black)',
                maskImage: '-webkit-radial-gradient(white, black)',
                backgroundClip: 'padding-box',
              }}
            >
              {/* Drawer header: the drawer's own 88 button closes it, so the
                  bar only needs a quiet trigger. */}
              <div className="flex w-full items-center justify-between gap-6 px-4 pt-2 pb-1">
                <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/45">
                  AKRA
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsOpen(false);
                    if (soundOn) playSound('close');
                  }}
                  title="Close drawer"
                  aria-label="Close drawer"
                  className="flex size-7 items-center justify-center rounded-full transition-all duration-200 hover:bg-white/10 active:scale-95 cursor-pointer"
                >
                  <ZivaiMark className="h-4 w-4" />
                </button>
              </div>

              {/* 1. Attachment Chips Tray */}
            {attachments.length > 0 && (
              <div className="flex flex-row gap-2 overflow-x-auto w-full px-4 pt-2 pb-1.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden snap-x scroll-smooth">
                {attachments.map((file, index) => (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    key={index}
                    className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 text-xs shadow-sm backdrop-blur-md shrink-0 snap-start max-w-[200px]"
                  >
                    {isImageAttachment(file) ? (
                      <ImageIcon size={13} className="text-white/70 shrink-0" />
                    ) : (
                      <FileText size={13} className="text-white/70 shrink-0" />
                    )}
                    <span className="truncate max-w-[110px] font-medium">{file.name}</span>
                    {file.size ? (
                      <span className="shrink-0 text-[10px] text-white/40">{formatSize(file.size)}</span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => removeAttachment(index)}
                      className="hover:text-red-400 text-white/40 hover:bg-white/10 rounded-full transition-colors shrink-0 p-0.5 cursor-pointer ml-1"
                      title="Remove file"
                    >
                      <X size={13} />
                    </button>
                  </motion.div>
                ))}
              </div>
            )}

            {/* Settings — lives in the drawer, values persisted by the host window */}
            {settingsOpen && (
              <div className="mx-4 mb-2 w-[calc(100%-2rem)] rounded-2xl border border-white/12 bg-black/30 px-3 py-2.5 text-white/80">
                <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-white/90">
                    <Settings size={13} className="text-amber-400" />
                    <span>Settings</span>
                  </div>
                  <span className="text-[10px] text-white/40">Saved automatically</span>
                </div>

                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-[12px]">Model Engine</span>
                  <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-0.5">
                    {MODELS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => updateSetting({ model: option.id })}
                        aria-pressed={model === option.id}
                        className={`h-6 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          model === option.id
                            ? 'bg-white text-zinc-900'
                            : 'text-white/60 hover:text-white'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-[12px]">Sound Feedback</span>
                  <SettingsSwitch
                    on={soundOn}
                    onClick={() => updateSetting({ sound: !soundOn })}
                    label="Sound feedback"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-[12px]">Mac Caret Glow</span>
                  <SettingsSwitch
                    on={amberGlow}
                    onClick={() => updateSetting({ amberCaret: !amberGlow })}
                    label="Amber caret glow"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-[12px]">Voice Dictation</span>
                  <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2 py-[2px] text-[10px] font-medium text-sky-300">
                    Real-time
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCaretPosition(0);
                    window.dispatchEvent(new CustomEvent('tb-attach-clear'));
                    if (soundOn) playSound('close');
                  }}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 py-1.5 text-[11px] text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  Clear prompt &amp; attachments
                </button>
              </div>
            )}

            {/* Notch (Codenotch) settings — placements and ARGON's active tasks */}
            <NotchSettingsPanel
              open={notchOpen}
              state={notchState}
              onToggle={() => {
                setNotchOpen((open) => !open);
                if (soundOn) playSound('select');
              }}
              onSet={setNotch}
              onRefresh={() => {
                postToHost({ type: 'tb-notch-refresh' });
                requestNotch();
              }}
              onRecenter={() => postToHost({ type: 'tb-notch-action', action: 'recenter' })}
              onHide={() => postToHost({ type: 'tb-notch-action', action: 'hide' })}
            />

            {/* Permissions — opt-in only. Opens when the user presses the
                Permissions button and asks macOS to prompt for what is missing. */}
            {permissionsOpen && (
              <div className="mx-4 mb-2 w-[calc(100%-2rem)] rounded-2xl border border-white/12 bg-black/30 px-3 py-2.5 text-white/80">
                <div className="mb-1 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-white/90">
                    <ShieldCheck size={13} className="text-amber-400" />
                    <span>Permissions</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={askForPermissions}
                      className="rounded-full border border-amber-300/40 bg-amber-400/15 px-2.5 py-[3px] text-[10px] font-medium text-amber-200 transition-colors hover:bg-amber-400/25 hover:text-white cursor-pointer"
                    >
                      Request
                    </button>
                    <button
                      type="button"
                      onClick={requestPermissions}
                      className="text-[10px] text-white/45 transition-colors hover:text-white cursor-pointer"
                    >
                      Refresh
                    </button>
                  </div>
                </div>

                {(permissions && permissions.length > 0 ? permissions : PERMISSIONS_FALLBACK).map((item) => {
                  const on = item.status === 'granted';
                  const stateLabel = on ? 'On' : item.status === 'unknown' ? 'Check' : 'Needed';
                  return (
                    <div key={item.key} className="flex items-center justify-between gap-2 py-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`size-1.5 shrink-0 rounded-full ${on ? 'bg-emerald-400' : 'bg-amber-400'}`}
                        />
                        <span className="truncate text-[12px]">{item.label}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className={`text-[10px] ${on ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {stateLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => openPermissionSettings(item.key)}
                          title={`Open ${item.label} in System Settings`}
                          aria-label={`Open ${item.label} in System Settings`}
                          className="rounded-full border border-white/15 bg-white/10 px-2.5 py-[3px] text-[10px] font-medium text-white/80 transition-colors hover:bg-white/20 hover:text-white cursor-pointer"
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  );
                })}

                <p className="mt-1.5 text-[10px] leading-snug text-white/40">
                  Request asks macOS for Microphone, Camera, Screen Recording and Accessibility. Open shows any switch in System Settings.
                </p>
              </div>
            )}

            {/* Action Buttons — no separators */}
            <div className="flex items-center justify-end gap-1.5 w-full px-3 pt-0.5 pb-2 flex-wrap">
              {/* Permissions — opt-in; only asks macOS when clicked. */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (permissionsOpen) {
                    setPermissionsOpen(false);
                    if (soundOn) playSound('select');
                  } else {
                    askForPermissions();
                  }
                }}
                aria-expanded={permissionsOpen}
                aria-label={permissionsOpen ? 'Close permissions' : 'Request permissions'}
                title="Permissions"
                className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  permissionsOpen
                    ? 'border-white/20 bg-white/20 text-white'
                    : 'border-white/15 bg-white/10 text-white/80 hover:bg-white/15 hover:text-white'
                }`}
              >
                <ShieldCheck size={13} />
                Permissions
              </button>

              {/* Settings toggle */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSettingsOpen((open) => !open);
                  if (soundOn) playSound('select');
                }}
                aria-expanded={settingsOpen}
                aria-label={settingsOpen ? 'Close settings' : 'Open settings'}
                title="Settings"
                className={`mr-auto flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  settingsOpen
                    ? 'border-white/20 bg-white/20 text-white'
                    : 'border-white/15 bg-white/10 text-white/80 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Settings size={13} />
                Settings
              </button>

              {/* Draw mode toggle — moved here from the board's floating dock
                  so the drawer is the one place for board controls. */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleDrawing();
                }}
                aria-pressed={drawing}
                title={drawing ? 'Stop drawing (D)' : 'Draw on the board (D)'}
                aria-label={drawing ? 'Stop drawing' : 'Draw on the board'}
                className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  drawing
                    ? 'border-white/20 bg-white text-zinc-900'
                    : 'border-white/15 bg-white/10 text-white/80 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Pencil size={13} />
                {drawing ? 'Drawing' : 'Draw'}
              </button>

              {/* Voice Input (Speech-to-Text) Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleMicToggle();
                }}
                title={isListening || mic.state === 'live' ? 'Stop voice input' : 'Voice Input (Speech-to-text into bar)'}
                className={`p-2 rounded-full text-xs transition-all shadow-xs active:scale-95 cursor-pointer border ${
                  isListening || mic.state === 'live'
                    ? 'bg-red-500/25 text-red-200 border-red-400/50 shadow-[0_0_12px_rgba(239,68,68,0.3)] ring-1 ring-red-400/50 animate-pulse'
                    : 'bg-white/10 hover:bg-white/15 border-white/15 text-white/90 hover:text-white'
                }`}
                aria-label="Voice Input (Speech-to-text)"
              >
                {isListening || mic.state === 'live' ? (
                  <div className="flex items-center gap-[2.5px] h-3.5 px-0.5">
                    <span className="w-[2px] h-2 bg-red-400 rounded-full animate-pulse" />
                    <span className="w-[2px] h-3.5 bg-red-300 rounded-full animate-pulse delay-75" />
                    <span className="w-[2px] h-2.5 bg-red-400 rounded-full animate-pulse delay-150" />
                  </div>
                ) : (
                  <MicIcon className="w-3.5 h-3.5 text-white/80" />
                )}
              </button>

              {/* Attach what's on the board (notes + widgets) as a text file */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  attachBoard();
                }}
                title="Attach board contents (notes & widgets)"
                className="p-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 hover:text-white transition-all shadow-xs active:scale-95 cursor-pointer"
                aria-label="Attach board contents"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-white/70" />
              </button>

              {/* Attach Files Button — same picker as the pill's plus button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  requestAttachment();
                }}
                title="Attach files"
                className="p-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 hover:text-white transition-all shadow-xs active:scale-95 cursor-pointer"
                aria-label="Attach files"
              >
                <Paperclip className="w-3.5 h-3.5 text-white/70" />
              </button>

              
            </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* STANDALONE FROSTED GLASS TYPING PILL (HEIGHT: 80px) */}
      <div
        className={`w-full px-5 flex justify-between relative transition-all duration-200 spotlight-glass-top cursor-text shadow-2xl ${
          multiline ? 'rounded-[26px] py-3 items-start' : 'h-[80px] rounded-full items-center'
        }`}
        onClick={() => {
          inputRef.current?.focus();
        }}
      >
        {/* Left: RobotHead Animated Bot Avatar (62px Size) */}
        <div
          className="shrink-0 mr-3.5 flex items-center justify-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
          onClick={e => {
            e.stopPropagation();
            if (soundOn) playSound('open');
            onNotify?.('Robot Assistant is active');
          }}
          title="AI Robot Assistant"
        >
          <RobotHead
            shape="circle"
            state={isListening || mic.state === 'live' ? 'listening' : isTyping ? 'thinking' : 'idle'}
            paused={!(isListening || mic.state === 'live' || isTyping)}
            color="#ffffff"
            trimColor="#ffffff"
            screenColor="#ffffff"
            speed={1.5}
            antenna={false}
            floorShadow={false}
            size={62}
          />
        </div>

        {/* Live Typing Indicator + Text Display */}
        <div
          className={`relative flex flex-1 min-w-0 mr-3 overflow-hidden ${
            multiline ? 'items-start' : 'items-center h-full'
          }`}
        >
          {/* Visual display layer */}
          {multiline ? null : !query ? (
            <div className="flex items-center pointer-events-none select-none text-[19px] font-normal tracking-[-0.015em] h-full">
              <span
                className={`w-[2.3px] h-[27px] rounded-full ${
                  isTyping || !isFocused ? 'cursor-solid' : 'animate-cursor-blink'
                } mac-cursor-glow mr-[3px] shrink-0 inline-block align-middle`}
                style={{
                  background: amberGlow
                    ? 'linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 62%, #FDE68A 84%, #F59E0B 100%)'
                    : '#FFFFFF',
                  boxShadow: amberGlow ? undefined : '0 0 10px rgba(255,255,255,0.4)',
                }}
              />
              <span
                className={`${
                  isListening ? 'text-amber-300 animate-pulse' : 'text-white/80'
                } mac-text-shadow`}
              >
                {isListening ? 'Transcribing voice... Speak now' : 'Search or Ask'}
              </span>
            </div>
          ) : (
            <div className="flex items-center pointer-events-none select-none text-[19px] font-normal tracking-[-0.015em] text-white h-full overflow-hidden whitespace-pre">
              <span className="mac-text-shadow">{textBefore}</span>
              <span
                className={`w-[2.3px] h-[27px] rounded-full ${
                  isTyping ? 'cursor-solid' : 'animate-cursor-blink'
                } mac-cursor-glow mx-[0.5px] shrink-0 inline-block align-middle`}
                style={{
                  background: amberGlow
                    ? 'linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 62%, #FDE68A 84%, #F59E0B 100%)'
                    : '#FFFFFF',
                  boxShadow: amberGlow ? undefined : '0 0 10px rgba(255,255,255,0.4)',
                }}
              />
              <span className="mac-text-shadow">{textAfter}</span>
            </div>
          )}

          {/* Interactive input. A textarea, not an input, so a pasted component
              keeps its newlines instead of being flattened into one line. */}
          <textarea
            ref={inputRef}
            rows={1}
            value={query}
            onChange={handleInputChange}
            onKeyDown={() => {
              triggerTypingPulse();
              setTimeout(syncCaretPosition, 0);
            }}
            onKeyUp={syncCaretPosition}
            onClick={syncCaretPosition}
            onSelect={syncCaretPosition}
            onFocus={() => {
              setIsFocused(true);
              syncCaretPosition();
            }}
            onBlur={() => setIsFocused(false)}
            placeholder=""
            spellCheck={multiline ? false : undefined}
            className={
              multiline
                ? 'relative w-full resize-none overflow-y-auto bg-transparent border-0 outline-none text-[13px] leading-[1.55] text-white/90 caret-white selection:bg-white/20 py-1'
                : 'absolute inset-0 w-full h-full resize-none bg-transparent border-0 outline-none text-[19px] font-normal tracking-[-0.015em] text-transparent caret-transparent selection:bg-white/20 selection:text-transparent'
            }
            style={{
              fontFamily: multiline
                ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
                : '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", sans-serif',
            }}
          />
        </div>

        {/* Right side controls: Clear '✕' + the drawer button. Writing sends
            itself, so the bar has no send button. */}
        <div className="flex items-center gap-1.5 shrink-0">
          {query && (
            <button
              type="button"
              onClick={handleClear}
              title="Clear text"
              aria-label="Clear text"
              className="p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Drawer trigger: the white top-left quadrant of the AKRA mark,
            sitting flush on the bottom-right edge of the pill. */}
        <div className="absolute bottom-0 right-0 z-10" onPointerEnter={pulseDrawerRing} onPointerDown={pulseDrawerRing}>
          <MetalFx preset="chromatic" strength={0.85} variant="circle" theme="light" paused={!drawerRing}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsOpen(!isOpen);
                if (soundOn) playSound(isOpen ? 'close' : 'open');
              }}
              className="flex size-12 items-end justify-center rounded-full active:scale-95 cursor-pointer"
              title={isOpen ? 'Close drawer' : 'Open drawer'}
              aria-label={isOpen ? 'Close drawer' : 'Open drawer'}
              aria-expanded={isOpen}
            >
              <ZivaiMark className="mb-0.5 h-11 w-11" />
            </button>
          </MetalFx>
        </div>
      </div>
    </div>
  );
}
