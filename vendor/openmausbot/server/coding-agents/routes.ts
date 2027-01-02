// Coding agents API: one shared provider state, switch planning, real session
// runs, ACP probing, terminals, worktrees and checkpoints. Every row is built
// from the live engine list, so nothing claims a state the machine did not report.
import { PASS, type RouteContext, type RouteHandler } from "../routes/pass.ts";
import { buildPool, pooledModels } from "./index.ts";
import {
  decodeSelection,
  encodeSelection,
  legacySelection,
  type CodingAgentTransition,
} from "./contracts.ts";
import { probeAcpCommand } from "./acp-negotiate.ts";
import { CodingOrchestrator } from "./orchestrator.ts";
import { ProcessSupervisor } from "./processes.ts";
import {
  type AgentRuntime,
  type ProviderRow,
} from "./provider.ts";
import { CodingAgentRegistry } from "./registry-state.ts";
import {
  buildHandoff,
  clampTokenCap,
  decideAgentTransition,
  handoffBudgetLimits,
  sanitizeHistory,
  type AgentState,
  type AgentTarget,
} from "./switch.ts";
import type { PoolInstance } from "./types.ts";
import {
  applyCheckpoint,
  createCheckpoint,
  createWorktree,
  isGitRepository,
  listWorktrees,
  removeWorktree,
} from "./workspaces.ts";

export interface CodingAgentRouteDeps {
  /** The same live rows GET /api/instances serves. */
  instances(): Promise<readonly unknown[]>;
  /** The live OpenMausBot engine instance for an instance id, when loaded. */
  runtime?: (instanceId: string) => AgentRuntime | null;
  /** Keep a background poll for install and availability changes. */
  watch?: boolean;
  /** Share one registry with the provider settings routes, so both read the same state. */
  registry?: CodingAgentRegistry;
}

export { PREFIX as CODING_AGENT_PREFIX };

const INTERNAL = "/api/internal/coding-agents";
const PREFIX = "/api/coding-agents";

type Json = RouteContext["json"];

function fail(json: Json, res: Parameters<Json>[0], cause: unknown, fallbackStatus = 400): void {
  const message = cause instanceof Error ? cause.message : String(cause);
  const status = /No coding session|does not exist\b/.test(message) ? 404 : fallbackStatus;
  json(res, status, { error: message, isError: true });
}

export function createCodingAgentRoutes(deps: CodingAgentRouteDeps): RouteHandler {
  const registry = deps.registry ?? new CodingAgentRegistry({
    instances: async () => (await deps.instances()) as ProviderRow[],
    ...(deps.runtime ? { runtime: deps.runtime } : {}),
  });
  if (deps.watch && !deps.registry) registry.startWatching();
  const orchestrator = new CodingOrchestrator({ registry });
  const supervisor = new ProcessSupervisor();

  const plan = async (body: Record<string, unknown>) => {
    await registry.refresh();
    const rows = (await deps.instances()) as PoolInstance[];
    const sources = buildPool(rows);
    const target = decodeSelection(body.target);
    if (!target) return { error: "target needs instanceId and model. Call list first.", status: 400 as const };
    const source = sources.find((one) => one.instanceId === target.instanceId);
    if (!source) return { error: `No coding agent has the instance "${target.instanceId}". Call list first.`, status: 404 as const };
    const chosen = source.models.find((model) => model.id === target.model);
    if (!chosen) return { error: `${source.displayName} does not list the model "${target.model}".`, status: 400 as const };
    const unavailable = source.blocked ?? chosen.blocked;
    if (unavailable) return { error: `${source.displayName}: ${unavailable} Nothing was switched.`, status: 409 as const };
    for (const [id, value] of Object.entries(target.options ?? {})) {
      const descriptor = chosen.optionDescriptors.find((one) => one.id === id);
      const valid = descriptor !== undefined && (descriptor.type === "boolean"
        ? typeof value === "boolean"
        : typeof value === "string" && descriptor.options.some((choice) => choice.id === value));
      if (!valid) return { error: `${source.displayName} does not offer ${id} "${String(value)}" for ${chosen.label}.`, status: 400 as const };
    }
    const currentRaw = decodeSelection(body.current);
    let current: AgentState | null = null;
    if (currentRaw) {
      const currentSource = sources.find((one) => one.instanceId === currentRaw.instanceId);
      current = {
        adapterId: currentSource?.adapterId ?? "",
        instanceId: currentRaw.instanceId,
        ...(currentSource ? { driverKind: currentSource.driverKind, continuationKey: currentSource.driverKind } : {}),
        selection: currentRaw,
      };
    }
    const row = rows.find((one) => one.instanceId === source.instanceId);
    const targetState: AgentTarget = {
      adapterId: source.adapterId,
      instanceId: source.instanceId,
      driverKind: source.driverKind,
      continuationKey: source.driverKind,
      selection: target,
      available: true,
      inSessionModelSwitch: row?.capabilities?.sessionModelSwitch !== "unsupported",
    };
    const transition: CodingAgentTransition = decideAgentTransition({ current, target: targetState });
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const maxTokens = typeof body.maxTokens === "number" ? body.maxTokens : undefined;
    const maxChars = typeof body.maxChars === "number" ? body.maxChars : undefined;
    const handoff = transition.type === "create_with_handoff" && prompt
      ? buildHandoff({
        messages: sanitizeHistory(body.messages),
        prompt,
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        ...(maxChars !== undefined ? { maxChars } : {}),
      })
      : null;
    const budgetTokens = clampTokenCap(maxTokens ?? (maxChars !== undefined ? Math.ceil(maxChars / 4) : handoffBudgetLimits().tokenCap));
    return {
      result: {
        transition,
        target: encodeSelection(target),
        legacyTarget: legacySelection(target),
        source: { displayName: source.displayName, blocked: source.blocked },
        handoff,
        budgetTokens,
      },
    };
  };

  const sharedState = async () => {
    await registry.refresh();
    const rows = (await deps.instances()) as PoolInstance[];
    const sources = buildPool(rows);
    const state = registry.state();
    return {
      ...state,
      sources,
      /** Legacy flat model list the settings page reads. */
      models: pooledModels(sources),
      /** New descriptor-based list under a distinct name. */
      providerModels: state.models,
      ready: sources.filter((source) => source.blocked === null).length,
      usage: null,
    };
  };

  return async (ctx) => {
    const { method, path, req, res, url, json, readBody } = ctx;
    if (path !== INTERNAL && !path.startsWith(PREFIX)) return PASS;
    // Provider-settings paths belong to createProviderRoutes (mounted beside this one);
    // hand them off so this older handler cannot swallow them with a 404.
    if (path.startsWith(`${PREFIX}/providers`) || path === `${PREFIX}/acp/registry` || path.startsWith(`${PREFIX}/acp/registry/`) || path === `${PREFIX}/acp/sessions` || path === `${PREFIX}/usage`) return PASS;

    try {
      if (path === INTERNAL && method === "POST") {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          json(res, 400, { text: "A JSON body is needed." });
          return;
        }
        const action = String(body.action ?? "list");
        if (action === "list" || action === "state") {
          await registry.refresh();
          const sources = buildPool((await deps.instances()) as PoolInstance[]);
          if (!sources.length) {
            json(res, 200, { text: "No coding agent is set up yet. The person can add one in Settings > AI model settings." });
            return;
          }
          const lines = sources.map((source) => {
            const models = source.models
              .slice(0, 8)
              .map((model) => {
                const options = model.optionDescriptors.map((one) => one.type === "select"
                  ? `${one.id}(${one.options.map((choice) => choice.id).join("|")})`
                  : `${one.id}(true|false)`);
                return `${model.id}${options.length ? `[${options.join(",")}]` : ""}`;
              })
              .join(", ");
            const more = source.models.length > 8 ? ` and ${source.models.length - 8} more` : "";
            return `${source.instanceId}\t${source.displayName}\t${source.installed ? (source.signedIn === false ? "installed, not signed in" : "ready") : "not installed"}\t${models}${more}`;
          });
          json(res, 200, { text: `Coding agents (${sources.length}):\n${lines.join("\n")}\nUse the first column as instanceId. Options are listed after each model id.` });
          return;
        }
        if (action === "plan") {
          const answer = await plan(body);
          if ("error" in answer) {
            json(res, answer.status ?? 400, { text: answer.error, isError: true });
            return;
          }
          const { transition, source, handoff, target, budgetTokens } = answer.result;
          if (transition.type === "reject") {
            json(res, 400, { text: `${source.displayName}: ${transition.reason}`, isError: true });
            return;
          }
          json(res, 200, {
            text: `Switching to ${source.displayName} · ${target.model} (${target.instanceId}): ${transition.type}. Budget ${budgetTokens} tokens.${handoff ? `\n\nCarry this context:\n${handoff}` : ""}`,
            transition: transition.type,
            target,
            ...(handoff ? { handoff } : {}),
          });
          return;
        }
        if (action === "run") {
          const selection = body.selection ?? body.target;
          const prompt = typeof body.prompt === "string" ? body.prompt : typeof body.text === "string" ? body.text : "";
          if (!selection) {
            json(res, 400, { text: "run needs target or selection with instanceId and model.", isError: true });
            return;
          }
          try {
            const result = await orchestrator.sendTurn({
              ...(typeof body.threadId === "string" && body.threadId ? { threadId: body.threadId } : {}),
              text: prompt,
              selection,
              ...(typeof body.cwd === "string" && body.cwd ? { cwd: body.cwd } : {}),
              ...(body.messages !== undefined ? { messages: body.messages } : {}),
              wait: body.wait !== false,
              ...(typeof body.timeoutMs === "number" ? { timeoutMs: body.timeoutMs } : {}),
            });
            json(res, 200, {
              text: result.ok ? result.text || "(The agent finished without text.)" : `The agent turn failed: ${result.error ?? result.text ?? "unknown error"}`,
              ...(result.ok ? {} : { isError: true }),
              threadId: result.threadId,
              turnId: result.turnId,
              instanceId: result.instanceId,
              model: result.model,
            });
          } catch (cause) {
            json(res, 400, { text: cause instanceof Error ? cause.message : String(cause), isError: true });
          }
          return;
        }
        json(res, 400, { text: `Unknown action "${action}". Use list, state, plan or run.`, isError: true });
        return;
      }

      if (method === "GET" && (path === PREFIX || path === `${PREFIX}/state`)) {
        json(res, 200, await sharedState());
        return;
      }

      if (method === "POST" && path === `${PREFIX}/refresh`) {
        await registry.refresh();
        json(res, 200, await sharedState());
        return;
      }

      if (method === "POST" && path === `${PREFIX}/plan`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          json(res, 400, { error: "A JSON body is needed." });
          return;
        }
        const answer = await plan(body);
        if ("error" in answer) {
          json(res, answer.status ?? 400, { error: answer.error });
          return;
        }
        json(res, 200, answer.result);
        return;
      }

      if (method === "POST" && path === `${PREFIX}/sessions/start`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
          json(res, 400, { error: "A JSON body is needed." });
          return;
        }
        const session = await orchestrator.startSession({
          ...(typeof body.threadId === "string" ? { threadId: body.threadId } : {}),
          selection: body.selection ?? body.target,
          ...(typeof body.cwd === "string" ? { cwd: body.cwd } : {}),
          ...(body.messages !== undefined ? { messages: body.messages } : {}),
        });
        json(res, 200, { session });
        return;
      }

      if (method === "POST" && path === `${PREFIX}/sessions/send`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
          json(res, 400, { error: "A JSON body is needed." });
          return;
        }
        const text = typeof body.text === "string" ? body.text : typeof body.prompt === "string" ? body.prompt : "";
        const result = await orchestrator.sendTurn({
          ...(typeof body.threadId === "string" && body.threadId ? { threadId: body.threadId } : {}),
          text,
          ...(body.selection !== undefined ? { selection: body.selection } : {}),
          ...(typeof body.cwd === "string" ? { cwd: body.cwd } : {}),
          ...(body.messages !== undefined ? { messages: body.messages } : {}),
          ...(typeof body.botId === "string" ? { botId: body.botId } : {}),
          ...(typeof body.system === "string" ? { system: body.system } : {}),
          ...(body.wait !== undefined ? { wait: body.wait !== false } : { wait: true }),
          ...(typeof body.timeoutMs === "number" ? { timeoutMs: body.timeoutMs } : {}),
        });
        json(res, 200, result);
        return;
      }

      if (method === "POST" && path === `${PREFIX}/sessions/cancel`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const threadId = typeof body?.threadId === "string" ? body.threadId : "";
        if (!threadId) {
          json(res, 400, { error: "threadId is needed." });
          return;
        }
        json(res, 200, { cancelled: await orchestrator.cancel(threadId) });
        return;
      }

      if (method === "POST" && path === `${PREFIX}/sessions/approval`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const threadId = typeof body?.threadId === "string" ? body.threadId : "";
        const requestId = typeof body?.requestId === "string" ? body.requestId : "";
        const decisionRaw = body?.decision && typeof body.decision === "object" ? (body.decision as Record<string, unknown>) : {};
        const behavior = String(decisionRaw.behavior ?? "deny");
        if (!threadId || !requestId || !["allow", "allow_always", "deny", "answer"].includes(behavior)) {
          json(res, 400, { error: "threadId, requestId and a valid decision.behavior are needed." });
          return;
        }
        const outcome = await orchestrator.respondToRequest(threadId, requestId, {
          behavior: behavior as "allow" | "allow_always" | "deny" | "answer",
          ...(typeof decisionRaw.message === "string" ? { message: decisionRaw.message } : {}),
        });
        json(res, 200, { outcome });
        return;
      }

      if (method === "GET" && path === `${PREFIX}/sessions`) {
        json(res, 200, { sessions: orchestrator.sessionsList() });
        return;
      }

      if (method === "GET" && path === `${PREFIX}/sessions/events`) {
        const threadId = url.searchParams.get("threadId") ?? "";
        if (!threadId) {
          json(res, 400, { error: "threadId is needed." });
          return;
        }
        const after = Number(url.searchParams.get("after") ?? "0");
        json(res, 200, { events: orchestrator.events(threadId, Number.isFinite(after) ? after : 0) });
        return;
      }

      if (method === "POST" && path === `${PREFIX}/acp/probe`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const command = typeof body?.command === "string" ? body.command.trim() : "";
        if (!command) {
          json(res, 400, { error: "An ACP command is needed." });
          return;
        }
        const args = Array.isArray(body?.args) ? body.args.filter((one): one is string => typeof one === "string") : undefined;
        const result = await probeAcpCommand({
          command,
          ...(args ? { args } : {}),
          ...(typeof body?.cwd === "string" ? { cwd: body.cwd } : {}),
          ...(typeof body?.timeoutMs === "number" ? { timeoutMs: body.timeoutMs } : {}),
          ...(Array.isArray(body?.clientVersions) ? { clientVersions: body.clientVersions.filter((one): one is number => typeof one === "number") } : {}),
        });
        json(res, 200, result);
        return;
      }

      if (path === `${PREFIX}/terminals`) {
        if (method === "GET") {
          json(res, 200, { terminals: supervisor.list() });
          return;
        }
        if (method === "POST") {
          const body = (await readBody(req)) as Record<string, unknown> | null;
          const command = typeof body?.command === "string" ? body.command : "";
          const args = Array.isArray(body?.args) ? body.args.filter((one): one is string => typeof one === "string") : [];
          const terminal = supervisor.start({
            command,
            args,
            ...(typeof body?.cwd === "string" ? { cwd: body.cwd } : {}),
            ...(typeof body?.label === "string" ? { label: body.label } : {}),
          });
          json(res, 200, { terminal });
          return;
        }
      }

      if (method === "POST" && path === `${PREFIX}/terminals/stop`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const id = typeof body?.id === "string" ? body.id : "";
        if (!id) {
          json(res, 400, { error: "id is needed." });
          return;
        }
        json(res, 200, { stopped: await supervisor.stop(id, typeof body?.graceMs === "number" ? body.graceMs : 2_000) });
        return;
      }

      if (method === "POST" && path === `${PREFIX}/terminals/write`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const id = typeof body?.id === "string" ? body.id : "";
        const data = typeof body?.data === "string" ? body.data : "";
        if (!id) {
          json(res, 400, { error: "id is needed." });
          return;
        }
        json(res, 200, { written: supervisor.write(id, data) });
        return;
      }

      if (method === "POST" && path === `${PREFIX}/worktrees`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const action = String(body?.action ?? "list");
        const repo = typeof body?.repo === "string" ? body.repo : "";
        if (!repo) {
          json(res, 400, { error: "repo is needed." });
          return;
        }
        if (!(await isGitRepository(repo))) {
          json(res, 400, { error: "The folder is not a git repository." });
          return;
        }
        if (action === "list") {
          json(res, 200, { worktrees: await listWorktrees(repo) });
          return;
        }
        if (action === "create") {
          const path = typeof body?.path === "string" ? body.path : "";
          const worktree = await createWorktree({
            repo,
            path,
            ...(typeof body?.branch === "string" && body.branch ? { branch: body.branch } : {}),
            ...(typeof body?.ref === "string" && body.ref ? { ref: body.ref } : {}),
          });
          json(res, 200, { worktree });
          return;
        }
        if (action === "remove") {
          await removeWorktree({
            repo,
            path: typeof body?.path === "string" ? body.path : "",
            ...(body?.force === true ? { force: true } : {}),
          });
          json(res, 200, { removed: true });
          return;
        }
        json(res, 400, { error: `Unknown worktree action "${action}". Use list, create or remove.` });
        return;
      }

      if (method === "POST" && path === `${PREFIX}/checkpoints`) {
        const body = (await readBody(req)) as Record<string, unknown> | null;
        const action = String(body?.action ?? "create");
        const repo = typeof body?.repo === "string" ? body.repo : "";
        if (!repo) {
          json(res, 400, { error: "repo is needed." });
          return;
        }
        if (!(await isGitRepository(repo))) {
          json(res, 400, { error: "The folder is not a git repository." });
          return;
        }
        if (action === "create") {
          const checkpoint = await createCheckpoint({
            repo,
            ...(typeof body?.message === "string" && body.message ? { message: body.message } : {}),
          });
          json(res, 200, { checkpoint });
          return;
        }
        if (action === "apply") {
          const applied = await applyCheckpoint({ repo, ref: typeof body?.ref === "string" ? body.ref : "" });
          json(res, 200, applied);
          return;
        }
        json(res, 400, { error: `Unknown checkpoint action "${action}". Use create or apply.` });
        return;
      }

      json(res, 404, { error: "Unknown coding agents route." });
      return;
    } catch (cause) {
      fail(json, res, cause);
    }
  };
}
