// Freebuff adapter: driver kind freebuffAgent.
import { defineAdapter } from "./common.ts";

export const freebuff = defineAdapter({
  id: "freebuff",
  driverKind: "freebuffAgent",
  driverKinds: ["freebuffAgent", "freebuff", "freebuff-agent"],
  displayName: "Freebuff",
  install: "Install the Freebuff CLI with `npm install -g freebuff`, sign in with `freebuff login`, then press Refresh status.",
  auth: "Press Sign in on Freebuff, or run `freebuff login` in a terminal.",
  accentColor: "#f59e0b",
  hasDefaultInstance: true,
});
