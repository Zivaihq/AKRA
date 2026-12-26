// Anchor Browser: a hosted browser. Shell and machine files have no public API;
// its file store is volume-scoped. Docs: https://docs.anchorbrowser.io
import { callJson, callText, cloudMachine, notWired, type CloudTestResult, type ProviderAdapter } from "./types.ts";

const API = "https://api.anchorbrowser.io";

function headers(key: string): Record<string, string> {
  return { "anchor-api-key": key };
}

export const anchor: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/v1/sessions?limit=1`, { headers: headers(key) }, "Anchor sessions");
      return { ok: true, detail: "Anchor accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/v1/sessions`, { method: "POST", headers: { ...headers(key), "content-type": "application/json" }, body: "{}" }, "Anchor session");
    const id = created?.data?.id;
    const cdp = created?.data?.cdp_url;
    if (!id || !cdp) throw new Error("Anchor: the session answer had no id or CDP URL.");
    return cloudMachine("anchor-browser", "none", { id, session: id }, { browserUrl: String(cdp) });
  },
  async exec() { throw notWired("Anchor Browser", "running a shell command"); },
  async put() { throw notWired("Anchor Browser", "writing a machine file"); },
  async get() { throw notWired("Anchor Browser", "reading a machine file"); },
  async stop(key, machine) {
    await callText(`${API}/v1/sessions/${encodeURIComponent(machine.data.session)}`, { method: "DELETE", headers: headers(key) }, "Anchor end session");
  },
};
