// Pi adapter: driver kinds piAgent and pi.
import { defineAdapter } from "./common.ts";

export const pi = defineAdapter({
  id: "pi",
  driverKind: "piAgent",
  driverKinds: ["piAgent", "pi"],
  displayName: "Pi",
  install: "Install the Pi CLI it names, then press Set up on Pi in AI model settings.",
  auth: "Add the provider key Pi uses in AI model settings, or sign in through the CLI.",
  accentColor: "#0ea5e9",
  hasDefaultInstance: true,
});
