// Layer 2: coding orchestrator. Starts real agent sessions, sends turns, maps
// engine runtime events to typed coding-agent events, cancels runs, answers
// approvals, and switches agent/model mid-thread.
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import type { RuntimeEvent } from "../contracts.ts";
import {
  decodeOptionSelections,
  decodeSelection,
  encodeSelection,
  sameSelection,
  type CodingAgentEvent,
  type CodingAgentTransitionType,
  type ModelSelection,
  type ProviderOptionSelections,
} from "./contracts.ts";
import type { CodingAgentRegistry } from "./registry-state.ts";
import {
  buildHandoff,
  decideSessionTransition,
  estimateTokens,
  handoffTokenCap,
  sanitizeHistory,
  type AgentTransition,
  type HandoffMessage,
  type SessionSwitchState,
  type SessionSwitchTarget,
} from "./switch.ts";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type CodingAgentEventDraft = DistributiveOmit<CodingAgentEvent, "seq" | "at">;

export interface TurnOutcome {
  ok: boolean;
  text: string;
  turnId?: string;
  error?: string;
  stopped?: boolean;
  usage?: unknown;
}

export interface TurnResult extends TurnOutcome {
  threadId: string;
  runtimeThreadId: string;
  instanceId: string;
  model: string;
  pending?: boolean;
  transition?: CodingAgentTransitionType;
}

export interface SessionView {
  threadId: string;
  runtimeThreadId: string;
  instanceId: string;
  selection: ModelSelection;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  sessionId?: string;
  turns: number;
  messages: HandoffMessage[];
}

interface ActiveTurn {
  turnId?: string;
  text: string;
  finalText: string;
  settled: boolean;
  outcome?: TurnOutcome;
  waiters: Array<(outcome: TurnOutcome) => void>;
}

interface SessionRecord {
  threadId: string;
  runtimeThreadId: string;
  selection: ModelSelection;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  sessionId?: string;
  turns: number;
  messages: HandoffMessage[];
  events: CodingAgentEvent[];
  seq: number;
  active: ActiveTurn | null;
}

const MAX_STORED_EVENTS = 1_000;

export interface CodingOrchestratorOptions {
  registry: CodingAgentRegistry;
  handoffTokenCap?: () => number;
  turnTimeoutMs?: number;
}

export class CodingOrchestrator {
  private readonly registry: CodingAgentRegistry;
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly byRuntimeThread = new Map<string, string>();
  private readonly listeners = new Map<string, () => void>();
  private switchCounter = 0;
  private readonly maxTokens: () => number;
  private readonly turnTimeoutMs: number;

  constructor(options: CodingOrchestratorOptions) {
    this.registry = options.registry;
    this.maxTokens = options.handoffTokenCap ?? (() => handoffTokenCap());
    this.turnTimeoutMs = options.turnTimeoutMs ?? 120_000;
  }

  session(threadId: string): SessionView | null {
    const record = this.sessions.get(threadId);
    if (!record) return null;
    return {
      threadId: record.threadId,
      runtimeThreadId: record.runtimeThreadId,
      instanceId: record.selection.instanceId,
      selection: encodeSelection(record.selection),
      cwd: record.cwd,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...(record.sessionId ? { sessionId: record.sessionId } : {}),
      turns: record.turns,
      messages: [...record.messages],
    };
  }

  sessionsList(): SessionView[] {
    return [...this.sessions.keys()].map((id) => this.session(id)!).filter(Boolean);
  }

  async startSession(input: { threadId?: string; selection: unknown; cwd?: string; messages?: unknown }): Promise<SessionView> {
    const selection = decodeSelection(input.selection);
    if (!selection) throw new Error("Start needs a selection with instanceId and model.");
    await this.registry.refresh();
    this.registry.resolve(selection);
    const threadId = input.threadId?.trim() || `coding-${randomUUID()}`;
    if (this.sessions.has(threadId)) throw new Error(`A coding session with thread id "${threadId}" already exists.`);
    const cwd = this.resolveCwd(input.cwd);
    const now = new Date().toISOString();
    const record: SessionRecord = {
      threadId,
      runtimeThreadId: threadId,
      selection,
      cwd,
      createdAt: now,
      updatedAt: now,
      turns: 0,
      messages: sanitizeHistory(input.messages),
      events: [],
      seq: 0,
      active: null,
    };
    this.sessions.set(threadId, record);
    this.byRuntimeThread.set(threadId, threadId);
    this.ensureListener(selection.instanceId);
    this.pushEvent(record, {
      type: "session.started",
      threadId,
      instanceId: selection.instanceId,
      sessionId: threadId,
      model: selection.model,
    });
    return this.session(threadId)!;
  }

  async sendTurn(input: {
    threadId?: string;
    text: string;
    selection?: unknown;
    cwd?: string;
    wait?: boolean;
    timeoutMs?: number;
    messages?: unknown;
    botId?: string;
    system?: string;
  }): Promise<TurnResult> {
    const prompt = typeof input.text === "string" ? input.text : "";
    if (!prompt.trim()) throw new Error("A prompt is needed.");
    await this.registry.refresh();

    let record = input.threadId ? this.sessions.get(input.threadId) : undefined;
    if (record && record.active && !record.active.settled) {
      throw new Error("A turn is already running on this thread. Wait for it or cancel it first.");
    }
    let targetSelection: ModelSelection | null;
    if (input.selection !== undefined) {
      targetSelection = decodeSelection(input.selection);
      if (!targetSelection) throw new Error("The target selection needs instanceId and model.");
    } else {
      targetSelection = record ? encodeSelection(record.selection) : null;
    }
    let createdNow = false;
    if (!record) {
      if (!targetSelection) throw new Error("A selection with instanceId and model is needed for a new thread.");
      const created = await this.startSession({
        ...(input.threadId ? { threadId: input.threadId } : {}),
        selection: targetSelection,
        ...(input.cwd ? { cwd: input.cwd } : {}),
        ...(input.messages !== undefined ? { messages: input.messages } : {}),
      });
      record = this.sessions.get(created.threadId)!;
      createdNow = true;
    }
    const session = record;
    const previousSelection = encodeSelection(session.selection);
    const target = this.resolveTarget(targetSelection ?? previousSelection);
    const current = createdNow ? null : this.currentState(session);
    const transition: AgentTransition = decideSessionTransition({ current, target });
    if (transition.type === "reject") throw new Error(transition.reason ?? "That agent cannot run a turn now. Nothing was switched.");

    const nextCwd = input.cwd ? this.resolveCwd(input.cwd) : session.cwd;
    let outbound = prompt;
    if (transition.type === "create_with_handoff") {
      outbound = buildHandoff({ messages: session.messages, prompt, maxTokens: this.maxTokens() });
      // A brand new thread keeps its id; an existing thread starts a new native session.
      if (session.turns > 0 || session.sessionId !== undefined || session.runtimeThreadId !== session.threadId) {
        const oldRuntime = session.runtimeThreadId;
        if (this.byRuntimeThread.get(oldRuntime) === session.threadId) this.byRuntimeThread.delete(oldRuntime);
        this.switchCounter += 1;
        session.runtimeThreadId = `${session.threadId}#${this.switchCounter}`;
        this.byRuntimeThread.set(session.runtimeThreadId, session.threadId);
        session.sessionId = undefined;
      }
    }
    session.selection = target.selection;
    session.cwd = nextCwd;
    session.updatedAt = new Date().toISOString();
    session.messages.push({ role: "user", text: prompt });

    this.ensureListener(target.selection.instanceId);
    const active: ActiveTurn = { text: "", finalText: "", settled: false, waiters: [] };
    session.active = active;
    session.updatedAt = new Date().toISOString();
    let sent: { turnId: string };
    try {
      sent = await target.instance.orchestrationAdapter.sendTurn({
        threadId: session.runtimeThreadId,
        text: outbound,
        model: target.selection.model,
        ...(target.selection.options ? { options: target.selection.options } : {}),
        cwd: session.cwd,
        ...(input.botId ? { botId: input.botId } : {}),
        ...(input.system ? { system: input.system } : {}),
      });
    } catch (cause) {
      session.active = null;
      session.messages.pop();
      throw cause;
    }
    if (!active.turnId) active.turnId = sent.turnId;
    const base: TurnResult = {
      threadId: session.threadId,
      runtimeThreadId: session.runtimeThreadId,
      turnId: sent.turnId,
      instanceId: target.selection.instanceId,
      model: target.selection.model,
      ok: true,
      text: "",
      transition: transition.type,
    };
    if (!input.wait) return { ...base, pending: true };
    const outcome = await this.waitForTurn(active, input.timeoutMs ?? this.turnTimeoutMs);
    return {
      ...base,
      ...outcome,
      ...(outcome.turnId ? {} : { turnId: sent.turnId }),
      transition: transition.type,
    };
  }

  async cancel(threadId: string): Promise<boolean> {
    const session = this.sessions.get(threadId);
    if (!session) return false;
    const instance = this.registry.get(session.selection.instanceId);
    if (!instance) return false;
    try {
      await instance.orchestrationAdapter.cancel(session.runtimeThreadId, session.active?.turnId);
    } catch {
      return false;
    }
    const active = session.active;
    if (active && !active.settled) {
      active.outcome = { ok: false, text: active.finalText || active.text, stopped: true, ...(active.turnId ? { turnId: active.turnId } : {}) };
      active.settled = true;
      this.settleWaiters(active);
    }
    return true;
  }

  async respondToRequest(threadId: string, requestId: string, decision: { behavior: "allow" | "allow_always" | "deny" | "answer"; message?: string }): Promise<string> {
    const session = this.sessions.get(threadId);
    if (!session) throw new Error(`No coding session has thread id "${threadId}".`);
    const instance = this.registry.get(session.selection.instanceId);
    if (!instance) throw new Error("The coding agent for this session is no longer available.");
    return instance.orchestrationAdapter.respondToRequest(session.runtimeThreadId, requestId, decision);
  }

  events(threadId: string, after = 0): CodingAgentEvent[] {
    const session = this.sessions.get(threadId);
    if (!session) return [];
    const cursor = Number.isFinite(after) && after > 0 ? after : 0;
    return session.events.filter((event) => event.seq > cursor);
  }

  dispose(): void {
    for (const off of this.listeners.values()) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    this.listeners.clear();
  }

  private resolveCwd(input: string | undefined): string {
    const cwd = input?.trim() || process.cwd();
    if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error(`The working folder does not exist: ${cwd}`);
    return cwd;
  }

  private resolveTarget(selection: ModelSelection): SessionSwitchTarget & { instance: NonNullable<ReturnType<CodingAgentRegistry["get"]>> } {
    const resolved = this.registry.resolve(selection);
    const switchMode = resolved.instance.snapshot.capabilities.sessionModelSwitch;
    return {
      adapterId: resolved.driver.adapterId,
      instanceId: selection.instanceId,
      driverKind: resolved.row.driverKind,
      continuationKey: resolved.row.driverKind,
      selection: encodeSelection(selection),
      workspace: "",
      available: true,
      inSessionModelSwitch: switchMode !== "unsupported",
      instance: resolved.instance,
    };
  }

  private currentState(session: SessionRecord): SessionSwitchState {
    const entry = this.registry.entry(session.selection.instanceId);
    return {
      adapterId: entry?.driver.adapterId ?? "",
      instanceId: session.selection.instanceId,
      driverKind: entry?.row.driverKind ?? "",
      continuationKey: entry?.row.driverKind ?? "",
      selection: encodeSelection(session.selection),
      workspace: "",
    };
  }

  private ensureListener(instanceId: string): void {
    if (this.listeners.has(instanceId)) return;
    const instance = this.registry.get(instanceId);
    if (!instance) return;
    const off = instance.orchestrationAdapter.onEvent((event) => this.handleRuntimeEvent(instanceId, event));
    this.listeners.set(instanceId, off);
  }

  private pushEvent(session: SessionRecord, draft: CodingAgentEventDraft): void {
    session.seq += 1;
    const event = { ...draft, seq: session.seq, at: new Date().toISOString() } as CodingAgentEvent;
    session.events.push(event);
    if (session.events.length > MAX_STORED_EVENTS) session.events.splice(0, session.events.length - MAX_STORED_EVENTS);
  }

  private activeFor(session: SessionRecord, turnId?: string): ActiveTurn {
    if (!session.active || session.active.settled) {
      session.active = { ...(turnId ? { turnId } : {}), text: "", finalText: "", settled: false, waiters: [] };
    }
    if (turnId && !session.active.turnId) session.active.turnId = turnId;
    return session.active;
  }

  private handleRuntimeEvent(instanceId: string, event: RuntimeEvent): void {
    const publicId = this.byRuntimeThread.get(event.threadId);
    if (!publicId) return;
    const session = this.sessions.get(publicId);
    if (!session) return;
    const base = { threadId: publicId, instanceId };
    switch (event.type) {
      case "session.started": {
        session.sessionId = event.sessionId ?? undefined;
        this.pushEvent(session, { ...base, type: "session.started", sessionId: event.sessionId ?? "", model: event.model ?? session.selection.model });
        break;
      }
      case "turn.started": {
        const active = this.activeFor(session, event.turnId);
        this.pushEvent(session, { ...base, type: "turn.started", ...(active.turnId ? { turnId: active.turnId } : {}) });
        break;
      }
      case "content.delta": {
        if (event.streamKind !== "assistant_text") break;
        const active = this.activeFor(session, event.turnId);
        active.text += event.delta;
        this.pushEvent(session, { ...base, type: "turn.delta", ...(active.turnId ? { turnId: active.turnId } : {}), text: event.delta });
        break;
      }
      case "item.completed": {
        if (event.itemType !== "assistant_text") break;
        const active = this.activeFor(session, event.turnId);
        active.finalText = event.text;
        this.pushEvent(session, { ...base, type: "item.completed", itemType: "assistant_text", text: event.text });
        break;
      }
      case "item.started": {
        this.pushEvent(session, {
          ...base,
          type: "item.started",
          itemType: event.itemType,
          ...(event.title ? { title: event.title } : {}),
          ...(event.summary ? { summary: event.summary } : {}),
        });
        break;
      }
      case "request.opened": {
        this.pushEvent(session, {
          ...base,
          type: "request.opened",
          requestId: event.requestId ?? "",
          requestType: event.requestType,
          tool: event.tool,
          summary: event.summary,
        });
        break;
      }
      case "request.resolved": {
        this.pushEvent(session, {
          ...base,
          type: "request.resolved",
          requestId: event.requestId ?? "",
          behavior: event.behavior,
          source: event.source,
        });
        break;
      }
      case "turn.completed": {
        const active = this.activeFor(session, event.turnId);
        const reply = active.finalText || active.text;
        session.turns += 1;
        session.updatedAt = new Date().toISOString();
        if (reply.trim() && !active.outcome) session.messages.push({ role: "assistant", text: reply });
        this.pushEvent(session, {
          ...base,
          type: "turn.completed",
          ...(active.turnId ? { turnId: active.turnId } : {}),
          ok: event.ok,
          text: reply,
          stopReason: event.stopReason ?? null,
        });
        if (!active.settled) {
          active.outcome = {
            ok: event.ok,
            text: reply,
            ...(active.turnId ? { turnId: active.turnId } : {}),
            ...(event.usage ? { usage: event.usage } : {}),
          };
          active.settled = true;
          this.settleWaiters(active);
        }
        break;
      }
      case "runtime.error": {
        const active = this.activeFor(session, event.turnId);
        this.pushEvent(session, {
          ...base,
          type: "turn.failed",
          ...(active.turnId ? { turnId: active.turnId } : {}),
          message: event.message,
          ...(event.terminal ? { terminal: true } : {}),
        });
        if ((event.terminal || !event.partial) && !active.settled) {
          active.outcome = {
            ok: false,
            text: active.finalText || active.text,
            ...(active.turnId ? { turnId: active.turnId } : {}),
            error: event.message,
          };
          active.settled = true;
          this.settleWaiters(active);
        }
        break;
      }
      case "session.exited": {
        this.pushEvent(session, { ...base, type: "session.exited", ...(event.reason ? { reason: event.reason } : {}) });
        break;
      }
      case "context.compacted": {
        this.pushEvent(session, { ...base, type: "context.compacted" });
        break;
      }
      default:
        break;
    }
  }

  private settleWaiters(active: ActiveTurn): void {
    const outcome = active.outcome ?? { ok: false, text: active.finalText || active.text };
    while (active.waiters.length) active.waiters.shift()!(outcome);
  }

  private waitForTurn(active: ActiveTurn, timeoutMs: number): Promise<TurnOutcome> {
    if (active.settled && active.outcome) return Promise.resolve(active.outcome);
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve({
          ok: false,
          text: active.finalText || active.text,
          stopped: true,
          error: `Timed out after ${timeoutMs} ms waiting for the agent turn. It may still be running.`,
          ...(active.turnId ? { turnId: active.turnId } : {}),
        });
      }, Math.max(1_000, timeoutMs));
      timer.unref?.();
      active.waiters.push((outcome) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(outcome);
      });
    });
  }
}

export function handoffTokenCount(text: string): number {
  return estimateTokens(text);
}

export { sameSelection, decodeOptionSelections, type ProviderOptionSelections, type ModelSelection };
