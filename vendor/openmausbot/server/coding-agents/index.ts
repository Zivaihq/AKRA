// Coding agent catalogue: adapters describe agents, the live engine row supplies
// every runtime fact. buildPool is the compatibility view of the shared state.
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { adapterById, adapterForKind, ADAPTER_DRIVERS, hasNamedAdapter } from "./adapters/index.ts";
import { descriptorsToLegacy } from "./adapters/common.ts";
import { blockedReason, type ProviderRow } from "./provider.ts";
import type {
  AgentSource,
  PoolAdapter,
  PoolInstance,
  PooledModel,
  PooledSelection,
} from "./types.ts";

export { ADAPTER_DRIVERS, adapterById, adapterForKind, hasNamedAdapter };
export { customAcp, claudeCode, codex, opencode, antigravity, copilot, grokBuild, kiro, pi, muse, fx, freebuff } from "./adapters/index.ts";
export { CodingAgentRegistry, pooledSelection } from "./registry-state.ts";
export type { CodingAgentRegistryDeps } from "./registry-state.ts";

/** Legacy adapter view, derived from the real adapter packages. */
export const POOL_ADAPTERS: readonly PoolAdapter[] = ADAPTER_DRIVERS.map((driver) => ({
  id: driver.adapterId,
  displayName: driver.metadata.displayName,
  driverKinds: driver.driverKinds,
  install: driver.install,
  auth: driver.auth,
  ...(driver.metadata.accentColor ? { accentColor: driver.metadata.accentColor } : {}),
}));

/** The driver's own name, for an engine no adapter names: it still gets a real row. */
function fallbackName(driverKind: string): string {
  const driver = BUILT_IN_DRIVERS.find((one) => one.driverKind === driverKind);
  return driver?.metadata.displayName ?? driverKind;
}

function modelsOf(instance: PoolInstance, driver: ReturnType<typeof adapterForKind>): PooledModel[] {
  const rows = instance.models?.options ?? [];
  return rows
    .filter((model) => typeof model.id === "string" && model.id.trim() !== "")
    .map((model) => {
      const blocked = model.orgBlocked
        ? "Turned off by the account's organization."
        : model.needsCliUpdate
          ? `The installed CLI is too old for this model (needs ${model.needsCliUpdate}).`
          : null;
      const optionDescriptors = driver.optionDescriptors(instance as ProviderRow, model.id);
      return {
        sourceId: driver.adapterId,
        instanceId: instance.instanceId,
        id: model.id,
        label: model.label?.trim() || model.id,
        isDefault: instance.models?.default === model.id,
        blocked,
        options: descriptorsToLegacy(optionDescriptors),
        optionDescriptors,
      };
    });
}

export function sourceFrom(instance: PoolInstance): AgentSource {
  const driver = adapterForKind(instance.driverKind);
  const known = hasNamedAdapter(instance.driverKind);
  const installed = instance.snapshot?.state === "available";
  const signedIn = typeof instance.snapshot?.authenticated === "boolean" ? instance.snapshot.authenticated : null;
  const models = modelsOf(instance, driver);
  let blocked: string | null = null;
  if (instance.enabled === false) blocked = "It is switched off in AI model settings.";
  else if (instance.policy) blocked = instance.policy.reason?.trim() || `${instance.policy.organizationName?.trim() || "Your organization"} restricts this agent.`;
  else if (!installed) blocked = blockedReason(instance as ProviderRow) ?? "Not installed yet.";
  else if (signedIn === false) blocked = "Installed, but not signed in.";
  else if (!models.length) blocked = "Installed, but it reported no models.";
  return {
    adapterId: driver.adapterId,
    instanceId: instance.instanceId,
    driverKind: instance.driverKind,
    displayName: instance.displayName?.trim() || (known ? driver.metadata.displayName : fallbackName(instance.driverKind)),
    installed,
    signedIn,
    ...(instance.snapshot?.version ? { version: instance.snapshot.version } : {}),
    install: driver.install,
    auth: driver.auth,
    models,
    blocked,
    ...(driver.metadata.accentColor ? { accentColor: driver.metadata.accentColor } : {}),
    supportsMultipleInstances: driver.metadata.supportsMultipleInstances,
    hasDefaultInstance: driver.metadata.hasDefaultInstance,
  };
}

/** Every visible engine, one row each, grouped in adapter order. Hidden engines stay hidden. */
export function buildPool(instances: readonly PoolInstance[]): AgentSource[] {
  const order = new Map(ADAPTER_DRIVERS.map((adapter, index) => [adapter.adapterId, index]));
  return instances
    .filter((instance) => instance.hidden !== true)
    .map(sourceFrom)
    .sort((a, b) => (order.get(a.adapterId) ?? 99) - (order.get(b.adapterId) ?? 99) ||
      a.displayName.localeCompare(b.displayName, "en", { sensitivity: "base" }));
}

/** One flat list of every model of every source, for the one model picker. */
export function pooledModels(sources: readonly AgentSource[]): PooledModel[] {
  return sources.flatMap((source) => source.models);
}

export type { AgentSource, PooledModel, PooledSelection };
