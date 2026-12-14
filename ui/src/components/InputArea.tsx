import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Paperclip,
  Image as ImageIcon,
  FileText,
  X,
  Upload,
  Clock,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { playSound } from '../utils/audio';
import { StatusBar } from './ui/status-bar';
import type { StatusBarData } from './ui/status-bar-utils/status.types';

export interface FileAttachment {
  name: string;
  type: string;
  size: string;
  file?: File;
}

export interface InputAreaProps {
  onSend?: (text: string, attachments?: FileAttachment[]) => void;
  onNotify?: (message: string) => void;
  soundEnabled?: boolean;
  placeholder?: string;
}

const sampleTimelineMessages: Array<{ sender: 'ai' | 'user'; text: string }> = [
  { sender: 'user', text: "Initialize voice agent with live transcription" },
  { sender: 'ai', text: "Voice pipeline active. Ambient filter engaged." },
  { sender: 'user', text: "Switch background theme to macOS aurora glass" },
  { sender: 'ai', text: "Applied macOS aurora gradient with 50px blur." },
  { sender: 'user', text: "Check timeline checkpoints and system status" },
  { sender: 'ai', text: "34 operational checkpoints indexed and verified." },
  { sender: 'user', text: "Run audio energy analysis on microphone stream" },
  { sender: 'ai', text: "Microphone RMS peak stable at -18dB." },
  { sender: 'user', text: "Review token context window and parameters" },
  { sender: 'ai', text: "Context utilization at 14.2% across active session." },
  { sender: 'user', text: "Refine spotlight bar typography and layout" },
  { sender: 'ai', text: "Updated drawer actions to vertical stack without separators." },
  { sender: 'user', text: "Test voice call session with animated robot head" },
  { sender: 'ai', text: "Live voice session connected with synchronized mouth energy." },
  { sender: 'user', text: "Inspect checkpoint timeline history" },
  { sender: 'ai', text: "Timeline history scrubber rendered with hover previews." },
  { sender: 'user', text: "Optimize hover card size and reduce clutter" },
  { sender: 'ai', text: "Hover card streamlined to show date, time, and message." },
];

function generateTimelineData(): StatusBarData[] {
  const days = 34;
  const today = new Date();

  return Array.from({ length: days }, (_, i) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (days - 1 - i));
    const day = date.toISOString().slice(0, 10);
    const isToday = i === days - 1;
    const msg = sampleTimelineMessages[i % sampleTimelineMessages.length];

    if (i === 10) {
      return {
        day,
        timeRange: "09:00 AM – 07:15 PM (10h 15m)",
        bar: [
          { status: "degraded" as const, height: 100 },
        ],
        card: [],
        events: [],
        message: {
          sender: "ai",
          text: "Session checkpoint: VoiceBeam calibrated and active.",
        },
      };
    }

    if (i === 22) {
      return {
        day,
        timeRange: "08:45 AM – 05:45 PM (9h 00m)",
        bar: [
          { status: "degraded" as const, height: 100 },
        ],
        card: [],
        events: [],
        message: {
          sender: "user",
          text: "Synced telemetry checkpoint and reviewed token metrics.",
        },
      };
    }

    const startH = 8 + (i % 3);
    const endH = 17 + (i % 3);
    const timeRange = isToday
      ? "08:30 AM – Present (Active Session)"
      : `${String(startH).padStart(2, '0')}:00 – ${String(endH).padStart(2, '0')}:30 (${endH - startH}h 30m)`;

    return {
      day,
      timeRange,
      bar: [{ status: "success" as const, height: 100 }],
      card: [],
      events: [],
      message: {
        sender: msg.sender,
        text: msg.text,
      },
    };
  });
}

export function InputArea({
  onSend,
  onNotify,
  soundEnabled = true,
  placeholder = 'Ask anything or upload files...',
}: InputAreaProps) {
  // 1. The App's Native Drawer state
  const [isOpen, setIsOpen] = useState(false); // Controls the main top drawer
  const [isTimelineOpen, setIsTimelineOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [input, setInput] = useState('');

  // Settings sub-states
  const [selectedModel, setSelectedModel] = useState<'flash' | 'pro' | 'claude'>('flash');
  const [amberGlow, setAmberGlow] = useState(true);
  const [audioFeedback, setAudioFeedback] = useState(soundEnabled);

  const timelineData = useMemo(() => generateTimelineData(), []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Close drawer on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
        if (soundEnabled) playSound('close');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, soundEnabled]);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const newFiles: FileAttachment[] = Array.from(files).map((f) => ({
      name: f.name,
      type: f.type,
      size: (f.size / 1024).toFixed(1) + ' KB',
      file: f,
    }));
    setAttachments((prev) => [...prev, ...newFiles]);
    if (soundEnabled) playSound('select');
    onNotify?.(`Attached ${newFiles.length} file${newFiles.length > 1 ? 's' : ''}`);
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
    if (soundEnabled) playSound('close');
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() && attachments.length === 0) return;
    onSend?.(input, attachments);
    onNotify?.(input ? `Sent: "${input}"` : 'Sent files');
    setInput('');
    setAttachments([]);
    if (soundEnabled) playSound('select');
  };

  return (
    <div className="w-full max-w-[620px] mx-auto flex flex-col items-center select-none font-sans">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Expandable Capsule Container matching dark glass typing bar */}
      <div className="w-full rounded-[32px] spotlight-glass-top border border-white/15 overflow-hidden transition-all duration-300 text-white/90">
        {/* Top Drawer - Houses Attachments, Timeline, Settings, and Files Upload Button */}
        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 220 }}
              className="flex flex-col items-center justify-center text-white/90"
            >
              {/* Attachment Chips Tray */}
              {attachments.length > 0 && (
                <div className="flex flex-row gap-2 overflow-x-auto w-full px-5 pt-4 pb-2 no-scrollbar snap-x scroll-smooth">
                  {attachments.map((file, index) => (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      key={index}
                      className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 text-xs shadow-sm backdrop-blur-md shrink-0 snap-start max-w-[200px]"
                    >
                      {file.type.startsWith('image/') ? (
                        <ImageIcon size={13} className="text-white/70 shrink-0" />
                      ) : (
                        <FileText size={13} className="text-white/70 shrink-0" />
                      )}
                      <span className="truncate max-w-[110px] font-medium">{file.name}</span>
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

              {/* Timeline Sub-drawer */}
              <AnimatePresence>
                {isTimelineOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="w-full px-5 py-3 flex flex-col overflow-hidden"
                  >
                    <div className="p-2 rounded-2xl bg-black/40 border border-white/10 shadow-inner">
                      <StatusBar data={timelineData} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Settings Sub-drawer */}
              <AnimatePresence>
                {isSettingsOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="w-full px-5 py-3.5 flex flex-col gap-3 overflow-hidden text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Model Selector */}
                      <div className="p-3 rounded-2xl bg-black/35 border border-white/10 flex flex-col gap-2">
                        <span className="text-[11px] font-medium text-white/70">Intelligence Model</span>
                        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-white/5 border border-white/10">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedModel('flash');
                              if (soundEnabled) playSound('select');
                              onNotify?.('Switched to Gemini 2.5 Flash');
                            }}
                            className={`py-1.5 px-2 rounded-lg text-center transition-all cursor-pointer ${
                              selectedModel === 'flash'
                                ? 'bg-white text-zinc-950 font-semibold shadow-xs'
                                : 'text-white/70 hover:text-white'
                            }`}
                          >
                            Flash
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedModel('pro');
                              if (soundEnabled) playSound('select');
                              onNotify?.('Switched to Gemini 2.5 Pro');
                            }}
                            className={`py-1.5 px-2 rounded-lg text-center transition-all cursor-pointer ${
                              selectedModel === 'pro'
                                ? 'bg-white text-zinc-950 font-semibold shadow-xs'
                                : 'text-white/70 hover:text-white'
                            }`}
                          >
                            Pro
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedModel('claude');
                              if (soundEnabled) playSound('select');
                              onNotify?.('Switched to Claude 3.7');
                            }}
                            className={`py-1.5 px-2 rounded-lg text-center transition-all cursor-pointer ${
                              selectedModel === 'claude'
                                ? 'bg-white text-zinc-950 font-semibold shadow-xs'
                                : 'text-white/70 hover:text-white'
                            }`}
                          >
                            Claude
                          </button>
                        </div>
                      </div>

                      {/* Sound Effects */}
                      <div className="p-3 rounded-2xl bg-black/35 border border-white/10 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-[11px] font-medium text-white/90">Sound Effects</span>
                          <span className="text-[10px] text-white/50">Mechanical audio feedback</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !audioFeedback;
                            setAudioFeedback(next);
                            if (next) playSound('select');
                            onNotify?.(next ? 'Sound effects enabled' : 'Sound muted');
                          }}
                          className={`p-2 rounded-full border transition-all cursor-pointer ${
                            audioFeedback
                              ? 'bg-white/20 text-white border-white/40'
                              : 'bg-white/5 text-white/40 border-white/10'
                          }`}
                        >
                          {audioFeedback ? <Volume2 size={16} /> : <VolumeX size={16} />}
                        </button>
                      </div>

                      {/* Caret Glow */}
                      <div className="p-3 rounded-2xl bg-black/35 border border-white/10 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-[11px] font-medium text-white/90">Caret Glow</span>
                          <span className="text-[10px] text-white/50">Typing bar cursor effect</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAmberGlow(!amberGlow);
                            if (soundEnabled) playSound('select');
                            onNotify?.(!amberGlow ? 'Caret glow active' : 'Standard cursor mode');
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                            amberGlow
                              ? 'bg-white/20 text-white border-white/40'
                              : 'bg-white/5 text-white/40 border-white/10'
                          }`}
                        >
                          {amberGlow ? 'Active' : 'Off'}
                        </button>
                      </div>

                      {/* Reset */}
                      <div className="p-3 rounded-2xl bg-black/35 border border-white/10 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-[11px] font-medium text-white/90">Clear Workspace</span>
                          <span className="text-[10px] text-white/50">Reset query and attachments</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setInput('');
                            setAttachments([]);
                            if (soundEnabled) playSound('close');
                            onNotify?.('Workspace cleared');
                          }}
                          className="px-3 py-1 rounded-full text-xs font-medium bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-all cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Upload Dropzone when empty and no sub-panels open */}
              {attachments.length === 0 && !isTimelineOpen && !isSettingsOpen && (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="w-[calc(100%-2.5rem)] my-3.5 py-4 px-4 rounded-2xl border border-dashed border-white/20 hover:border-white/40 bg-white/[0.03] hover:bg-white/[0.07] transition-all flex flex-col items-center justify-center gap-1.5 cursor-pointer text-center group"
                >
                  <div className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white/70 group-hover:text-white transition-all shadow-xs">
                    <Upload size={14} />
                  </div>
                  <span className="text-xs font-medium text-white/90">
                    Click to browse files to upload
                  </span>
                  <span className="text-[11px] text-white/50">
                    Images, documents, code files, and archives
                  </span>
                </div>
              )}

              {/* 4. Drawer Action Bar - Upload files button, Timeline button, and Settings button (No line separator above) */}
              <div className="flex items-center justify-end gap-2.5 w-full px-5 py-3">
                {/* Upload Files Button */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload files"
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 text-xs font-medium transition-all shadow-xs active:scale-95 cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5 text-white/70" />
                  <span>Upload files</span>
                </button>

                {/* Timeline Button */}
                <button
                  type="button"
                  onClick={() => {
                    setIsTimelineOpen(!isTimelineOpen);
                    setIsSettingsOpen(false);
                    if (soundEnabled) playSound('navigate');
                  }}
                  title="Toggle Timeline"
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all shadow-xs active:scale-95 cursor-pointer border ${
                    isTimelineOpen
                      ? 'bg-white/25 text-white border-white/40 shadow-[0_0_12px_rgba(255,255,255,0.2)]'
                      : 'bg-white/10 hover:bg-white/15 border-white/15 text-white/80 hover:text-white'
                  }`}
                >
                  <Clock className={`w-3.5 h-3.5 ${isTimelineOpen ? 'text-white' : 'text-white/70'}`} />
                  <span>Timeline</span>
                </button>

                {/* Settings Button */}
                <button
                  type="button"
                  onClick={() => {
                    setIsSettingsOpen(!isSettingsOpen);
                    setIsTimelineOpen(false);
                    if (soundEnabled) playSound('navigate');
                  }}
                  title="Toggle Settings"
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all shadow-xs active:scale-95 cursor-pointer border ${
                    isSettingsOpen
                      ? 'bg-white/25 text-white border-white/40 shadow-[0_0_12px_rgba(255,255,255,0.2)]'
                      : 'bg-white/10 hover:bg-white/15 border-white/15 text-white/80 hover:text-white'
                  }`}
                >
                  <Settings className={`w-3.5 h-3.5 ${isSettingsOpen ? 'text-white' : 'text-white/70'}`} />
                  <span>Settings</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Typing Bar Row */}
        <form
          onSubmit={handleSubmit}
          className="w-full min-h-[68px] px-4 py-2 flex items-center gap-2 relative"
        >
          {/* Main Toggle Button on the Typing Bar */}
          <button
            type="button"
            onClick={() => {
              setIsOpen(!isOpen);
              if (soundEnabled) playSound(isOpen ? 'close' : 'open');
            }}
            title={isOpen ? 'Close drawer' : 'Open drawer'}
            className={`w-10 h-10 flex items-center justify-center transition-all duration-300 flex-shrink-0 rounded-full cursor-pointer ${
              isOpen ? 'brightness-90 scale-95 bg-white/20' : 'active:scale-95 hover:bg-white/10'
            }`}
          >
            <img src="/88.png" alt="88" className="w-6 h-6 object-contain" />
          </button>

          {/* Text Input */}
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={placeholder}
            className="flex-1 bg-transparent border-none outline-none text-white placeholder-white/50 text-base px-2 py-2"
          />

          {/* Quick attach indicator if attachments exist */}
          {attachments.length > 0 && !isOpen && (
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/90 flex items-center gap-1.5 cursor-pointer hover:bg-white/15"
            >
              <Paperclip size={12} className="text-white/70" />
              <span>{attachments.length}</span>
            </button>
          )}

          {/* Clear button */}
          {input && (
            <button
              type="button"
              onClick={() => setInput('')}
              className="p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

export default InputArea;
