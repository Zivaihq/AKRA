// Browserless: a hosted browser, no shell. Docs: https://docs.browserless.io
import { callJson, callText, cloudMachine, notWired, type CloudTestResult, type ProviderAdapter } from "./types.ts";

const API = "https://production-sfo.browserless.io";

export const browserless: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/pressure?token=${encodeURIComponent(key)}`, {}, "Browserless pressure");
      return { ok: true, detail: "Browserless accepted the token.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/session?token=${encodeURIComponent(key)}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ttl: 600_000 }),
    }, "Browserless session");
    const connect = created?.connect;
    if (!created?.id || !connect) throw new Error("Browserless: the session answer had no id or connect URL.");
    return cloudMachine("browserless", "none", { id: created.id, session: created.id, stop: String(created.stop ?? "") }, { browserUrl: String(connect) });
  },
  async exec() { throw notWired("Browserless", "running a shell command"); },
  async put() { throw notWired("Browserless", "writing a file"); },
  async get() { throw notWired("Browserless", "reading a file"); },
  async stop(_key, machine) {
    const target = machine.data.stop || `${API}/session/${encodeURIComponent(machine.data.session)}`;
    await callText(target, { method: "DELETE" }, "Browserless stop");
  },
};
