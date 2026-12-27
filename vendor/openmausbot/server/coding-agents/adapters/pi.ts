import type { PoolAdapter } from "../types.ts";
import { effortOption } from "./common.ts";

export const pi: PoolAdapter = {
  id: "pi",
  displayName: "Pi",
  driverKinds: ["piAgent", "pi"],
  install: "Install the Pi CLI it names, then press Set up on Pi in AI model settings.",
  auth: "Add the provider key Pi uses in AI model settings, or sign in through the CLI.",
  accentColor: "#0ea5e9",
  optionsFor: (instance) => effortOption(instance),
};
