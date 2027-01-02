// Layer 1 adapter catalogue. Each agent has one adapter package. A new agent
// is one file beside this one plus one line in ADAPTER_DRIVERS.
import type { CodingProviderDriver } from "../provider.ts";
import { claudeCode } from "./claude-code.ts";
import { codex } from "./codex.ts";
import { opencode } from "./opencode.ts";
import { antigravity } from "./antigravity.ts";
import { copilot } from "./copilot.ts";
import { grokBuild } from "./grok-build.ts";
import { kiro } from "./kiro.ts";
import { pi } from "./pi.ts";
import { muse } from "./muse.ts";
import { fx } from "./fx.ts";
import { customAcp } from "./acp.ts";
import { freebuff } from "./freebuff.ts";

/** Order is the list order in Settings. */
export const ADAPTER_DRIVERS: readonly CodingProviderDriver[] = [
  claudeCode,
  codex,
  opencode,
  antigravity,
  grokBuild,
  kiro,
  pi,
  copilot,
  muse,
  fx,
  freebuff,
];

const FALLBACK = customAcp;

export const ACP_ADAPTER = customAcp;

export function adapterForKind(driverKind: string): CodingProviderDriver {
  return ADAPTER_DRIVERS.find((adapter) => adapter.driverKinds.includes(driverKind)) ?? FALLBACK;
}

export function adapterById(id: string): CodingProviderDriver | undefined {
  return ADAPTER_DRIVERS.find((adapter) => adapter.adapterId === id) ?? (FALLBACK.adapterId === id ? FALLBACK : undefined);
}

/** True when a driver kind has its own named adapter (not the ACP fallback). */
export function hasNamedAdapter(driverKind: string): boolean {
  return ADAPTER_DRIVERS.some((adapter) => adapter.driverKinds.includes(driverKind));
}

export { customAcp, claudeCode, codex, opencode, antigravity, copilot, grokBuild, kiro, pi, muse, fx, freebuff };
