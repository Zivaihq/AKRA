// Freestyle VMs, v5. Docs: https://www.freestyle.sh/docs/vms
import { bearer, callBytes, callJson, callText, cloudMachine, jsonBody, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./types.ts";

const API = "https://api.freestyle.sh";

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export const freestyle: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/v5/vms`, { headers: bearer(key) }, "Freestyle VMs");
      return { ok: true, detail: "Freestyle accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/v5/vms`, jsonBody("POST", { firewall: { rules: [] }, slug: `akra-${Date.now().toString(36)}`, idleTimeoutSeconds: 600 }, bearer(key)), "Freestyle create VM");
    if (!created?.id) throw new Error("Freestyle: the create answer had no VM id.");
    return cloudMachine("freestyle", "http", { id: created.id, vm: created.id });
  },
  async exec(key, machine, command): Promise<ExecOutcome> {
    const answer = await callJson(`${API}/v5/vms/${encodeURIComponent(machine.data.vm)}/exec-await`, jsonBody("POST", { command, timeoutMs: 60_000 }, bearer(key)), "Freestyle command");
    return { code: typeof answer?.statusCode === "number" ? answer.statusCode : 1, stdout: String(answer?.stdout ?? ""), stderr: String(answer?.stderr ?? "") };
  },
  async put(key, machine, path, data) {
    await callText(`${API}/v5/vms/${encodeURIComponent(machine.data.vm)}/fs/write?path=${encodeURIComponent(path)}`, {
      method: "PUT", headers: { ...bearer(key), "content-type": "application/octet-stream" }, body: data,
    }, "Freestyle write file");
  },
  async get(key, machine, path) {
    return callBytes(`${API}/v5/vms/${encodeURIComponent(machine.data.vm)}/fs/read?path=${encodeURIComponent(path)}`, { headers: bearer(key) }, "Freestyle read file");
  },
  async stop(key, machine) {
    await callText(`${API}/v5/vms/${encodeURIComponent(machine.data.vm)}`, { method: "DELETE", headers: bearer(key) }, "Freestyle delete VM");
  },
};

void shellQuote;
