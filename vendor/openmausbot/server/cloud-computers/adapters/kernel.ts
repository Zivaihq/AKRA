// Kernel: a browser VM with a process exec API. Docs: https://docs.onkernel.com
import { bearer, callJson, callText, cloudMachine, notWired, type CloudTestResult, type ProviderAdapter } from "./types.ts";

const API = "https://api.onkernel.com";

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export const kernel: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/browsers`, { headers: bearer(key) }, "Kernel browsers");
      return { ok: true, detail: "Kernel accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/browsers`, { method: "POST", headers: { ...bearer(key), "content-type": "application/json" }, body: "{}" }, "Kernel browser");
    if (!created?.session_id) throw new Error("Kernel: the create answer had no session id.");
    return cloudMachine("kernel", "http", { id: created.session_id, session: created.session_id }, { browserUrl: created.cdp_ws_url ? String(created.cdp_ws_url) : undefined });
  },
  async exec(key, machine, command) {
    const answer = await callJson(`${API}/browsers/${encodeURIComponent(machine.data.session)}/process/exec`, {
      method: "POST", headers: { ...bearer(key), "content-type": "application/json" }, body: JSON.stringify({ command: "/bin/sh", args: ["-lc", command] }),
    }, "Kernel command");
    const outB64 = answer?.stdout_b64 ?? answer?.stdout;
    const errB64 = answer?.stderr_b64 ?? answer?.stderr;
    return {
      code: typeof answer?.exit_code === "number" ? answer.exit_code : 1,
      stdout: outB64 ? Buffer.from(String(outB64), "base64").toString("utf8") : "",
      stderr: errB64 ? Buffer.from(String(errB64), "base64").toString("utf8") : "",
    };
  },
  async put(key, machine, path, data) {
    const result = await this.exec(key, machine, `mkdir -p ${shellQuote(path.slice(0, path.lastIndexOf("/")) || "/")} && printf %s ${shellQuote(data.toString("base64"))} | base64 -d > ${shellQuote(path)}`);
    if (result.code !== 0) throw new Error(`Kernel write file failed: ${result.stderr.slice(0, 200)}`);
  },
  async get(key, machine, path) {
    const result = await this.exec(key, machine, `base64 < ${shellQuote(path)}`);
    if (result.code !== 0) throw new Error(`Kernel read file failed: ${result.stderr.slice(0, 200)}`);
    return Buffer.from(result.stdout.replace(/\s+/g, ""), "base64");
  },
  async stop(key, machine) {
    await callText(`${API}/browsers/${encodeURIComponent(machine.data.session)}`, { method: "DELETE", headers: bearer(key) }, "Kernel delete");
  },
};

void notWired;
