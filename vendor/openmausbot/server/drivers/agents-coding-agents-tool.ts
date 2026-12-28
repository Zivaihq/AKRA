// The bot's own pooled coding agents tool. It reads the same live engine list
// the Settings page reads, so a model picked there is the model it can plan a
// turn on. A blocked agent is reported as blocked; nothing is claimed as run.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";

export const CODING_AGENTS_TOOL = "coding_agents";

const ROUTE = "/api/internal/coding-agents";

export async function callCodingAgentsTool(context: Pick<ToolCallContext, "client">, args: Record<string, unknown> = {}): Promise<ToolCallResult> {
  const body: Record<string, unknown> = { action: String(args.action ?? "list") };
  for (const key of ["target", "current", "prompt", "messages"] as const) {
    if (args[key] !== undefined) body[key] = args[key];
  }
  const answer = await context.client.apiResponse(ROUTE, { method: "POST", body: JSON.stringify(body) });
  const text = typeof answer.body?.text === "string" ? answer.body.text : "The coding agent pool did not answer. Nothing was changed.";
  return { text, isError: answer.body?.isError === true || !answer.ok };
}

const pick = {
  type: "object",
  properties: { instanceId: { type: "string" }, model: { type: "string" }, effort: { type: "string" }, variant: { type: "string" } },
  required: ["instanceId", "model"],
};

export const CODING_AGENTS_TOOL_DEFINITION = {
  name: CODING_AGENTS_TOOL,
  description: "Pooled coding agents on this computer: list models and state, or plan a switch. Changes nothing.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["list", "plan"] },
      current: { type: "object" },
      target: pick,
      prompt: { type: "string" },
    },
    required: ["action"],
  },
};
