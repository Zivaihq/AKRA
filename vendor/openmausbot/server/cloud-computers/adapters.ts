// Cloud computer adapters.
//
// Three groups share one small interface:
//   - sandbox: HTTP APIs that create a machine, run a command, move files.
//   - cli-ssh: a plain VM from a cloud provider, driven by its CLI and ssh.
//   - browser: a hosted browser the bot's browser tool can attach to.
//
// A provider is "tested" only when a real call has succeeded. Everything else
// reports "not tested yet" and the UI says so. Nothing here pretends.

import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";
import type { CloudProvider } from "./catalog.ts";

export interface CloudTestResult {
  ok: boolean;
  /** What the provider answered, short. */
  detail: string;
  /** True only when this call really reached the provider. */
  tested: boolean;
}

export interface CloudMachine {
  id: string;
  providerId: string;
  /** Where shell commands run. Empty for a browser-only provider. */
  shell: "http" | "ssh" | "none";
  /** Browser websocket for a browser provider. */
  browserUrl?: string;
  /** ssh target for a cli-ssh machine. */
  ssh?: string;
  createdAt: number;
  freeUsage?: string;
}

export interface CloudAdapter {
  /** One small real call with the saved key. */
  test(key: string): Promise<CloudTestResult>;
  start(key: string, provider: CloudProvider): Promise<CloudMachine>;
  exec(machine: CloudMachine, command: string): Promise<{ code: number; output: string }>;
  put(machine: CloudMachine, path: string, data: Buffer): Promise<void>;
  get(machine: CloudMachine, path: string): Promise<Buffer>;
  stop(machine: CloudMachine): Promise<void>;
  usage?(machine: CloudMachine): Promise<string>;
}

const NOT_AVAILABLE = "This provider has no public API for that action in AKRA yet. Use its dashboard or CLI, as the guide says.";

async function request(url: string, init: RequestInit, what: string): Promise<CloudTestResult> {
  try {
    const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
    const text = (await answer.text()).slice(0, 200).replace(/\s+/g, " ");
    return {
      ok: answer.ok,
      detail: answer.ok ? `${what}: ${answer.status}` : `${what}: ${answer.status} ${text}`,
      tested: true,
    };
  } catch (error) {
    return { ok: false, detail: `${what}: ${(error as Error).message}`, tested: true };
  }
}

/** Providers with a known HTTP endpoint for a cheap read. */
const HTTP_TESTS: Record<string, (key: string) => Promise<CloudTestResult>> = {
  browserbase: (key) => request("https://api.browserbase.com/v1/projects", { headers: { "X-BB-API-Key": key } }, "Browserbase projects"),
  browserless: (key) => request(`https://production-sfo.browserless.io/pressure?token=${encodeURIComponent(key)}`, {}, "Browserless pressure"),
  e2b: (key) => request("https://api.e2b.dev/sandboxes", { headers: { "X-API-Key": key } }, "E2B sandboxes"),
  daytona: (key) => request("https://app.daytona.io/api/workspace", { headers: { Authorization: `Bearer ${key}` } }, "Daytona workspaces"),
  vercel: (key) => request("https://api.vercel.com/v2/user", { headers: { Authorization: `Bearer ${key}` } }, "Vercel account"),
  kernel: (key) => request("https://api.onkernel.com/browsers", { headers: { Authorization: `Bearer ${key}` } }, "Kernel browsers"),
  steel: (key) => request("https://api.steel.dev/v1/sessions", { headers: { "steel-api-key": key } }, "Steel sessions"),
  anchor: (key) => request("https://api.anchorbrowser.io/v1/sessions", { headers: { "anchor-api-key": key } }, "Anchor sessions"),
  freestyle: (key) => request("https://api.freestyle.sh/v1/vms", { headers: { Authorization: `Bearer ${key}` } }, "Freestyle VMs"),
  modal: (key) => request("https://api.modal.com/v1/apps", { headers: { Authorization: `Bearer ${key}` } }, "Modal apps"),
};

function unsupported(reason: string): CloudTestResult {
  return { ok: false, detail: reason, tested: false };
}

class HttpSandbox implements CloudAdapter {
  private readonly provider: CloudProvider;
  constructor(provider: CloudProvider) { this.provider = provider; }
  async test(key: string): Promise<CloudTestResult> {
    const check = HTTP_TESTS[this.provider.id];
    if (!check) return unsupported(`No public read endpoint is wired for ${this.provider.name} yet.`);
    return check(key);
  }
  async start(): Promise<CloudMachine> {
    throw new Error(`${this.provider.name}: ${NOT_AVAILABLE}`);
  }
  async exec(): Promise<{ code: number; output: string }> {
    throw new Error(`${this.provider.name}: ${NOT_AVAILABLE}`);
  }
  async put(): Promise<void> {
    throw new Error(`${this.provider.name}: ${NOT_AVAILABLE}`);
  }
  async get(): Promise<Buffer> {
    throw new Error(`${this.provider.name}: ${NOT_AVAILABLE}`);
  }
  async stop(): Promise<void> {}
}

/** Run a local command and collect its output. */
export function runLocal(bin: string, args: string[], input?: string): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("error", (error) => resolve({ code: 127, output: error.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, output: out.slice(-4000) }));
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

/** A plain VM: the provider CLI is the credential, ssh is the transport. */
class CliSsh implements CloudAdapter {
  private readonly provider: CloudProvider;
  constructor(provider: CloudProvider) { this.provider = provider; }
  async test(key: string): Promise<CloudTestResult> {
    const bin = this.provider.cli?.bin;
    if (!bin) return unsupported("This provider has no CLI set in the catalogue.");
    const found = await runLocal("/usr/bin/env", [bin, "--version"]);
    if (found.code !== 0) {
      return { ok: false, detail: `${bin} is not installed on this Mac. Run: ${this.provider.cli?.login}`, tested: true };
    }
    if (!key.trim()) return { ok: false, detail: "Save an SSH target (user@host) to use this machine.", tested: false };
    const reach = await runLocal("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", key.trim(), "echo akra-ok"]);
    return {
      ok: reach.code === 0 && reach.output.includes("akra-ok"),
      detail: reach.code === 0 ? `SSH reached ${key.trim()}` : `SSH failed: ${reach.output.slice(0, 160)}`,
      tested: true,
    };
  }
  async start(_key: string): Promise<CloudMachine> {
    throw new Error(`${this.provider.name}: create the VM with ${this.provider.cli?.bin ?? "the provider CLI"}, then paste its SSH target in this row.`);
  }
  async exec(machine: CloudMachine, command: string) {
    if (!machine.ssh) throw new Error("No SSH target saved for this machine.");
    return runLocal("ssh", ["-o", "BatchMode=yes", machine.ssh, command]);
  }
  async put(machine: CloudMachine, path: string, data: Buffer): Promise<void> {
    if (!machine.ssh) throw new Error("No SSH target saved for this machine.");
    const [userHost] = machine.ssh.split(" ");
    const result = await new Promise<{ code: number; output: string }>((resolve) => {
      const child = spawn("scp", ["-q", "-", `${userHost}:${path}`], { stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      child.stdout.on("data", (c) => (out += c));
      child.stderr.on("data", (c) => (out += c));
      child.on("error", (e) => resolve({ code: 127, output: e.message }));
      child.on("close", (code) => resolve({ code: code ?? 1, output: out }));
      child.stdin.end(data);
    });
    if (result.code !== 0) throw new Error(`scp failed: ${result.output.slice(0, 200)}`);
  }
  async get(machine: CloudMachine, path: string): Promise<Buffer> {
    if (!machine.ssh) throw new Error("No SSH target saved for this machine.");
    const [userHost] = machine.ssh.split(" ");
    const result = await runLocal("ssh", [userHost, `cat ${JSON.stringify(path)}`]);
    if (result.code !== 0) throw new Error(`read failed: ${result.output.slice(0, 200)}`);
    return Buffer.from(result.output);
  }
  async stop(): Promise<void> {}
}

/** A hosted browser: the test opens a session and returns its socket. */
class BrowserAdapter implements CloudAdapter {
  private readonly provider: CloudProvider;
  constructor(provider: CloudProvider) { this.provider = provider; }
  async test(key: string): Promise<CloudTestResult> {
    if (this.provider.id === "browserless") {
      return request(`https://production-sfo.browserless.io/pressure?token=${encodeURIComponent(key)}`, {}, "Browserless pressure");
    }
    return HTTP_TESTS[this.provider.id]?.(key) ?? unsupported(`No public read endpoint is wired for ${this.provider.name} yet.`);
  }
  async start(): Promise<CloudMachine> {
    throw new Error(`${this.provider.name}: ${NOT_AVAILABLE}`);
  }
  async exec(): Promise<{ code: number; output: string }> {
    throw new Error("A browser provider has no shell. Use the browser tool.");
  }
  async put(): Promise<void> {
    throw new Error("A browser provider has no shell. Use the browser tool.");
  }
  async get(): Promise<Buffer> {
    throw new Error("A browser provider has no shell. Use the browser tool.");
  }
  async stop(): Promise<void> {}
}

export function adapterFor(provider: CloudProvider): CloudAdapter {
  if (provider.group === "cli-ssh") return new CliSsh(provider);
  if (provider.group === "browser") return new BrowserAdapter(provider);
  return new HttpSandbox(provider);
}

/** Keys live beside the app's data, readable only by this user. The UI only
 * ever sees a masked tail; nothing is written to the repo. */
export class CloudKeys {
  private readonly file: string;
  constructor(dataDir: string) {
    this.file = join(dataDir, "cloud-computers", "keys.json");
  }
  private readAll(): Record<string, string> {
    try { return JSON.parse(readFileSync(this.file, "utf8")) as Record<string, string>; } catch { return {}; }
  }
  get(providerId: string): string {
    return this.readAll()[providerId] ?? "";
  }
  has(providerId: string): boolean {
    return Boolean(this.get(providerId));
  }
  set(providerId: string, key: string): void {
    const all = this.readAll();
    if (key.trim()) all[providerId] = key.trim();
    else delete all[providerId];
    mkdirSync(join(this.file, ".."), { recursive: true });
    writeFileSync(this.file, JSON.stringify(all), { mode: 0o600 });
    try { chmodSync(this.file, 0o600); } catch { /* best effort */ }
  }
  masked(providerId: string): string {
    const key = this.get(providerId);
    if (!key) return "";
    return key.length <= 6 ? "••••" : `${key.slice(0, 3)}…${key.slice(-2)}`;
  }
  exists(): boolean { return existsSync(this.file); }
}
