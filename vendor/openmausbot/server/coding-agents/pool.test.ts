import { describe, expect, it } from "vitest";
import { adapterForKind, buildPool, pooledModels } from "./index.ts";
import type { PoolInstance } from "./types.ts";

const claude: PoolInstance = {
  instanceId: "claude",
  driverKind: "claudeAgent",
  displayName: "Claude",
  models: { default: "sonnet", options: [{ id: "sonnet", label: "Sonnet" }, { id: "opus", label: "Opus" }] },
  capabilities: { effortLevels: ["low", "high"] },
  snapshot: { state: "available", authenticated: true, version: "2.0.1" },
};

describe("coding agent pool", () => {
  it("reads install, sign-in and models from the live engine row", () => {
    const [source] = buildPool([claude]);
    expect(source).toMatchObject({ adapterId: "claude-code", instanceId: "claude", installed: true, signedIn: true, blocked: null });
    expect(source.models.map((model) => model.id)).toEqual(["sonnet", "opus"]);
    expect(source.models[0]!.options).toEqual([{ id: "effort", label: "Effort", values: ["Fast", "Deep"] }]);
  });

  it("reports not installed and not signed in as blocked, never as ready", () => {
    const missing = buildPool([{ ...claude, snapshot: { state: "missing" } }])[0]!;
    expect(missing.installed).toBe(false);
    expect(missing.blocked).toBe("Not installed yet.");
    const signedOut = buildPool([{ ...claude, snapshot: { state: "available", authenticated: false } }])[0]!;
    expect(signedOut.blocked).toBe("Installed, but not signed in.");
  });

  it("keeps an engine no adapter names, through the ACP fallback", () => {
    const odd = buildPool([{ ...claude, instanceId: "mystery", driverKind: "mysteryAgent", displayName: "Mystery" }])[0]!;
    expect(adapterForKind("mysteryAgent").id).toBe("acp");
    expect(odd.displayName).toBe("Mystery");
    expect(odd.models).toHaveLength(2);
  });

  it("leaves hidden engines out and flattens every model once", () => {
    const codex: PoolInstance = {
      instanceId: "codex-work", driverKind: "codexAgent", displayName: "Codex (work)",
      models: { options: [{ id: "gpt-5-codex" }] }, snapshot: { state: "available", authenticated: true },
    };
    const pool = buildPool([claude, codex, { ...claude, instanceId: "hidden", hidden: true }]);
    expect(pool.map((source) => source.instanceId)).toEqual(["claude", "codex-work"]);
    expect(pooledModels(pool).map((model) => model.id)).toEqual(["sonnet", "opus", "gpt-5-codex"]);
  });
});
