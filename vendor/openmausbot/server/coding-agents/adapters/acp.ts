// Any ACP agent, and the fallback for an engine kind no adapter names yet.
// A new agent needs one file beside this one and one line in ../index.ts.
import type { PoolAdapter } from "../types.ts";
import { effortOption } from "./common.ts";

export const customAcp: PoolAdapter = {
  id: "acp",
  displayName: "ACP agent",
  driverKinds: ["customAcp"],
  install: "Add the agent's command in AI model settings, then press Set up.",
  auth: "Finish its own sign-in the first time it runs.",
  accentColor: "#64748b",
  optionsFor: (instance) => effortOption(instance),
};
