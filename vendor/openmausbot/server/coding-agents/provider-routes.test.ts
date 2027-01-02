import { describe, expect, it } from "vitest";
import { createProviderRoutes, type ProviderInstanceRow, type ProviderRouteDeps } from "./provider-routes.ts";
import { CodingAgentRegistry } from "./registry-state.ts";

const rows: ProviderInstanceRow[] = [
  {
    instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude",
    enabled: true, hidden: false,
    snapshot: { state: "available", authenticated: true },
    models: { default: "sonnet", options: [{ id: "sonnet", label: "Sonnet" }, { id: "opus", label: "Opus" }] },
  },
  {
    instanceId: "codex", driverKind: "codex", displayName: "Codex",
    enabled: true, hidden: false,
    snapshot: { state: "available", authenticated: false },
    models: { options: [{ id: "gpt-5-codex" }] },
  },
  {
    instanceId: "grok", driverKind: "grokAgent", displayName: "Grok (retired)",
    enabled: true, hidden: true,
    snapshot: { state: "available", authenticated: true },
    models: { options: [{ id: "grok-4" }] },
  },
];

async function call(deps: Partial<ProviderRouteDeps>, method: string, path: string, body?: unknown) {
  const registry = deps.registry ?? new CodingAgentRegistry({ instances: async () => [] });
  const route = createProviderRoutes({
    allInstances: async () => rows,
    visibleInstances: async () => rows.filter((row) => !row.hidden),
    registry,
    ...deps,
  });
  let answer: { status?: number; body?: Record<string, unknown> } = {};
  const res = {} as never;
  await route({
    req: {} as never,
    res,
    url: new URL(`http://127.0.0.1${path}`),
    path: path.split("?")[0],
    method,
    auth: { kind: "loopback" } as never,
    json: (_res: unknown, status: number, payload: unknown) => { answer = { status, body: payload as Record<string, unknown> }; },
    readBody: async () => body ?? null,
  } as never);
  return answer;
}

describe("provider settings routes", () => {
  it("lists driver metadata and every provider, keeping hidden legacy rows out of the count", async () => {
    const answer = await call({}, "GET", "/api/coding-agents/providers");
    expect(answer.status).toBe(200);
    const body = answer.body as {
      drivers: Array<{ driverKind: string }>;
      instances: Array<{ instanceId: string; state: string; hidden: boolean; models: Array<{ optionDescriptors: unknown[] }> }>;
      counts: { visible: number; ready: number; needsSignIn: number };
    };
    expect(body.drivers.map((d) => d.driverKind)).toContain("claudeAgent");
    expect(body.instances.map((i) => i.instanceId)).toEqual(["claude", "codex", "grok"]);
    expect(body.instances.find((i) => i.instanceId === "grok")?.hidden).toBe(true);
    expect(body.counts.visible).toBe(2);
    expect(body.counts.ready).toBe(1);
    expect(body.counts.needsSignIn).toBe(1);
    expect(body.instances.find((i) => i.instanceId === "claude")?.models[0].optionDescriptors).toBeInstanceOf(Array);
  });

  it("reads one instance with its driver and options", async () => {
    const answer = await call({}, "GET", "/api/coding-agents/providers/instances/claude");
    expect(answer.status).toBe(200);
    expect((answer.body as { instanceId: string }).instanceId).toBe("claude");
    expect((answer.body as { state: string }).state).toBe("ready");
  });

  it("404s an unknown instance", async () => {
    const answer = await call({}, "GET", "/api/coding-agents/providers/instances/missing");
    expect(answer.status).toBe(404);
  });

  it("refuses mutations when no mutator is wired, and calls the mutator when it is", async () => {
    const refused = await call({}, "DELETE", "/api/coding-agents/providers/instances/claude");
    expect(refused.status).toBe(501);
    const seen: Array<{ action: string; body: Record<string, unknown> }> = [];
    const ok = await call({ mutateInstance: async (action, body) => { seen.push({ action, body }); return rows; } }, "PATCH", "/api/coding-agents/providers/instances/claude", { displayName: "Work" });
    expect(ok.status).toBe(200);
    expect(seen[0]).toMatchObject({ action: "update", body: { instanceId: "claude", displayName: "Work" } });
  });

  it("routes sign-in, cancel and completion bodies to the auth dependency", async () => {
    const seen: Array<{ action: string; instanceId: string; body: Record<string, unknown> }> = [];
    const auth = async (action: string, instanceId: string, body: Record<string, unknown>) => {
      seen.push({ action, instanceId, body });
      return { phase: "waiting", flowId: "f1", authorizationUrl: "https://example.test/sign-in", expiresAt: null };
    };
    const started = await call({ auth }, "POST", "/api/coding-agents/providers/instances/codex/sign-in", {});
    expect(started.status).toBe(200);
    expect((started.body as { auth: { phase: string } }).auth.phase).toBe("waiting");
    const polled = await call({ auth }, "POST", "/api/coding-agents/providers/instances/codex/auth-status", { flowId: "f1" });
    expect(polled.status).toBe(200);
    const handed = await call({ auth }, "POST", "/api/coding-agents/providers/instances/codex/sign-in", { flowId: "f1", code: "abc" });
    expect(handed.status).toBe(200);
    const cancelled = await call({ auth }, "POST", "/api/coding-agents/providers/instances/codex/cancel", { flowId: "f1" });
    expect(cancelled.status).toBe(200);
    expect(seen.map((one) => one.action)).toEqual(["sign-in", "auth-status", "sign-in", "cancel"]);
    expect(seen[2].body).toEqual({ flowId: "f1", code: "abc" });
    expect(seen[3].body).toEqual({ flowId: "f1" });
  });

  it("returns ACP suggestions and the searched subset", async () => {
    const all = await call({}, "GET", "/api/coding-agents/acp/registry");
    expect(all.status).toBe(200);
    expect((all.body as { entries: unknown[] }).entries.length).toBeGreaterThan(0);
    const one = await call({}, "GET", "/api/coding-agents/acp/registry?q=goose");
    expect((one.body as { entries: Array<{ id: string }> }).entries.map((e) => e.id)).toEqual(["goose"]);
  });
});
