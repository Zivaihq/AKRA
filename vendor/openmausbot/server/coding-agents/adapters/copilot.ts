// GitHub Copilot adapter: driver kind copilotAgent.
import { defineAdapter } from "./common.ts";

export const copilot = defineAdapter({
  id: "copilot",
  driverKind: "copilotAgent",
  displayName: "GitHub Copilot",
  install: "Install its CLI, then press Set up on GitHub Copilot in AI model settings.",
  auth: "Press Sign in on GitHub Copilot, or run its login command in a terminal.",
  accentColor: "#6e40c9",
  hasDefaultInstance: true,
});
