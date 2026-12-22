/**
 * Composer — Complete reproduction of reference architecture:
 * 1. BeamHost — voice-glow guard (Composer.tsx:118–155)
 * 2. The capsule (Composer.tsx:1148–1174) with ZdTimeline & drawer
 * 3. The input row (Composer.tsx:1445–1717):
 *    3a. Left cluster: RobotHead, drawer toggle, mic, goal chip
 *    3b. Editor + glowing dual-tone caret overlay
 *    3c. Right cluster: clear & send
 */

import React, { useState, useEffect, useRef, useCallback, ReactNode } from "react";
import { VoiceBeam, useMicrophone } from "voice-glow";
import { RobotHead } from "robot-heads";
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronUp,
  Clock,
  History,
  KeyRound,
  Mic,
  Monitor,
  Paperclip,
  Settings,
  Square,
  Target,
  Users,
  X,
  MoreHorizontal,
  FileText,
  Upload,
  Sparkles,
} from "lucide-react";
import { playSound } from "../utils/audio";

function cn(...classes: (string | boolean | undefined | null)[]) {
  return classes.filter(Boolean).join(" ");
}

export interface TimelineMessage {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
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
// 1. BeamHost — the voice-glow guard (Composer.tsx:118–155)
// Renders VoiceBeam only where it can actually run. Needed because the library
// calls window.matchMedia during render, and a throw there kills the whole composer.
// ============================================================================
export function BeamHost({
  stream,
  level,
  processing,
  className,
  children,
}: {
  stream: MediaStream | null;
  level: () => number;
  processing: boolean;
  className?: string;
  children: ReactNode;
}) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return <>{children}</>;
  }
  return (
    <VoiceBeam
      type="mobile"
      stream={stream}
      level={level}
      className={className}
      {...({ theme: "dark", processing } as any)}
    >
      {children}
    </VoiceBeam>
  );
}

// ============================================================================
// ZdTimeline: The rail that sits ABOVE the drawer's four buttons
// ============================================================================
export function ZdTimeline({
  messages,
  activeMessageId,
  setActiveMessageId,
  userName = "You",
}: {
  messages: TimelineMessage[];
  activeMessageId: string;
  setActiveMessageId: (id: string) => void;
  userName?: string;
}) {
  const activeMessage = messages.find((m) => m.id === activeMessageId) ?? messages[0];

  return (
    <div className="w-full flex flex-col gap-2.5 select-none">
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

      {/* The rail scrubber: horizontal connected nodes */}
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
                {/* Node indicator */}
                <div
                  className={cn(
                    "relative z-10 size-6 rounded-full flex items-center justify-center transition-all duration-200 border",
                    isActive
                      ? "bg-amber-400 text-zinc-950 font-bold border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.6)] scale-110"
                      : msg.role === "user"
                      ? "bg-sky-500/80 text-white border-white/20 hover:border-white/50"
                      : msg.role === "tool"
                      ? "bg-emerald-500/80 text-white border-white/20 hover:border-white/50"
                      : "bg-zinc-800 text-white/80 border-white/20 hover:border-white/50"
                  )}
                >
                  <span className="text-[10px] font-mono leading-none">{index + 1}</span>
                </div>

                {/* Node label */}
                <span
                  className={cn(
                    "mt-1 text-[10px] font-medium tracking-tight whitespace-nowrap transition-colors",
                    isActive ? "text-amber-300 font-semibold" : "text-white/50 group-hover:text-white/80"
                  )}
                >
                  {msg.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Message Inspector Card */}
      {activeMessage && (
        <div className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-start justify-between gap-3 text-xs">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-0.5">
              <span
                className={cn(
                  "px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider",
                  activeMessage.role === "user"
                    ? "bg-sky-500/20 text-sky-300"
                    : activeMessage.role === "tool"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-amber-500/20 text-amber-300"
                )}
              >
                {activeMessage.role === "user" ? userName : activeMessage.role}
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
                const currentIndex = messages.findIndex((m) => m.id === activeMessageId);
                if (currentIndex > 0) {
                  setActiveMessageId(messages[currentIndex - 1].id);
                }
              }}
              disabled={messages.findIndex((m) => m.id === activeMessageId) === 0}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed text-[10px] text-white cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => {
                const currentIndex = messages.findIndex((m) => m.id === activeMessageId);
                if (currentIndex < messages.length - 1) {
                  setActiveMessageId(messages[currentIndex + 1].id);
                }
              }}
              disabled={messages.findIndex((m) => m.id === activeMessageId) === messages.length - 1}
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

// ============================================================================
// Main Composer Component
// ============================================================================
export interface ComposerProps {
  onNotify?: (message: string) => void;
  soundEnabled?: boolean;
  drawerOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
}

export function Composer({
  onNotify,
  soundEnabled = true,
  drawerOpen: externalDrawerOpen,
  onDrawerOpenChange,
}: ComposerProps) {
  // Input row states
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [recording, setRecording] = useState(false);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canSteer] = useState(false);
  const [locked] = useState(false);
  const [setupLocked] = useState(false);
  const [approval] = useState(false);
  const [attachmentPending, setAttachmentPending] = useState(false);
  const [channelMode, setChannelMode] = useState<"chat" | "goal">("chat");
  const [typedGoalText, setTypedGoalText] = useState<string | null>(null);

  // Group & Bot state
  const group = null;
  const bot = { name: "ZivaiBot", id: "bot-1", awaitingThreadSnapshot: false };
  const effectiveChannelMode = channelMode;
  const draftId = "draft-active";

  // Drawer state (Composer.tsx:1175–1440)
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(true);
  const drawerOpen = externalDrawerOpen !== undefined ? externalDrawerOpen : internalDrawerOpen;
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [activeDrawerTab, setActiveDrawerTab] = useState<"timeline" | "attach" | "overview" | "settings">("timeline");
  const [settingsSubTab, setSettingsSubTab] = useState<"keys" | "monitor" | "users" | "more">("keys");

  // Microphone and audio levels
  const mic = useMicrophone();
  const [simulatedLevel, setSimulatedLevel] = useState(0);

  // File input ref & textarea ref
  const fileInput = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Attached files
  const [attachments, setAttachments] = useState<AttachedFile[]>([
    { id: "att-1", name: "Design_System_Tokens.fig", size: "4.2 MB", type: "Design" },
    { id: "att-2", name: "Composer.tsx", size: "18 KB", type: "Code" },
  ]);

  // Timeline checkpoints
  const [timelineMessages] = useState<TimelineMessage[]>([
    {
      id: "msg-1",
      role: "system",
      label: "Init",
      content: "Workspace and Spotlight capsule initialized with macOS Sequoia environment.",
      timestamp: "10:41 AM",
      meta: "runtime",
    },
    {
      id: "msg-2",
      role: "user",
      label: "Prompt",
      content: "Analyze tokens and render dark frosted glass capsule with voice glow.",
      timestamp: "10:42 AM",
      meta: "goal",
    },
    {
      id: "msg-3",
      role: "tool",
      label: "Tokens",
      content: "Extracted theme-tokens.json (18.5 KB) and mounted VoiceBeam guard.",
      timestamp: "10:42 AM",
      meta: "tool_call",
    },
    {
      id: "msg-4",
      role: "assistant",
      label: "Capsule",
      content: "Applied spotlight-glass-top, glowing caret, and drawer tools row.",
      timestamp: "10:43 AM",
      meta: "response",
    },
    {
      id: "msg-5",
      role: "assistant",
      label: "Voice",
      content: "Connected voice-glow mobile beam and RobotHead state sync.",
      timestamp: "10:44 AM",
      meta: "streaming",
    },
  ]);
  const [timelineActiveId, setTimelineActiveId] = useState<string>("msg-5");

  // Capabilities
  const capabilities = {
    dictation: { available: true },
  };

  const hasContent = text.trim().length > 0;

  // Toggle drawer
  const toggleDrawer = () => {
    const next = !drawerOpen;
    if (externalDrawerOpen === undefined) {
      setInternalDrawerOpen(next);
    }
    onDrawerOpenChange?.(next);
    if (soundEnabled) playSound(next ? "open" : "close");
    onNotify?.(next ? "Opened drawer" : "Closed drawer");
  };

  // Toggle mic
  const toggleMic = async () => {
    if (soundEnabled) playSound("mic");
    if (recording) {
      setRecording(false);
      mic.stop();
      onNotify?.("Stopped dictation");
      return;
    }
    setRecording(true);
    onNotify?.("Listening: speak into microphone");
    try {
      await mic.start();
    } catch {
      // Audio level will simulate
    }
  };

  // Simulated voice drive level function
  const beamLevel = useCallback(() => {
    return simulatedLevel;
  }, [simulatedLevel]);

  // Audio wave animation for simulated voice level
  useEffect(() => {
    if (!recording && mic.state !== "live") {
      setSimulatedLevel(0);
      return;
    }
    let animId: number;
    let t = 0;
    const update = () => {
      t += 0.08;
      const val = 0.45 + 0.32 * Math.sin(t * 2.2) + 0.16 * Math.cos(t * 3.7);
      setSimulatedLevel(Math.max(0.12, Math.min(1, val)));
      animId = requestAnimationFrame(update);
    };
    animId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animId);
  }, [recording, mic.state]);

  // Pick files handler
  const pickFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachmentPending(true);
    setTimeout(() => {
      const newFiles: AttachedFile[] = Array.from(files).map((f, i) => ({
        id: `file-${Date.now()}-${i}`,
        name: f.name,
        size: `${Math.round(f.size / 1024)} KB`,
        type: f.type || "Document",
      }));
      setAttachments((prev) => [...prev, ...newFiles]);
      setAttachmentPending(false);
      if (soundEnabled) playSound("select");
      onNotify?.(`Attached ${newFiles.length} file(s)`);
    }, 350);
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    if (soundEnabled) playSound("close");
  };

  // Send message handler
  const send = () => {
    if (!text.trim() || locked || attachmentPending) return;
    if (soundEnabled) playSound("select");
    const submitted = text;
    setText("");
    setCaret(0);
    setBusy(true);
    onNotify?.(`Sent: "${submitted}"`);
    setTimeout(() => {
      setBusy(false);
    }, 1200);
  };

  // The box's hint text, resolved in one place so the native placeholder and
  // the caret overlay can never disagree about what it should say.
  const composerPlaceholder = setupLocked
    ? "Composer locked"
    : approval
    ? "Awaiting approval..."
    : attachmentPending
    ? "Attaching file..."
    : recording
    ? "Listening..."
    : busy && canSteer
    ? "Steering response..."
    : busy
    ? "Thinking..."
    : channelMode === "goal"
    ? "Set a goal for ZivaiBot..."
    : "Search or ask...";

  // Global keyboard shortcut Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        toggleDrawer();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen]);

  return (
    // 2. The capsule (Composer.tsx:1148–1174)
    // dark, like gh: the bar is a dark capsule, so the beam's palette and the
    // glow's contrast are tuned for a light-on-dark edge.
    <BeamHost
      stream={recording ? mic.stream : null}
      level={beamLevel}
      processing={voiceProcessing}
      className="mx-auto w-full max-w-xl"
    >
      {/* Spotlight: the glass capsule the reference design uses — near-opaque at the
          top so text stays legible over a busy transcript, thinning toward the bottom
          so the voice beam behind it reads through. Still no overflow clip: every
          menu held here is positioned against this pill. */}
      <div
        data-tour="composer"
        className="@container/composer relative z-[1] mx-auto w-full max-w-xl flex flex-col
                   rounded-[2.5rem] spotlight-glass-top border border-white/10 p-[6px] select-none"
      >
        {/* The Timeline panel. It sits ABOVE the drawer's four buttons, not below
            them, which is gh's own order. The rail is a wide, short strip — putting
            it under the controls would bury the thing the controls exist to reach. */}
        {drawerOpen && timelineOpen && (
          <div className="w-full px-2 py-3 border-b border-white/10">
            <ZdTimeline
              messages={timelineMessages}
              activeMessageId={timelineActiveId}
              setActiveMessageId={setTimelineActiveId}
              userName={bot?.name ?? "You"}
            />
          </div>
        )}

        {/* ◀◀◀ THE DRAWER GOES HERE — 1175 to 1440 ◀◀◀ */}
        {drawerOpen && (
          <div className="w-full flex flex-col p-1.5">
            {/* The active panel content (Attach, Overview, Settings) */}
            {activeDrawerTab === "attach" && (
              <div className="w-full px-2 py-2 mb-2 rounded-2xl bg-black/30 border border-white/10 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs font-medium text-white/80">
                  <div className="flex items-center gap-1.5">
                    <Paperclip size={13} className="text-sky-400" />
                    <span>Attached Files ({attachments.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] text-white font-medium flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Upload size={11} />
                    <span>Add File</span>
                  </button>
                </div>
                {attachments.length === 0 ? (
                  <div
                    onClick={() => fileInput.current?.click()}
                    className="py-3 px-2 border border-dashed border-white/20 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:border-white/40 text-center"
                  >
                    <Upload size={16} className="text-white/40 mb-1" />
                    <span className="text-xs text-white/70">Click to upload images, documents, or code</span>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-[90px] overflow-y-auto no-scrollbar">
                    {attachments.map((file) => (
                      <div
                        key={file.id}
                        className="px-2 py-1 rounded-lg bg-white/[0.08] border border-white/10 flex items-center gap-1.5 text-xs"
                      >
                        <FileText size={12} className="text-sky-300 shrink-0" />
                        <span className="truncate max-w-[130px] text-[11px] text-white/90">{file.name}</span>
                        <span className="text-[9px] text-white/40">{file.size}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachment(file.id)}
                          className="p-0.5 rounded hover:bg-white/15 text-white/40 hover:text-white cursor-pointer ml-1"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeDrawerTab === "overview" && (
              <div className="w-full px-2.5 py-2 mb-2 rounded-2xl bg-black/30 border border-white/10 flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between font-medium text-white/80">
                  <div className="flex items-center gap-1.5">
                    <BookOpen size={13} className="text-purple-400" />
                    <span>Bot & Session Overview</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                    Online
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center gap-2">
                    <RobotHead
                      shape="circle"
                      state="idle"
                      color="#ffffff"
                      trimColor="#ffffff"
                      screenColor="#ffffff"
                      speed={1.5}
                      antenna={false}
                      floorShadow={false}
                      size={28}
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="font-medium text-white block text-[11px] truncate">{bot.name} Assistant</span>
                      <span className="text-[10px] text-white/50 block">v2.5 Flash</span>
                    </div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex flex-col justify-center">
                    <span className="text-[10px] text-white/50 uppercase tracking-wider">Context Window</span>
                    <span className="font-mono text-white text-[11px]">4,820 / 128k tokens</span>
                  </div>
                </div>
              </div>
            )}

            {activeDrawerTab === "settings" && (
              <div className="w-full px-2.5 py-2 mb-2 rounded-2xl bg-black/30 border border-white/10 flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between font-medium text-white/80">
                  <div className="flex items-center gap-1.5">
                    <Settings size={13} className="text-amber-400" />
                    <span>Settings</span>
                  </div>
                  {/* The rest sit one level down, inside Settings */}
                  <div className="flex items-center gap-1 p-0.5 rounded-full bg-black/40 border border-white/10">
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab("keys")}
                      className={cn(
                        "px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 cursor-pointer transition-colors",
                        settingsSubTab === "keys" ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                      )}
                    >
                      <KeyRound size={11} />
                      <span>Keys</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab("monitor")}
                      className={cn(
                        "px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 cursor-pointer transition-colors",
                        settingsSubTab === "monitor" ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                      )}
                    >
                      <Monitor size={11} />
                      <span>Monitor</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab("users")}
                      className={cn(
                        "px-2 py-0.5 rounded-full text-[10px] flex items-center gap-1 cursor-pointer transition-colors",
                        settingsSubTab === "users" ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                      )}
                    >
                      <Users size={11} />
                      <span>Users</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab("more")}
                      className={cn(
                        "p-1 rounded-full text-[10px] flex items-center cursor-pointer transition-colors",
                        settingsSubTab === "more" ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                      )}
                    >
                      <MoreHorizontal size={11} />
                    </button>
                  </div>
                </div>

                {settingsSubTab === "keys" && (
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <KeyRound size={14} className="text-amber-400" />
                      <span className="text-[11px] text-white">Google AI Studio API Key</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                      Connected
                    </span>
                  </div>
                )}

                {settingsSubTab === "monitor" && (
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Monitor size={14} className="text-sky-400" />
                      <span className="text-[11px] text-white">Reduced Motion & 60 FPS</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white/10 text-white/80 text-[10px]">
                      Optimal
                    </span>
                  </div>
                )}

                {settingsSubTab === "users" && (
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Users size={14} className="text-purple-400" />
                      <span className="text-[11px] text-white">Active Peers</span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px]">
                      1 Bot · You
                    </span>
                  </div>
                )}

                {settingsSubTab === "more" && (
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <MoreHorizontal size={14} className="text-zinc-400" />
                      <span className="text-[11px] text-white">Export Transcript</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNotify?.("Transcript exported")}
                      className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white cursor-pointer"
                    >
                      Download
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* The drawer's four buttons: Attach, Overview, Timeline, Settings */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1">
                {/* Attach Button */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveDrawerTab(activeDrawerTab === "attach" ? "timeline" : "attach");
                    if (soundEnabled) playSound("navigate");
                  }}
                  className={cn(
                    "flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer",
                    activeDrawerTab === "attach"
                      ? "bg-white/20 text-white shadow-sm ring-1 ring-white/25"
                      : "text-white/70 hover:bg-white/10 hover:text-white"
                  )}
                  title="Attach"
                >
                  <Paperclip size={14} className={attachments.length > 0 ? "text-sky-400" : ""} />
                  <span>Attach</span>
                  {attachments.length > 0 && (
                    <span className="text-[10px] px-1 rounded-full bg-sky-500/30 text-sky-300 font-mono">
                      {attachments.length}
                    </span>
                  )}
                </button>

                {/* Overview Button */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveDrawerTab(activeDrawerTab === "overview" ? "timeline" : "overview");
                    if (soundEnabled) playSound("navigate");
                  }}
                  className={cn(
                    "flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer",
                    activeDrawerTab === "overview"
                      ? "bg-white/20 text-white shadow-sm ring-1 ring-white/25"
                      : "text-white/70 hover:bg-white/10 hover:text-white"
                  )}
                  title="Overview"
                >
                  <BookOpen size={14} />
                  <span>Overview</span>
                </button>

                {/* Timeline Button */}
                <button
                  type="button"
                  onClick={() => {
                    setTimelineOpen((prev) => !prev);
                    setActiveDrawerTab("timeline");
                    if (soundEnabled) playSound("navigate");
                  }}
                  className={cn(
                    "flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer",
                    timelineOpen
                      ? "bg-white/20 text-white shadow-sm ring-1 ring-white/25"
                      : "text-white/70 hover:bg-white/10 hover:text-white"
                  )}
                  title="Toggle Timeline"
                >
                  <History size={14} className={timelineOpen ? "text-amber-400" : ""} />
                  <span>Timeline</span>
                </button>

                {/* Settings Button */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveDrawerTab(activeDrawerTab === "settings" ? "timeline" : "settings");
                    if (soundEnabled) playSound("navigate");
                  }}
                  className={cn(
                    "flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer",
                    activeDrawerTab === "settings"
                      ? "bg-white/20 text-white shadow-sm ring-1 ring-white/25"
                      : "text-white/70 hover:bg-white/10 hover:text-white"
                  )}
                  title="Settings"
                >
                  <Settings size={14} />
                  <span>Settings</span>
                </button>

                {/* Microphone Button */}
                {!locked && !busy && capabilities.dictation.available && (
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={recording ? "Stop dictation" : "Start dictation"}
                    className={cn(
                      "flex h-7 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer",
                      recording
                        ? "bg-red-500/20 text-red-400 animate-pulse"
                        : "text-white/70 hover:bg-white/10 hover:text-white"
                    )}
                    title={recording ? "Stop dictation" : "Start dictation"}
                  >
                    <Mic size={14} className={recording ? "text-red-400" : ""} />
                    <span>{recording ? "Stop" : "Dictate"}</span>
                  </button>
                )}
              </div>

              {/* Close drawer button */}
              <button
                type="button"
                onClick={toggleDrawer}
                className="size-7 rounded-full text-white/50 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer transition-colors"
                title="Close drawer"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {/* 3. The input row (Composer.tsx:1445–1717) */}
        {/* One row while it fits: chips, editor, mic. The editor is the only child that
            can shrink, so in a narrow column it collapsed to a few pixels and its
            placeholder stacked one letter per line. Below the container width where the
            chips and the placeholder cannot share a line, the editor takes a full line
            of its own above the chips instead. */}
        <div data-composer-row className="flex items-center gap-1 p-1.5 @max-[30rem]/composer:flex-wrap">
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void pickFiles(e.target.files);
              e.target.value = "";
            }}
          />

          {/* 3a. Left cluster — robot, drawer toggle, mic, goal chip */}
          {!locked && (
            <div className="flex flex-wrap items-center gap-1">
              {/* The face from the reference design. It reads the same three signals the
                  bar already had — listening, thinking (the bot is working), idle — so it
                  is state the composer genuinely has, not decoration pretending to know
                  something. */}
              <RobotHead
                shape="circle"
                state={recording ? "listening" : voiceProcessing || busy ? "thinking" : "idle"}
                color="#ffffff"
                trimColor="#ffffff"
                screenColor="#ffffff"
                speed={1.5}
                antenna={false}
                floorShadow={false}
                size={40}
                className="mx-1 shrink-0"
              />

              {/* How the drawer is reached. It holds Settings, Overview and Attach;
                  dictation stays here because it acts on the message being written and
                  needs no layer in between. */}
              <button
                type="button"
                onClick={toggleDrawer}
                aria-expanded={drawerOpen}
                aria-label={drawerOpen ? "Close drawer" : "Open drawer"}
                title={drawerOpen ? "Close drawer" : "Open drawer"}
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer",
                  drawerOpen ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"
                )}
              >
                <ChevronUp
                  size={17}
                  className={cn("transition-transform duration-200", drawerOpen ? "rotate-180" : "rotate-0")}
                />
              </button>


              {/* Group rooms only: flip between chatting at the bot and giving it a goal. */}
              <button
                type="button"
                aria-pressed={effectiveChannelMode === "goal"}
                aria-label="Toggle goal mode"
                title="Goal mode"
                onClick={() => {
                  if (typedGoalText !== null) {
                    const nextCaret = Math.max(0, caret - (text.length - typedGoalText.length));
                    setText(typedGoalText);
                    setCaret(nextCaret);
                    setChannelMode("chat");
                    requestAnimationFrame(() => {
                      inputRef.current?.focus();
                      inputRef.current?.setSelectionRange(nextCaret, nextCaret);
                    });
                    return;
                  }
                  setChannelMode((current) => (current === "goal" ? "chat" : "goal"));
                }}
                className={cn(
                  "flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] transition-colors cursor-pointer",
                  effectiveChannelMode === "goal"
                    ? "border-amber-400/40 bg-amber-400/15 text-amber-300"
                    : "border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"
                )}
              >
                <Target size={14} aria-hidden="true" />
                <span>{effectiveChannelMode === "goal" ? "/goal" : "Goal"}</span>
              </button>
            </div>
          )}

          {/* 3b. The editor + glowing caret
              Drawn over the editor, not inside it — so mentions, typing and the native caret are untouched. */}
          <div className="relative flex min-w-0 flex-1 items-center">
            <textarea
              ref={inputRef}
              dir="auto"
              rows={1}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setCaret(e.target.selectionStart ?? e.target.value.length);
              }}
              onKeyUp={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
              onClick={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  if (text) {
                    setText("");
                    setCaret(0);
                  } else {
                    toggleDrawer();
                  }
                }
              }}
              disabled={Boolean(approval) || locked}
              aria-busy={bot?.awaitingThreadSnapshot || undefined}
              placeholder={text || attachmentPending ? composerPlaceholder : ""}
              aria-label={composerPlaceholder}
              className="block max-h-[140px] min-h-[40px] w-full resize-none overflow-y-auto
                         bg-transparent px-3 py-1.5 text-[15px] leading-6 text-white
                         placeholder:text-white/50 focus:outline-none"
            />

            {/* Empty-state caret + hint. Hidden as soon as there is anything to read,
                so it can never sit on top of a real message. */}
            {!text && !locked && !setupLocked && !approval && !recording && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-3 flex select-none items-center"
              >
                <span
                  className="mr-[3px] inline-block h-[22px] w-[2px] shrink-0 rounded-full
                             align-middle animate-cursor-blink mac-cursor-glow"
                  style={{
                    background:
                      "linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 62%, #FDE68A 84%, #F59E0B 100%)",
                  }}
                />
                <span className="mac-text-shadow truncate text-[19px] font-normal tracking-[-0.015em] text-white/80">
                  {composerPlaceholder}
                </span>
              </div>
            )}
          </div>

          {/* 3c. Right cluster — clear and send */}
          <div data-composer-actions className="flex items-center gap-1 @max-[30rem]/composer:ml-auto">
            {/* Clear, from reference design */}
            {hasContent && !locked && (
              <button
                type="button"
                onClick={() => {
                  setText("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear"
                title="Clear (Esc)"
                className="flex size-8 shrink-0 items-center justify-center rounded-full
                           text-white/50 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            )}

            {/* Send */}
            {hasContent && !locked && (
              <button
                type="button"
                onClick={send}
                disabled={attachmentPending}
                aria-label={busy && canSteer ? "Steer" : busy ? "Queue" : "Send message"}
                title={busy && canSteer ? "Steer" : busy ? "Queue" : "Send"}
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full text-white cursor-pointer transition-transform active:scale-95",
                  busy && !canSteer
                    ? "bg-white/15 text-white/70 hover:bg-white/20"
                    : "bg-emerald-500 hover:bg-emerald-400 shadow-md"
                )}
              >
                {busy && !canSteer ? <Clock size={15} /> : <ArrowUp size={17} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </BeamHost>
  );
}
