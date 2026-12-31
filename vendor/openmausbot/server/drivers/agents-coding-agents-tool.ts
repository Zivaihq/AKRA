// The bot's own pooled coding agents tool. It reads the same live engine list
// the Settings page reads, so a model picked there is the model it can plan a
// turn on. A blocked agent is reported as blocked; nothing is claimed as run.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";

export const CODING_AGENTS_TOOL = "coding_agents";

const ROUTE = "/api/internal/coding-agents";

export async function callCodingAgentsTool(context: Pick<ToolCallContext, "client">, args: Record<string, unknown> = {}): Promise<ToolCallResult> {
  const body: Record<string, unknown> = { action: String(args.action ?? "list") };
  for (const key of ["target", "selection", "current", "prompt", "text", "messages", "cwd", "threadId", "timeoutMs", "wait"] as const) {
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
  description: "Coding agents installed on this computer: list agents, models and their per-model options; plan a switch (which agent, which model, and what happens to the conversation); or run a prompt on a chosen agent and model in a working folder. Listing and planning change nothing. Running starts a real agent turn and may run tools in that folder.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["list", "plan", "run", "state"] },
      current: { type: "object" },
      target: pick,
      prompt: { type: "string", description: "The prompt for a run, or the next prompt for a plan handoff." },
      text: { type: "string", description: "Same as prompt for a run." },
      cwd: { type: "string", description: "Working folder for a run. Defaults to the server working folder." },
      threadId: { type: "string", description: "Continue an existing coding-agent thread." },
      wait: { type: "boolean", description: "Wait for the turn to finish (default true)." },
      timeoutMs: { type: "number", description: "Maximum wait for a run in milliseconds." },
    },
    required: ["action"],
  },
};
