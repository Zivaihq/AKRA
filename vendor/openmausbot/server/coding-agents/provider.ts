// Layer 1: provider adapter contracts. Every agent adapter is a ProviderDriver
// with metadata, a config schema, default config, option descriptors, install
// and auth checks, and create(). Capabilities come from the adapter and the
// live engine row, never from a hardcoded list of agent names.

import fs from "node:fs";
import type { ProviderInstance as EngineProviderInstance, RuntimeEvent, SendTurnInput } from "../contracts.ts";
import {
  decodeOptionSelections,
  optionString,
  type BooleanOptionDescriptor,
  type ProviderOptionChoice,
  type ProviderOptionDescriptor,
  type ProviderOptionSelections,
  type ProviderOptionValue,
  type SelectOptionDescriptor,
} from "./contracts.ts";

export interface ProviderModelVariant { id: string; label?: string }
export interface ProviderServiceTier { id: string; label?: string; isDefault?: boolean }

export interface ProviderModel {
  id: string;
  label?: string;
  provider?: string;
  effortLevels?: readonly string[];
  variants?: readonly ProviderModelVariant[];
  orgBlocked?: boolean;
  needsCliUpdate?: string;
  fastMode?: boolean;
  thinking?: boolean;
  serviceTiers?: ReadonlyArray<string | ProviderServiceTier>;
  optionDescriptors?: readonly ProviderOptionDescriptor[];
}

export interface ProviderRow {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  enabled?: boolean;
  hidden?: boolean;
  models?: { default?: string; options?: readonly ProviderModel[] };
  capabilities?: {
    effortLevels?: readonly string[];
    modelVariants?: boolean;
    fastMode?: boolean;
    thinking?: boolean;
    serviceTiers?: ReadonlyArray<string | ProviderServiceTier>;
    sessionModelSwitch?: "in-session" | "unsupported";
    [key: string]: unknown;
  };
  snapshot?: {
    state?: string;
    authenticated?: boolean;
    version?: string;
    reason?: string;
    missing?: boolean;
    installing?: boolean;
    account?: { email?: string; organization?: string; plan?: string; method?: string };
  };
  policy?: { organizationName?: string; reason?: string; [key: string]: unknown };
  access?: string;
  [key: string]: unknown;
}

export interface ProviderDriverMetadata {
  displayName: string;
  supportsMultipleInstances: boolean;
  hasDefaultInstance: boolean;
  accentColor?: string;
}

export interface ProviderConfigCodec<Config> {
  decode(raw: unknown): Config;
  encode(config: Config): unknown;
}

export interface AdapterConfig {
  cli?: string;
  [key: string]: unknown;
}

/** One ACP session the agent owns locally: a thread it can resume or hand off. */
export interface AcpSessionRow {
  sessionId: string;
  title?: string;
  /** Working folder or role the agent stored for this session. */
  cwd?: string;
  /** ms-since-epoch */
  updatedAt?: number;
  /** Human label (e.g. "OpenCode", "Claude Code"). */
  provider?: string;
}

/** ACP agents can list, sign out of, and delete their own sessions here. Each method is optional so non-ACP drivers
 * declare they have none. Sign-out clears the agent's own credentials if the driver keeps them; delete moves the
 * session file to the AKRA trash folder so a one-shot mistake can still be undone. */
export interface AcpSessionManagement {
  available: boolean;
  sessions(): Promise<readonly AcpSessionRow[]>;
  logout(sessionId: string): Promise<void>;
  remove(sessionId: string): Promise<void>;
}

export type AgentRuntime = Pick<
  EngineProviderInstance,
  "adapter" | "snapshot" | "refreshModels" | "generateText" | "startAuthentication" | "signOut" | "installRuntime" | "dispose"
> & {
  /** ACP-only: list this engine's own sessions on disk. */
  listAcpSessions?: () => Promise<readonly AcpSessionRow[]>;
  /** ACP-only: sign out one session (clear its saved credentials). */
  logoutAcpSession?: (sessionId: string) => Promise<void>;
  /** ACP-only: delete one session (move its file to the AKRA trash). */
  deleteAcpSession?: (sessionId: string) => Promise<void>;
};

export type AuthState = "signed-in" | "signed-out" | "unknown";

export interface ProviderInstanceSnapshot {
  availability: "available" | "unavailable";
  authState: AuthState;
  authenticated?: boolean;
  installed: boolean;
  version?: string;
  reason?: string;
  account?: { email?: string; organization?: string; plan?: string; method?: string };
  models: { default?: string; options: ProviderModel[] };
  capabilities: NonNullable<ProviderRow["capabilities"]>;
  policy?: ProviderRow["policy"];
  enabled: boolean;
  updatedAt: string;
}

export interface OrchestrationStartInput {
  threadId: string;
  model: string;
  options?: ProviderOptionSelections;
  cwd?: string;
  botId?: string;
  system?: string;
}

export interface OrchestrationSendInput extends OrchestrationStartInput {
  text: string;
  approvalMode?: SendTurnInput["approvalMode"];
  resumeCursor?: unknown;
  sessionReset?: boolean;
}

export interface ApprovalDecision {
  behavior: "allow" | "allow_always" | "deny" | "answer";
  message?: string;
  always?: boolean;
}

export interface OrchestrationAdapter {
  driverKind: string;
  startSession(input: OrchestrationStartInput): Promise<{ sessionId: string; model: string }>;
  sendTurn(input: OrchestrationSendInput): Promise<{ turnId: string }>;
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
  cancel(threadId: string, turnId?: string): Promise<void>;
  respondToRequest(threadId: string, requestId: string, decision: ApprovalDecision): Promise<string>;
}

export interface TextGeneration {
  generate(prompt: string, options?: { signal?: AbortSignal; model?: string }): Promise<string>;
}

export interface ProviderAuthController {
  state(): Promise<AuthState>;
  login(): Promise<unknown>;
  logout(): Promise<void>;
  installState(): Promise<{ installed: boolean; version?: string; reason?: string }>;
}

/** An ACP agent's own sessions: listed, signed out of, or deleted from Settings. */
export interface AcpSessionSummary {
  sessionId: string;
  title?: string;
  provider?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AcpSessionManagement {
  sessions(): readonly AcpSessionSummary[];
  logout(sessionId: string): Promise<void>;
  remove(sessionId: string): Promise<void>;
}

export interface ProviderRuntimeModeLimit {
  mode: string;
  allowed: boolean;
  reason?: string;
}

export interface CodingProviderInstance {
  instanceId: string;
  driverKind: string;
  adapterId: string;
  continuationIdentity: { driverKind: string; continuationKey: string };
  displayName: string;
  accentColor?: string;
  enabled: boolean;
  readonly snapshot: ProviderInstanceSnapshot;
  refreshModels(): Promise<void>;
  snapshotForCwd(cwd: string): Promise<ProviderInstanceSnapshot>;
  runtimeModeLimitsForCwd(cwd: string): Promise<readonly ProviderRuntimeModeLimit[]>;
  workspaceRescans: AsyncIterable<string>;
  orchestrationAdapter: OrchestrationAdapter;
  textGeneration: TextGeneration;
  auth: ProviderAuthController;
  /** Present on ACP agents only: their sessions can be listed and cleared here. */
  acpSessionManagement?: AcpSessionManagement;
  /** Internal: the registry hands in the fresh live row after every refresh. */
  updateRow(row: ProviderRow): void;
  /** Internal: signal that the workspace view needs a rescan. */
  requestWorkspaceRescan(cwd: string): void;
  dispose(): Promise<void>;
}

export interface DriverCreateInput<Config = AdapterConfig> {
  instanceId: string;
  displayName?: string;
  accentColor?: string;
  enabled: boolean;
  row: ProviderRow;
  config: Config;
  runtime: () => AgentRuntime | null;
  refreshRow?: () => Promise<ProviderRow | null>;
}

export interface CodingProviderDriver<Config = AdapterConfig> {
  /** Legacy name for the adapter id, kept for callers of the older pool API. */
  readonly id: string;
  readonly adapterId: string;
  readonly driverKind: string;
  readonly driverKinds: readonly string[];
  readonly metadata: ProviderDriverMetadata;
  readonly install: string;
  readonly auth: string;
  readonly configSchema: ProviderConfigCodec<Config>;
  defaultConfig(): Config;
  optionDescriptors(row: ProviderRow, modelId: string): ProviderOptionDescriptor[];
  create(input: DriverCreateInput<Config>): Promise<CodingProviderInstance>;
}

const EFFORT_LABEL: Record<string, string> = {
  none: "None",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "X-High",
  max: "Max",
  ultra: "Ultra",
  persistent: "Persistent",
};

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Per-model option descriptors from what the engine row reports. All four
 * option families (effort, fast mode, thinking, service tier) plus variant and
 * any descriptor the engine itself published are supported. */
export function optionDescriptorsFor(row: ProviderRow, modelId: string): ProviderOptionDescriptor[] {
  const model = row.models?.options?.find((one) => one.id === modelId);
  const out: ProviderOptionDescriptor[] = [];
  if (model?.optionDescriptors?.length) {
    for (const descriptor of model.optionDescriptors) out.push(normalizeDescriptor(descriptor));
    return out;
  }
  const efforts = model?.effortLevels ?? row.capabilities?.effortLevels ?? [];
  if (efforts.length) {
    const options: ProviderOptionChoice[] = efforts.map((level) => ({ id: level, label: EFFORT_LABEL[level] ?? titleCase(level) }));
    out.push({ id: "effort", label: "Effort", type: "select", role: "reasoning", options });
  }
  const variants = model?.variants ?? [];
  if (row.capabilities?.modelVariants && variants.length) {
    out.push({
      id: "variant",
      label: "Variant",
      type: "select",
      options: variants.map((variant) => ({ id: variant.id, label: variant.label?.trim() || titleCase(variant.id) })),
    });
  }
  if (model?.fastMode === true || row.capabilities?.fastMode === true) {
    out.push({ id: "fastMode", label: "Fast mode", type: "boolean", description: "Prefer the faster service tier when the model offers it." });
  }
  if (model?.thinking === true || row.capabilities?.thinking === true) {
    out.push({ id: "thinking", label: "Thinking", type: "boolean", description: "Let the model think before it answers." });
  }
  const tiers = model?.serviceTiers ?? row.capabilities?.serviceTiers ?? [];
  if (tiers.length) {
    out.push({
      id: "serviceTier",
      label: "Service tier",
      type: "select",
      role: "mode",
      options: tiers.map((tier) => (typeof tier === "string" ? { id: tier, label: titleCase(tier) } : { id: tier.id, label: tier.label?.trim() || titleCase(tier.id), ...(tier.isDefault ? { isDefault: true } : {}) })),
    });
  }
  return out;
}

function normalizeDescriptor(descriptor: ProviderOptionDescriptor): ProviderOptionDescriptor {
  if (descriptor.type === "boolean") {
    const next: BooleanOptionDescriptor = { id: descriptor.id, label: descriptor.label, type: "boolean", ...(descriptor.description ? { description: descriptor.description } : {}), ...(descriptor.role ? { role: descriptor.role } : {}) };
    if (typeof descriptor.currentValue === "boolean") next.currentValue = descriptor.currentValue;
    return next;
  }
  const next: SelectOptionDescriptor = {
    id: descriptor.id,
    label: descriptor.label,
    type: "select",
    options: descriptor.options.map((choice) => ({ ...choice })),
    ...(descriptor.description ? { description: descriptor.description } : {}),
    ...(descriptor.role ? { role: descriptor.role } : {}),
  };
  if (typeof descriptor.currentValue === "string") next.currentValue = descriptor.currentValue;
  return next;
}

export function blockedReason(row: ProviderRow): string | null {
  const snap = row.snapshot;
  if (!snap || snap.missing || snap.state !== "available") {
    if (snap?.installing) return "Installing now.";
    return snap?.reason?.trim() || "Not installed yet.";
  }
  if (snap.authenticated === false) return snap.reason?.trim() || "Not signed in yet.";
  return null;
}

export function makeSnapshot(row: ProviderRow, enabled: boolean): ProviderInstanceSnapshot {
  const snap = row.snapshot;
  const modelOptions = [...(row.models?.options ?? [])];
  const capabilities = { ...(row.capabilities ?? {}) };
  const authState: AuthState = snap?.authenticated === true ? "signed-in" : snap?.authenticated === false ? "signed-out" : "unknown";
  return {
    availability: snap?.state === "available" ? "available" : "unavailable",
    authState,
    ...(typeof snap?.authenticated === "boolean" ? { authenticated: snap.authenticated } : {}),
    installed: Boolean(snap && snap.state === "available") || Boolean(snap && snap.missing !== true && snap.installing !== true && snap.reason === undefined && snap.state === undefined),
    ...(snap?.version ? { version: snap.version } : {}),
    ...(snap?.reason ? { reason: snap.reason } : {}),
    ...(snap?.account ? { account: snap.account } : {}),
    models: { ...(row.models?.default ? { default: row.models.default } : {}), options: modelOptions },
    capabilities,
    ...(row.policy ? { policy: row.policy } : {}),
    enabled,
    updatedAt: new Date().toISOString(),
  };
}

function workspaceQueue(): { iterable: AsyncIterable<string>; push(value: string): void; close(): void } {
  const values: string[] = [];
  const waiting: Array<(result: IteratorResult<string>) => void> = [];
  let closed = false;
  const iterable: AsyncIterable<string> = {
    [Symbol.asyncIterator]() {
      return {
        next(): Promise<IteratorResult<string>> {
          if (values.length) return Promise.resolve({ value: values.shift()!, done: false });
          if (closed) return Promise.resolve({ value: undefined, done: true });
          return new Promise((resolve) => waiting.push(resolve));
        },
        return(): Promise<IteratorResult<string>> {
          closed = true;
          while (waiting.length) waiting.shift()!({ value: undefined, done: true });
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };
  return {
    iterable,
    push(value) {
      if (closed) return;
      const waiter = waiting.shift();
      if (waiter) waiter({ value, done: false });
      else values.push(value);
    },
    close() {
      closed = true;
      while (waiting.length) waiting.shift()!({ value: undefined, done: true });
    },
  };
}

/** Build a live provider instance around an adapter's driver and the real engine row. */
export function makeProviderInstance(driver: CodingProviderDriver<AdapterConfig>, input: DriverCreateInput<AdapterConfig>): CodingProviderInstance {
  let row = input.row;
  let enabled = input.enabled;
  let snapshot = makeSnapshot(row, enabled);
  const rescans = workspaceQueue();
  const driverKind = driver.driverKind;
  const continuationKey = `${driverKind}:instance:${input.instanceId}`;
  const displayName = input.displayName?.trim() || driver.metadata.displayName;

  const runtimeOrThrow = (): AgentRuntime => {
    const runtime = input.runtime();
    if (!runtime) throw new Error(`${displayName} is not connected to its engine process yet.`);
    return runtime;
  };

  const refresh = async (): Promise<void> => {
    const runtime = input.runtime();
    try {
      if (runtime?.refreshModels) await runtime.refreshModels();
    } catch {
      // The next registry refresh reads the row's own state again.
    }
    if (input.refreshRow) {
      const fresh = await input.refreshRow().catch(() => null);
      if (fresh) row = fresh;
    } else if (runtime) {
      try {
        const live = await runtime.snapshot();
        row = {
          ...row,
          snapshot: {
            ...(row.snapshot ?? {}),
            state: live.state,
            authenticated: live.authenticated,
            ...(live.version ? { version: live.version } : {}),
            ...(live.reason ? { reason: live.reason } : {}),
            ...(live.account ? { account: live.account } : {}),
          },
        };
      } catch {
        // Keep the last known snapshot.
      }
    }
    snapshot = makeSnapshot(row, enabled);
  };

  const auth: ProviderAuthController = {
    async state() {
      snapshot = makeSnapshot(row, enabled);
      return snapshot.authState;
    },
    async login() {
      const runtime = runtimeOrThrow();
      if (!runtime.startAuthentication) throw new Error(`${displayName} has no sign-in flow on this computer.`);
      return runtime.startAuthentication();
    },
    async logout() {
      const runtime = runtimeOrThrow();
      if (runtime.signOut) await runtime.signOut();
      else throw new Error(`${displayName} has no sign-out flow on this computer.`);
      await refresh();
    },
    async installState() {
      snapshot = makeSnapshot(row, enabled);
      return {
        installed: snapshot.installed,
        ...(snapshot.version ? { version: snapshot.version } : {}),
        ...(snapshot.reason ? { reason: snapshot.reason } : {}),
      };
    },
  };

  const orchestrationAdapter: OrchestrationAdapter = {
    driverKind,
    async startSession(start) {
      snapshot = makeSnapshot(row, enabled);
      if (snapshot.availability !== "available") throw new Error(blockedReason(row) ?? `${displayName} is not available now.`);
      return { sessionId: start.threadId, model: start.model };
    },
    async sendTurn(send) {
      const runtime = runtimeOrThrow();
      const effort = optionString({ instanceId: input.instanceId, model: send.model, ...(send.options ? { options: send.options } : {}) }, "effort");
      const variant = optionString({ instanceId: input.instanceId, model: send.model, ...(send.options ? { options: send.options } : {}) }, "variant");
      const body: SendTurnInput = {
        threadId: send.threadId,
        ...(send.botId ? { botId: send.botId } : {}),
        text: send.text,
        model: send.model,
        ...(effort ? { effort: effort as SendTurnInput["effort"] } : {}),
        ...(variant ? { variant } : {}),
        ...(send.approvalMode ? { approvalMode: send.approvalMode } : {}),
        ...(send.resumeCursor !== undefined ? { resumeCursor: send.resumeCursor } : {}),
        ...(send.sessionReset ? { sessionReset: true } : {}),
        ...(send.system ? { system: send.system } : {}),
      };
      return runtime.adapter.sendTurn(body);
    },
    onEvent(listener) {
      const runtime = input.runtime();
      if (!runtime) return () => {};
      return runtime.adapter.onEvent(listener);
    },
    async cancel(threadId, turnId) {
      const runtime = input.runtime();
      if (!runtime) return;
      await runtime.adapter.interruptTurn(threadId, turnId);
    },
    async respondToRequest(threadId, requestId, decision) {
      const runtime = runtimeOrThrow();
      const response = {
        behavior: decision.behavior === "allow_always" ? "allow" : decision.behavior === "answer" ? "answer" : decision.behavior,
        ...(decision.message ? { message: decision.message } : {}),
        ...(decision.behavior === "allow_always" || decision.always ? { always: true } : {}),
      } as Parameters<AgentRuntime["adapter"]["respondToRequest"]>[2];
      const outcome = await runtime.adapter.respondToRequest(threadId, requestId, response);
      return String(outcome);
    },
  };

  const textGeneration: TextGeneration = {
    async generate(prompt, options) {
      const runtime = runtimeOrThrow();
      if (!runtime.generateText) throw new Error(`${displayName} does not offer one-shot text generation on this computer.`);
      return runtime.generateText(prompt, options as Parameters<NonNullable<AgentRuntime["generateText"]>>[1]);
    },
  };

  return {
    instanceId: input.instanceId,
    driverKind,
    adapterId: driver.adapterId,
    continuationIdentity: { driverKind, continuationKey },
    displayName,
    ...(input.accentColor || driver.metadata.accentColor ? { accentColor: input.accentColor ?? driver.metadata.accentColor } : {}),
    get enabled() {
      return enabled;
    },
    get snapshot() {
      return snapshot;
    },
    refreshModels: refresh,
    async snapshotForCwd(cwd) {
      snapshot = makeSnapshot(row, enabled);
      if (!cwd || !fs.existsSync(cwd)) {
        return { ...snapshot, availability: "unavailable" as const, reason: snapshot.reason ?? `The folder ${cwd || "(none)"} does not exist on this computer.` };
      }
      return snapshot;
    },
    async runtimeModeLimitsForCwd(cwd) {
      let exists = false;
      try {
        exists = Boolean(cwd) && fs.statSync(cwd).isDirectory();
      } catch {
        exists = false;
      }
      const modes: ProviderRuntimeModeLimit[] = [
        { mode: "workspace", allowed: exists, ...(exists ? {} : { reason: "The working folder does not exist." }) },
      ];
      const caps = snapshot.capabilities;
      if (typeof caps.sessionModelSwitch === "string") {
        modes.push({
          mode: "in-session-model-switch",
          allowed: caps.sessionModelSwitch === "in-session" && exists,
          ...(caps.sessionModelSwitch !== "in-session" ? { reason: "This agent restarts its session to change models." } : {}),
        });
      }
      return modes;
    },
    workspaceRescans: rescans.iterable,
    orchestrationAdapter,
    textGeneration,
    auth,
    // ACP session management is built from the runtime's own hooks (the engine
    // reads its own session folder). Drivers without the hooks return an empty
    // manager so the settings panel can still show "no sessions" cleanly.
    acpSessionManagement: buildAcpSessionManagement(driverKind, input.runtime),
    updateRow(next) {
      const modelIdsBefore = (row.models?.options ?? []).map((one) => one.id).join(",");
      const stateBefore = row.snapshot?.state;
      row = next;
      enabled = next.enabled !== false;
      snapshot = makeSnapshot(row, enabled);
      const modelIdsAfter = (row.models?.options ?? []).map((one) => one.id).join(",");
      if (modelIdsBefore !== modelIdsAfter || stateBefore !== row.snapshot?.state) {
        rescans.push(typeof next.workspace === "string" ? next.workspace : process.cwd());
      }
    },
    requestWorkspaceRescan(cwd) {
      rescans.push(cwd);
    },
    async dispose() {
      rescans.close();
      const runtime = input.runtime();
      if (runtime?.dispose) await runtime.dispose().catch(() => undefined);
    },
  };
}

export function decodeAdapterConfig(raw: unknown): AdapterConfig {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) return {};
  const input = raw as Record<string, unknown>;
  const cli = typeof input.cli === "string" && input.cli.trim() ? input.cli.trim() : undefined;
  return { ...input, ...(cli ? { cli } : {}) };
}

/** Bridge the runtime's optional ACP hooks into the AcpSessionManagement shape the settings panel reads. */
function buildAcpSessionManagement(driverKind: string, runtime: () => AgentRuntime | null): AcpSessionManagement {
  // Prefer the runtime's own hooks when it exposes them; otherwise fall back to
  // the per-driver on-disk store so a plain coding-agent provider can list,
  // logout and delete its sessions without a runtime factory change.
  let hooks: ReturnType<typeof import("./acp-sessions.js").acpSessionHooksForDriver> | undefined;
  if (!runtime || !runtime()?.listAcpSessions) {
    try {
      // require() because acp-sessions.ts uses node:fs/promises and is loaded only when needed.
      // The function is sync and the require is cached by Node, so this stays cheap.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      hooks = require("./acp-sessions.js").acpSessionHooksForDriver(driverKind);
    } catch {
      hooks = undefined;
    }
  }
  const fallback = (): AcpSessionManagement => ({
    available: !!hooks || !!(runtime && runtime()?.listAcpSessions),
    async sessions() {
      const live = runtime?.();
      if (live?.listAcpSessions) return live.listAcpSessions();
      return hooks?.listAcpSessions() ?? [];
    },
    async logout(sessionId: string) {
      const live = runtime?.();
      if (live?.logoutAcpSession) { await live.logoutAcpSession(sessionId); return; }
      if (!hooks) throw new Error("This agent has no ACP sign-out.");
      await hooks.logoutAcpSession(sessionId);
    },
    async remove(sessionId: string) {
      const live = runtime?.();
      if (live?.deleteAcpSession) { await live.deleteAcpSession(sessionId); return; }
      if (!hooks) throw new Error("This agent has no ACP delete.");
      await hooks.deleteAcpSession(sessionId);
    },
  });
  return fallback();
}

/** Shared helper for every adapter package. */
export interface AdapterSpec {
  id: string;
  driverKind: string;
  driverKinds?: readonly string[];
  displayName: string;
  install: string;
  auth: string;
  accentColor?: string;
  supportsMultipleInstances?: boolean;
  hasDefaultInstance?: boolean;
}

export function defineAdapter(spec: AdapterSpec): CodingProviderDriver<AdapterConfig> {
  const driverKinds = spec.driverKinds?.length ? spec.driverKinds : [spec.driverKind];
  const driver: CodingProviderDriver<AdapterConfig> = {
    id: spec.id,
    adapterId: spec.id,
    driverKind: spec.driverKind,
    driverKinds,
    metadata: {
      displayName: spec.displayName,
      supportsMultipleInstances: spec.supportsMultipleInstances ?? false,
      hasDefaultInstance: spec.hasDefaultInstance ?? true,
      ...(spec.accentColor ? { accentColor: spec.accentColor } : {}),
    },
    install: spec.install,
    auth: spec.auth,
    configSchema: { decode: decodeAdapterConfig, encode: (config) => ({ ...config }) },
    defaultConfig: () => ({}),
    optionDescriptors: optionDescriptorsFor,
    async create(input) {
      return makeProviderInstance(driver, input);
    },
  };
  return driver;
}

export type { ProviderOptionDescriptor, ProviderOptionSelections, ProviderOptionValue, ProviderOptionChoice };
export { decodeOptionSelections, optionString };
