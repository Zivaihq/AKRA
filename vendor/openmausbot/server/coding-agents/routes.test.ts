import { describe, expect, it } from "vitest";
import { createCodingAgentRoutes } from "./routes.ts";
import type { PoolInstance } from "./types.ts";

const claude: PoolInstance = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude",
  models: { options: [{ id: "sonnet" }, { id: "opus", orgBlocked: true }] }, snapshot: { state: "available", authenticated: true },
};
const codexMissing: PoolInstance = {
  instanceId: "codex", driverKind: "codexAgent", displayName: "Codex",
  models: { options: [{ id: "gpt-5-codex" }] }, snapshot: { state: "missing" },
};

async function call(instances: PoolInstance[], method: string, path: string, body?: unknown) {
  const route = createCodingAgentRoutes({ instances: async () => instances });
  let answer: { status?: number; body?: any; isError?: boolean } = {};
  const res = {} as never;
  const req = {} as never;
  await route({
    req, res, url: new URL(`http://127.0.0.1${path}`), path, method,
    auth: { kind: "loopback" } as never,
    json: (_res: unknown, status: number, payload: unknown) => { answer = { status, body: payload }; },
    readBody: async () => body ?? null,
  } as never);
  return answer;
}

describe("coding agent routes", () => {
  it("lists every source with its real state and pooled models", async () => {
    const answer = await call([claude, codexMissing], "GET", "/api/coding-agents");
    expect(answer.status).toBe(200);
    expect(answer.body.sources.map((source: { instanceId: string }) => source.instanceId)).toEqual(["claude", "codex"]);
    expect(answer.body.models).toHaveLength(3);
    expect(answer.body.models[1]).toMatchObject({ id: "opus", blocked: expect.stringContaining("organization") });
    expect(answer.body.ready).toBe(1);
    expect(answer.body.usage).toBeNull();
  });

  it("refuses a target that cannot run and gives the real reason", async () => {
    const answer = await call([claude, codexMissing], "POST", "/api/coding-agents/plan", {
      current: { instanceId: "claude", model: "sonnet" },
      target: { instanceId: "codex", model: "gpt-5-codex" },
    });
    expect(answer.status).toBe(409);
    expect(answer.body.error).toContain("Not installed yet.");
    expect(answer.body.error).toContain("Nothing was switched");
  });

  it("refuses a model the account blocked instead of claiming a switch", async () => {
    const answer = await call([claude], "POST", "/api/coding-agents/plan", {
      current: { instanceId: "claude", model: "sonnet" },
      target: { instanceId: "claude", model: "opus" },
    });
    expect(answer.status).toBe(409);
    expect(answer.body.error).toContain("organization");
  });

  it("plans a handoff between two agents and carries the new prompt whole", async () => {
    const answer = await call([claude, { ...codexMissing, snapshot: { state: "available", authenticated: true } }], "POST", "/api/coding-agents/plan", {
      current: { instanceId: "claude", model: "sonnet" },
      target: { instanceId: "codex", model: "gpt-5-codex" },
      messages: [{ role: "user", text: "Fix the failing login test." }],
      prompt: "Continue from here.",
    });
    expect(answer.body.transition.type).toBe("create_with_handoff");
    expect(answer.body.handoff).toContain("Fix the failing login test.");
    expect(answer.body.handoff.endsWith("Continue from here.")).toBe(true);
  });

  it("answers an unknown model with a clear error, not a switch", async () => {
    const answer = await call([claude], "POST", "/api/coding-agents/plan", {
      target: { instanceId: "claude", model: "not-a-model" },
    });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toContain("does not list the model");
  });
});
