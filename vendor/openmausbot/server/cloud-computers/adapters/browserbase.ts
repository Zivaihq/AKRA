// Browserbase: a hosted browser, no shell. Docs: https://docs.browserbase.com
import { callJson, callText, cloudMachine, jsonBody, notWired, type CloudTestResult, type ProviderAdapter } from "./types.ts";

const API = "https://api.browserbase.com";

export const browserbase: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/v1/projects`, { headers: { "X-BB-API-Key": key } }, "Browserbase projects");
      return { ok: true, detail: "Browserbase accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/v1/sessions`, jsonBody("POST", {}, { "X-BB-API-Key": key }), "Browserbase session");
    if (!created?.id || !created?.connectUrl) throw new Error("Browserbase: the session answer had no id or connect URL.");
    return cloudMachine("browserbase", "none", { id: created.id, session: created.id }, { browserUrl: String(created.connectUrl) });
  },
  async exec() { throw notWired("Browserbase", "running a shell command"); },
  async put() { throw notWired("Browserbase", "writing a file"); },
  async get() { throw notWired("Browserbase", "reading a file"); },
  async stop(key, machine) {
    await callText(`${API}/v1/sessions/${encodeURIComponent(machine.data.session)}`, jsonBody("POST", { status: "REQUEST_RELEASE" }, { "X-BB-API-Key": key }), "Browserbase release");
  },
};
