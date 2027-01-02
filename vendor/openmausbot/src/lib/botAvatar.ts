// Bot avatar mapping for all coding agents
// Maps agent driverKind to bot-avatars type

import { BotAvatar as BotAvatarLib } from "bot-avatars";

export type BotAvatarType =
  | "clover" | "flower" | "triangle" | "square"
  | "blob" | "ghost" | "circle" | "drop"
  | "star" | "droid" | "mech" | "alien"
  | "hexagon" | "cat" | "cloud" | "pill"
  | "pebble" | "puddle";

// Fixed mapping from driverKind to bot-avatars type — one fixed body per agent
export const AGENT_TO_BOT_AVATAR: Record<string, BotAvatarType> = {
  // Claude family
  "claude": "star",
  "claude-code": "star",
  "claudeCode": "star",
  "anthropic": "star",
  // Codex family
  "codex": "clover",
  "codexAgent": "clover",
  "codex-agent": "clover",
  "openai-codex": "clover",
  // OpenCode family
  "openCode": "flower",
  "opencode": "flower",
  "opencodeGo": "flower",
  "opencode-go": "flower",
  // Copilot family
  "copilot": "square",
  "copilotAgent": "square",
  "copilot-agent": "square",
  "github-copilot": "square",
  // Kiro
  "kiroAgent": "circle",
  "kiro": "circle",
  "kiro-agent": "circle",
  // Antigravity
  "antigravity": "triangle",
  "antigravityAgent": "triangle",
  "antigravity-agent": "triangle",
  // Grok / Grok Build
  "grokBuild": "hexagon",
  "grokBuildAgent": "hexagon",
  "grok-build": "hexagon",
  "grok": "hexagon",
  "grokAgent": "hexagon",
  "grok-agent": "hexagon",
  "xai-grok": "hexagon",
  // Muse
  "museCode": "flower",
  "muse": "flower",
  "muse-code": "flower",
  // Pi
  "piAgent": "droid",
  "pi": "droid",
  "pi-agent": "droid",
  // Freebuff — simple capsule/pill mark
  "freebuff": "pill",
  "freebuffAgent": "pill",
  "freebuff-agent": "pill",
  "freebuffAcp": "pill",
  // FreeLLMAPI
  "freeLLMAPI": "mech",
  "freellmapi": "mech",
  "free-llm-api": "mech",
  "customAcp": "alien",
  "custom-acp": "alien",
};

export { BotAvatarLib };

/** Get bot-avatars type for a driverKind */
export function getBotAvatarType(driverKind: string): BotAvatarType {
  return AGENT_TO_BOT_AVATAR[driverKind] || "clover";
}

/** Get consistent seed for an agent to avoid rows moving in unison */
export function getAgentSeed(driverKind: string, instanceId: string): number {
  let hash = 0;
  const str = driverKind + instanceId;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 1000000;
}

/** Determine agent state for avatar display */
export type BotAvatarState = "working" | "sleeping" | "default";

export function getBotAvatarState(
  agentState: { availability?: string; authenticated?: boolean } | undefined,
  isActive: boolean
): BotAvatarState {
  if (!agentState) return "default";
  if (agentState.availability === "unavailable" || agentState.authenticated === false) {
    return "sleeping";
  }
  if (isActive) return "working";
  return "default";
}
