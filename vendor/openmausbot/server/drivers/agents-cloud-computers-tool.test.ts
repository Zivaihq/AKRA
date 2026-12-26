import { describe, expect, it } from "vitest";
import { CLOUD_COMPUTERS_TOOL_DEFINITION, callCloudComputersTool } from "./agents-cloud-computers-tool.ts";

function client(body: Record<string, unknown>, ok = true) {
  return { apiResponse: async () => ({ ok, body }) };
}

describe("cloud_computer tool", () => {
  it("is a registered-looking tool with the actions the route serves", () => {
    expect(CLOUD_COMPUTERS_TOOL_DEFINITION.name).toBe("cloud_computer");
    const actions = (CLOUD_COMPUTERS_TOOL_DEFINITION.inputSchema.properties.action as { enum: string[] }).enum;
    expect(actions).toEqual(["list", "status", "test", "start", "exec", "read_file", "stop"]);
    expect(CLOUD_COMPUTERS_TOOL_DEFINITION.description).toMatch(/honest error/);
  });

  it("returns command output from the same server route the page uses", async () => {
    const result = await callCloudComputersTool({ client: client({ text: "exit 0\nhello" }) as never }, { action: "exec", provider: "e2b", command: "echo hello" });
    expect(result.text).toBe("exit 0\nhello");
    expect(result.isError).toBe(false);
  });

  it("keeps an honest failure as an error, not a success", async () => {
    const result = await callCloudComputersTool({ client: client({ text: "E2B: connect this provider first", isError: true }, false) as never }, { action: "start", provider: "e2b" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("connect this provider first");
  });

  it("treats a missing answer as an error", async () => {
    const result = await callCloudComputersTool({ client: { apiResponse: async () => ({ ok: false, body: {} }) } as never }, { action: "list" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/did not answer/);
  });
});
