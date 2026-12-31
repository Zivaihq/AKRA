// Kiro adapter: driver kind kiroAgent.
import { defineAdapter } from "./common.ts";

export const kiro = defineAdapter({
  id: "kiro",
  driverKind: "kiroAgent",
  displayName: "Kiro",
  install: "Press Set up on Kiro in AI model settings; it installs the Kiro CLI for you.",
  auth: "Press Sign in on Kiro and finish the sign-in it opens.",
  accentColor: "#7c3aed",
  hasDefaultInstance: true,
});
