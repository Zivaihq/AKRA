import type { PoolAdapter } from "../types.ts";
import { effortOption, variantOption } from "./common.ts";

export const codex: PoolAdapter = {
  id: "codex",
  displayName: "Codex",
  driverKinds: ["codexAgent"],
  install: "Install it with `npm install -g @openai/codex`, then press Set up on Codex in AI model settings.",
  auth: "Press Sign in on Codex here, or run `codex login` in a terminal. A ChatGPT plan or an OpenAI key both work.",
  accentColor: "#10a37f",
  optionsFor: (instance) => [...effortOption(instance), ...variantOption(instance)],
};
