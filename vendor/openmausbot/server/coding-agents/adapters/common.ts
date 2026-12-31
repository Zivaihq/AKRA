// Shared helpers for the per-agent adapter packages.
import type { AgentOption, OptionChoice } from "../types.ts";
import type { CodingProviderDriver, ProviderOptionDescriptor, ProviderRow } from "../provider.ts";
import { defineAdapter } from "../provider.ts";

export { defineAdapter };

/** Project new option descriptors to the legacy AgentOption list the settings
 * UI already reads. The descriptors are the source of truth. */
export function descriptorsToLegacy(descriptors: readonly ProviderOptionDescriptor[]): AgentOption[] {
  return descriptors.map((descriptor) => {
    const values: OptionChoice[] = descriptor.type === "boolean"
      ? [{ value: "true", label: "On" }, { value: "false", label: "Off" }]
      : descriptor.options.map((option) => ({ value: option.id, label: option.label }));
    return { id: descriptor.id, label: descriptor.label, values };
  });
}

export function legacyOptionsFor(driver: CodingProviderDriver, row: ProviderRow, modelId: string): AgentOption[] {
  return descriptorsToLegacy(driver.optionDescriptors(row, modelId));
}
