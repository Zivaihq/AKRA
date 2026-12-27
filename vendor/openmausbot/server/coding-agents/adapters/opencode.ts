import type { PoolAdapter } from "../types.ts";
import { variantOption } from "./common.ts";

export const opencode: PoolAdapter = {
  id: "opencode",
  displayName: "OpenCode",
  driverKinds: ["opencodeGo", "opencode"],
  install: "Install it with `npm install -g opencode-ai`, then press Set up on OpenCode in AI model settings.",
  auth: "Run `opencode auth login` in a terminal for the provider you use, or add its key in AI model settings.",
  accentColor: "#f97316",
  optionsFor: (instance) => variantOption(instance),
};
