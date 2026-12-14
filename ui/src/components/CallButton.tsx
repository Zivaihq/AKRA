import React from 'react';
import { Bot } from '../types/composer';
import { PhoneCall } from 'lucide-react';

interface CallButtonProps {
  bot: Bot;
  placement?: string;
  onStartCall?: (bot: Bot) => void;
}

export function CallButton({ bot, placement = 'composer', onStartCall }: CallButtonProps) {
  return (
    <button
      type="button"
      title={`Start audio call with ${bot.name}`}
      onClick={() => {
        onStartCall?.(bot);
        window.dispatchEvent(
          new CustomEvent('evie:action', { detail: { name: 'call', botId: bot.id } })
        );
      }}
      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white"
    >
      <PhoneCall size={15} className="text-emerald-400 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-medium text-white">
        Start voice call
      </span>
      <span className="text-[10px] text-emerald-400/80 font-mono">Ready</span>
    </button>
  );
}
