import { describe, expect, it } from "vitest";
import { adapterForKind, buildPool, pooledModels } from "./index.ts";
import type { PoolInstance } from "./types.ts";

const claude: PoolInstance = {
  instanceId: "claude",
  driverKind: "claudeAgent",
  displayName: "Claude",
  models: { default: "sonnet", options: [{ id: "sonnet", label: "Sonnet" }, { id: "opus", label: "Opus", effortLevels: ["high", "max"] }] },
  capabilities: { effortLevels: ["low", "high"] },
  snapshot: { state: "available", authenticated: true, version: "2.0.1" },
};

describe("coding agent pool", () => {
  it("reads install, sign-in and models from the live engine row", () => {
    const [source] = buildPool([claude]);
    expect(source).toMatchObject({ adapterId: "claude-code", instanceId: "claude", installed: true, signedIn: true, blocked: null });
    expect(source.models.map((model) => model.id)).toEqual(["sonnet", "opus"]);
    expect(source.models[0]).toMatchObject({ isDefault: true, blocked: null });
    expect(source.models[0]!.options).toEqual([{ id: "effort", label: "Effort", values: [
      { value: "low", label: "Low" }, { value: "high", label: "High" },
    ] }]);
  });

  it("prefers a model's own effort levels and only offers variants the model reported", () => {
    const codex: PoolInstance = {
      instanceId: "codex", driverKind: "codexAgent", displayName: "Codex",
      models: { default: "gpt-5-codex", options: [
        { id: "gpt-5-codex", effortLevels: ["high", "max"], variants: [{ id: "fast", label: "Fast" }, { id: "deep", label: "Deep" }] },
        { id: "gpt-5-mini" },
      ] },
      capabilities: { effortLevels: ["low"], modelVariants: true },
      snapshot: { state: "available", authenticated: true },
    };
    const [source] = buildPool([codex]);
    expect(source.models[0]!.options).toEqual([
      { id: "effort", label: "Effort", values: [{ value: "high", label: "High" }, { value: "max", label: "Max" }] },
      { id: "variant", label: "Variant", values: [{ value: "fast", label: "Fast" }, { value: "deep", label: "Deep" }] },
    ]);
    // The second model reported no variants, so no empty variant picker is invented for it.
    expect(source.models[1]!.options).toEqual([
      { id: "effort", label: "Effort", values: [{ value: "low", label: "Low" }] },
    ]);
  });

  it("explains a model the account or CLI cannot use, without hiding it", () => {
    const blockedModel: PoolInstance = {
      ...claude, models: { options: [{ id: "sonnet", orgBlocked: true }, { id: "opus", needsCliUpdate: "3.0.0" }] },
    };
    const [source] = buildPool([blockedModel]);
    expect(source.models[0]!.blocked).toContain("organization");
    expect(source.models[1]!.blocked).toContain("3.0.0");
  });

  it("reports not installed and not signed in as blocked, never as ready", () => {
    const missing = buildPool([{ ...claude, snapshot: { state: "missing" } }])[0]!;
    expect(missing.installed).toBe(false);
    expect(missing.blocked).toBe("Not installed yet.");
    const signedOut = buildPool([{ ...claude, snapshot: { state: "available", authenticated: false } }])[0]!;
    expect(signedOut.blocked).toBe("Installed, but not signed in.");
  });

  it("blocks an engine an organization policy restricts, with the policy's own reason", () => {
    const restricted = buildPool([{ ...claude, policy: { organizationName: "Acme", reason: "Acme allows Claude only on the team plan." } }])[0]!;
    expect(restricted.blocked).toBe("Acme allows Claude only on the team plan.");
    const unnamed = buildPool([{ ...claude, policy: { organizationName: "Acme" } }])[0]!;
    expect(unnamed.blocked).toContain("Acme");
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
