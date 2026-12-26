// The bot's own Cloud computers tool. It calls the same server code as the
// Settings page, so a machine started by a person is the one the bot uses.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";

export const CLOUD_COMPUTERS_TOOL = "cloud_computer";

const ROUTE = "/api/internal/cloud-computers";

export async function callCloudComputersTool(context: Pick<ToolCallContext, "client">, args: Record<string, unknown> = {}): Promise<ToolCallResult> {
  const action = String(args.action ?? "list");
  const answer = await context.client.apiResponse(ROUTE, {
    method: "POST",
    body: JSON.stringify({
      action,
      provider: typeof args.provider === "string" ? args.provider : "",
      command: typeof args.command === "string" ? args.command : "",
      path: typeof args.path === "string" ? args.path : "",
    }),
  });
  const text = typeof answer.body?.text === "string" ? answer.body.text : "The cloud computer did not answer. Nothing was changed.";
  return { text, isError: answer.body?.isError === true || !answer.ok };
}

export const CLOUD_COMPUTERS_TOOL_DEFINITION = {
  name: CLOUD_COMPUTERS_TOOL,
  description:
    "Use a cloud computer the person connected in Settings > Cloud computers. Actions: list every provider with its id and connected state; status of one provider; test its saved key with a real call; start a machine; exec a shell command and read its output and exit code; read_file from the machine; stop and delete the machine. Always list first. A provider that is not connected, not started, or has no public API for the action gives an honest error: report it, do not claim the work was done.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["list", "status", "test", "start", "exec", "read_file", "stop"], description: "What to do. Default: list." },
      provider: { type: "string", description: "Provider id from list, e.g. e2b, daytona, browserbase. Not needed for list." },
      command: { type: "string", maxLength: 4000, description: "exec only: the shell command to run in the machine." },
      path: { type: "string", maxLength: 4096, description: "read_file only: the file to read back, e.g. /tmp/out.txt." },
    },
    required: [],
  },
};
