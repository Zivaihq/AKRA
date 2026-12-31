// Codex adapter: driver kind codex. Multiple accounts are allowed.
import { defineAdapter } from "./common.ts";

export const codex = defineAdapter({
  id: "codex",
  driverKind: "codex",
  driverKinds: ["codex", "codexAgent"],
  displayName: "Codex",
  install: "Install it with `npm install -g @openai/codex`, then press Set up on Codex in AI model settings.",
  auth: "Press Sign in on Codex here, or run `codex login` in a terminal. A ChatGPT plan or an OpenAI key both work.",
  accentColor: "#10a37f",
  supportsMultipleInstances: true,
  hasDefaultInstance: true,
});
