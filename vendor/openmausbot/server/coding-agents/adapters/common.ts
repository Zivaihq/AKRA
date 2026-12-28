// Shared option readers for the agent adapters. They only report what the
// engine's own model row advertises; nothing is assumed on its behalf.
import type { AgentOption, OptionChoice, PoolAdapter, PoolInstance, PoolModelOption } from "../types.ts";

const EFFORT_LABEL: Record<string, string> = {
  none: "None",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "X-High",
  max: "Max",
  ultra: "Ultra",
  persistent: "Persistent",
};

function modelRow(instance: PoolInstance, modelId: string): PoolModelOption | undefined {
  return instance.models?.options?.find((option) => option.id === modelId);
}

/** Effort levels for this model: the model's own levels, else the engine's default levels. */
export function effortChoices(instance: PoolInstance, modelId: string): OptionChoice[] {
  const row = modelRow(instance, modelId);
  const levels = row?.effortLevels ?? instance.capabilities?.effortLevels ?? [];
  return levels.map((level) => ({ value: level, label: EFFORT_LABEL[level] ?? level }));
}

/** Variant choices the catalog reported for this model. Until a model reports
 * its variants there is nothing real to offer, so no empty picker is invented. */
export function variantChoices(instance: PoolInstance, modelId: string): OptionChoice[] {
  if (!instance.capabilities?.modelVariants) return [];
  const row = modelRow(instance, modelId);
  return (row?.variants ?? []).map((variant) => ({ value: variant.id, label: variant.label?.trim() || variant.id }));
}

export function effortOption(instance: PoolInstance, modelId: string): AgentOption[] {
  const values = effortChoices(instance, modelId);
  if (!values.length) return [];
  return [{ id: "effort", label: "Effort", values }];
}

export function variantOption(instance: PoolInstance, modelId: string): AgentOption[] {
  const values = variantChoices(instance, modelId);
  if (!values.length) return [];
  return [{ id: "variant", label: "Variant", values }];
}

/** Both shared options in one call; adapters spread this and add their own. */
export function sharedOptions(instance: PoolInstance, modelId: string): AgentOption[] {
  return [...effortOption(instance, modelId), ...variantOption(instance, modelId)];
}

/** Convenience for adapters that only need the shared effort and variant options. */
export function optionsAdapter(adapter: Omit<PoolAdapter, "optionsFor"> & { optionsFor?: PoolAdapter["optionsFor"] }): PoolAdapter {
  return { ...adapter, optionsFor: adapter.optionsFor ?? sharedOptions };
}
