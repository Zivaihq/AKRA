// A plain VM: the provider CLI is the credential, ssh is the transport.
import { spawn } from "node:child_process";
import type { CloudProvider } from "../catalog.ts";
import type { CloudTestResult, ExecOutcome, ProviderAdapter } from "./types.ts";

export function runLocal(bin: string, args: string[], input?: string): Promise<ExecOutcome & { output: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => resolve({ code: 127, stdout: "", stderr: error.message, output: error.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr, output: `${stdout}${stderr}`.slice(-4000) }));
    child.stdin.end(input ?? "");
  });
}

export function cliSshAdapter(provider: CloudProvider): ProviderAdapter {
  const bin = provider.cli?.bin;
  const login = provider.cli?.login ?? "the provider login command";
  const target = (key: string) => {
    if (!key.trim()) throw new Error(`${provider.name}: save an SSH target (user@host) first.`);
    return key.trim().split(/\s/)[0];
  };
  return {
    async test(key): Promise<CloudTestResult> {
      if (!bin) return { ok: false, detail: `${provider.name} has no CLI in the catalogue.`, tested: false };
      const found = await runLocal("/usr/bin/env", [bin, "--version"]);
      if (found.code !== 0) return { ok: false, detail: `${bin} is not installed on this Mac. Run: ${login}`, tested: true };
      if (!key.trim()) return { ok: false, detail: `Save the SSH target (user@host) after you create the VM with ${bin}.`, tested: false };
      const reach = await runLocal("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", target(key), "echo akra-ok"]);
      return {
        ok: reach.code === 0 && reach.stdout.includes("akra-ok"),
        detail: reach.code === 0 ? `SSH reached ${target(key)}` : `SSH failed: ${reach.output.slice(0, 160)}`,
        tested: true,
      };
    },
    async start(key) {
      const host = target(key);
      const reach = await runLocal("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", host, "echo akra-ok"]);
      if (reach.code !== 0) throw new Error(`${provider.name}: SSH did not reach ${host}. ${reach.stderr.slice(0, 160)}`);
      return { id: host, providerId: provider.id, shell: "ssh", ssh: host, data: { host }, createdAt: Date.now() };
    },
    async exec(_key, machine, command) {
      if (!machine.ssh) throw new Error("No SSH target saved for this machine.");
      return runLocal("ssh", ["-o", "BatchMode=yes", machine.ssh, command]);
    },
    async put(_key, machine, path, data) {
      if (!machine.ssh) throw new Error("No SSH target saved for this machine.");
      const code = await new Promise<number>((done) => {
        const child = spawn("scp", ["-q", "-", `${machine.ssh}:${path}`], { stdio: ["pipe", "ignore", "ignore"] });
        child.on("error", () => done(127));
        child.on("close", (value) => done(value ?? 1));
        child.stdin.end(data);
      });
      if (code !== 0) throw new Error(`scp failed with exit ${code}.`);
    },
    async get(_key, machine, path) {
      if (!machine.ssh) throw new Error("No SSH target saved for this machine.");
      const result = await runLocal("ssh", [machine.ssh, `cat ${JSON.stringify(path)}`]);
      if (result.code !== 0) throw new Error(`read failed: ${result.stderr.slice(0, 200)}`);
      return Buffer.from(result.stdout);
    },
    async stop() { /* a VM keeps running; the user stops it with the provider CLI */ },
  };
}
