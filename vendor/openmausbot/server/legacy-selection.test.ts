import { describe, expect, it } from "vitest";
import { matchModel, remapBotSelections, remapLegacySelection } from "./legacy-selection.ts";

const instance = (instanceId: string, driverKind: string, models: string[], available = true, authenticated: boolean | null = true) => ({
  instanceId,
  driverKind,
  snapshot: { state: available ? "available" : "unavailable", authenticated },
  models: { default: models[0] ?? "", options: models.map((id) => ({ id })) },
});

describe("legacy provider selection mapping", () => {
  const visible = [
    instance("claude", "claudeAgent", ["claude-opus-4", "claude-sonnet-4"]),
    instance("codex", "codex", ["gpt-5-codex", "gpt-5"]),
    instance("grokBuild", "grokBuild", ["grok-4", "grok-3"]),
    instance("openaiCompat", "openai-compat", ["gpt-5", "gpt-4.1"]),
  ];
  const all = [...visible, instance("grok", "grokAgent", ["grok-4-fast"]), instance("openai", "openai-compat", ["gpt-5", "gpt-4.1"])];

  it("leaves a visible row alone", () => {
    const selection = { instanceId: "claude", model: "claude-opus-4" };
    expect(remapLegacySelection(selection, visible, all)).toBe(selection);
  });

  it("moves a retired plan row onto the coding-agent family that carries it", () => {
    expect(remapLegacySelection({ instanceId: "grok", model: "grok-4" }, visible, all))
      .toEqual({ instanceId: "grokBuild", model: "grok-4" });
  });

  it("moves an API-key row's model onto the instance that reports it", () => {
    expect(remapLegacySelection({ instanceId: "openai", model: "gpt-4.1" }, visible, all))
      .toEqual({ instanceId: "openaiCompat", model: "gpt-4.1" });
  });

  it("falls back to the family's default when the old model is gone", () => {
    const moved = remapLegacySelection({ instanceId: "claudeApi", model: "claude-2-old" }, visible, all);
    expect(moved?.instanceId).toBe("claude");
    expect(moved?.model).toBe("claude-opus-4");
  });

  it("returns null when nothing can run", () => {
    expect(remapLegacySelection({ instanceId: "kimi", model: "kimi-k2" }, [], [])).toBeNull();
  });

  it("matches a model by family prefix", () => {
    expect(matchModel(instance("x", "x", ["gpt-5-mini", "gpt-5-codex"]), "gpt-5.2")).toBe("gpt-5-mini");
  });

  it("reports only the bots that actually move", () => {
    const bots = [
      { id: "a", modelSelection: { instanceId: "claude", model: "claude-opus-4" } },
      { id: "b", modelSelection: { instanceId: "grok", model: "grok-4" } },
    ];
    const moves = remapBotSelections(bots, visible, all);
    expect(moves).toHaveLength(1);
    expect(moves[0].bot.id).toBe("b");
    expect(moves[0].selection.instanceId).toBe("grokBuild");
  });
});
