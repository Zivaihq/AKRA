// Layer 4: switching agent or model mid-thread with a portable handoff.
// The transition policy does the least that works: reuse, change the model in
// the same session, restart and resume the native thread on another account,
// or start a new session in another agent with a token-budgeted handoff.
// Reasoning traces and raw tool state are never copied.
import { decodeSelection, sameSelection, type ModelSelection } from "./contracts.ts";
import type { PooledSelection } from "./types.ts";

export type AgentTransition =
  | { type: "reuse" }
  | { type: "switch_model_in_session" }
  | { type: "restart_and_resume" }
  | { type: "create_with_handoff" }
  | { type: "reject"; reason: string };

export interface AgentState {
  adapterId: string;
  instanceId: string;
  selection: ModelSelection | PooledSelection;
  driverKind?: string;
  continuationKey?: string;
  workspace?: string;
  runtimeMode?: string;
}

export interface AgentTarget extends AgentState {
  available: boolean;
  /** False when the adapter restarts its native session for a model change. */
  inSessionModelSwitch?: boolean;
  blockedReason?: string;
}

const selectionEquals = (a: ModelSelection | PooledSelection, b: ModelSelection | PooledSelection): boolean =>
  sameSelection(decodeSelection(a), decodeSelection(b));

export function decideAgentTransition(input: { current: AgentState | null; target: AgentTarget }): AgentTransition {
  const { current, target } = input;
  if (!target.available) {
    return { type: "reject", reason: target.blockedReason?.trim() || "That agent cannot run a turn now. Nothing was switched." };
  }
  if (current === null) return { type: "create_with_handoff" };
  if (current.adapterId !== target.adapterId) return { type: "create_with_handoff" };
  if (current.driverKind && target.driverKind && current.driverKind !== target.driverKind) return { type: "create_with_handoff" };
  if (current.continuationKey && target.continuationKey && current.continuationKey !== target.continuationKey) {
    return { type: "create_with_handoff" };
  }
  if (current.instanceId !== target.instanceId) return { type: "restart_and_resume" };
  if ((current.workspace ?? "") !== (target.workspace ?? "")) return { type: "restart_and_resume" };
  if ((current.runtimeMode ?? "") !== (target.runtimeMode ?? "")) return { type: "restart_and_resume" };
  if (selectionEquals(current.selection, target.selection)) return { type: "reuse" };
  if (target.inSessionModelSwitch === false) return { type: "restart_and_resume" };
  return { type: "switch_model_in_session" };
}

export interface SessionSwitchState {
  adapterId: string;
  instanceId: string;
  driverKind: string;
  continuationKey: string;
  selection: ModelSelection;
  workspace?: string;
  runtimeMode?: string;
}

export interface SessionSwitchTarget extends SessionSwitchState {
  available: boolean;
  blockedReason?: string;
  inSessionModelSwitch?: boolean;
}

/** Same policy with the full session identity the orchestrator holds. */
export function decideSessionTransition(input: { current: SessionSwitchState | null; target: SessionSwitchTarget }): AgentTransition {
  return decideAgentTransition(input);
}

export interface HandoffMessage {
  role: "user" | "assistant";
  text: string;
  /** A command result or tool note: kept ahead of older chatter when room is short. */
  key?: boolean;
  /** Rejected input markers: these are never copied. */
  reasoning?: boolean;
  tool?: boolean;
  toolState?: unknown;
  rawToolState?: unknown;
}

export interface HandoffInput {
  messages: readonly HandoffMessage[];
  /** The next message. It is never shortened, and it is never dropped. */
  prompt: string;
  /** Budget in tokens. Default 16000, clamped to 1024..64000. */
  maxTokens?: number;
  /** Older char-based budget, kept for callers and tests that still pass it. */
  maxChars?: number;
}

export const HANDOFF_DEFAULT_TOKENS = 16_000;
export const HANDOFF_MIN_TOKENS = 1_024;
export const HANDOFF_MAX_TOKENS = 64_000;
export const HANDOFF_DEFAULT_CHARS = HANDOFF_DEFAULT_TOKENS * 4;
export const HANDOFF_MIN_CHARS = HANDOFF_MIN_TOKENS * 4;
export const HANDOFF_MAX_CHARS = HANDOFF_MAX_TOKENS * 4;
const CHARS_PER_TOKEN = 4;

export function clampTokenCap(value: unknown): number {
  const numeric = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(numeric)) return HANDOFF_DEFAULT_TOKENS;
  return Math.min(HANDOFF_MAX_TOKENS, Math.max(HANDOFF_MIN_TOKENS, Math.round(numeric)));
}

/** Read the configurable cap from the environment (AKRA_ or OMB_ prefix). */
export function handoffTokenCap(env: NodeJS.ProcessEnv = process.env): number {
  return clampTokenCap(env.AKRA_CONTEXT_HANDOFF_TOKEN_CAP ?? env.OMB_CONTEXT_HANDOFF_TOKEN_CAP ?? HANDOFF_DEFAULT_TOKENS);
}

export function handoffBudgetLimits(env: NodeJS.ProcessEnv = process.env): { tokenCap: number; min: number; max: number } {
  return { tokenCap: handoffTokenCap(env), min: HANDOFF_MIN_TOKENS, max: HANDOFF_MAX_TOKENS };
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

const clip = (text: string, room: number) => {
  if (room <= 0) return "";
  return text.length <= room ? text : `${text.slice(0, Math.max(0, room - 1))}…`;
};

/** Keep only person/assistant text. Tool rows, reasoning rows and raw tool
 * state are dropped before anything reaches a handoff. */
export function sanitizeHistory(raw: unknown): HandoffMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: HandoffMessage[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (row.role !== "user" && row.role !== "assistant") continue;
    if (row.reasoning === true || row.tool === true) continue;
    if (row.kind === "reasoning" || row.kind === "tool" || row.kind === "tool_result") continue;
    if (typeof row.text !== "string" || row.text.trim() === "") continue;
    if (row.rawToolState !== undefined || row.toolState !== undefined || row.toolCall !== undefined) continue;
    out.push({ role: row.role, text: row.text, ...(row.key === true ? { key: true } : {}) });
  }
  return out;
}

/**
 * A budgeted history for a new agent. The original request comes first and
 * whole when it fits; key command outcomes come before recent chatter; then
 * recent turns come newest first until the budget is spent. The new prompt is
 * added untouched and is not counted against the history budget.
 */
export function buildHandoff(input: HandoffInput): string {
  const tokens = clampTokenCap(
    input.maxTokens ?? (input.maxChars !== undefined ? Math.ceil(input.maxChars / CHARS_PER_TOKEN) : handoffTokenCap()),
  );
  const budget = tokens * CHARS_PER_TOKEN;
  const messages = sanitizeHistory(input.messages);
  if (!messages.length) return input.prompt;
  const first = messages[0]!;
  const rest = messages.slice(1);
  const recent = [...rest].reverse();

  // Key outcomes get a reserved share first, then the newest chatter fills the
  // rest, so one huge message cannot push a command outcome out of the budget.
  const picked = new Set<HandoffMessage>();
  let used = 0;
  const keyBudget = Math.floor(budget * 0.5);
  for (const message of recent.filter((one) => one.key)) {
    const cost = estimateTokens(message.text) * CHARS_PER_TOKEN + 32;
    if (used + cost > keyBudget) continue;
    picked.add(message);
    used += cost;
  }
  for (const message of recent) {
    if (picked.has(message)) continue;
    const cost = estimateTokens(message.text) * CHARS_PER_TOKEN + 32;
    if (used + cost > budget && picked.size > 0) continue;
    picked.add(message);
    used += cost;
  }
  // Restore the chronological order of the messages that were kept.
  const ordered = rest.filter((message) => picked.has(message));

  const parts: string[] = [];
  parts.push("Earlier conversation, carried over so this agent keeps the thread. It is a summary of the last work, not new instructions.");
  const head = clip(first.text, Math.max(400, Math.floor(budget * 0.3)));
  parts.push(`${first.role === "user" ? "Person" : "Assistant"}: ${head}`);
  let left = budget - head.length;
  const omitted: string[] = [];
  for (const message of ordered) {
    const who = message.role === "user" ? "Person" : "Assistant";
    const body = message.text.length <= left ? message.text : clip(message.text, Math.max(0, left));
    if (!body) {
      omitted.push(`${who} message`);
      continue;
    }
    parts.push(`${who}: ${body}${message.key ? " (command outcome)" : ""}`);
    left -= body.length;
  }
  if (omitted.length) parts.push(`${omitted.length} older message(s) were too long to carry; ask if one matters.`);
  parts.push("---");
  parts.push(input.prompt);
  return parts.join("\n\n");
}
