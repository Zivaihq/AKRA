// Shared option readers for the agent adapters. They only report what the
// engine's own snapshot advertises; nothing is assumed on its behalf.
import type { AgentOption, PoolInstance } from "../types.ts";

const EFFORT_LABEL: Record<string, string> = {
  low: "Fast",
  medium: "Balanced",
  high: "Deep",
  xhigh: "Extra deep",
};

export function effortOption(instance: PoolInstance): AgentOption[] {
  const levels = instance.capabilities?.effortLevels ?? [];
  if (!levels.length) return [];
  return [{ id: "effort", label: "Effort", values: levels.map((level) => EFFORT_LABEL[level] ?? level) }];
}

export function variantOption(instance: PoolInstance): AgentOption[] {
  return instance.capabilities?.modelVariants ? [{ id: "variant", label: "Model variant", values: ["default"] }] : [];
}
