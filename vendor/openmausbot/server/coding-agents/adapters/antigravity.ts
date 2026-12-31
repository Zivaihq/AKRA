// Antigravity adapter: driver kind antigravityAgent.
import { defineAdapter } from "./common.ts";

export const antigravity = defineAdapter({
  id: "antigravity",
  driverKind: "antigravityAgent",
  displayName: "Antigravity",
  install: "Press Set up on Antigravity in AI model settings; it installs Google's CLI for you.",
  auth: "Press Sign in on Antigravity and finish the Google sign-in it opens.",
  accentColor: "#4285f4",
  hasDefaultInstance: true,
});
