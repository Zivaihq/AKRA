// Vercel Sandbox: a sandbox has a running session; commands and files use it.
// Docs: https://vercel.com/docs/rest-api/sandboxes
import { bearer, callJson, callText, cloudMachine, jsonBody, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./types.ts";

const NAME = "Vercel Sandbox";
const API = "https://api.vercel.com";

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function parseExitCode(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export const vercel: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/v2/user`, { headers: bearer(key) }, "Vercel account");
      return { ok: true, detail: "Vercel accepted the token.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/v2/sandboxes`, jsonBody("POST", { runtime: "node22", name: `akra-${Date.now().toString(36)}` }, bearer(key)), "Vercel create sandbox");
    const name = created?.sandbox?.name;
    const session = created?.session?.id ?? created?.sandbox?.currentSessionId;
    if (!name || !session) throw new Error("Vercel: the create answer had no sandbox name or session.");
    return cloudMachine("vercel-sandbox", "http", { id: name, name, session });
  },
  async exec(key, machine, command): Promise<ExecOutcome> {
    const answer = await fetch(`${API}/v2/sandboxes/sessions/${encodeURIComponent(machine.data.session)}/cmd`, {
      ...jsonBody("POST", { command: "/bin/sh", args: ["-lc", command], wait: true, logs: true, timeout: 60_000 }, bearer(key)),
      signal: AbortSignal.timeout(90_000),
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`Vercel command: HTTP ${answer.status} ${text.slice(0, 200)}`);
    let stdout = "";
    let stderr = "";
    let code: number | null = null;
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line);
        if (item.stream === "stdout" && typeof item.data === "string") stdout += item.data;
        else if (item.stream === "stderr" && typeof item.data === "string") stderr += item.data;
        else {
          const exit = parseExitCode(item.command?.exitCode ?? item.exitCode);
          if (exit !== null) code = exit;
        }
      } catch { /* a non-JSON line is skipped */ }
    }
    if (code === null) throw new Error(`Vercel command ended without an exit code. ${stderr.slice(0, 200)}`);
    return { code, stdout, stderr };
  },
  async put(key, machine, path, data) {
    const encoded = data.toString("base64");
    const command = `mkdir -p ${shellQuote(path.slice(0, path.lastIndexOf("/")) || "/")} && printf %s ${shellQuote(encoded)} | base64 -d > ${shellQuote(path)}`;
    const result = await this.exec(key, machine, command);
    if (result.code !== 0) throw new Error(`Vercel write file failed: ${result.stderr.slice(0, 200)}`);
  },
  async get(key, machine, path) {
    const result = await this.exec(key, machine, `base64 < ${shellQuote(path)}`);
    if (result.code !== 0) throw new Error(`Vercel read file failed: ${result.stderr.slice(0, 200)}`);
    return Buffer.from(result.stdout.replace(/\s+/g, ""), "base64");
  },
  async stop(key, machine) {
    await callText(`${API}/v2/sandboxes/${encodeURIComponent(machine.data.name)}`, { method: "DELETE", headers: bearer(key) }, "Vercel delete sandbox");
  },
};

void NAME;
