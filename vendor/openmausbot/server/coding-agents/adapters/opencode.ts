// OpenCode adapter: driver kinds opencodeGo and opencode.
import { defineAdapter } from "./common.ts";

export const opencode = defineAdapter({
  id: "opencode",
  driverKind: "opencodeGo",
  driverKinds: ["opencodeGo", "opencode"],
  displayName: "OpenCode",
  install: "Install it with `npm install -g opencode-ai`, then press Set up on OpenCode in AI model settings.",
  auth: "Run `opencode auth login` in a terminal for the provider you use, or add its key in AI model settings.",
  accentColor: "#f97316",
  hasDefaultInstance: true,
});
