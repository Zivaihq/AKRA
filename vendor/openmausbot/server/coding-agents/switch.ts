// Switching agent or model mid-conversation, ported from the same policy T3
// Code uses (MIT), with AKRA's own names. The rule is: do the least that works.
// Same agent and instance changes the model in place; the same agent in another
// account restarts and resumes; another agent starts fresh with a handoff.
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
  selection: PooledSelection;
}

export interface AgentTarget extends AgentState {
  available: boolean;
}

export function decideAgentTransition(input: { current: AgentState | null; target: AgentTarget }): AgentTransition {
  const { current, target } = input;
  if (!target.available) return { type: "reject", reason: "That agent cannot run a turn now. Nothing was switched." };
  if (current === null) return { type: "create_with_handoff" };
  if (current.adapterId !== target.adapterId) return { type: "create_with_handoff" };
  if (current.instanceId !== target.instanceId) return { type: "restart_and_resume" };
  return current.selection.model === target.selection.model &&
    (current.selection.effort ?? "") === (target.selection.effort ?? "") &&
    (current.selection.variant ?? "") === (target.selection.variant ?? "")
    ? { type: "reuse" }
    : { type: "switch_model_in_session" };
}

export interface HandoffMessage {
  role: "user" | "assistant";
  text: string;
  /** A command result or tool note: kept ahead of older chatter when room is short. */
  key?: boolean;
}

export interface HandoffInput {
  messages: readonly HandoffMessage[];
  /** The next message. It is never shortened, and it is never dropped. */
  prompt: string;
  maxChars?: number;
}

export const HANDOFF_DEFAULT_CHARS = 16_000;
export const HANDOFF_MIN_CHARS = 4_096;
export const HANDOFF_MAX_CHARS = 64_000;

const clip = (text: string, room: number) => (text.length <= room ? text : `${text.slice(0, Math.max(0, room - 1))}…`);

/**
 * A budgeted history for a new agent. The original request comes first and
 * whole when it fits; recent turns come next, newest first, until the budget
 * is spent; key command outcomes are kept before older chatter. The new prompt
 * is added untouched and is not counted against the history budget.
 */
export function buildHandoff(input: HandoffInput): string {
  const budget = Math.min(HANDOFF_MAX_CHARS, Math.max(HANDOFF_MIN_CHARS, input.maxChars ?? HANDOFF_DEFAULT_CHARS));
  const messages = input.messages.filter((message) => message.text.trim() !== "");
  if (!messages.length) return input.prompt;
  const first = messages[0]!;
  const rest = messages.slice(1);
  const recent = [...rest].reverse();

  // Key outcomes first, then the newest turns, then older ones, without duplicates.
  const picked = new Set<HandoffMessage>();
  let used = 0;
  for (const message of [...recent.filter((one) => one.key), ...recent]) {
    if (picked.has(message) || used >= budget) continue;
    picked.add(message);
    used += message.text.length + 32;
  }
  const ordered = [...picked].reverse();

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
