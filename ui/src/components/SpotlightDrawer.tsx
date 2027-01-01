/**
 * Spotlight Drawer
 * Capsule containing the Timeline rail (ZdTimeline) above the four buttons row,
 * with pure pop-up menus for Attach, Overview, and Settings, and no shadow effects.
 */

import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  History,
  Paperclip,
  BookOpen,
  Settings,
  KeyRound,
  Monitor,
  Users,
  MoreHorizontal,
  X,
  FileText,
  Upload,
} from 'lucide-react';
import { RobotHead } from 'robot-heads';
import { playSound } from '../utils/audio';
import { Liquid } from 'liquid-gooey';

function cn(...classes: (string | boolean | undefined | null)[]) {
  return classes.filter(Boolean).join(' ');
}

export interface TimelineMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  timestamp: string;
  label: string;
  meta?: string;
}

export interface AttachedFile {
  id: string;
  name: string;
  size: string;
  type: string;
}

// ============================================================================
// ZdTimeline: The rail that sits ABOVE the drawer's four buttons
// No shadows, flat glass border
// ============================================================================
export function ZdTimeline({
  messages,
  activeMessageId,
  setActiveMessageId,
  userName = 'You',
}: {
  messages: TimelineMessage[];
  activeMessageId: string;
  setActiveMessageId: (id: string) => void;
  userName?: string;
}) {
  const activeMessage = messages.find(m => m.id === activeMessageId) ?? messages[0];

  return (
    <div className="w-full flex flex-col gap-2 select-none">
      {/* Top Header info for the rail */}
      <div className="flex items-center justify-between px-1 text-[11px] text-white/60">
        <div className="flex items-center gap-1.5 font-medium">
          <History size={13} className="text-amber-400" />
          <span className="text-white/90">Timeline Rail</span>
          <span className="text-[10px] text-white/40">({messages.length} checkpoints)</span>
        </div>
        <div className="flex items-center gap-2 text-[10px]">
          <span className="text-white/50">Active:</span>
          <span className="font-mono text-white/80">{activeMessage?.timestamp}</span>
        </div>
      </div>

      {/* The rail scrubber: horizontal connected nodes (flat, no shadow) */}
      <div className="relative w-full py-2.5 px-2 rounded-2xl bg-black/40 border border-white/10 overflow-x-auto no-scrollbar">
        {/* Connecting track line */}
        <div className="absolute top-1/2 left-6 right-6 -translate-y-1/2 h-[2px] bg-white/15" />

        <div className="relative flex items-center justify-between min-w-[340px] gap-2 px-2">
          {messages.map((msg, index) => {
            const isActive = msg.id === activeMessageId;
            return (
              <button
                key={msg.id}
                type="button"
                onClick={() => setActiveMessageId(msg.id)}
                className="group relative flex flex-col items-center cursor-pointer transition-transform hover:scale-105"
                title={`${msg.label}: ${msg.content}`}
              >
                <div
                  className={cn(
                    'relative z-10 size-6 rounded-full flex items-center justify-center transition-all duration-200 border',
                    isActive
                      ? 'bg-amber-400 text-zinc-950 font-bold border-amber-300 scale-110'
                      : msg.role === 'user'
                      ? 'bg-sky-500/80 text-white border-white/20 hover:border-white/50'
                      : msg.role === 'tool'
                      ? 'bg-emerald-500/80 text-white border-white/20 hover:border-white/50'
                      : 'bg-zinc-800 text-white/80 border-white/20 hover:border-white/50'
                  )}
                >
                  <span className="text-[10px] font-mono leading-none">{index + 1}</span>
                </div>

                <span
                  className={cn(
                    'mt-1 text-[10px] font-medium tracking-tight whitespace-nowrap transition-colors',
                    isActive ? 'text-amber-300 font-semibold' : 'text-white/50 group-hover:text-white/80'
                  )}
                >
                  {msg.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Message Inspector Card (flat, no shadow) */}
      {activeMessage && (
        <div className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-start justify-between gap-3 text-xs">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-0.5">
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider',
                  activeMessage.role === 'user'
                    ? 'bg-sky-500/20 text-sky-300'
                    : activeMessage.role === 'tool'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                )}
              >
                {activeMessage.role === 'user' ? userName : activeMessage.role}
              </span>
              <span className="text-[10px] text-white/40">{activeMessage.timestamp}</span>
              {activeMessage.meta && (
                <span className="text-[10px] text-white/40 font-mono">• {activeMessage.meta}</span>
              )}
            </div>
            <p className="text-white/85 text-[11px] leading-relaxed line-clamp-2">
              {activeMessage.content}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const currentIndex = messages.findIndex(m => m.id === activeMessageId);
                if (currentIndex > 0) {
                  setActiveMessageId(messages[currentIndex - 1].id);
                }
              }}
              disabled={messages.findIndex(m => m.id === activeMessageId) === 0}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed text-[10px] text-white cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => {
                const currentIndex = messages.findIndex(m => m.id === activeMessageId);
                if (currentIndex < messages.length - 1) {
                  setActiveMessageId(messages[currentIndex + 1].id);
                }
              }}
              disabled={messages.findIndex(m => m.id === activeMessageId) === messages.length - 1}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed text-[10px] text-white cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface SpotlightDrawerProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  query?: string;
  onSelectItem?: (item: any) => void;
  soundEnabled?: boolean;
  onNotify?: (message: string) => void;
  onFillQuery?: (phrase: string) => void;
}

export function SpotlightDrawer({
  isOpen,
  onToggleOpen,
  soundEnabled = true,
  onNotify,
}: SpotlightDrawerProps) {
  // Timeline state (sits ABOVE drawer's four buttons)
  const [timelineOpen, setTimelineOpen] = useState(true);

  // Active popup state for the drawer buttons: only like the buttons and their popups
  const [activePopup, setActivePopup] = useState<'attach' | 'overview' | 'settings' | null>(null);

  // Attachments state
  const [attachments, setAttachments] = useState<AttachedFile[]>([
    { id: 'att-1', name: 'Design_Tokens.fig', size: '4.2 MB', type: 'Design' },
    { id: 'att-2', name: 'SpotlightBar.tsx', size: '18 KB', type: 'Code' },
  ]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Timeline checkpoints
  const [timelineMessages] = useState<TimelineMessage[]>([
    {
      id: 'msg-1',
      role: 'system',
      label: 'Init',
      content: 'Workspace initialized with macOS Sequoia environment.',
      timestamp: '10:41 AM',
      meta: 'runtime',
    },
    {
      id: 'msg-2',
      role: 'user',
      label: 'Prompt',
      content: 'Analyze tokens and render dark frosted glass capsule.',
      timestamp: '10:42 AM',
      meta: 'goal',
    },
    {
      id: 'msg-3',
      role: 'tool',
      label: 'Tokens',
      content: 'Loaded theme-tokens.json (18.5 KB) and verified VoiceBeam.',
      timestamp: '10:42 AM',
      meta: 'tool_call',
    },
    {
      id: 'msg-4',
      role: 'assistant',
      label: 'Capsule',
      content: 'Applied spotlight glass capsule and drawer buttons row.',
      timestamp: '10:43 AM',
      meta: 'response',
    },
    {
      id: 'msg-5',
      role: 'assistant',
      label: 'Voice',
      content: 'Connected voice-glow mobile beam with sound reactive drive.',
      timestamp: '10:44 AM',
      meta: 'streaming',
    },
  ]);
  const [timelineActiveId, setTimelineActiveId] = useState<string>('msg-5');

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newFiles: AttachedFile[] = Array.from(e.target.files).map((f, i) => ({
        id: `file-${Date.now()}-${i}`,
        name: f.name,
        size: `${Math.round(f.size / 1024)} KB`,
        type: f.type || 'Document',
      }));
      setAttachments(prev => [...prev, ...newFiles]);
      if (soundEnabled) playSound('select');
      onNotify?.(`Attached ${newFiles.length} file(s)`);
      e.target.value = '';
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
    if (soundEnabled) playSound('close');
    onNotify?.('Removed attachment');
  };

  const togglePopup = (popup: 'attach' | 'overview' | 'settings') => {
    setActivePopup(prev => (prev === popup ? null : popup));
    if (soundEnabled) playSound('navigate');
  };

  return (
    <div className={cn('w-full flex flex-col items-center select-none', isOpen ? 'mb-3.5' : '')}>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="drawer-capsule-flat"
            initial={{ opacity: 0, height: 0, y: 10 }}
            animate={{
              opacity: 1,
              height: 'auto',
              y: 0,
              transition: {
                type: 'spring',
                stiffness: 340,
                damping: 30,
              },
            }}
            exit={{
              opacity: 0,
              height: 0,
              y: 10,
              transition: { duration: 0.18 },
            }}
            className="w-full overflow-visible"
          >
            {/* The Capsule: flat glass, NO shadow effect */}
            <div
              className="relative w-full max-w-xl mx-auto flex flex-col rounded-[2.5rem] spotlight-drawer-flat border border-white/10 p-[6px] text-white"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileUpload}
              />

              {/* The Timeline panel. It sits ABOVE the drawer's four buttons, not below them */}
              {timelineOpen && (
                <div className="w-full px-2 py-2">
                  <ZdTimeline
                    messages={timelineMessages}
                    activeMessageId={timelineActiveId}
                    setActiveMessageId={setTimelineActiveId}
                    userName="You"
                  />
                </div>
              )}

              {/* The Drawer buttons row with their popups — wrapped in Liquid for gooey merge */}
              <Liquid blur={8} contrast={20} fill="#fff" shadow="0 2px 8px rgba(0,0,0,0.12)">
                <div className="relative flex items-center justify-between px-1.5 py-1">
                  <div className="flex items-center gap-1.5 relative">
                    {/* 1. ATTACH BUTTON */}
                    <Liquid.Item transition="bouncy">
                      <button
                        type="button"
                        onClick={() => togglePopup('attach')}
                        aria-expanded={activePopup === 'attach'}
                        title="Attach"
                        className={cn(
                          'flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer',
                          activePopup === 'attach'
                            ? 'bg-white/20 text-white border border-white/20'
                            : 'text-white/70 hover:bg-white/10 hover:text-white'
                        )}
                      >
                        <Paperclip size={14} className={attachments.length > 0 ? 'text-sky-400' : ''} />
                        <span>Attach</span>
                        {attachments.length > 0 && (
                          <span className="text-[10px] px-1 rounded-full bg-sky-500/30 text-sky-300 font-mono">
                            {attachments.length}
                          </span>
                        )}
                      </button>
                    </Liquid.Item>

                    {/* ATTACH POP-UP (flat, no shadow) */}
                    {activePopup === 'attach' && (
                      <div className="absolute bottom-9 left-0 z-30 p-2 rounded-2xl bg-[#12141a]/95 backdrop-blur-xl border border-white/10 flex flex-col gap-1 min-w-[210px] text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            fileInputRef.current?.click();
                            setActivePopup(null);
                          }}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-white transition-colors text-left cursor-pointer"
                        >
                          <Upload size={14} className="text-sky-400" />
                          <span>Upload from device...</span>
                        </button>
                        {attachments.length > 0 && (
                          <div className="border-t border-white/10 pt-1.5 mt-1 flex flex-col gap-1">
                            <span className="text-[10px] text-white/50 px-2 font-medium">
                              Attached ({attachments.length})
                            </span>
                            {attachments.map(att => (
                              <div
                                key={att.id}
                                className="flex items-center justify-between px-2 py-1 rounded-lg bg-white/5 text-[11px]"
                              >
                                <span className="truncate max-w-[130px] text-white/90">{att.name}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveAttachment(att.id)}
                                  className="text-white/40 hover:text-white ml-1 cursor-pointer"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 2. OVERVIEW BUTTON */}
                  <Liquid.Item transition="bouncy" delay={40}>
                    <button
                      type="button"
                      onClick={() => togglePopup('overview')}
                      aria-expanded={activePopup === 'overview'}
                      title="Overview"
                      className={cn(
                        'flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer',
                        activePopup === 'overview'
                          ? 'bg-white/20 text-white border border-white/20'
                          : 'text-white/70 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <BookOpen size={14} />
                      <span>Overview</span>
                    </button>
                  </Liquid.Item>

                    {/* OVERVIEW POP-UP (flat, no shadow) */}
                    {activePopup === 'overview' && (
                      <div className="absolute bottom-9 left-0 z-30 p-2.5 rounded-2xl bg-[#12141a]/95 backdrop-blur-xl border border-white/10 flex flex-col gap-2 min-w-[220px] text-xs">
                        <div className="flex items-center justify-between font-medium text-white/90">
                          <div className="flex items-center gap-1.5">
                            <BookOpen size={13} className="text-purple-400" />
                            <span>Overview</span>
                          </div>
                          <span className="text-[10px] text-emerald-400 font-mono">Active</span>
                        </div>
                        <div className="flex items-center gap-2 py-1 border-t border-white/10">
                          <RobotHead
                            shape="circle"
                            state="idle"
                            color="#ffffff"
                            trimColor="#ffffff"
                            screenColor="#ffffff"
                            speed={1.5}
                            antenna={false}
                            floorShadow={false}
                            size={24}
                          />
                          <div className="flex flex-col">
                            <span className="text-white text-[11px] font-medium">Gemini 2.5 Flash</span>
                            <span className="text-[10px] text-white/50">Composer engine</span>
                          </div>
                        </div>
                        <div className="text-[10px] text-white/60 flex items-center justify-between border-t border-white/10 pt-1.5">
                          <span>Context window:</span>
                          <span className="font-mono text-white/80">4,820 / 128k</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3. TIMELINE BUTTON (toggles timeline rail above) */}
                  <Liquid.Item transition="bouncy" delay={80}>
                    <button
                      type="button"
                      onClick={() => {
                        setTimelineOpen(prev => !prev);
                        if (soundEnabled) playSound('navigate');
                      }}
                      title="Toggle timeline rail"
                      className={cn(
                        'flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer',
                        timelineOpen
                          ? 'bg-white/20 text-white border border-white/20'
                          : 'text-white/70 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <History size={14} className={timelineOpen ? 'text-amber-400' : ''} />
                      <span>Timeline</span>
                    </button>
                  </Liquid.Item>

                  {/* 4. SETTINGS BUTTON */}
                  <Liquid.Item transition="bouncy" delay={120}>
                    <button
                      type="button"
                      onClick={() => togglePopup('settings')}
                      aria-expanded={activePopup === 'settings'}
                      title="Settings"
                      className={cn(
                        'flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer',
                        activePopup === 'settings'
                          ? 'bg-white/20 text-white border border-white/20'
                          : 'text-white/70 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <Settings size={14} />
                      <span>Settings</span>
                    </button>
                  </Liquid.Item>

                    {/* SETTINGS POP-UP: KeyRound, Monitor, Users, MoreHorizontal (flat, no shadow) */}
                    {activePopup === 'settings' && (
                      <div className="absolute bottom-9 left-0 z-30 p-2 rounded-2xl bg-[#12141a]/95 backdrop-blur-xl border border-white/10 flex flex-col gap-1 min-w-[210px] text-xs">
                        <div className="px-2 py-1 flex items-center justify-between font-medium border-b border-white/10 mb-0.5">
                          <div className="flex items-center gap-1.5 text-white">
                            <Settings size={13} className="text-amber-400" />
                            <span>Settings</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-white/5 cursor-pointer">
                          <div className="flex items-center gap-2 text-white/90">
                            <KeyRound size={13} className="text-amber-400" />
                            <span>API Keys</span>
                          </div>
                          <span className="text-[10px] text-emerald-400 font-mono">Connected</span>
                        </div>

                        <div className="flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-white/5 cursor-pointer">
                          <div className="flex items-center gap-2 text-white/90">
                            <Monitor size={13} className="text-sky-400" />
                            <span>Display</span>
                          </div>
                          <span className="text-[10px] text-white/60">60 FPS</span>
                        </div>

                        <div className="flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-white/5 cursor-pointer">
                          <div className="flex items-center gap-2 text-white/90">
                            <Users size={13} className="text-purple-400" />
                            <span>Members</span>
                          </div>
                          <span className="text-[10px] text-white/60">1 Bot · You</span>
                        </div>

                        <div className="flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-white/5">
                          <div className="flex items-center gap-2 text-white/90">
                            <MoreHorizontal size={13} className="text-zinc-400" />
                            <span>Options</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onNotify?.('Transcript exported');
                              setActivePopup(null);
                            }}
                            className="text-[10px] text-white/60 hover:text-white cursor-pointer"
                          >
                            Export
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </Liquid>

                {/* Close drawer button */}
                <button
                  type="button"
                  onClick={onToggleOpen}
                  className="size-7 rounded-full text-white/50 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
                  title="Close drawer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
