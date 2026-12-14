import React, { useState } from 'react';
import { History, Play, Pause, SkipBack, SkipForward, X, CheckCircle, Terminal, Sparkles, FileText, Bot } from 'lucide-react';
import { motion } from 'motion/react';

interface TurnStep {
  id: number;
  label: string;
  tool?: string;
  time: string;
  summary: string;
  status: 'completed' | 'active' | 'pending';
}

const SAMPLE_TURNS: TurnStep[] = [
  {
    id: 1,
    label: 'Turn 1',
    tool: 'User input',
    time: '10:42:01',
    summary: 'Initial query: "Add drawer to typing bar with upward settings popup"',
    status: 'completed',
  },
  {
    id: 2,
    label: 'Turn 2',
    tool: 'Inspect repo',
    time: '10:42:15',
    summary: 'Inspected file tree, motion/react dependencies, and audio utils',
    status: 'completed',
  },
  {
    id: 3,
    label: 'Turn 3',
    tool: 'Components',
    time: '10:42:48',
    summary: 'Built BotAvatar, RenameTitle, ModelPicker, and ApprovalModeSelector',
    status: 'completed',
  },
  {
    id: 4,
    label: 'Turn 4',
    tool: 'Timeline Rail',
    time: '10:43:12',
    summary: 'Integrated upward floating Timeline scrubber rail above typing bar',
    status: 'active',
  },
  {
    id: 5,
    label: 'Turn 5',
    tool: 'Verification',
    time: '10:43:30',
    summary: 'Interactive testing & build verification',
    status: 'pending',
  },
];

interface TimelineRailProps {
  onClose?: () => void;
  onSelectTurn?: (turnId: number) => void;
}

export function TimelineRail({ onClose, onSelectTurn }: TimelineRailProps) {
  const [currentTurn, setCurrentTurn] = useState<number>(4);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const activeTurn = SAMPLE_TURNS.find((t) => t.id === currentTurn) || SAMPLE_TURNS[3];

  const handleStepPrev = () => {
    setCurrentTurn((prev) => Math.max(1, prev - 1));
  };

  const handleStepNext = () => {
    setCurrentTurn((prev) => Math.min(SAMPLE_TURNS.length, prev + 1));
  };

  const togglePlayback = () => {
    setIsPlaying((prev) => !prev);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98 }}
      transition={{ type: 'spring', damping: 25, stiffness: 260 }}
      className="w-full mb-3 rounded-2xl border border-white/15 bg-[#14151a]/95 backdrop-blur-xl p-3 shadow-2xl text-white select-none z-30"
    >
      {/* Top Header: Scrubbing Status + Controls */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10 text-xs">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-lg bg-white/10 text-white/90">
            <History size={13} className="text-amber-400" />
          </div>
          <span className="font-semibold text-white/90">Transcript Timeline Rail</span>
          <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[10px] text-white/60 font-mono">
            Scrubbing Turn {currentTurn} of {SAMPLE_TURNS.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleStepPrev}
            disabled={currentTurn <= 1}
            title="Previous turn"
            className="p-1 rounded hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent text-white/80"
          >
            <SkipBack size={13} />
          </button>
          <button
            type="button"
            onClick={togglePlayback}
            title={isPlaying ? 'Pause replay' : 'Play replay'}
            className="p-1 rounded hover:bg-white/10 text-white/90"
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            type="button"
            onClick={handleStepNext}
            disabled={currentTurn >= SAMPLE_TURNS.length}
            title="Next turn"
            className="p-1 rounded hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent text-white/80"
          >
            <SkipForward size={13} />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close timeline rail"
              className="ml-1 p-1 rounded hover:bg-white/10 text-white/40 hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Scrub Rail Track */}
      <div className="relative py-2 px-1">
        <div className="relative flex items-center justify-between">
          {/* Track line behind dots */}
          <div className="absolute left-2 right-2 top-1/2 -translate-y-1/2 h-[3px] bg-white/10 rounded-full" />
          <div
            className="absolute left-2 top-1/2 -translate-y-1/2 h-[3px] bg-gradient-to-r from-amber-400 to-amber-500 rounded-full transition-all duration-300"
            style={{
              width: `${((currentTurn - 1) / (SAMPLE_TURNS.length - 1)) * 96}%`,
            }}
          />

          {SAMPLE_TURNS.map((t) => {
            const isPassed = t.id < currentTurn;
            const isCurrent = t.id === currentTurn;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setCurrentTurn(t.id);
                  onSelectTurn?.(t.id);
                }}
                className="relative z-10 flex flex-col items-center group cursor-pointer"
                title={`${t.label}: ${t.summary}`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-medium transition-all duration-200 ${
                    isCurrent
                      ? 'bg-amber-400 text-black shadow-[0_0_12px_rgba(251,191,36,0.8)] scale-110 ring-2 ring-white/60'
                      : isPassed
                      ? 'bg-white/80 text-black hover:scale-105'
                      : 'bg-[#222] border border-white/20 text-white/40 hover:border-white/40'
                  }`}
                >
                  {t.id}
                </div>
                <span
                  className={`mt-1 text-[10px] transition-colors ${
                    isCurrent
                      ? 'text-amber-400 font-semibold'
                      : 'text-white/40 group-hover:text-white/70'
                  }`}
                >
                  {t.time}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Turn Scrubbing Preview Box */}
      <div className="mt-2 p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="p-1 rounded bg-amber-400/10 text-amber-400 shrink-0">
            <Terminal size={12} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-medium text-white text-[12px]">
                {activeTurn.label} &bull; {activeTurn.tool}
              </span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-white/10 text-white/50">
                {activeTurn.time}
              </span>
            </div>
            <p className="text-[11px] text-white/60 truncate">
              {activeTurn.summary}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(
              new CustomEvent('evie:action', {
                detail: { name: 'turn', turnId: activeTurn.id },
              })
            );
          }}
          className="shrink-0 ml-2 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors"
        >
          Jump to Turn
        </button>
      </div>
    </motion.div>
  );
}
