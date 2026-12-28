import type { PoolAdapter } from "../types.ts";
import { sharedOptions } from "./common.ts";

export const claudeCode: PoolAdapter = {
  id: "claude-code",
  displayName: "Claude Code",
  driverKinds: ["claudeAgent"],
  install: "Install it with `npm install -g @anthropic-ai/claude-code`, then open AI model settings and press Set up on Claude.",
  auth: "Press Sign in on Claude here, or run `claude` once in a terminal and finish the sign-in it opens.",
  accentColor: "#d97757",
  optionsFor: sharedOptions,
};
