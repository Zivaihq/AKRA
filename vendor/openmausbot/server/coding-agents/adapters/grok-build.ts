// Grok Build adapter: driver kind grokBuild.
import { defineAdapter } from "./common.ts";

export const grokBuild = defineAdapter({
  id: "grok-build",
  driverKind: "grokBuild",
  driverKinds: ["grokBuild", "grokAgent"],
  displayName: "Grok Build",
  install: "Press Set up on Grok Build in AI model settings, or install the xAI CLI it names.",
  auth: "Press Sign in on Grok Build, or run its login command in a terminal.",
  accentColor: "#111827",
  hasDefaultInstance: true,
});
