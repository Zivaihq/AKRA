// Claude Code adapter: driver kind claudeAgent. Multiple accounts are allowed.
import { defineAdapter } from "./common.ts";

export const claudeCode = defineAdapter({
  id: "claude-code",
  driverKind: "claudeAgent",
  displayName: "Claude Code",
  install: "Install it with `npm install -g @anthropic-ai/claude-code`, then open AI model settings and press Set up on Claude.",
  auth: "Press Sign in on Claude here, or run `claude` once in a terminal and finish the sign-in it opens.",
  accentColor: "#d97757",
  supportsMultipleInstances: true,
  hasDefaultInstance: true,
});
