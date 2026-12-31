// Layer 3: shared contracts between the coding-agent server and every client
// (OpenMausBot UI and the AKRA board read the same provider state). One model
// selection shape is used for every agent: { instanceId, model, options? }.

export const CODING_AGENTS_SCHEMA_VERSION = 2;

export interface ProviderOptionChoice {
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
}

export interface SelectOptionDescriptor {
  id: string;
  label: string;
  description?: string;
  type: "select";
  options: ProviderOptionChoice[];
  currentValue?: string;
  role?: "reasoning" | "mode";
}

export interface BooleanOptionDescriptor {
  id: string;
  label: string;
  description?: string;
  type: "boolean";
  currentValue?: boolean;
  role?: "mode";
}

export type ProviderOptionDescriptor = SelectOptionDescriptor | BooleanOptionDescriptor;
export type ProviderOptionValue = string | boolean;
export type ProviderOptionSelections = Record<string, ProviderOptionValue>;

export interface ModelSelection {
  instanceId: string;
  model: string;
  options?: ProviderOptionSelections;
}

export interface LegacyModelSelection {
  instanceId: string;
  model: string;
  effort?: string;
  variant?: string;
}

/** Accepts the canonical object form and the older [{ id, value }] list form. */
export function decodeOptionSelections(raw: unknown): ProviderOptionSelections | undefined {
  if (raw === undefined || raw === null) return undefined;
  const out: ProviderOptionSelections = {};
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id : "";
      if (!id) continue;
      if (typeof row.value === "string" || typeof row.value === "boolean") out[id] = row.value;
    }
  } else if (typeof raw === "object") {
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "string" || typeof value === "boolean") out[id] = value;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** Decode any selection shape this app has used into the canonical one. */
export function decodeSelection(raw: unknown): ModelSelection | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const instanceId = typeof row.instanceId === "string" ? row.instanceId.trim() : "";
  const model = typeof row.model === "string" ? row.model.trim() : "";
  if (!instanceId || !model) return null;
  const options: ProviderOptionSelections = { ...(decodeOptionSelections(row.options) ?? {}) };
  if (typeof row.effort === "string" && row.effort && options.effort === undefined) options.effort = row.effort;
  if (typeof row.variant === "string" && row.variant && options.variant === undefined) options.variant = row.variant;
  return Object.keys(options).length ? { instanceId, model, options } : { instanceId, model };
}

export function encodeSelection(selection: ModelSelection): ModelSelection {
  const options = decodeOptionSelections(selection.options);
  return options
    ? { instanceId: selection.instanceId, model: selection.model, options }
    : { instanceId: selection.instanceId, model: selection.model };
}

export function optionValue(selection: ModelSelection | null | undefined, id: string): ProviderOptionValue | undefined {
  return selection?.options?.[id];
}

export function optionString(selection: ModelSelection | null | undefined, id: string): string | undefined {
  const value = optionValue(selection, id);
  return typeof value === "string" && value !== "" ? value : undefined;
}

export function sameSelection(a: ModelSelection | null | undefined, b: ModelSelection | null | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.instanceId !== b.instanceId || a.model !== b.model) return false;
  const aOptions = a.options ?? {};
  const bOptions = b.options ?? {};
  const keys = new Set([...Object.keys(aOptions), ...Object.keys(bOptions)]);
  for (const key of keys) {
    if ((aOptions[key] ?? "") !== (bOptions[key] ?? "")) return false;
  }
  return true;
}

/** Project to OpenMausBot's current bot ModelSelection shape (effort and variant stay wire-compatible). */
export function legacySelection(selection: ModelSelection): LegacyModelSelection {
  const effort = optionString(selection, "effort");
  const variant = optionString(selection, "variant");
  return {
    instanceId: selection.instanceId,
    model: selection.model,
    ...(effort ? { effort } : {}),
    ...(variant ? { variant } : {}),
  };
}

/** Validate option values against the descriptors the adapter published for that model. */
export function validateOptionSelections(
  descriptors: readonly ProviderOptionDescriptor[],
  options: ProviderOptionSelections | undefined,
): string | null {
  if (!options) return null;
  for (const [id, value] of Object.entries(options)) {
    const descriptor = descriptors.find((one) => one.id === id);
    if (!descriptor) return `This model does not offer the "${id}" option.`;
    if (descriptor.type === "boolean") {
      if (typeof value !== "boolean") return `The "${id}" option needs true or false.`;
      continue;
    }
    if (typeof value !== "string" || !descriptor.options.some((choice) => choice.id === value)) {
      return `"${String(value)}" is not a valid choice for "${descriptor.label}".`;
    }
  }
  return null;
}

export interface SharedProviderModel {
  id: string;
  label: string;
  instanceId: string;
  adapterId: string;
  isDefault: boolean;
  blocked: string | null;
  optionDescriptors: ProviderOptionDescriptor[];
}

export interface SharedProviderInstance {
  instanceId: string;
  driverKind: string;
  adapterId: string;
  displayName: string;
  accentColor?: string;
  enabled: boolean;
  availability: "available" | "unavailable";
  authState: "signed-in" | "signed-out" | "unknown";
  installed: boolean;
  authenticated?: boolean;
  version?: string;
  reason?: string;
  install: string;
  auth: string;
  supportsMultipleInstances: boolean;
  hasDefaultInstance: boolean;
  models: SharedProviderModel[];
}

export interface SharedProviderState {
  schemaVersion: number;
  version: number;
  updatedAt: string;
  handoff: { tokenCap: number; minTokens: number; maxTokens: number };
  instances: SharedProviderInstance[];
  models: SharedProviderModel[];
  ready: number;
}

export type CodingAgentTransitionType =
  | "reuse"
  | "switch_model_in_session"
  | "restart_and_resume"
  | "create_with_handoff"
  | "reject";

export interface CodingAgentTransition {
  type: CodingAgentTransitionType;
  reason?: string;
}

/** Typed events the orchestrator streams to clients. */
export interface CodingAgentEventBase {
  seq: number;
  at: string;
  threadId: string;
  instanceId?: string;
}

export type CodingAgentEvent =
  | (CodingAgentEventBase & { type: "session.started"; sessionId: string; model: string })
  | (CodingAgentEventBase & { type: "turn.started"; turnId?: string })
  | (CodingAgentEventBase & { type: "turn.delta"; turnId?: string; text: string })
  | (CodingAgentEventBase & { type: "item.started"; itemType: string; title?: string; summary?: string })
  | (CodingAgentEventBase & { type: "item.completed"; itemType: string; text?: string; ok?: boolean })
  | (CodingAgentEventBase & { type: "turn.completed"; turnId?: string; ok: boolean; text: string; stopReason?: string | null })
  | (CodingAgentEventBase & { type: "turn.failed"; turnId?: string; message: string; terminal?: boolean })
  | (CodingAgentEventBase & { type: "request.opened"; requestId: string; requestType: "permission" | "question"; tool: string; summary: string })
  | (CodingAgentEventBase & { type: "request.resolved"; requestId: string; behavior: string; source?: string })
  | (CodingAgentEventBase & { type: "session.exited"; reason?: string })
  | (CodingAgentEventBase & { type: "context.compacted" })
  | (CodingAgentEventBase & { type: "provider.state"; instanceId: string; availability: string; authState: string });

export interface CodingAgentsRpc {
  "state.get": { input: Record<string, never>; output: SharedProviderState };
  "state.refresh": { input: Record<string, never>; output: SharedProviderState };
  "switch.plan": {
    input: { current?: ModelSelection | LegacyModelSelection | null; target: ModelSelection | LegacyModelSelection; prompt?: string; maxTokens?: number };
    output: { transition: CodingAgentTransition; target: ModelSelection; handoff?: string; budgetTokens: number };
  };
  "session.start": {
    input: { threadId?: string; selection: ModelSelection | LegacyModelSelection; cwd?: string };
    output: { threadId: string; instanceId: string; model: string };
  };
  "session.send": {
    input: { threadId: string; text: string; selection?: ModelSelection | LegacyModelSelection; cwd?: string; wait?: boolean; timeoutMs?: number };
    output: { threadId: string; turnId?: string; instanceId: string; model: string; ok?: boolean; text?: string; pending?: boolean; transition?: CodingAgentTransitionType };
  };
  "session.cancel": { input: { threadId: string }; output: { cancelled: boolean } };
  "session.approval": {
    input: { threadId: string; requestId: string; decision: { behavior: "allow" | "allow_always" | "deny" | "answer"; message?: string } };
    output: { outcome: string };
  };
  "session.events": { input: { threadId: string; after?: number }; output: { events: CodingAgentEvent[] } };
}
