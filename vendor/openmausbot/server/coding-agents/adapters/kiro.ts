import type { PoolAdapter } from "../types.ts";
import { sharedOptions } from "./common.ts";

export const kiro: PoolAdapter = {
  id: "kiro",
  displayName: "Kiro",
  driverKinds: ["kiroAgent"],
  install: "Press Set up on Kiro in AI model settings; it installs the Kiro CLI for you.",
  auth: "Press Sign in on Kiro and finish the sign-in it opens.",
  accentColor: "#7c3aed",
  optionsFor: sharedOptions,
};
