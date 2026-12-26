// Steel: a hosted browser with a session files API, no shell.
// Docs: https://steel.dev/docs/reference/api
import { callBytes, callJson, callText, cloudMachine, notWired, type CloudTestResult, type ProviderAdapter } from "./types.ts";

const API = "https://api.steel.dev";

function headers(key: string): Record<string, string> {
  return { "steel-api-key": key };
}

export const steel: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/v1/sessions`, { headers: headers(key) }, "Steel sessions");
      return { ok: true, detail: "Steel accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/v1/sessions`, { method: "POST", headers: { ...headers(key), "content-type": "application/json" }, body: "{}" }, "Steel session");
    if (!created?.id || !created?.websocketUrl) throw new Error("Steel: the session answer had no id or websocket URL.");
    return cloudMachine("steel", "none", { id: created.id, session: created.id }, { browserUrl: String(created.websocketUrl) });
  },
  async exec() { throw notWired("Steel", "running a shell command"); },
  async put(key, machine, path, data) {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(data)]), path.split("/").pop() || "file");
    form.set("path", path);
    const answer = await fetch(`${API}/v1/sessions/${encodeURIComponent(machine.data.session)}/files`, {
      method: "POST", headers: headers(key), body: form, signal: AbortSignal.timeout(60_000),
    });
    if (!answer.ok) throw new Error(`Steel write file: HTTP ${answer.status} ${(await answer.text()).slice(0, 200)}`);
  },
  async get(key, machine, path) {
    return callBytes(`${API}/v1/sessions/${encodeURIComponent(machine.data.session)}/files/${encodeURIComponent(path)}`, { headers: headers(key) }, "Steel read file");
  },
  async stop(key, machine) {
    await callText(`${API}/v1/sessions/${encodeURIComponent(machine.data.session)}/release`, { method: "POST", headers: headers(key) }, "Steel release");
  },
};
