// Any ACP agent, and the fallback for an engine kind no adapter names yet.
// Every ACP family driver (and any installed ACP v1/v2 agent) uses this
// adapter, with install, sign-in, models and options read from the live row.
import { defineAdapter } from "./common.ts";

export const customAcp = defineAdapter({
  id: "acp",
  driverKind: "customAcp",
  driverKinds: [
    "customAcp",
    "acpRegistry",
    "grokAgent",
    "geminiAgent",
    "kimiAgent",
    "droidAgent",
    "qwenAgent",
    "hermesAgent",
    "clineAgent",
    "commandCodeAgent",
    "minimaxCodeAgent",
    "qoderAgent",
    "devinAgent",
    "ompAgent",
    "mistralVibeAgent",
    "deepseekAgent",
    "freebuffAgent",
  ],
  displayName: "ACP agent",
  install: "Add the agent's command in AI model settings, then press Set up. The command runs directly, with no shell expansion.",
  auth: "Finish its own sign-in the first time it runs, or use the sign-in method it reports.",
  accentColor: "#64748b",
  hasDefaultInstance: false,
});
