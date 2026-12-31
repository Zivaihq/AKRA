import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { ADAPTER_DRIVERS, adapterForKind, buildPool } from "./index.ts";
import {
  decodeOptionSelections,
  decodeSelection,
  encodeSelection,
  legacySelection,
  validateOptionSelections,
} from "./contracts.ts";
import { CodingAgentRegistry } from "./registry-state.ts";
import { optionDescriptorsFor, type ProviderRow } from "./provider.ts";
import { CodingOrchestrator } from "./orchestrator.ts";
import { negotiateAcpProtocol, parseCommandLine, probeAcpCommand } from "./acp-negotiate.ts";
import { ProcessSupervisor } from "./processes.ts";
import { applyCheckpoint, createCheckpoint, createWorktree, listWorktrees, removeWorktree } from "./workspaces.ts";
import {
  buildHandoff,
  clampTokenCap,
  HANDOFF_DEFAULT_TOKENS,
  HANDOFF_MAX_TOKENS,
  HANDOFF_MIN_TOKENS,
  handoffTokenCap,
  sanitizeHistory,
  type HandoffMessage,
} from "./switch.ts";
import type { RuntimeEvent } from "../contracts.ts";

const claude: ProviderRow = {
  instanceId: "claude",
  driverKind: "claudeAgent",
  displayName: "Claude",
  models: { default: "sonnet", options: [{ id: "sonnet", label: "Sonnet", effortLevels: ["low", "high"], fastMode: true, thinking: true, serviceTiers: ["standard", "priority"] }] },
  capabilities: { effortLevels: ["low", "high"], modelVariants: true, sessionModelSwitch: "in-session" },
  snapshot: { state: "available", authenticated: true, version: "2.1.0" },
};
const codex: ProviderRow = {
  instanceId: "codex",
  driverKind: "codex",
  displayName: "Codex",
  models: { default: "gpt-5-codex", options: [{ id: "gpt-5-codex", effortLevels: ["medium", "high"] }] },
  capabilities: { effortLevels: ["medium", "high"], sessionModelSwitch: "in-session" },
  snapshot: { state: "available", authenticated: true },
};

describe("layer 1: provider adapters", () => {
  it("has one adapter package per named agent, with metadata, config schema and create", () => {
    const ids = ADAPTER_DRIVERS.map((driver) => driver.adapterId);
    expect(ids).toEqual(expect.arrayContaining(["claude-code", "codex", "opencode", "copilot", "antigravity", "kiro", "pi", "muse", "fx"]));
    expect(adapterForKind("customAcp").adapterId).toBe("acp");
    expect(adapterForKind("unknownAgent").adapterId).toBe("acp");
    const claudeDriver = adapterForKind("claudeAgent");
    expect(claudeDriver.metadata.supportsMultipleInstances).toBe(true);
    expect(adapterForKind("codex").metadata.supportsMultipleInstances).toBe(true);
    expect(claudeDriver.metadata.displayName).toBe("Claude Code");
    expect(claudeDriver.defaultConfig()).toEqual({});
    expect(claudeDriver.configSchema.decode({ cli: " /usr/bin/claude " })).toEqual({ cli: "/usr/bin/claude" });
    expect(claudeDriver.configSchema.encode({ cli: "claude" })).toEqual({ cli: "claude" });
    for (const driver of ADAPTER_DRIVERS) {
      expect(driver.driverKinds[0]).toBe(driver.driverKind);
      expect(driver.install.length).toBeGreaterThan(10);
      expect(driver.auth.length).toBeGreaterThan(10);
    }
  });

  it("publishes per-model option descriptors for effort, fast mode, thinking, service tier and variant", () => {
    const descriptors = optionDescriptorsFor(
      { ...claude, models: { options: [{ id: "sonnet", effortLevels: ["low", "high"], variants: [{ id: "fast", label: "Fast" }], fastMode: true, thinking: true, serviceTiers: [{ id: "priority", label: "Priority", isDefault: true }] }] } },
      "sonnet",
    );
    expect(descriptors.map((one) => one.id)).toEqual(["effort", "variant", "fastMode", "thinking", "serviceTier"]);
    expect(descriptors.find((one) => one.id === "effort")).toMatchObject({ type: "select", role: "reasoning" });
    expect(descriptors.find((one) => one.id === "fastMode")).toMatchObject({ type: "boolean" });
    expect(descriptors.find((one) => one.id === "thinking")).toMatchObject({ type: "boolean" });
    expect(descriptors.find((one) => one.id === "serviceTier")).toMatchObject({ type: "select", options: [{ id: "priority", label: "Priority", isDefault: true }] });
    expect(validateOptionSelections(descriptors, { effort: "high", fastMode: true, serviceTier: "priority" })).toBeNull();
    expect(validateOptionSelections(descriptors, { effort: "max" })).toContain("not a valid choice");
    expect(validateOptionSelections(descriptors, { unknown: true })).toContain("does not offer");
    // A model with no reported fast mode, thinking or tiers invents none of them.
    expect(optionDescriptorsFor(codex, "gpt-5-codex").map((one) => one.id)).toEqual(["effort"]);
  });

  it("uses one selection shape and decodes the older legacy shape", () => {
    expect(decodeSelection({ instanceId: "claude", model: "sonnet", effort: "high", variant: "fast" }))
      .toEqual({ instanceId: "claude", model: "sonnet", options: { effort: "high", variant: "fast" } });
    const canonical = encodeSelection({ instanceId: "claude", model: "sonnet", options: { effort: "high", fastMode: true } });
    expect(canonical).toEqual({ instanceId: "claude", model: "sonnet", options: { effort: "high", fastMode: true } });
    expect(decodeOptionSelections([{ id: "effort", value: "high" }, { id: "fastMode", value: true }])).toEqual({ effort: "high", fastMode: true });
    expect(legacySelection({ instanceId: "claude", model: "sonnet", options: { effort: "high", variant: "fast", fastMode: true } }))
      .toEqual({ instanceId: "claude", model: "sonnet", effort: "high", variant: "fast" });
  });
});

describe("layer 2: registry and process helpers", () => {
  it("builds live instances from rows, keeps multiple instances, and publishes one shared state", async () => {
    let available = true;
    const rows: ProviderRow[] = [claude, { ...claude, instanceId: "claude-work", displayName: "Claude Work" }, { ...codex, snapshot: available ? codex.snapshot : { state: "missing" } }, { ...claude, instanceId: "hidden", hidden: true }];
    const registry = new CodingAgentRegistry({ instances: async () => rows });
    await registry.refresh();
    expect(registry.list().map((one) => one.instanceId).sort()).toEqual(["claude", "claude-work", "codex", "hidden"]);
    expect(registry.visible().map((one) => one.instanceId).sort()).toEqual(["claude", "claude-work", "codex"]);
    const state = registry.state();
    expect(state.schemaVersion).toBe(2);
    expect(state.handoff.tokenCap).toBe(HANDOFF_DEFAULT_TOKENS);
    const claudeState = state.instances.find((one) => one.instanceId === "claude")!;
    expect(claudeState).toMatchObject({ adapterId: "claude-code", availability: "available", authState: "signed-in", supportsMultipleInstances: true });
    expect(claudeState.models[0]!.optionDescriptors.map((one) => one.id)).toEqual(expect.arrayContaining(["effort", "fastMode", "thinking", "serviceTier"]));
    expect(registry.resolve({ instanceId: "claude", model: "sonnet", options: { effort: "high" } }).model).toBe("sonnet");
    expect(() => registry.resolve({ instanceId: "claude", model: "sonnet", options: { effort: "max" } })).toThrow(/not a valid choice/);
    expect(() => registry.resolve({ instanceId: "claude", model: "nope" })).toThrow(/does not offer the model/);
    const instance = registry.get("claude")!;
    expect(instance.continuationIdentity).toEqual({ driverKind: "claudeAgent", continuationKey: "claudeAgent:instance:claude" });
    await expect(instance.auth.state()).resolves.toBe("signed-in");
    await expect(instance.auth.installState()).resolves.toMatchObject({ installed: true, version: "2.1.0" });
    const modes = await instance.runtimeModeLimitsForCwd(process.cwd());
    expect(modes.find((one) => one.mode === "workspace")).toMatchObject({ allowed: true });
    expect(modes.find((one) => one.mode === "in-session-model-switch")).toMatchObject({ allowed: true });
    available = false;
    rows[2] = { ...codex, snapshot: { state: "missing" } };
    await registry.refresh();
    expect(registry.state().instances.find((one) => one.instanceId === "codex")).toMatchObject({ availability: "unavailable", installed: false });
    expect(registry.state().ready).toBe(2);
    // Pool projection still works and keeps descriptor options.
    const sources = buildPool(rows as unknown as Parameters<typeof buildPool>[0]);
    expect(sources.find((one) => one.instanceId === "claude")!.models[0]!.optionDescriptors.length).toBeGreaterThan(0);
  });

  it("runs a local process directly and captures its output", async () => {
    const supervisor = new ProcessSupervisor();
    const proc = supervisor.start({ command: process.execPath, args: ["-e", "console.log('hello-agent'); setTimeout(() => {}, 300)"], cwd: tmpDir() });
    expect(proc.running).toBe(true);
    for (let i = 0; i < 50 && !supervisor.get(proc.id)!.outputTail.join("\n").includes("hello-agent"); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(supervisor.get(proc.id)!.outputTail.join("\n")).toContain("hello-agent");
    expect(await supervisor.stop(proc.id, 500)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(supervisor.get(proc.id)!.running).toBe(false);
  });
});

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "akra-ca-"));
}

describe("layer 3 and 4: handoff, switching and orchestration", () => {
  it("defaults the handoff budget to 16000 tokens, clamps to 1024..64000, and reads the env", () => {
    expect(handoffTokenCap({})).toBe(HANDOFF_DEFAULT_TOKENS);
    expect(handoffTokenCap({ AKRA_CONTEXT_HANDOFF_TOKEN_CAP: "2048" })).toBe(2048);
    expect(handoffTokenCap({ OMB_CONTEXT_HANDOFF_TOKEN_CAP: "10" })).toBe(HANDOFF_MIN_TOKENS);
    expect(handoffTokenCap({ AKRA_CONTEXT_HANDOFF_TOKEN_CAP: "999999" })).toBe(HANDOFF_MAX_TOKENS);
    expect(clampTokenCap("not-a-number")).toBe(HANDOFF_DEFAULT_TOKENS);
  });

  it("bounds history to the token budget, never shortens the prompt, and drops tool/reasoning state", () => {
    const history = [
      { role: "user" as const, text: "Original request: fix the login page." },
      { role: "assistant" as const, text: "Reasoning trace that must not travel.", reasoning: true },
      { role: "assistant" as const, text: "Raw tool state that must not travel.", tool: true, rawToolState: { command: "rm -rf" } },
      { role: "assistant" as const, text: "x".repeat(20_000) },
      { role: "assistant" as const, text: "npm test failed: 2 failures in auth.", key: true },
    ];
    const prompt = "Finish the work.\n".repeat(500);
    const text = buildHandoff({ messages: history, prompt, maxTokens: 1024 });
    expect(text.endsWith(prompt)).toBe(true);
    expect(text).toContain("Original request: fix the login page.");
    expect(text).toContain("npm test failed: 2 failures in auth.");
    expect(text).not.toContain("Reasoning trace");
    expect(text).not.toContain("Raw tool state");
    expect(sanitizeHistory([{ role: "tool", text: "x" }, { role: "reasoning", text: "y" }, { role: "user", text: "kept" }])).toEqual([{ role: "user", text: "kept" }]);
    // The history part is bounded: the output is the bounded history plus the untouched prompt.
    const historyOnly = text.slice(0, text.length - prompt.length);
    expect(historyOnly.length).toBeLessThanOrEqual(1024 * 4 + 600);
  });

  it("orchestrates real turns, switches model in session, and hands off across agents", async () => {
    let available = true;
    const rows: ProviderRow[] = [claude, { ...claude, instanceId: "claude-work", displayName: "Claude Work" }, { ...codex, snapshot: { state: "available", authenticated: true } }];
    const sent: Array<{ instanceId: string; payload: Record<string, unknown> }> = [];
    const listeners = new Map<string, Set<(event: RuntimeEvent) => void>>();
    const runtimeFor = (instanceId: string) => ({
      snapshot: async () => ({ state: available ? "available" : "unavailable", authenticated: true }),
      refreshModels: async () => {},
      adapter: {
        onEvent(listener: (event: RuntimeEvent) => void) {
          const set = listeners.get(instanceId) ?? new Set();
          set.add(listener);
          listeners.set(instanceId, set);
          return () => set.delete(listener);
        },
        sendTurn: async (input: Record<string, unknown>) => {
          sent.push({ instanceId, payload: input });
          const threadId = String(input.threadId);
          const turnId = `turn-${sent.length}`;
          const emit = (event: Record<string, unknown>) => {
            for (const listener of listeners.get(instanceId) ?? []) listener({ ...event, threadId, turnId, provider: "claudeAgent", eventId: `ev-${Math.random()}`, createdAt: new Date().toISOString() } as unknown as RuntimeEvent);
          };
          emit({ type: "turn.started" });
          emit({ type: "content.delta", streamKind: "assistant_text", delta: `reply from ${instanceId}: ` });
          emit({ type: "content.delta", streamKind: "reasoning_text", delta: "SECRET REASONING" });
          emit({ type: "turn.completed", ok: true, usage: { input: 10, output: 5 } });
          return { turnId };
        },
        interruptTurn: async () => {},
        respondToRequest: async () => "allowed-once",
      },
    }) as never;
    const registry = new CodingAgentRegistry({ instances: async () => rows, runtime: runtimeFor });
    const orchestrator = new CodingOrchestrator({ registry, handoffTokenCap: () => 1024 });
    const first = await orchestrator.sendTurn({ threadId: "t1", selection: { instanceId: "claude", model: "sonnet", options: { effort: "high" } }, text: "First request.", wait: true, timeoutMs: 2_000 });
    expect(first).toMatchObject({ ok: true, text: "reply from claude: ", instanceId: "claude", transition: "create_with_handoff" });
    expect(sent[0]!.payload).toMatchObject({ model: "sonnet", effort: "high", text: "First request." });
    const runtimeThread = first.runtimeThreadId;

    // Same agent, different model: in-session switch keeps the native thread id.
    const second = await orchestrator.sendTurn({ threadId: "t1", selection: { instanceId: "claude", model: "sonnet", options: { effort: "low" } }, text: "Second request.", wait: true, timeoutMs: 2_000 });
    expect(second.transition).toBe("switch_model_in_session");
    expect(second.runtimeThreadId).toBe(runtimeThread);
    expect(sent[1]!.payload).toMatchObject({ text: "Second request.", effort: "low" });

    // Another agent: new session, budgeted handoff, prompt whole, no reasoning trace.
    const third = await orchestrator.sendTurn({ threadId: "t1", selection: { instanceId: "codex", model: "gpt-5-codex" }, text: "Third request stays whole.", wait: true, timeoutMs: 2_000 });
    expect(third.transition).toBe("create_with_handoff");
    expect(third.runtimeThreadId).not.toBe(runtimeThread);
    const handed = String(sent[2]!.payload.text);
    expect(handed.endsWith("Third request stays whole.")).toBe(true);
    expect(handed).toContain("First request.");
    expect(handed).not.toContain("SECRET REASONING");
    expect(orchestrator.session("t1")!.messages.map((one) => one.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
    expect(orchestrator.events("t1").some((one) => one.type === "turn.completed")).toBe(true);
    expect(orchestrator.events("t1").some((one) => one.type === "turn.failed")).toBe(false);
    expect(await orchestrator.cancel("t1")).toBe(true);

    // Unavailable targets are refused with a reason.
    available = false;
    rows[2] = { ...codex, snapshot: { state: "missing" } };
    await registry.refresh();
    await expect(orchestrator.sendTurn({ threadId: "t1", selection: { instanceId: "codex", model: "gpt-5-codex" }, text: "Nope", wait: true })).rejects.toThrow(/cannot run a turn|not installed/i);
  });
});

describe("layer 5: ACP negotiation and local commands", () => {
  it("parses commands literally and negotiates v1/v2", () => {
    expect(parseCommandLine("agent --stdio \"C:\\my dir\\file\" 'two words'")).toEqual({ command: "agent", args: ["--stdio", "C:\\my dir\\file", "two words"] });
    expect(negotiateAcpProtocol([2, 1], [1])).toBe(1);
    expect(negotiateAcpProtocol([2, 1], [2])).toBe(2);
    expect(negotiateAcpProtocol([2, 1], [3])).toBeNull();
  });

  it("probes a real local command, accepting v2 and falling back to v1", async () => {
    const v2Script = `
      const rl = require('node:readline').createInterface({ input: process.stdin });
      rl.on('line', (line) => {
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params.protocolVersion, agentInfo: { name: 'test-agent' }, authMethods: [] } }) + '\\n');
        }
      });
    `;
    const answered: unknown[] = [];
    const fakeV2 = path.join(tmpDir(), "agent-v2.cjs");
    const fakeV1 = path.join(tmpDir(), "agent-v1.cjs");
    const fakeMixed = path.join(tmpDir(), "agent-mixed.cjs");
    fs.writeFileSync(fakeV2, v2Script);
    fs.writeFileSync(fakeV1, v2Script.replace("agentInfo: { name: 'test-agent' }", "agentInfo: { name: 'test-agent' }").replace("protocolVersion: msg.params.protocolVersion", "protocolVersion: 1"));
    fs.writeFileSync(fakeMixed, `const rl = require('node:readline').createInterface({ input: process.stdin });
      rl.on('line', (line) => { const msg = JSON.parse(line); if (msg.method !== 'initialize') return;
        if (msg.params.protocolVersion === 2) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'only v1' } }) + '\\n');
        else process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentInfo: { name: 'old-agent' } } }) + '\\n');
      });`);
    const two = await probeAcpCommand({ command: process.execPath, args: [fakeV2], timeoutMs: 3_000 });
    expect(two.protocolVersion).toBe(2);
    expect(two.agentInfo).toEqual({ name: "test-agent" });
    answered.push(two);
    const one = await probeAcpCommand({ command: process.execPath, args: [fakeV1], timeoutMs: 3_000 });
    expect(one.protocolVersion).toBe(1);
    answered.push(one);
    const fallback = await probeAcpCommand({ command: process.execPath, args: [fakeMixed], timeoutMs: 3_000 });
    expect(fallback.protocolVersion).toBe(1);
    answered.push(fallback);
    expect(answered).toHaveLength(3);
    await expect(probeAcpCommand({ command: "/nonexistent/acp-agent-xyz", timeoutMs: 500 })).rejects.toThrow();
  });
});

describe("git worktrees and checkpoints", () => {
  it("creates, lists and removes a worktree, and saves and restores a checkpoint", async () => {
    const repo = tmpDir();
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    git("init", "-q");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    fs.writeFileSync(path.join(repo, "a.txt"), "one\n");
    git("add", "a.txt");
    git("commit", "-q", "-m", "first");
    const treeDir = path.join(tmpDir(), "worktree");
    const created = await createWorktree({ repo, path: treeDir, branch: "feature" });
    expect(created.path).toBe(fs.realpathSync(treeDir));
    expect((await listWorktrees(repo)).some((one) => one.path === created.path)).toBe(true);
    await removeWorktree({ repo, path: treeDir, force: true });
    expect((await listWorktrees(repo)).some((one) => one.path === created.path)).toBe(false);

    fs.writeFileSync(path.join(repo, "a.txt"), "two\n");
    const checkpoint = await createCheckpoint({ repo, message: "before change" });
    expect(checkpoint.ref).toMatch(/^[0-9a-f]{40}$/);
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("two\n");
    git("checkout", "--", "a.txt");
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("one\n");
    const applied = await applyCheckpoint({ repo, ref: checkpoint.ref });
    expect(applied.applied).toBe(true);
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("two\n");
    git("checkout", "--", "a.txt");
    await expect(createCheckpoint({ repo })).rejects.toThrow();
  });
});

const _unused: HandoffMessage[] = [];
void _unused;
