// Layer 2: provider instance registry. One live instance per configured agent
// account, built from the real engine row through its adapter package. It
// watches install and availability changes, keeps model lists fresh, and
// publishes one shared provider state for OpenMausBot UI and the AKRA board.

import { adapterForKind } from "./adapters/index.ts";
import {
  CODING_AGENTS_SCHEMA_VERSION,
  validateOptionSelections,
  type ModelSelection,
  type ProviderOptionDescriptor,
  type SharedProviderInstance,
  type SharedProviderModel,
  type SharedProviderState,
} from "./contracts.ts";
import {
  blockedReason,
  type AgentRuntime,
  type CodingProviderDriver,
  type CodingProviderInstance,
  type ProviderRow,
} from "./provider.ts";
import { handoffBudgetLimits } from "./switch.ts";
import type { PooledSelection } from "./types.ts";

export interface CodingAgentRegistryDeps {
  instances: () => Promise<readonly ProviderRow[]>;
  runtime?: (instanceId: string) => AgentRuntime | null;
  pollMs?: number;
}

interface RegistryEntry {
  row: ProviderRow;
  driver: CodingProviderDriver;
  instance: CodingProviderInstance;
  updatedAt: string;
}

export interface ResolvedSelection {
  instance: CodingProviderInstance;
  driver: CodingProviderDriver;
  row: ProviderRow;
  model: string;
  optionDescriptors: ProviderOptionDescriptor[];
}

export function pooledSelection(selection: ModelSelection | null | undefined): PooledSelection | null {
  if (!selection) return null;
  const effort = selection.options?.effort;
  const variant = selection.options?.variant;
  return {
    instanceId: selection.instanceId,
    model: selection.model,
    ...(typeof effort === "string" ? { effort } : {}),
    ...(typeof variant === "string" ? { variant } : {}),
  };
}

export class CodingAgentRegistry {
  private readonly entries = new Map<string, RegistryEntry>();
  private readonly listeners = new Set<(state: SharedProviderState) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private refreshing: Promise<void> | null = null;
  private stateVersion = 0;
  private updatedAt = new Date().toISOString();
  lastError: string | null = null;

  private readonly deps: CodingAgentRegistryDeps;

  constructor(deps: CodingAgentRegistryDeps) {
    this.deps = deps;
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh(): Promise<void> {
    try {
      const rows = await this.deps.instances();
      const seen = new Set<string>();
      for (const row of rows) {
        if (!row || typeof row.instanceId !== "string" || !row.instanceId) continue;
        seen.add(row.instanceId);
        const existing = this.entries.get(row.instanceId);
        if (existing && existing.row.driverKind === row.driverKind) {
          existing.row = row;
          existing.instance.updateRow(row);
          existing.updatedAt = new Date().toISOString();
          continue;
        }
        if (existing) {
          this.entries.delete(row.instanceId);
          await existing.instance.dispose().catch(() => undefined);
        }
        const driver = adapterForKind(row.driverKind);
        const config = driver.configSchema.decode(row.config);
        const instanceId = row.instanceId;
        const instance = await driver.create({
          instanceId,
          ...(row.displayName ? { displayName: row.displayName } : {}),
          ...(driver.metadata.accentColor ? { accentColor: driver.metadata.accentColor } : {}),
          enabled: row.enabled !== false,
          row,
          config,
          runtime: () => this.deps.runtime?.(instanceId) ?? null,
          refreshRow: async () => (await this.deps.instances()).find((one) => one.instanceId === instanceId) ?? null,
        });
        this.entries.set(instanceId, { row, driver, instance, updatedAt: new Date().toISOString() });
      }
      for (const [instanceId, entry] of [...this.entries]) {
        if (seen.has(instanceId)) continue;
        this.entries.delete(instanceId);
        await entry.instance.dispose().catch(() => undefined);
      }
      this.lastError = null;
      this.touch();
    } catch (cause) {
      this.lastError = cause instanceof Error ? cause.message : String(cause);
      this.touch();
    }
  }

  private touch(): void {
    this.stateVersion += 1;
    this.updatedAt = new Date().toISOString();
    const state = this.state();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch {
        // One listener's failure must not stop the others.
      }
    }
  }

  startWatching(): void {
    if (this.timer) return;
    const pollMs = Math.max(5_000, this.deps.pollMs ?? 30_000);
    this.timer = setInterval(() => {
      void this.refresh();
    }, pollMs);
    this.timer.unref?.();
  }

  stopWatching(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  subscribe(listener: (state: SharedProviderState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(instanceId: string): CodingProviderInstance | undefined {
    return this.entries.get(instanceId)?.instance;
  }

  entry(instanceId: string): { row: ProviderRow; driver: CodingProviderDriver; instance: CodingProviderInstance } | undefined {
    const found = this.entries.get(instanceId);
    return found ? { row: found.row, driver: found.driver, instance: found.instance } : undefined;
  }

  list(): CodingProviderInstance[] {
    return [...this.entries.values()].map((entry) => entry.instance);
  }

  visible(): CodingProviderInstance[] {
    return [...this.entries.values()].filter((entry) => entry.row.hidden !== true).map((entry) => entry.instance);
  }

  async refreshModels(instanceId: string): Promise<void> {
    const entry = this.entries.get(instanceId);
    if (!entry) return;
    await entry.instance.refreshModels();
    await this.refresh();
  }

  get version(): number {
    return this.stateVersion;
  }

  /** Validate an instance, model and option set against the live state. */
  resolve(selection: ModelSelection): ResolvedSelection {
    const entry = this.entries.get(selection.instanceId);
    if (!entry) throw new Error(`No coding agent is configured with instance id "${selection.instanceId}".`);
    if (entry.row.hidden === true) throw new Error(`${entry.instance.displayName} is hidden in AI model settings.`);
    if (entry.row.enabled === false) throw new Error(`${entry.instance.displayName} is switched off in AI model settings.`);
    const blocked = blockedReason(entry.row);
    if (blocked) throw new Error(`${entry.instance.displayName} cannot run a turn now: ${blocked}`);
    if (entry.row.policy) {
      throw new Error(entry.row.policy.reason?.trim() || `${entry.row.policy.organizationName?.trim() || "Your organization"} restricts this agent.`);
    }
    const models = entry.row.models?.options ?? [];
    if (!models.some((model) => model.id === selection.model)) {
      throw new Error(`${entry.instance.displayName} does not offer the model "${selection.model}".`);
    }
    const optionDescriptors = entry.driver.optionDescriptors(entry.row, selection.model);
    const invalid = validateOptionSelections(optionDescriptors, selection.options);
    if (invalid) throw new Error(`${entry.instance.displayName}: ${invalid}`);
    return {
      instance: entry.instance,
      driver: entry.driver,
      row: entry.row,
      model: selection.model,
      optionDescriptors,
    };
  }

  /** One shared provider state, read by OpenMausBot UI and the AKRA board. */
  state(): SharedProviderState {
    const entries = [...this.entries.values()].filter((entry) => entry.row.hidden !== true);
    const instances: SharedProviderInstance[] = [];
    const allModels: SharedProviderModel[] = [];
    for (const entry of entries) {
      const { instance, row, driver } = entry;
      const snap = instance.snapshot;
      const sourceBlocked = row.enabled === false
        ? "It is switched off in AI model settings."
        : row.policy
          ? row.policy.reason?.trim() || `${row.policy.organizationName?.trim() || "Your organization"} restricts this agent.`
          : blockedReason(row);
      const models: SharedProviderModel[] = (row.models?.options ?? [])
        .filter((model) => typeof model.id === "string" && model.id.trim() !== "")
        .map((model) => {
          const blocked = model.orgBlocked
            ? "Turned off by the account's organization."
            : model.needsCliUpdate
              ? `The installed CLI is too old for this model (needs ${model.needsCliUpdate}).`
              : null;
          return {
            id: model.id,
            label: model.label?.trim() || model.id,
            instanceId: row.instanceId,
            adapterId: driver.adapterId,
            isDefault: row.models?.default === model.id,
            blocked,
            optionDescriptors: driver.optionDescriptors(row, model.id),
          };
        });
      allModels.push(...models);
      instances.push({
        instanceId: row.instanceId,
        driverKind: row.driverKind,
        adapterId: driver.adapterId,
        displayName: instance.displayName,
        ...(instance.accentColor ? { accentColor: instance.accentColor } : {}),
        enabled: row.enabled !== false,
        availability: snap.availability,
        authState: snap.authState,
        installed: snap.installed,
        ...(typeof snap.authenticated === "boolean" ? { authenticated: snap.authenticated } : {}),
        ...(snap.version ? { version: snap.version } : {}),
        ...(snap.reason ? { reason: snap.reason } : {}),
        install: driver.install,
        auth: driver.auth,
        supportsMultipleInstances: driver.metadata.supportsMultipleInstances,
        hasDefaultInstance: driver.metadata.hasDefaultInstance,
        models,
      });
      void sourceBlocked;
    }
    const limits = handoffBudgetLimits();
    return {
      schemaVersion: CODING_AGENTS_SCHEMA_VERSION,
      version: this.stateVersion,
      updatedAt: this.updatedAt,
      handoff: { tokenCap: limits.tokenCap, minTokens: limits.min, maxTokens: limits.max },
      instances,
      models: allModels,
      ready: entries.filter((entry) => blockedReason(entry.row) === null && entry.row.enabled !== false && !entry.row.policy).length,
    };
  }
}
