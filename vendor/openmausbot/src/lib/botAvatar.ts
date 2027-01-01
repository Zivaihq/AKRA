// Bot avatar mapping for t3code agents
// Maps agent driverKind to bot-avatars type

import type { AgentPoolState } from "@/state/store";

export type BotAvatarType = 
  | "clover" | "flower" | "triangle" | "square" 
  | "blob" | "ghost" | "circle" | "drop" 
  | "star" | "droid" | "mech" | "alien" 
  | "hexagon" | "cat" | "cloud" | "pill" 
  | "pebble" | "puddle";

// Fixed mapping from t3code driverKind to bot-avatars type
export const AGENT_TO_BOT_AVATAR: Record<string, BotAvatarType> = {
  "claude": "star",
  "claude-code": "star",
  "codex": "clover",
  "codexAgent": "clover",
  "openCode": "flower",
  "opencode": "flower",
  "copilot": "square",
  "copilotAgent": "square",
  "antigravity": "triangle",
  "grokBuild": "hexagon",
  "grokBuildAgent": "hexagon",
  "grok": "hexagon",
  "grokAgent": "hexagon",
  "kiroAgent": "circle",
  "kiro": "circle",
  "piAgent": "star",
  "pi": "star",
  "museCode": "flower",
  "muse": "flower",
  "opencodeGo": "flower",
  "opencode": "flower",
  "copilot": "square",
  "copilotAgent": "square",
  "antigravity": "triangle",
  "grokBuild": "hexagon",
  "grokBuildAgent": "hexagon",
  "grok": "hexagon",
  "grokAgent": "hexagon",
  "kiroAgent": "circle",
  "kiro": "circle",
  "piAgent": "star",
  "pi": "star",
  "museCode": "flower",
  "muse": "flower",
  "opencodeGo": "flower",
  "opencode": "flower",
  "copilot": "square",
  "copilotAgent": "square",
  "antigravity": "triangle",
  "grokBuild": "hexagon",
  "grokBuildAgent": "hexagon",
  "grok": "hexagon",
  "grokAgent": "hexagon",
  "kiroAgent": "circle",
  "kiro": "circle",
  "piAgent": "star",
  "pi": "star",
  "museCode": "flower",
  "muse": "flower",
  "opencodeGo": "flower",
  "opencode": "flower",
  "copilot": "square",
  "copilotAgent": "square",
  "antigravity": "triangle",
  "grokBuild": "hexagon",
  "grokBuildAgent": "hexagon",
  "grok": "hexagon",
  "grokAgent": "hexagon",
  "kiroAgent": "circle",
  "kiro": "circle",
  "piAgent": "star",
  "pi": "star",
  "museCode": "flower",
  "muse": "flower",
};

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
  agentState: AgentPoolState | undefined,
  isActive: boolean
): BotAvatarState {
  if (!agentState) return "default";
  if (agentState.availability === "unavailable" || agentState.authenticated === false) {
    return "sleeping";
  }
  if (isActive) return "working";
  return "default";
}
