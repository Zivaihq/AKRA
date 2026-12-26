// E2B: platform API for the sandbox, envd for processes and files.
// Docs: https://docs.e2b.dev/api-reference
import { callBytes, callJson, callText, cloudMachine, jsonBody, type CloudMachine, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./types.ts";

const API = "https://api.e2b.app";
const ENVD = "https://sandbox.e2b.app";

function frame(value: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(value));
  const head = Buffer.alloc(5);
  head.writeUInt8(0, 0);
  head.writeUInt32BE(payload.length, 1);
  return Buffer.concat([head, payload]);
}

/** Connect streams messages as [flags][length][JSON]; the last frame has bit 2 set. */
function frames(buffer: Buffer): { flags: number; value: any }[] {
  const out: { flags: number; value: any }[] = [];
  let at = 0;
  while (at + 5 <= buffer.length) {
    const flags = buffer[at];
    const size = buffer.readUInt32BE(at + 1);
    at += 5;
    if (at + size > buffer.length) break;
    const text = buffer.subarray(at, at + size).toString("utf8");
    at += size;
    try { out.push({ flags, value: JSON.parse(text) }); } catch { /* skip a broken frame */ }
  }
  return out;
}

function envdHeaders(machine: CloudMachine, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "E2b-Sandbox-Id": machine.data.sandbox,
    "E2b-Sandbox-Port": "49983",
    "X-Access-Token": machine.data.token,
    ...extra,
  };
}

export const e2b: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/sandboxes`, { headers: { "X-API-Key": key } }, "E2B sandboxes");
      return { ok: true, detail: "E2B accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/v2/sandboxes`, jsonBody("POST", { templateID: "base", timeout: 600 }, { "X-API-Key": key }), "E2B create sandbox");
    if (!created?.sandboxID || !created?.envdAccessToken) throw new Error("E2B: the create answer had no sandbox id or token.");
    return cloudMachine("e2b", "http", { id: created.sandboxID, sandbox: created.sandboxID, token: created.envdAccessToken });
  },
  async exec(_key, machine, command): Promise<ExecOutcome> {
    const body = frame({ process: { cmd: "/bin/sh", args: ["-lc", command], cwd: "/" }, stdin: false });
    const answer = await fetch(`${ENVD}/process.Process/Start`, {
      method: "POST",
      headers: envdHeaders(machine, { "content-type": "application/connect+json", "Connect-Protocol-Version": "1" }),
      body,
      signal: AbortSignal.timeout(60_000),
    });
    const buffer = Buffer.from(await answer.arrayBuffer());
    if (!answer.ok) throw new Error(`E2B command: HTTP ${answer.status} ${buffer.toString("utf8").slice(0, 200)}`);
    let stdout = "";
    let stderr = "";
    let code: number | null = null;
    for (const item of frames(buffer)) {
      if (item.flags & 2) continue;
      const event = item.value?.event;
      if (event?.data?.stdout) stdout += Buffer.from(event.data.stdout, "base64").toString("utf8");
      if (event?.data?.stderr) stderr += Buffer.from(event.data.stderr, "base64").toString("utf8");
      if (typeof event?.end?.exitCode === "number") code = event.end.exitCode;
      if (event?.error) stderr += ` ${event.error.message ?? "E2B command error"}`;
    }
    if (code === null) throw new Error(`E2B command ended without an exit code. ${stderr.slice(0, 200)}`);
    return { code, stdout, stderr };
  },
  async put(_key, machine, path, data) {
    await callText(`${ENVD}/files?path=${encodeURIComponent(path)}`, {
      method: "POST",
      headers: envdHeaders(machine, { "content-type": "application/octet-stream" }),
      body: data,
    }, "E2B write file");
  },
  async get(_key, machine, path) {
    return callBytes(`${ENVD}/files?path=${encodeURIComponent(path)}`, { headers: envdHeaders(machine) }, "E2B read file");
  },
  async stop(key, machine) {
    await fetch(`${API}/sandboxes/${encodeURIComponent(machine.data.sandbox)}`, { method: "DELETE", headers: { "X-API-Key": key }, signal: AbortSignal.timeout(20_000) });
  },
};

