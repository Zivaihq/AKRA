// Muse adapter: driver kind museCode.
import { defineAdapter } from "./common.ts";

export const muse = defineAdapter({
  id: "muse",
  driverKind: "museCode",
  driverKinds: ["museCode", "muse"],
  displayName: "Muse",
  install: "Press Set up on Muse in AI model settings, or install its CLI and add it there.",
  auth: "Press Sign in on Muse, or finish its own sign-in the first time it runs.",
  accentColor: "#ec4899",
  hasDefaultInstance: true,
});
