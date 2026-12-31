// One pool for every coding agent, adapted from pingdotgg/t3code:
//   packages/shared/src/usageLimits.ts      -> collectLimitPools / poolWindows / planCapacity
//   packages/client-runtime/src/load-balancing.ts -> chooseLoadBalancedEnvironment
//
// T3 Code shows every agent account under one pooled usage bar per provider and
// weights the accounts by their plan capacity. Its load balancer then picks the
// machine with the most headroom, weighted by a per-machine preference
// (Prefer / Normal / Less often / Manual only). This module applies both ideas
// to the plan-usage report OpenMausBot already reads from each agent CLI.

export interface PoolWindow {
  available: boolean;
  remainingPercent: number | null;
  usedPercent: number | null;
  resetsAt: string | null;
}

export interface PoolExtra {
  label: string;
  remainingPercent: number;
  usedPercent: number;
  resetsAt: string | null;
}

export interface PoolProvider {
  id: string;
  name: string;
  driver: string;
  plan: string | null;
  ok: boolean;
  error: string | null;
  codexCredits?: true;
  fiveHour: PoolWindow;
  weekly: PoolWindow;
  extra: PoolExtra[];
  models?: Array<{ name: string; windows: PoolExtra[] }>;
}

export type PoolPreference = 100 | 50 | 25 | 0;

export const POOL_PREFERENCES: ReadonlyArray<{ value: PoolPreference; label: string }> = [
  { value: 100, label: "Prefer" },
  { value: 50, label: "Normal" },
  { value: 25, label: "Less often" },
  { value: 0, label: "Manual only" },
];

export const POOL_DRIVER_NAMES: Readonly<Record<string, string>> = {
  claude: "Claude",
  codex: "Codex",
  grok: "Grok",
  opencode: "OpenCode",
  antigravity: "Antigravity",
  copilot: "GitHub Copilot",
};

export const AGENT_POOL_STORAGE_KEY = "openmausbot.agentPool.v1";

export function poolDriverName(driver: string): string {
  return POOL_DRIVER_NAMES[driver] ?? driver.charAt(0).toUpperCase() + driver.slice(1);
}

export function normalizePreference(value: unknown): PoolPreference {
  return value === 100 || value === 25 || value === 0 ? value : 50;
}

/** A window's remaining percent, 0..100, or null when this account did not report it. */
export function windowRemaining(window: PoolWindow | undefined | null): number | null {
  if (!window || !window.available) return null;
  if (window.remainingPercent != null && Number.isFinite(window.remainingPercent)) {
    return Math.min(100, Math.max(0, window.remainingPercent));
  }
  if (window.usedPercent != null && Number.isFinite(window.usedPercent)) {
    return 100 - Math.min(100, Math.max(0, window.usedPercent));
  }
  return null;
}

/**
 * The published plan multipliers T3 Code uses to weight pooled windows.
 * Codex weights both windows; Claude's published multipliers describe the
 * session (5-hour) allowance only, so its weekly window counts each account once.
 */
export function planCapacity(driver: string, plan: string | null, kind: "fiveHour" | "weekly"): number | undefined {
  if (!plan) return undefined;
  const p = plan.toLowerCase().replace(/\s+/g, " ").trim();
  if (driver === "codex") {
    if (p.includes("200")) return 20;
    if (p.includes("pro")) return 5;
    if (p.includes("plus") || p.includes("team") || p.includes("business") || p.includes("edu") || p.includes("enterprise")) return 1;
    return undefined;
  }
  if (driver === "claude" && kind === "fiveHour") {
    if (p.includes("ultra") || p.includes("20x") || (p.includes("max") && p.includes("20"))) return 20;
    if (p.includes("max")) return 5;
    if (p.includes("pro")) return 1;
    return undefined;
  }
  return undefined;
}

export interface PoolWindowMember {
  provider: PoolProvider;
  window: PoolWindow;
  weight: number;
  remainingPercent: number;
}

export interface PooledWindow {
  kind: "fiveHour" | "weekly";
  available: boolean;
  remainingPercent: number | null;
  usedPercent: number | null;
  resetsAt: string | null;
  members: PoolWindowMember[];
}

export interface AgentPool {
  driver: string;
  label: string;
  providers: PoolProvider[];
  /** Accounts whose usage could be read. */
  measured: number;
  fiveHour: PooledWindow;
  weekly: PooledWindow;
  /** The tightest reported window: an agent is usable only while both windows have room. */
  remainingPercent: number | null;
  codexCredits: boolean;
}

function latestReset(values: Array<string | null>): string | null {
  let latest: string | null = null;
  let latestAt = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const at = Date.parse(value);
    if (!Number.isFinite(at) || at <= latestAt) continue;
    latest = value;
    latestAt = at;
  }
  return latest;
}

function poolWindow(driver: string, providers: PoolProvider[], kind: "fiveHour" | "weekly"): PooledWindow {
  const members: PoolWindowMember[] = [];
  for (const provider of providers) {
    const window = provider[kind];
    const remaining = windowRemaining(window);
    if (remaining === null || !provider.ok) continue;
    members.push({ provider, window, weight: planCapacity(driver, provider.plan, kind) ?? 1, remainingPercent: remaining });
  }
  if (members.length === 0) {
    return { kind, available: false, remainingPercent: null, usedPercent: null, resetsAt: null, members };
  }
  let weightedUsed = 0;
  let totalWeight = 0;
  for (const member of members) {
    weightedUsed += (100 - member.remainingPercent) * member.weight;
    totalWeight += member.weight;
  }
  const used = Math.min(100, Math.max(0, weightedUsed / totalWeight));
  const remaining = 100 - used;
  return {
    kind,
    available: true,
    remainingPercent: Math.round(remaining),
    usedPercent: Math.round(used),
    resetsAt: latestReset(members.map((member) => member.window.resetsAt)),
    members,
  };
}

/** All agent accounts grouped by provider, each group pooled like T3 Code's usage pool. Order follows the report. */
export function poolPlanUsage(providers: readonly PoolProvider[]): AgentPool[] {
  const groups = new Map<string, PoolProvider[]>();
  for (const provider of providers) {
    const list = groups.get(provider.driver);
    if (list) list.push(provider);
    else groups.set(provider.driver, [provider]);
  }
  return [...groups].map(([driver, list]) => {
    const fiveHour = poolWindow(driver, list, "fiveHour");
    const weekly = poolWindow(driver, list, "weekly");
    const remainings = [fiveHour.remainingPercent, weekly.remainingPercent].filter((value): value is number => value !== null);
    return {
      driver,
      label: poolDriverName(driver),
      providers: list,
      measured: list.filter((provider) => provider.ok && (windowRemaining(provider.fiveHour) !== null || windowRemaining(provider.weekly) !== null)).length,
      fiveHour,
      weekly,
      remainingPercent: remainings.length ? Math.min(...remainings) : null,
      codexCredits: list.some((provider) => provider.ok && provider.codexCredits === true),
    };
  });
}

/** Mirrors T3 Code's weight ** 1.5 so a preferred agent keeps winning over a slightly freer one. */
function preferenceWeight(preference: number): number {
  return Math.pow(preference / 50, 1.5);
}

/** How strongly the load balancer should pick this pool right now. Zero means never pick it automatically. */
export function poolScore(pool: AgentPool, preference: PoolPreference): number {
  if (preference <= 0) return 0;
  // An agent whose CLI does not report usage windows (Copilot, some Codex plans)
  // is not out of quota: it stays eligible at a cautious neutral headroom until
  // it reports. A reporting agent with healthy headroom still wins at Normal,
  // while choosing Prefer for the unreported agent outweighs it.
  if (pool.remainingPercent === null) {
    return pool.providers.some((provider) => provider.ok) ? 25 * preferenceWeight(preference) : 0;
  }
  if (pool.remainingPercent <= 0 && !pool.codexCredits) return 0;
  return Math.max(1, pool.remainingPercent) * preferenceWeight(preference);
}

/** The agent the load balancer would start on now: most headroom, weighted by preference. */
export function recommendAgentPool(
  pools: readonly AgentPool[],
  preferences: Readonly<Record<string, PoolPreference>>,
): AgentPool | null {
  let selected: AgentPool | null = null;
  let best = 0;
  for (const pool of pools) {
    const preference = normalizePreference(preferences[pool.driver]);
    const score = poolScore(pool, preference);
    if (score > best) {
      selected = pool;
      best = score;
    }
  }
  return selected;
}

/** Reads saved preferences; unknown keys or values are dropped, and every agent defaults to Normal (50). */
export function parsePoolPreferences(raw: unknown): Record<string, PoolPreference> {
  const out: Record<string, PoolPreference> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [driver, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!driver || driver.length > 64) continue;
    if (value === 100 || value === 50 || value === 25 || value === 0) out[driver] = value;
  }
  return out;
}

export function loadPoolPreferences(storage: Pick<Storage, "getItem"> | null): Record<string, PoolPreference> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(AGENT_POOL_STORAGE_KEY);
    return raw ? parsePoolPreferences(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function savePoolPreferences(storage: Pick<Storage, "setItem"> | null, preferences: Readonly<Record<string, PoolPreference>>): void {
  if (!storage) return;
  try {
    storage.setItem(AGENT_POOL_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // A full or disabled storage keeps the in-memory preference for this window.
  }
}
