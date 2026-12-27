import type { PoolAdapter } from "../types.ts";
import { effortOption } from "./common.ts";

export const copilot: PoolAdapter = {
  id: "copilot",
  displayName: "GitHub Copilot",
  driverKinds: ["copilotAgent"],
  install: "Install its CLI, then press Set up on GitHub Copilot in AI model settings.",
  auth: "Press Sign in on GitHub Copilot, or run its login command in a terminal.",
  accentColor: "#6e40c9",
  optionsFor: (instance) => effortOption(instance),
};
