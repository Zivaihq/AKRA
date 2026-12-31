// fx adapter: driver kind fx. It runs fx as an ACP agent over its local command.
import { defineAdapter } from "./common.ts";

export const fx = defineAdapter({
  id: "fx",
  driverKind: "fx",
  driverKinds: ["fx"],
  displayName: "fx",
  install: "Install fx and make sure `fx` is on your PATH, then press Set up on fx in AI model settings.",
  auth: "Finish fx's own sign-in the first time it runs, or add its key in AI model settings.",
  accentColor: "#334155",
  hasDefaultInstance: true,
});
