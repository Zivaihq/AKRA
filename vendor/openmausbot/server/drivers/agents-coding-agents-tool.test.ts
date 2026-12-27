import { describe, expect, it } from "vitest";
import { CODING_AGENTS_TOOL_DEFINITION, callCodingAgentsTool } from "./agents-coding-agents-tool.ts";

const client = (body: Record<string, unknown>, ok = true) => ({ apiResponse: async () => ({ ok, body }) }) as never;

describe("coding agents tool", () => {
  it("lists and plans through the server route, and keeps an honest error", async () => {
    expect(CODING_AGENTS_TOOL_DEFINITION.name).toBe("coding_agents");
    const listed = await callCodingAgentsTool({ client: client({ text: "Coding agents (1): claude\tClaude\tready\tsonnet" }) as never }, { action: "list" });
    expect(listed.text).toContain("Claude");
    const refused = await callCodingAgentsTool({ client: client({ text: "Codex: Not installed yet.", isError: true }, false) as never }, { action: "plan", target: { instanceId: "codex", model: "gpt" } });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("Not installed");
  });

  it("passes only the fields the route reads", async () => {
    let sent = "";
    const capture = { apiResponse: async (_path: string, init: { body: string }) => { sent = init.body; return { ok: true, body: { text: "ok" } }; } } as never;
    await callCodingAgentsTool({ client: capture }, { action: "plan", target: { instanceId: "claude", model: "sonnet" }, prompt: "go", extra: "dropped" });
    expect(JSON.parse(sent)).toEqual({ action: "plan", target: { instanceId: "claude", model: "sonnet" }, prompt: "go" });
  });
});
