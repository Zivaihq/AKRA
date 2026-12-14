import React from 'react';
import { Radio } from 'lucide-react';

interface LiveCallChipProps {
  currentBotId: string;
  onOpen?: (botId: string, threadId: string) => void;
}

export function LiveCallChip({ currentBotId, onOpen }: LiveCallChipProps) {
  return (
    <button
      type="button"
      title="Rejoin active audio call"
      onClick={() => onOpen?.(currentBotId, 'live-session')}
      className="flex w-full items-center gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1.5 text-left text-[13px] text-emerald-300 transition-colors hover:bg-emerald-500/20"
    >
      <Radio size={14} className="text-emerald-400 shrink-0 animate-pulse" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-medium">
        Rejoin live call
      </span>
      <span className="flex items-center gap-0.5 h-3">
        <span className="w-0.5 h-2 bg-emerald-400 animate-pulse" />
        <span className="w-0.5 h-3 bg-emerald-400 animate-pulse [animation-delay:0.15s]" />
        <span className="w-0.5 h-1.5 bg-emerald-400 animate-pulse [animation-delay:0.3s]" />
      </span>
    </button>
  );
}
