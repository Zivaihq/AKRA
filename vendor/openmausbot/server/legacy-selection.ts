// Old saved chats keep working after the provider list moved to the coding-agent
// provider layer plus FreeLLMAPI. A bot whose saved modelSelection points at a
// retired engine row is mapped onto a visible one: same prefix of its model name
// on the coding-agent provider that now carries that family, else the FreeLLMAPI
// instance (which serves every API-key model), else the first ready visible row.
//
// The mapping is a pure function of what the machine reports, so the server can
// run it on load and the settings list can explain it the same way.

export interface RemappableInstance {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  snapshot?: { state?: string; authenticated?: boolean | null };
  models?: { default?: string; options?: ReadonlyArray<{ id: string; label?: string }> };
}

export interface RemappableSelection {
  instanceId: string;
  model: string;
  options?: Record<string, string | boolean>;
}

/**
 * Engine rows that no longer appear as providers, and the coding-agent family
 * whose driver they land on when that family is what this row used to run.
 */
const FAMILY_OF_RETIRED: Readonly<Record<string, string>> = {
  grok: "grokBuild",
  kimi: "customAcp",
  droid: "customAcp",
  commandCode: "customAcp",
  devin: "customAcp",
  qwen: "customAcp",
  hermes: "customAcp",
  cline: "customAcp",
  omp: "customAcp",
  mistralVibe: "customAcp",
  minimaxCode: "customAcp",
  qoderCli: "customAcp",
  deepseek: "customAcp",
  deepseekAgent: "customAcp",
  pi: "piAgent",
  museCode: "museCode",
  claudeApi: "claudeAgent",
  xaiApi: "grokBuild",
  openai: "openai-compat",
  openrouter: "openai-compat",
  mistral: "customAcp",
  minimax: "customAcp",
  cerebras: "customAcp",
  groq: "customAcp",
  greenference: "customAcp",
  modelgo: "customAcp",
  meta: "customAcp",
};

/** Model families an API-key row used to serve, matched by the model id's own prefix. */
const API_KEY_FAMILY = new Set(["openai", "openrouter", "mistral", "minimax", "cerebras", "groq", "greenference", "modelgo", "meta"]);

const ready = (instance: RemappableInstance): boolean =>
  instance.snapshot?.state === "available" && instance.snapshot?.authenticated !== false;

const modelIds = (instance: RemappableInstance): string[] =>
  (instance.models?.options ?? []).map((option) => option.id).filter((id) => typeof id === "string" && id.trim() !== "");

/** The same model on another instance, by exact id first, then by its family prefix (gpt-4.1 → gpt-4.1-mini). */
export function matchModel(instance: RemappableInstance, model: string): string | null {
  const wanted = model.trim();
  if (!wanted) return instance.models?.default?.trim() || null;
  const ids = modelIds(instance);
  if (!ids.length) return null;
  if (ids.includes(wanted)) return wanted;
  const base = wanted.replace(/[:@].*$/, "");
  if (ids.includes(base)) return base;
  const stem = base.replace(/[-._].*$/, "").toLowerCase();
  if (!stem) return null;
  const sameFamily = ids.find((id) => id.toLowerCase().startsWith(stem));
  if (sameFamily) return sameFamily;
  return instance.models?.default?.trim() || ids[0] || null;
}

/**
 * Where an old selection goes. `visible` is the list a person can pick from now
 * (hidden rows already removed). Returns the unchanged selection when its row is
 * still visible, and null when there is nowhere to go.
 */
export function remapLegacySelection(
  selection: RemappableSelection,
  visible: readonly RemappableInstance[],
  all: readonly RemappableInstance[],
): RemappableSelection | null {
  if (!selection || typeof selection.instanceId !== "string") return null;
  const stillVisible = visible.find((instance) => instance.instanceId === selection.instanceId);
  if (stillVisible) return selection;

  const retired = all.find((instance) => instance.instanceId === selection.instanceId);
  const familyKind = FAMILY_OF_RETIRED[selection.instanceId] ?? retired?.driverKind ?? "";
  const usable = visible.filter(ready);
  const pool = usable.length ? usable : visible;

  // 1. The same family, on the coding-agent provider that now carries it.
  const family = pool.find((instance) => instance.driverKind === familyKind && modelIds(instance).length);
  if (family) {
    const model = matchModel(family, selection.model);
    if (model) return { instanceId: family.instanceId, model };
  }

  // 2. An API-key row's model, on the coding-agent provider that reports it.
  if (API_KEY_FAMILY.has(selection.instanceId) || retired?.driverKind === "openai-compat") {
    for (const instance of pool) {
      const model = matchModel(instance, selection.model);
      if (model && modelIds(instance).some((id) => id === model)) return { instanceId: instance.instanceId, model };
    }
  }

  // 3. Any visible provider that reports the model at all.
  for (const instance of pool) {
    const ids = modelIds(instance);
    if (ids.includes(selection.model.trim())) return { instanceId: instance.instanceId, model: selection.model.trim() };
  }

  // 4. The default model of the first provider that can run now.
  const fallback = pool.find((instance) => modelIds(instance).length || instance.models?.default);
  const model = fallback ? matchModel(fallback, "") : null;
  if (fallback && model) return { instanceId: fallback.instanceId, model };
  return null;
}

/** Every bot selection that a load should rewrite, keyed by bot id. */
export function remapBotSelections<T extends { id: string; modelSelection: RemappableSelection }>(
  bots: readonly T[],
  visible: readonly RemappableInstance[],
  all: readonly RemappableInstance[],
): Array<{ bot: T; selection: RemappableSelection }> {
  const out: Array<{ bot: T; selection: RemappableSelection }> = [];
  for (const bot of bots) {
    const next = remapLegacySelection(bot.modelSelection, visible, all);
    if (next && (next.instanceId !== bot.modelSelection.instanceId || next.model !== bot.modelSelection.model)) {
      out.push({ bot, selection: { ...next, ...(bot.modelSelection.options ? { options: bot.modelSelection.options } : {}) } });
    }
  }
  return out;
}
