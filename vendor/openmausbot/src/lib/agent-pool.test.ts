import { expect, it } from "vitest";
import {
  AGENT_POOL_STORAGE_KEY,
  loadPoolPreferences,
  normalizePreference,
  parsePoolPreferences,
  planCapacity,
  poolPlanUsage,
  poolScore,
  recommendAgentPool,
  savePoolPreferences,
  windowRemaining,
  type PoolProvider,
  type PoolPreference,
  type PoolWindow,
} from "./agent-pool";

function window(remaining: number | null, resetsAt: string | null = null): PoolWindow {
  return remaining === null
    ? { available: false, remainingPercent: null, usedPercent: null, resetsAt: null }
    : { available: true, remainingPercent: remaining, usedPercent: 100 - remaining, resetsAt };
}

function provider(over: Partial<PoolProvider> & { id: string; driver: string }): PoolProvider {
  return {
    name: over.id,
    plan: null,
    ok: true,
    error: null,
    fiveHour: window(null),
    weekly: window(null),
    extra: [],
    ...over,
  };
}

it("reads a window through remaining or used percent", () => {
  expect(windowRemaining(window(62))).toBe(62);
  expect(windowRemaining({ available: true, remainingPercent: null, usedPercent: 140, resetsAt: null })).toBe(0);
  expect(windowRemaining({ available: false, remainingPercent: 50, usedPercent: 50, resetsAt: null })).toBeNull();
  expect(windowRemaining(undefined)).toBeNull();
});

it("pools accounts by provider, weighted by plan capacity like T3 Code", () => {
  const pools = poolPlanUsage([
    provider({ id: "codex-plus", driver: "codex", plan: "ChatGPT Plus Subscription", weekly: window(20, "2027-01-02T00:00:00Z"), fiveHour: window(80) }),
    provider({ id: "codex-pro", driver: "codex", plan: "ChatGPT Pro 200 Subscription", weekly: window(100, "2027-01-03T00:00:00Z"), fiveHour: window(40) }),
    provider({ id: "claude-max", driver: "claude", plan: "Max", weekly: window(60, "2027-01-04T00:00:00Z"), fiveHour: window(10) }),
    provider({ id: "claude-pro", driver: "claude", plan: "Pro", weekly: window(20), fiveHour: window(10) }),
  ]);

  const codex = pools.find((pool) => pool.driver === "codex")!;
  // Weekly: Plus weighs 1 at 20% left, Pro 200 weighs 20 at 100% left -> 96% pooled.
  expect(codex.weekly.remainingPercent).toBe(96);
  expect(codex.weekly.members.map((member) => member.weight)).toEqual([1, 20]);
  expect(codex.weekly.resetsAt).toBe("2027-01-03T00:00:00Z");
  // Session: weighted the same way -> 1*80 + 20*40 over 21 = 42% left.
  expect(codex.fiveHour.remainingPercent).toBe(42);
  expect(codex.remainingPercent).toBe(42);

  const claude = pools.find((pool) => pool.driver === "claude")!;
  // Claude's plan multipliers apply to the session window only.
  expect(claude.fiveHour.members.map((member) => member.weight)).toEqual([5, 1]);
  expect(claude.fiveHour.remainingPercent).toBe(10);
  // The weekly window counts every account once: (60 + 20) / 2 = 40.
  expect(claude.weekly.remainingPercent).toBe(40);
  expect(claude.remainingPercent).toBe(10);
});

it("keeps failed accounts in the pool without letting them skew the numbers", () => {
  const [pool] = poolPlanUsage([
    provider({ id: "good", driver: "claude", weekly: window(50), fiveHour: window(70) }),
    provider({ id: "signed-out", driver: "claude", ok: false, error: "Sign in again", weekly: window(0), fiveHour: window(0) }),
  ]);
  expect(pool.providers).toHaveLength(2);
  expect(pool.measured).toBe(1);
  expect(pool.weekly.remainingPercent).toBe(50);
  expect(pool.fiveHour.remainingPercent).toBe(70);
  expect(pool.remainingPercent).toBe(50);
});

it("only uses known plan multipliers", () => {
  expect(planCapacity("codex", "ChatGPT Pro 200 Subscription", "weekly")).toBe(20);
  expect(planCapacity("codex", "Pro", "weekly")).toBe(5);
  expect(planCapacity("codex", "Plus", "weekly")).toBe(1);
  expect(planCapacity("claude", "Ultra", "fiveHour")).toBe(20);
  expect(planCapacity("claude", "Max", "fiveHour")).toBe(5);
  expect(planCapacity("claude", "Max", "weekly")).toBeUndefined();
  expect(planCapacity("grok", "SuperGrok", "weekly")).toBeUndefined();
  expect(planCapacity("codex", null, "weekly")).toBeUndefined();
});

it("picks the agent with the most headroom, weighted by preference", () => {
  const pools = poolPlanUsage([
    provider({ id: "claude", driver: "claude", weekly: window(30), fiveHour: window(40) }),
    provider({ id: "codex", driver: "codex", weekly: window(60), fiveHour: window(80) }),
  ]);
  const normal: Record<string, PoolPreference> = {};
  expect(recommendAgentPool(pools, normal)?.driver).toBe("codex");
  // Preferring Claude (30% left) outweighs 60% left on a Normal Codex: 30 * 2**1.5 > 60.
  expect(recommendAgentPool(pools, { claude: 100 })?.driver).toBe("claude");
  // Manual only removes an agent from the automatic choice.
  expect(recommendAgentPool(pools, { codex: 0 })?.driver).toBe("claude");
  expect(recommendAgentPool(pools, { codex: 0, claude: 0 })).toBeNull();
});

it("never routes to an exhausted pool unless the account has Codex credits", () => {
  const exhausted = poolPlanUsage([provider({ id: "a", driver: "claude", weekly: window(0), fiveHour: window(10) })]);
  expect(poolScore(exhausted[0]!, 100)).toBe(0);
  const credited = poolPlanUsage([provider({ id: "b", driver: "codex", codexCredits: true, weekly: window(0), fiveHour: window(0) })]);
  expect(poolScore(credited[0]!, 50)).toBeGreaterThan(0);
  // One tight window is enough to pause an agent without credits.
  const tight = poolPlanUsage([provider({ id: "c", driver: "claude", weekly: window(80), fiveHour: window(0) })]);
  expect(poolScore(tight[0]!, 50)).toBe(0);
});

it("keeps agents that do not report usage eligible at a neutral score", () => {
  const pools = poolPlanUsage([
    provider({ id: "copilot", driver: "copilot", plan: "Copilot Pro" }),
    provider({ id: "claude", driver: "claude", weekly: window(40), fiveHour: window(50) }),
    provider({ id: "broken", driver: "antigravity", ok: false, error: "Sign in again" }),
  ]);
  const copilot = pools.find((pool) => pool.driver === "copilot")!;
  expect(copilot.measured).toBe(0);
  expect(poolScore(copilot, 50)).toBe(25);
  expect(poolScore(copilot, 0)).toBe(0);
  // 40% headroom beats an unknown agent at normal weight, but a Prefer on the unknown agent wins.
  expect(recommendAgentPool(pools, {})?.driver).toBe("claude");
  expect(recommendAgentPool(pools, { copilot: 100 })?.driver).toBe("copilot");
  // A failed agent alone is never picked.
  expect(poolScore(pools.find((pool) => pool.driver === "antigravity")!, 50)).toBe(0);
});

it("parses and stores preferences, dropping values it does not know", () => {
  expect(normalizePreference(undefined)).toBe(50);
  expect(normalizePreference(25)).toBe(25);
  expect(normalizePreference(99)).toBe(50);
  expect(parsePoolPreferences({ claude: 100, codex: 0, grok: 7, "": 25 })).toEqual({ claude: 100, codex: 0 });
  expect(parsePoolPreferences(null)).toEqual({});
  expect(parsePoolPreferences([100])).toEqual({});

  const map = new Map<string, string>();
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
  savePoolPreferences(storage, { claude: 25 });
  expect(map.get(AGENT_POOL_STORAGE_KEY)).toBe('{"claude":25}');
  expect(loadPoolPreferences(storage)).toEqual({ claude: 25 });
  map.set(AGENT_POOL_STORAGE_KEY, "{not json");
  expect(loadPoolPreferences(storage)).toEqual({});
  expect(loadPoolPreferences(null)).toEqual({});
  savePoolPreferences(null, { claude: 100 });
});
