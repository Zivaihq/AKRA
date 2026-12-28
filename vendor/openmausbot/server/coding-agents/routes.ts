// The pooled coding agents API for Settings and for the bot's own tool.
// Every row is built from the live engine list, so nothing claims a state the
// machine did not report.
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { buildPool, pooledModels } from "./index.ts";
import { buildHandoff, decideAgentTransition, type HandoffMessage } from "./switch.ts";
import type { PoolInstance, PooledSelection } from "./types.ts";

export interface CodingAgentRouteDeps {
  /** The same live rows GET /api/instances serves. */
  instances(): Promise<readonly unknown[]>;
}

const INTERNAL = "/api/internal/coding-agents";

function selection(value: unknown): PooledSelection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const instanceId = typeof row.instanceId === "string" ? row.instanceId.trim() : "";
  const model = typeof row.model === "string" ? row.model.trim() : "";
  if (!instanceId || !model) return null;
  return {
    instanceId,
    model,
    ...(typeof row.effort === "string" && row.effort.trim() ? { effort: row.effort.trim() } : {}),
    ...(typeof row.variant === "string" && row.variant.trim() ? { variant: row.variant.trim() } : {}),
  };
}

function history(value: unknown): HandoffMessage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Record<string, unknown>;
    const text = typeof row.text === "string" ? row.text : "";
    if (!text.trim()) return [];
    const role = row.role === "assistant" ? "assistant" as const : "user" as const;
    return [{ role, text, ...(row.key === true ? { key: true } : {}) }];
  });
}

export function createCodingAgentRoutes(deps: CodingAgentRouteDeps): RouteHandler {
  const plan = async (body: Record<string, unknown>) => {
    const sources = buildPool((await deps.instances()) as PoolInstance[]);
    const target = selection(body.target);
    if (!target) return { error: "target needs instanceId and model. Call list first.", status: 400 as const };
    const source = sources.find((one) => one.instanceId === target.instanceId);
    if (!source) return { error: `No coding agent has the instance "${target.instanceId}". Call list first.`, status: 404 as const };
    if (!source.models.some((model) => model.id === target.model)) {
      return { error: `${source.displayName} does not list the model "${target.model}".`, status: 400 as const };
    }
    const current = selection(body.current);
    const chosen = source.models.find((model) => model.id === target.model)!;
    const unavailable = source.blocked ?? chosen.blocked;
    if (unavailable) return { error: `${source.displayName}: ${unavailable} Nothing was switched.`, status: 409 as const };
    for (const option of ["effort", "variant"] as const) {
      const wanted = target[option];
      if (!wanted) continue;
      const offered = chosen.options.find((row) => row.id === option);
      if (!offered?.values.some((value) => value.value === wanted)) {
        return { error: `${source.displayName} does not offer ${option} "${wanted}" for ${chosen.label}.`, status: 400 as const };
      }
    }
    const targetState = { adapterId: source.adapterId, instanceId: source.instanceId, selection: target };
    const transition = decideAgentTransition({
      current: current
        ? {
          adapterId: sources.find((one) => one.instanceId === current.instanceId)?.adapterId ?? "",
          instanceId: current.instanceId,
          selection: current,
        }
        : null,
      target: { ...targetState, available: true },
    });
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const handoff = transition.type === "create_with_handoff" && prompt
      ? buildHandoff({
        messages: history(body.messages),
        prompt,
        ...(typeof body.maxChars === "number" ? { maxChars: body.maxChars } : {}),
      })
      : null;
    return { result: { transition, target, source: { displayName: source.displayName, blocked: source.blocked }, handoff } };
  };

  return async ({ method, path, req, res, json, readBody }) => {
    if (path === INTERNAL && method === "POST") {
      const body = (await readBody(req)) as Record<string, unknown> | null;
      if (!body || typeof body !== "object") {
        json(res, 400, { text: "A JSON body is needed." });
        return;
      }
      const action = String(body.action ?? "list");
      if (action === "list") {
        const sources = buildPool((await deps.instances()) as PoolInstance[]);
        if (!sources.length) {
          json(res, 200, { text: "No coding agent is set up yet. The person can add one in Settings > AI model settings." });
          return;
        }
        const lines = sources.map((source) => {
          const models = source.models.slice(0, 8).map((model) => model.id).join(", ");
          const more = source.models.length > 8 ? ` and ${source.models.length - 8} more` : "";
          return `${source.instanceId}\t${source.displayName}\t${source.installed ? (source.signedIn === false ? "installed, not signed in" : "ready") : "not installed"}\t${models}${more}`;
        });
        json(res, 200, { text: `Coding agents (${sources.length}):\n${lines.join("\n")}\nUse the first column as instanceId. Model ids follow the second tab.` });
        return;
      }
      if (action === "plan") {
        const answer = await plan(body as Record<string, unknown>);
        if ("error" in answer) {
          json(res, answer.status ?? 400, { text: answer.error, isError: true });
          return;
        }
        const { transition, source, handoff } = answer.result;
        if (transition.type === "reject") {
          json(res, 400, { text: `${source.displayName}: ${transition.reason}`, isError: true });
          return;
        }
        json(res, 200, {
          text: `Switching to ${source.displayName}: ${transition.type}.${handoff ? `\n\nCarry this context:\n${handoff}` : ""}`,
          transition: transition.type,
          ...(handoff ? { handoff } : {}),
        });
        return;
      }
      json(res, 400, { text: `Unknown action "${action}". Use list or plan.`, isError: true });
      return;
    }

    if (!path.startsWith("/api/coding-agents")) return PASS;

    if (method === "GET" && path === "/api/coding-agents") {
      const sources = buildPool((await deps.instances()) as PoolInstance[]);
      json(res, 200, {
        sources,
        models: pooledModels(sources),
        ready: sources.filter((source) => source.blocked === null).length,
        // Usage is not pooled here yet: the engines report it through their own
        // pages, and AKRA does not copy it. Saying null is honest.
        usage: null,
      });
      return;
    }

    if (method === "POST" && path === "/api/coding-agents/plan") {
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

    json(res, 404, { error: "Unknown coding agents route." });
  };
}
