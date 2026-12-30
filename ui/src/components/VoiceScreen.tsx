import React, { useState, useEffect } from 'react';
import { RobotHead } from 'robot-heads';
import { Radio, Mic, MicOff, PhoneOff, Sparkles, Volume2, AudioWaveform } from 'lucide-react';
import { useMicrophone } from 'voice-glow';

export interface VoiceScreenProps {
  mic?: ReturnType<typeof useMicrophone>;
  stream?: MediaStream | null;
  isCallMuted?: boolean;
  onToggleMute?: () => void;
  onEndCall?: () => void;
  callDuration?: number;
  formatDuration?: (sec: number) => string;
  onNotify?: (msg: string) => void;
  soundEnabled?: boolean;
}

export function VoiceScreen({
  mic: propMic,
  stream,
  isCallMuted = false,
  onToggleMute,
  onEndCall,
  callDuration = 0,
  formatDuration = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  },
  onNotify,
  soundEnabled = true,
}: VoiceScreenProps) {
  // If no mic prop is passed, initialize an internal one gracefully
  const fallbackMic = useMicrophone({ constraints: {} });
  const mic = propMic || fallbackMic;

  const [activeSpeechIndex, setActiveSpeechIndex] = useState(0);
  const sampleAssistantDialogue = [
    "I'm listening. Ask me to draft, search, summarize, or inspect code.",
    "Microphone stream connected with sound-reactive beam.",
    "Voice beam frequency calibrated. Ambient noise filtering engaged.",
    "Speech synthesis ready. You can speak whenever you're ready.",
  ];

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveSpeechIndex((prev) => (prev + 1) % sampleAssistantDialogue.length);
    }, 6000);
    return () => clearInterval(interval);
  }, [sampleAssistantDialogue.length]);

  const isLive = mic.state === 'live';

  return (
    <div className="w-full p-5 text-white flex flex-col gap-4 select-none">
      {/* Top Header Row */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.25)]">
              <Radio className="w-5 h-5 animate-pulse" />
            </div>
            <span className="absolute -bottom-1 -right-1 w-3 h-3 bg-emerald-400 border-2 border-black rounded-full animate-ping" />
            <span className="absolute -bottom-1 -right-1 w-3 h-3 bg-emerald-400 border-2 border-black rounded-full" />
          </div>

          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white tracking-tight">Assistant Voice Call</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-semibold border border-emerald-400/30">
                {formatDuration(callDuration)}
              </span>
            </div>
            <span className="text-[11px] text-white/60 truncate flex items-center gap-1.5">
              <span className="flex items-center gap-0.5 h-2.5">
                <span className="w-0.5 h-2 bg-emerald-400 animate-pulse" />
                <span className="w-0.5 h-3 bg-emerald-400 animate-pulse delay-75" />
                <span className="w-0.5 h-1.5 bg-emerald-400 animate-pulse delay-150" />
              </span>
              24kHz HD Audio • Sound-Reactive VoiceBeam
            </span>
          </div>
        </div>

        {/* Quick Action Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              className={`p-2 rounded-full border transition-all cursor-pointer ${
                isCallMuted
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                  : 'bg-white/10 hover:bg-white/20 border-white/15 text-white/90'
              }`}
              title={isCallMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {isCallMuted ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
          )}

          {onEndCall && (
            <button
              type="button"
              onClick={onEndCall}
              className="px-3.5 py-1.5 rounded-full bg-red-500/80 hover:bg-red-500 text-white text-xs font-medium flex items-center gap-1.5 shadow-lg shadow-red-500/20 active:scale-95 cursor-pointer transition-all"
              title="End session"
            >
              <PhoneOff size={13} />
              <span>End Call</span>
            </button>
          )}
        </div>
      </div>

      {/* Center Assistant Visualizer & Sound Wave Screen */}
      <div className="relative w-full py-4 px-4 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col items-center justify-center gap-3 overflow-hidden">
        {/* Glow backdrop behind assistant */}
        <div className="absolute inset-0 bg-radial from-emerald-500/10 via-transparent to-transparent pointer-events-none" />

        {/* Animated Robot Avatar */}
        <div className="relative flex items-center justify-center">
          <div className="w-[74px] h-[74px] rounded-full bg-white/5 border border-white/15 flex items-center justify-center shadow-xl backdrop-blur-md">
            <RobotHead
              shape="circle"
              state={isLive ? 'listening' : isCallMuted ? 'idle' : 'thinking'}
              color="#ffffff"
              trimColor="#10b981"
              screenColor="#ffffff"
              speed={isLive ? 1.8 : 1.2}
              antenna={false}
              floorShadow={false}
              size={64}
            />
          </div>
          {isLive && (
            <span className="absolute -inset-1.5 rounded-full border border-emerald-400/40 animate-ping pointer-events-none" />
          )}
        </div>

        {/* Assistant Speech / Prompt Box */}
        <div className="text-center max-w-sm px-2">
          <p className="text-xs text-white/90 font-medium leading-relaxed">
            {isCallMuted
              ? 'Microphone muted. Click the mic button to unmute.'
              : isLive
              ? 'Listening to your voice in real time... Speak anytime!'
              : sampleAssistantDialogue[activeSpeechIndex]}
          </p>
          <span className="text-[10px] text-white/40 block mt-1 font-mono">
            {isLive ? '• Microphone LIVE • Mobile Beam Active' : '• Voice Standby • Press Listen to start mic'}
          </span>
        </div>

        {/* Dynamic Waveform Bars */}
        <div className="flex items-center justify-center gap-1 h-5 pt-1">
          {[40, 75, 55, 90, 60, 100, 70, 85, 45, 95, 65, 80, 50].map((h, idx) => (
            <span
              key={idx}
              className={`w-1 rounded-full transition-all duration-150 ${
                isLive
                  ? 'bg-gradient-to-t from-emerald-400 to-cyan-300'
                  : 'bg-white/20'
              }`}
              style={{
                height: isLive ? `${Math.max(6, (h / 100) * 20)}px` : '4px',
                animation: isLive ? `pulse 1s ease-in-out infinite ${idx * 0.08}s` : 'none',
              }}
            />
          ))}
        </div>
      </div>

      {/* Screen Footer with explicit Listen action button */}
      <div className="flex items-center justify-between pt-1 text-xs">
        <button
          type="button"
          onClick={() => {
            mic.start();
            onNotify?.(isLive ? 'Microphone stream is live' : 'Microphone access requested');
          }}
          className={`px-4 py-2 rounded-full font-medium transition-all flex items-center gap-2 cursor-pointer shadow-lg active:scale-95 ${
            isLive
              ? 'bg-emerald-500 text-zinc-950 font-semibold shadow-emerald-500/30 ring-2 ring-emerald-400/40'
              : 'bg-white/15 hover:bg-white/25 text-white border border-white/20 hover:border-white/30'
          }`}
        >
          <Mic className={`w-3.5 h-3.5 ${isLive ? 'animate-pulse text-zinc-950' : 'text-emerald-400'}`} />
          <span>{isLive ? 'Listening (Live)' : 'Listen'}</span>
        </button>

        <div className="flex items-center gap-2 text-[11px] text-white/50">
          <span className="flex items-center gap-1 font-mono">
            <span className={`w-1.5 h-1.5 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-white/30'}`} />
            {isLive ? 'Mobile Beam Flowing' : 'Ready'}
          </span>
        </div>
      </div>
    </div>
  );
}
export default VoiceScreen;
