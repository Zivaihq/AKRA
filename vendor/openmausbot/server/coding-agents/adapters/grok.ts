import type { PoolAdapter } from "../types.ts";
import { effortOption } from "./common.ts";

export const grok: PoolAdapter = {
  id: "grok",
  displayName: "Grok Build",
  driverKinds: ["grokAgent", "grokBuild"],
  install: "Press Set up on Grok in AI model settings, or install the xAI CLI it names.",
  auth: "Press Sign in on Grok, or run its login command in a terminal.",
  accentColor: "#111827",
  optionsFor: (instance) => effortOption(instance),
};
