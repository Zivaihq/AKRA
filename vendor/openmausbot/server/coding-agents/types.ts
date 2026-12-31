// One shape for every coding agent the person already installed and signed in.
// An adapter describes one agent; runtime facts (installed, signed in, models,
// effort levels, variants) always come from the live engine snapshot, never
// from this file. A missing thing is reported as missing, never as ready.
import type { ProviderOptionDescriptor, ProviderServiceTier } from "./provider.ts";

export type { ProviderOptionDescriptor } from "./contracts.ts";
export type { ProviderRow, ProviderServiceTier } from "./provider.ts";

/** One model row as GET /api/instances describes it, reduced to what the pool reads. */
export interface PoolModelOption {
  id: string;
  label?: string;
  provider?: string;
  effortLevels?: readonly string[];
  variants?: ReadonlyArray<{ id: string; label?: string }>;
  orgBlocked?: boolean;
  needsCliUpdate?: string;
  fastMode?: boolean;
  thinking?: boolean;
  serviceTiers?: ReadonlyArray<string | ProviderServiceTier>;
  optionDescriptors?: readonly ProviderOptionDescriptor[];
}

/** One engine row as GET /api/instances describes it, reduced to what the pool reads. */
export interface PoolInstance {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  models?: { default?: string; options?: PoolModelOption[] };
  capabilities?: {
    effortLevels?: readonly string[];
    modelVariants?: boolean;
    fastMode?: boolean;
    thinking?: boolean;
    serviceTiers?: ReadonlyArray<string | ProviderServiceTier>;
    sessionModelSwitch?: "in-session" | "unsupported";
    [key: string]: unknown;
  };
  snapshot?: {
    state?: string;
    authenticated?: boolean;
    version?: string;
    reason?: string;
    missing?: boolean;
    installing?: boolean;
    account?: { email?: string; organization?: string; plan?: string; method?: string };
  };
  enabled?: boolean;
  hidden?: boolean;
  access?: string;
  policy?: { organizationName?: string; reason?: string };
  [key: string]: unknown;
}

export interface OptionChoice {
  value: string;
  label: string;
}

export interface AgentOption {
  id: string;
  label: string;
  values: OptionChoice[];
}

export interface PooledModel {
  sourceId: string;
  instanceId: string;
  id: string;
  label: string;
  isDefault: boolean;
  blocked: string | null;
  /** Legacy projected options, kept so the current settings UI keeps reading. */
  options: AgentOption[];
  /** The adapter's per-model option descriptors (source of truth). */
  optionDescriptors: ProviderOptionDescriptor[];
}

export interface AgentSource {
  adapterId: string;
  instanceId: string;
  driverKind: string;
  displayName: string;
  installed: boolean;
  signedIn: boolean | null;
  version?: string;
  install: string;
  auth: string;
  models: PooledModel[];
  blocked: string | null;
  accentColor?: string;
  supportsMultipleInstances: boolean;
  hasDefaultInstance: boolean;
}

/** Older shape still exported for code that reads the pool directly. */
export interface PoolAdapter {
  id: string;
  displayName: string;
  driverKinds: readonly string[];
  install: string;
  auth: string;
  accentColor?: string;
  optionsFor?(instance: PoolInstance, modelId: string): AgentOption[];
}

/** Older selection shape. New code uses ModelSelection from contracts.ts. */
export interface PooledSelection {
  instanceId: string;
  model: string;
  effort?: string;
  variant?: string;
}

export function sameSelection(a: PooledSelection | undefined, b: PooledSelection | undefined): boolean {
  return Boolean(a && b) && a!.instanceId === b!.instanceId && a!.model === b!.model &&
    a!.effort === b!.effort && a!.variant === b!.variant;
}
