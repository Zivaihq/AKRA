import type { PoolAdapter } from "../types.ts";
import { effortOption } from "./common.ts";

export const antigravity: PoolAdapter = {
  id: "antigravity",
  displayName: "Antigravity",
  driverKinds: ["antigravityAgent"],
  install: "Press Set up on Antigravity in AI model settings; it installs Google's CLI for you.",
  auth: "Press Sign in on Antigravity and finish the Google sign-in it opens.",
  accentColor: "#4285f4",
  optionsFor: (instance) => effortOption(instance),
};
