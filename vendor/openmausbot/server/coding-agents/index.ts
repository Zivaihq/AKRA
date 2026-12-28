// The registry: every coding agent the person already has, behind one list.
// It reads the live engine rows, so "installed" and "signed in" are facts from
// the machine and never guesses. An unknown engine still appears, through the
// ACP fallback adapter, so nothing is silently dropped.
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import type { AgentSource, PoolAdapter, PoolInstance, PooledModel } from "./types.ts";
import { claudeCode } from "./adapters/claude-code.ts";
import { codex } from "./adapters/codex.ts";
import { opencode } from "./adapters/opencode.ts";
import { antigravity } from "./adapters/antigravity.ts";
import { grok } from "./adapters/grok.ts";
import { kiro } from "./adapters/kiro.ts";
import { pi } from "./adapters/pi.ts";
import { copilot } from "./adapters/copilot.ts";
import { customAcp } from "./adapters/acp.ts";

/** Order is the list order in Settings. A new agent is one file plus one line here. */
export const POOL_ADAPTERS: readonly PoolAdapter[] = [claudeCode, codex, opencode, antigravity, grok, kiro, pi, copilot];

const FALLBACK = customAcp;

export function adapterForKind(driverKind: string): PoolAdapter {
  return POOL_ADAPTERS.find((adapter) => adapter.driverKinds.includes(driverKind)) ?? FALLBACK;
}

export function adapterById(id: string): PoolAdapter | undefined {
  return POOL_ADAPTERS.find((adapter) => adapter.id === id) ?? (FALLBACK.id === id ? FALLBACK : undefined);
}

/** The driver's own name, for an engine no adapter names: it still gets a real row. */
function fallbackName(driverKind: string): string {
  const driver = BUILT_IN_DRIVERS.find((one) => one.driverKind === driverKind);
  return driver?.metadata.displayName ?? driverKind;
}

function modelsOf(instance: PoolInstance, adapter: PoolAdapter): PooledModel[] {
  const rows = instance.models?.options ?? [];
  return rows
    .filter((model) => typeof model.id === "string" && model.id.trim() !== "")
    .map((model) => {
      const blocked = model.orgBlocked
        ? "Turned off by the account's organization."
        : model.needsCliUpdate
          ? `The installed CLI is too old for this model (needs ${model.needsCliUpdate}).`
          : null;
      return {
        sourceId: adapter.id,
        instanceId: instance.instanceId,
        id: model.id,
        label: model.label?.trim() || model.id,
        isDefault: instance.models?.default === model.id,
        blocked,
        options: adapter.optionsFor ? adapter.optionsFor(instance, model.id) : [],
      };
    });
}

export function sourceFrom(instance: PoolInstance): AgentSource {
  const adapter = adapterForKind(instance.driverKind);
  const known = adapter !== FALLBACK || instance.driverKind === FALLBACK.driverKinds[0];
  const installed = instance.snapshot?.state === "available";
  const signedIn = typeof instance.snapshot?.authenticated === "boolean" ? instance.snapshot.authenticated : null;
  const models = modelsOf(instance, adapter);
  let blocked: string | null = null;
  if (instance.enabled === false) blocked = "It is switched off in AI model settings.";
  else if (instance.policy) blocked = instance.policy.reason?.trim() || `${instance.policy.organizationName?.trim() || "Your organization"} restricts this agent.`;
  else if (!installed) blocked = "Not installed yet.";
  else if (signedIn === false) blocked = "Installed, but not signed in.";
  else if (!models.length) blocked = "Installed, but it reported no models.";
  return {
    adapterId: adapter.id,
    instanceId: instance.instanceId,
    driverKind: instance.driverKind,
    displayName: instance.displayName?.trim() || (known ? adapter.displayName : fallbackName(instance.driverKind)),
    installed,
    signedIn,
    ...(instance.snapshot?.version ? { version: instance.snapshot.version } : {}),
    install: adapter.install,
    auth: adapter.auth,
    models,
    blocked,
    ...(adapter.accentColor ? { accentColor: adapter.accentColor } : {}),
  };
}

/** Every visible engine, one row each, grouped in adapter order. Hidden engines stay hidden. */
export function buildPool(instances: readonly PoolInstance[]): AgentSource[] {
  const order = new Map(POOL_ADAPTERS.map((adapter, index) => [adapter.id, index]));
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
