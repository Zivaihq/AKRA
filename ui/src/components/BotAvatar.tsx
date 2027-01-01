import React from 'react';
import { Bot, MascotExpression } from '../types/composer';
import { BotAvatar as BotAvatarLib } from 'bot-avatars';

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

// Map bot driverKind to bot-avatars type
function getBotAvatarType(driverKind: string): string {
  const map: Record<string, string> = {
    'claude': 'star',
    'claude-code': 'star',
    'codex': 'clover',
    'opencode': 'flower',
    'copilot': 'square',
    'antigravity': 'triangle',
    'grok': 'hexagon',
    'grok-build': 'hexagon',
    'kiro': 'circle',
    'pi': 'droid',
    'muse': 'flower',
    'freellmapi': 'mech',
  };
  return map[driverKind] || 'clover';
}

// Generate consistent seed from driverKind + bot id
function getAgentSeed(driverKind: string, botId: string): number {
  let hash = 0;
  const str = driverKind + botId;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 1000000;
}

// Map composer state to bot-avatars state
function getBotAvatarState(state: string): 'default' | 'working' | 'sleeping' {
  if (state === 'thinking' || state === 'busy') return 'working';
  if (state === 'sleeping') return 'sleeping';
  return 'default';
}

export function BotAvatar({ bot, state = 'happy', size = 40 }: BotAvatarProps) {
  const normState = normalizeState(state);
  const botAvatarState = getBotAvatarState(normState);
  const avatarType = getBotAvatarType(bot.driverKind || 'custom');
  const seed = getAgentSeed(bot.driverKind || 'custom', bot.id || '');

  return (
    <BotAvatarLib
      type={avatarType as any}
      state={botAvatarState}
      size={size}
      seed={seed}
      theme="light"
      shading="crisp"
      className="block shrink-0"
      style={{ width: size, height: size }}
    />
  );
}
