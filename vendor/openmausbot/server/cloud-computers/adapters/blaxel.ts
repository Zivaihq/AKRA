// Blaxel: control plane for the sandbox, the sandbox URL for process/files.
// Docs: https://docs.blaxel.ai/api-reference
import { bearer, callBytes, callJson, callText, cloudMachine, jsonBody, type CloudMachine, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./types.ts";

const API = "https://api.blaxel.ai/v0";

function sandboxBase(machine: CloudMachine): string {
  return machine.data.url.replace(/\/$/, "");
}

export const blaxel: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/sandboxes`, { headers: bearer(key) }, "Blaxel sandboxes");
      return { ok: true, detail: "Blaxel accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const name = `akra-${Date.now().toString(36)}`;
    const created = await callJson(`${API}/sandboxes`, jsonBody("POST", {
      metadata: { name },
      spec: { runtime: { image: "blaxel/base-image:latest", memory: 2048 } },
    }, bearer(key)), "Blaxel create sandbox");
    const url = created?.metadata?.url;
    if (!url) throw new Error("Blaxel: the create answer had no sandbox URL.");
    return cloudMachine("blaxel", "http", { id: String(created.metadata.name ?? name), name: String(created.metadata.name ?? name), url });
  },
  async exec(key, machine, command): Promise<ExecOutcome> {
    const answer = await callJson(`${sandboxBase(machine)}/process`, jsonBody("POST", { command, waitForCompletion: true }, bearer(key)), "Blaxel command");
    return { code: typeof answer?.exitCode === "number" ? answer.exitCode : 1, stdout: String(answer?.stdout ?? ""), stderr: String(answer?.stderr ?? "") };
  },
  async put(key, machine, path, data) {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(data)]), path.split("/").pop() || "file");
    const answer = await fetch(`${sandboxBase(machine)}/filesystem/${encodeURIComponent(path)}`, {
      method: "PUT",
      headers: bearer(key),
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!answer.ok) throw new Error(`Blaxel write file: HTTP ${answer.status} ${(await answer.text()).slice(0, 200)}`);
  },
  async get(key, machine, path) {
    return callBytes(`${sandboxBase(machine)}/filesystem/${encodeURIComponent(path)}`, { headers: { ...bearer(key), accept: "application/octet-stream" } }, "Blaxel read file");
  },
  async stop(key, machine) {
    await callText(`${API}/sandboxes/${encodeURIComponent(machine.data.name)}`, { method: "DELETE", headers: bearer(key) }, "Blaxel delete sandbox");
  },
};
