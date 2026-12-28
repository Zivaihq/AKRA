// One shape for every coding agent the person already installed and signed in.
// An adapter describes one agent; the runtime facts (installed, signed in,
// models, effort levels, variants) always come from the live engine snapshot,
// never from this file. A missing thing is reported as missing, never as ready.

/** One model row as GET /api/instances describes it, reduced to what the pool reads. */
export interface PoolModelOption {
  id: string;
  label?: string;
  provider?: string;
  /** Effort levels this model accepts when they differ from the engine default. */
  effortLevels?: readonly string[];
  /** Reasoning / mode variants the catalog reported for this model. */
  variants?: ReadonlyArray<{ id: string; label?: string }>;
  /** The account's organization turned this model off. */
  orgBlocked?: boolean;
  /** The installed CLI is too old for this model. */
  needsCliUpdate?: string;
}

/** One engine row as GET /api/instances describes it, reduced to what the pool reads. */
export interface PoolInstance {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  models?: { default?: string; options?: PoolModelOption[] };
  capabilities?: { effortLevels?: readonly string[]; modelVariants?: boolean };
  snapshot?: { state?: string; authenticated?: boolean; version?: string };
  enabled?: boolean;
  hidden?: boolean;
  access?: string;
  /** An organization policy restricts this engine; the person cannot pick it. */
  policy?: { organizationName?: string; reason?: string };
}

/** One choice a model offers, drawn only from what the engine reports it supports. */
export interface OptionChoice {
  value: string;
  label: string;
}

export interface AgentOption {
  id: "effort" | "variant";
  label: string;
  values: OptionChoice[];
}

export interface PooledModel {
  sourceId: string;
  instanceId: string;
  /** The engine's own model id, passed through unchanged. */
  id: string;
  label: string;
  /** The source's default model, when it named one. */
  isDefault: boolean;
  /** Why this model cannot be chosen now, or null when it can. */
  blocked: string | null;
  options: AgentOption[];
}

export interface AgentSource {
  adapterId: string;
  instanceId: string;
  driverKind: string;
  displayName: string;
  /** available: the CLI is installed. The sign-in state is `signedIn`. */
  installed: boolean;
  signedIn: boolean | null;
  version?: string;
  install: string;
  auth: string;
  models: PooledModel[];
  /** Why this source cannot run a turn now, or null when it can. */
  blocked: string | null;
  accentColor?: string;
}

export interface PoolAdapter {
  /** The catalogue id; also the switch identity's driver part. */
  id: string;
  displayName: string;
  /** Driver kinds this adapter serves; the first is the canonical one. */
  driverKinds: readonly string[];
  /** Plain words for a person without this agent installed. */
  install: string;
  /** Plain words for a person who installed it but is not signed in. */
  auth: string;
  accentColor?: string;
  /** What the engine reported for one model. Adapters with extra source-specific
   * options extend the shared readers here. */
  optionsFor?(instance: PoolInstance, modelId: string): AgentOption[];
}

/** `instanceId` is the source instance, so two accounts of one agent stay apart. */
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
