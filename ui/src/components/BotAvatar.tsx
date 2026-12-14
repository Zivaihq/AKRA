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
  const normState = normalizeState(state);
  const color = bot.avatarColor || '#38bdf8';

  return (
    <div
      style={{ width: `${size}px`, height: `${size}px`, backgroundColor: color }}
      className="relative shrink-0 rounded-full flex items-center justify-center overflow-hidden border border-white/20 shadow-sm"
    >
      {/* Robot Face SVG */}
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-3/4 h-3/4 text-white">
        <path d="M4 10H20V18C20 19.1046 19.1046 20 18 20H6C4.89543 20 4 19.1046 4 18V10Z" fill="currentColor" fillOpacity="0.3" />
        <rect x="7" y="6" width="10" height="8" rx="2" fill="white" />
        <circle cx="9.5" cy="9" r="1" fill={color} />
        <circle cx="14.5" cy="9" r="1" fill={color} />
        {normState === 'happy' && <path d="M10 12H14" stroke={color} strokeWidth="1.5" strokeLinecap="round" />}
        {normState === 'thinking' && <path d="M10 12H14" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1 2" />}
        {normState === 'sleeping' && <circle cx="12" cy="12" r="0.5" fill={color} />}
      </svg>
      {bot.busy && (
        <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white" />
      )}
    </div>
  );
}
