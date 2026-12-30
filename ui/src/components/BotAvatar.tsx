import React from 'react';
import { Bot, MascotExpression } from '../types/composer';

interface BotAvatarProps {
  bot: Bot;
  state?: string;
  size?: number;
}

export function normalizeState(state?: MascotExpression | string): string {
  if (!state) return 'happy';
  if (state === 'busy') return 'thinking';
  if (state === 'sleepy') return 'sleeping';
  return state;
}

export function BotAvatar({ bot, state = 'happy', size = 40 }: BotAvatarProps) {
  const color = bot.avatarColor || '#38bdf8';

  return (
    <div
      style={{ width: `${size}px`, height: `${size}px`, backgroundColor: color }}
      className="relative shrink-0 flex items-center justify-center overflow-hidden border border-white/20 shadow-sm"
    >
      <span
        aria-hidden="true"
        className="font-semibold text-white select-none"
        style={{ fontSize: Math.max(11, Math.round(size * 0.42)), lineHeight: 1 }}
      >
        {String(bot.name || 'A').trim().charAt(0).toUpperCase() || 'A'}
      </span>
      {bot.busy && (
        <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white" />
      )}
    </div>
  );
}
