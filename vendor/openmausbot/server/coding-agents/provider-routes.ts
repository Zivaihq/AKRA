// Layer 4: the settings surface server. One route set for the coding-agent
// provider list and every per-provider screen: driver metadata and sign-in
// routing, provider instances (add, rename, enable, accent, environments,
// remove), per-instance setup and authentication, model catalogs with their
// option descriptors, usage readers, ACP registry search, and ACP sessions.
// Every answer is read from the live adapter layer and the engine registry that
// runs the turns, so these screens and the bots share one state.
import { PASS, type RouteContext, type RouteHandler } from "../routes/pass.ts";
import { ADAPTER_DRIVERS, adapterForKind } from "./adapters/index.ts";
import type { CodingProviderDriver } from "./provider.ts";
import { ACP_CLIENT_VERSION, parseCommandLine, probeAcpCommand } from "./acp-negotiate.ts";
import { acpSessionHooksForDriver, listAcpSessionsForDriver } from "./acp-sessions.js";
import type { AcpSessionRow } from "./provider.js";
import type { CodingAgentRegistry } from "./registry-state.ts";
import type { ProviderOptionDescriptor } from "./contracts.ts";

const PREFIX = "/api/coding-agents";

export interface ProviderInstanceRow {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  enabled?: boolean;
  hidden?: boolean;
  accentColor?: string;
  environment?: Record<string, string>;
  config?: Record<string, unknown>;
  snapshot?: {
    state?: string;
    authenticated?: boolean | null;
    account?: { email?: string; method?: string };
    version?: string;
    reason?: string;
    warning?: string;
  };
  models?: { default?: string; options?: ReadonlyArray<{ id: string; label?: string; effortLevels?: readonly string[]; optionDescriptors?: readonly ProviderOptionDescriptor[]; variants?: ReadonlyArray<{ id: string; label?: string }>; custom?: boolean; orgBlocked?: boolean; needsCliUpdate?: string | null }> };
  capabilities?: Record<string, unknown>;
  install?: Record<string, unknown>;
  authentication?: Record<string, unknown>;
  policy?: { organizationName?: string; reason?: string };
}

export interface ProviderRouteDeps {
  /** Every live engine row, hidden rows included (the settings list decides). */
  allInstances(): Promise<readonly ProviderInstanceRow[]>;
  /** The visible list a person picks from. */
  visibleInstances(): Promise<readonly ProviderInstanceRow[]>;
  registry: CodingAgentRegistry;
  /** Adds, edits or removes a configured instance; returns the saved row list. */
  mutateInstance?: (action: "add" | "update" | "remove", body: Record<string, unknown>) => Promise<readonly ProviderInstanceRow[]>;
  /** A CLI installation for an instance, when its driver supports one. */
  install?: (instanceId: string) => Promise<unknown>;
  /** Sign-in start/complete/status/sign-out, keyed like the engine routes. */
  auth?: (action: string, instanceId: string, body: Record<string, unknown>) => Promise<unknown>;
  /** Pooled usage for one provider family, from the plan-usage report. */
  usage?: () => Promise<unknown>;
}

interface DriverView {
  adapterId: string;
  driverKind: string;
  driverKinds: readonly string[];
  displayName: string;
  accentColor: string | null;
  supportsMultipleInstances: boolean;
  hasDefaultInstance: boolean;
  install: string;
  auth: string;
  /** What it costs to run: a subscription the person signs in to, or a key. */
  access: string;
  configFields: Array<{ id: string; label: string; kind: "string" | "boolean"; required?: boolean }>;
}

function driverView(driver: CodingProviderDriver): DriverView {
  const defaults = (() => {
    try { return driver.defaultConfig() as Record<string, unknown>; } catch (_) { return {}; }
  })();
  const label = (id: string) => id.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const configFields = Object.entries(defaults ?? {}).map(([id, value]) => ({
    id,
    label: label(id),
    kind: typeof value === "boolean" ? "boolean" as const : "string" as const,
  }));
  return {
    adapterId: driver.adapterId,
    driverKind: driver.driverKind,
    driverKinds: driver.driverKinds,
    displayName: driver.metadata.displayName,
    accentColor: driver.metadata.accentColor ?? null,
    supportsMultipleInstances: driver.metadata.supportsMultipleInstances === true,
    hasDefaultInstance: driver.metadata.hasDefaultInstance === true,
    install: driver.install,
    auth: driver.auth,
    access: String((driver.metadata as { access?: string }).access ?? "subscription"),
    configFields,
  };
}

const stateOf = (row: ProviderInstanceRow): string => {
  const snapshot = row.snapshot ?? {};
  if (row.hidden) return "hidden";
  if (row.enabled === false) return "disabled";
  if (row.policy) return "restricted";
  if (snapshot.state !== "available") return "unavailable";
  if (snapshot.authenticated === false) return "signed-out";
  return "ready";
};

/** ACP registry entries the search offers when someone adds a custom agent. */
const ACP_SUGGESTIONS = [
  { id: "gemini", name: "Gemini CLI", command: "gemini --experimental-acp", note: "Google's own agent, ACP over stdio." },
  { id: "qwen", name: "Qwen Code", command: "qwen --acp", note: "Alibaba's coding agent." },
  { id: "opencode", name: "OpenCode", command: "opencode acp", note: "Open-source coding agent." },
  { id: "cline", name: "Cline", command: "cline --acp", note: "Cline's own agent." },
  { id: "goose", name: "Goose", command: "goose acp", note: "Block's agent, ACP v2." },
  { id: "aider", name: "Aider", command: "aider --acp", note: "Terminal pair programmer." },
] as const;

export function createProviderRoutes(deps: ProviderRouteDeps): RouteHandler {
  return async function providerRoutes(ctx: RouteContext) {
    const { req, res, url, path, method, json, readBody } = ctx;
    if (!path.startsWith(PREFIX)) return PASS;
    const fail = (cause: unknown, status = 400) =>
      json(res, status, { error: cause instanceof Error ? cause.message : String(cause), isError: true });
    const body = async (): Promise<Record<string, unknown>> => {
      const parsed = await readBody(req) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    };

    // Everything the settings screen needs for the provider list, in one read.
    if (method === "GET" && path === `${PREFIX}/providers`) {
      try {
        const rows = await deps.allInstances();
        const byId = new Map(rows.map((row) => [row.instanceId, row]));
        const drivers = ADAPTER_DRIVERS.map(driverView);
        const instances = [...byId.values()].map((row) => {
          const adapter = adapterForKind(row.driverKind);
          const shared = deps.registry.visible().find((one) => one.instanceId === row.instanceId);
          return {
            instanceId: row.instanceId,
            driverKind: row.driverKind,
            adapterId: adapter.adapterId,
            // The provider is the coding-agent layer's own provider (its adapter name);
            // the engine row's label stays as the account line, so a second account reads apart.
            displayName: adapter.metadata.displayName,
            accountName: row.displayName?.trim() && row.displayName.trim() !== adapter.metadata.displayName ? row.displayName.trim() : null,
            accentColor: row.accentColor ?? adapter.metadata.accentColor ?? null,
            enabled: row.enabled !== false,
            hidden: row.hidden === true,
            state: stateOf(row),
            authenticated: row.snapshot?.authenticated ?? null,
            account: row.snapshot?.account ?? null,
            version: row.snapshot?.version ?? null,
            reason: row.snapshot?.reason ?? row.policy?.reason ?? null,
            warning: row.snapshot?.warning ?? null,
            models: (row.models?.options ?? []).map((model) => ({
              id: model.id,
              label: model.label?.trim() || model.id,
              isDefault: row.models?.default === model.id,
              blocked: model.orgBlocked ? "off for this account" : model.needsCliUpdate ? `needs CLI ${model.needsCliUpdate}` : null,
              optionDescriptors: adapter.optionDescriptors(row as never, model.id),
            })),
            environment: row.environment ?? {},
            config: row.config ?? {},
            supportsMultipleInstances: adapter.metadata.supportsMultipleInstances === true,
            capabilities: shared?.snapshot ? { workspaceModels: true } : {},
            install: row.install ?? {},
            authentication: row.authentication ?? {},
          };
        });
        return json(res, 200, {
          schemaVersion: 2,
          drivers,
          instances,
          acp: { clientVersion: ACP_CLIENT_VERSION, suggestions: ACP_SUGGESTIONS },
          counts: {
            total: instances.length,
            visible: instances.filter((one) => !one.hidden).length,
            ready: instances.filter((one) => one.state === "ready" && !one.hidden).length,
            needsSignIn: instances.filter((one) => one.state === "signed-out" && !one.hidden).length,
          },
          updatedAt: new Date().toISOString(),
        });
      } catch (error) {
        return fail(error, 500);
      }
    }

    if (method === "POST" && path === `${PREFIX}/providers/instances`) {
      if (!deps.mutateInstance) return json(res, 501, { error: "This server cannot add provider instances.", isError: true });
      try {
        const input = await body();
        const driverKind = String(input.driverKind ?? "").trim();
        if (!driverKind) return json(res, 400, { error: "Choose an agent first.", isError: true });
        const driver = adapterForKind(driverKind);
        const instanceId = String(input.instanceId ?? "").trim() || suggestInstanceId(await deps.allInstances(), driverKind);
        const rows = await deps.mutateInstance("add", {
          instanceId,
          driver: driver.driverKind,
          displayName: String(input.displayName ?? "").trim() || driver.metadata.displayName,
          ...(typeof input.accentColor === "string" ? { accentColor: input.accentColor } : {}),
          ...(input.config && typeof input.config === "object" ? { config: input.config } : {}),
          ...(input.environment && typeof input.environment === "object" ? { environment: input.environment } : {}),
        });
        return json(res, 200, { instanceId, instances: rows });
      } catch (error) {
        return fail(error);
      }
    }

    const instancePath = new RegExp(`^${PREFIX}/providers/instances/([\\w.-]+)$`).exec(path);
    if (instancePath && method === "GET") {
      try {
        const row = (await deps.allInstances()).find((one) => one.instanceId === instancePath[1]);
        if (!row) return json(res, 404, { error: "No provider has that instance.", isError: true });
        const adapter = adapterForKind(row.driverKind);
        return json(res, 200, {
          instanceId: row.instanceId,
          driver: driverView(adapter),
          displayName: adapter.metadata.displayName,
          accountName: row.displayName?.trim() && row.displayName.trim() !== adapter.metadata.displayName ? row.displayName.trim() : null,
          enabled: row.enabled !== false,
          hidden: row.hidden === true,
          state: stateOf(row),
          authenticated: row.snapshot?.authenticated ?? null,
          account: row.snapshot?.account ?? null,
          reason: row.snapshot?.reason ?? row.policy?.reason ?? null,
          warning: row.snapshot?.warning ?? null,
          environment: row.environment ?? {},
          config: row.config ?? {},
          install: row.install ?? {},
          authentication: row.authentication ?? {},
          models: (row.models?.options ?? []).map((model) => ({
            id: model.id,
            label: model.label?.trim() || model.id,
            isDefault: row.models?.default === model.id,
            optionDescriptors: adapter.optionDescriptors(row as never, model.id),
          })),
        });
      } catch (error) {
        return fail(error, 500);
      }
    }

    const actionPath = new RegExp(`^${PREFIX}/providers/instances/([\\w.-]+)/(refresh|install|sign-in|sign-out|auth-status|cancel)$`).exec(path);
    if (actionPath && method === "POST") {
      const [, instanceId, action] = actionPath;
      try {
        if (action === "refresh") {
          await deps.registry.refresh();
          return json(res, 200, { ok: true, instances: deps.registry.list().length });
        }
        if (action === "install") {
          if (!deps.install) return json(res, 501, { error: "This server cannot install that agent.", isError: true });
          return json(res, 200, { ok: true, result: await deps.install(instanceId) });
        }
        if (!deps.auth) return json(res, 501, { error: "This server cannot sign that agent in.", isError: true });
        const input = await body();
        const result = await deps.auth(action, instanceId, input);
        return json(res, 200, { ok: true, auth: result });
      } catch (error) {
        return fail(error);
      }
    }

    if (instancePath && method === "PATCH") {
      if (!deps.mutateInstance) return json(res, 501, { error: "This server cannot change provider instances.", isError: true });
      try {
        const input = await body();
        const rows = await deps.mutateInstance("update", { ...input, instanceId: instancePath[1] });
        return json(res, 200, { ok: true, instances: rows });
      } catch (error) {
        return fail(error);
      }
    }

    if (instancePath && method === "DELETE") {
      if (!deps.mutateInstance) return json(res, 501, { error: "This server cannot remove provider instances.", isError: true });
      try {
        const rows = await deps.mutateInstance("remove", { instanceId: instancePath[1] });
        return json(res, 200, { ok: true, instances: rows });
      } catch (error) {
        return fail(error);
      }
    }

    if (method === "GET" && path === `${PREFIX}/usage`) {
      if (!deps.usage) return json(res, 200, { providers: [] });
      try { return json(res, 200, { usage: await deps.usage() }); } catch (error) { return fail(error, 500); }
    }

    // ACP: what can be added, and what it reports before it is added.
    if (method === "GET" && path === `${PREFIX}/acp/registry`) {
      const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const found = ACP_SUGGESTIONS.filter((entry) => !query || entry.name.toLowerCase().includes(query) || entry.command.toLowerCase().includes(query));
      const sessions = await collectAcpSessions(deps.registry, deps.allInstances);
      return json(res, 200, { clientVersion: ACP_CLIENT_VERSION, entries: found, sessions });
    }

    if (method === "POST" && path === `${PREFIX}/acp/registry/probe`) {
      try {
        const input = await body();
        const command = parseCommandLine(String(input.command ?? ""));
        if (!command.command) return json(res, 400, { error: "Type the agent's command first.", isError: true });
        const probe = await probeAcpCommand({ command: command.command, args: command.args, cwd: typeof input.cwd === "string" ? input.cwd : undefined });
        return json(res, 200, { probe });
      } catch (error) {
        return fail(error);
      }
    }

    if (path === `${PREFIX}/acp/sessions`) {
      if (method === "GET") {
        try {
          const sessions = await collectAcpSessions(deps.registry, deps.allInstances);
          return json(res, 200, { sessions });
        } catch (error) {
          return fail(error, 500);
        }
      }
      if (method === "POST") {
        try {
          const input = await body();
          const action = String(input.action ?? "logout");
          const instanceId = String(input.instanceId ?? "");
          const sessionId = String(input.sessionId ?? "");
          if (!instanceId || !sessionId) return json(res, 400, { error: "instanceId and sessionId are required.", isError: true });
          const instance = deps.registry.get(instanceId);
          if (instance?.acpSessionManagement) {
            if (action === "logout") await instance.acpSessionManagement.logout(sessionId);
            else if (action === "delete") await instance.acpSessionManagement.remove(sessionId);
            else return json(res, 400, { error: `Unknown ACP action "${action}".`, isError: true });
          } else {
            // The runtime has no own hooks: fall back to the on-disk store by driverKind.
            const driverKind = await driverKindForInstanceId(instanceId, deps.allInstances);
            if (!driverKind) return json(res, 404, { error: "That agent has no ACP sessions.", isError: true });
            const hooks = acpSessionHooksForDriver(driverKind);
            if (!hooks) return json(res, 404, { error: `No ACP session store for ${driverKind}.`, isError: true });
            if (action === "logout") await hooks.logoutAcpSession(sessionId);
            else if (action === "delete") await hooks.deleteAcpSession(sessionId);
            else return json(res, 400, { error: `Unknown ACP action "${action}".`, isError: true });
          }
          const sessions = await collectAcpSessions(deps.registry, deps.allInstances);
          return json(res, 200, { ok: true, sessions });
        } catch (error) {
          return fail(error);
        }
      }
    }

    return PASS;
  };
}


/** `claude-2`, `claude-3` for a second account of the same agent. */
function suggestInstanceId(rows: readonly ProviderInstanceRow[], driverKind: string): string {
  const base = driverKind.replace(/Agent$/, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "agent";
  const taken = new Set(rows.map((row) => row.instanceId));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now()}`;
}

/** Collect every ACP session for every provider. The runtime hook is preferred; the on-disk store is the fallback for
 * the t3 coding-agent providers whose runtime factory has not been wired yet. */
async function collectAcpSessions(
  registry: CodingAgentRegistry,
  allInstances: () => Promise<readonly ProviderInstanceRow[]>,
): Promise<Array<{ sessionId: string; title?: string; cwd?: string; updatedAt?: number; provider?: string; instanceId: string; displayName?: string }>> {
  const rows = await allInstances();
  const out: Array<{ sessionId: string; title?: string; cwd?: string; updatedAt?: number; provider?: string; instanceId: string; displayName?: string }> = [];
  for (const row of rows) {
    if (row.hidden) continue;
    let sessions: readonly AcpSessionRow[] = [];
    const live = registry.get(row.instanceId);
    if (live?.acpSessionManagement) {
      try { sessions = await live.acpSessionManagement.sessions(); } catch { sessions = []; }
    } else {
      try { sessions = await listAcpSessionsForDriver(String(row.driverKind)); } catch { sessions = []; }
    }
    for (const session of sessions) {
      out.push({ ...session, instanceId: row.instanceId, displayName: row.displayName });
    }
  }
  return out;
}

async function driverKindForInstanceId(instanceId: string, allInstances: () => Promise<readonly ProviderInstanceRow[]>): Promise<string | null> {
  const rows = await allInstances();
  const row = rows.find((entry) => entry.instanceId === instanceId);
  return row ? String(row.driverKind) : null;
}
