import { describe, expect, it } from "vitest";
import { buildHandoff, decideAgentTransition, HANDOFF_DEFAULT_CHARS } from "./switch.ts";

const claude = { adapterId: "claude-code", instanceId: "claude", selection: { instanceId: "claude", model: "sonnet" } };

describe("switching coding agents mid-conversation", () => {
  it("reuses when nothing changed, and changes the model in place on the same agent", () => {
    expect(decideAgentTransition({ current: claude, target: { ...claude, available: true } })).toEqual({ type: "reuse" });
    expect(decideAgentTransition({
      current: claude,
      target: { ...claude, selection: { instanceId: "claude", model: "opus", effort: "high" }, available: true },
    })).toEqual({ type: "switch_model_in_session" });
  });

  it("restarts and resumes for another account of the same agent, and hands off across agents", () => {
    expect(decideAgentTransition({
      current: claude,
      target: { adapterId: "claude-code", instanceId: "claude-work", selection: { instanceId: "claude-work", model: "sonnet" }, available: true },
    })).toEqual({ type: "restart_and_resume" });
    expect(decideAgentTransition({
      current: claude,
      target: { adapterId: "codex", instanceId: "codex", selection: { instanceId: "codex", model: "gpt-5-codex" }, available: true },
    })).toEqual({ type: "create_with_handoff" });
  });

  it("rejects an agent that cannot run a turn, with a reason", () => {
    const answer = decideAgentTransition({ current: claude, target: { ...claude, available: false } });
    expect(answer.type).toBe("reject");
    expect(answer).toMatchObject({ reason: expect.stringContaining("Nothing was switched") });
  });
});

describe("portable handoff text", () => {
  const messages = [
    { role: "user" as const, text: "Make the login page work on a phone." },
    { role: "assistant" as const, text: "Old chatter that can go." },
    { role: "assistant" as const, text: "npm test failed: 2 tests in auth.", key: true },
    { role: "user" as const, text: "Fix the two failures." },
  ];

  it("keeps the original request, key outcomes and the new prompt untouched", () => {
    const text = buildHandoff({ messages, prompt: "Now finish it.", maxChars: 4_096 });
    expect(text).toContain("Make the login page work on a phone.");
    expect(text).toContain("npm test failed: 2 tests in auth.");
    expect(text.endsWith("Now finish it.")).toBe(true);
  });

  it("never shortens the new prompt, even past the budget", () => {
    const prompt = "x".repeat(1_000);
    const text = buildHandoff({ messages, prompt, maxChars: 1_024 });
    expect(text.endsWith(prompt)).toBe(true);
    expect(text.length).toBeLessThan(HANDOFF_DEFAULT_CHARS);
  });

  it("returns the prompt alone when there is no history", () => {
    expect(buildHandoff({ messages: [], prompt: "Hello" })).toBe("Hello");
  });
});
