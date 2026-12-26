// Daytona: sandbox lifecycle on api.daytona.com, commands and files on the
// sandbox's own toolbox proxy. Docs: https://www.daytona.com/docs/api
import { bearer, callBytes, callJson, callText, cloudMachine, jsonBody, type CloudMachine, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./types.ts";

const NAME = "Daytona";
const API = "https://api.daytona.com";

function toolbox(machine: CloudMachine): string {
  const base = machine.data.toolbox.replace(/\/$/, "");
  return `${base}/${encodeURIComponent(machine.data.sandbox)}`;
}

function logsOf(page: any): { stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  for (const frame of page?.frames ?? []) {
    if (frame.channel === "stdout" || frame.channel === "pty") stdout += String(frame.data ?? "");
    if (frame.channel === "stderr") stderr += String(frame.data ?? "");
  }
  return { stdout, stderr };
}

export const daytona: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/sandboxes`, { headers: bearer(key) }, "Daytona sandboxes");
      return { ok: true, detail: "Daytona accepted the key.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const created = await callJson(`${API}/sandboxes`, jsonBody("POST", {}, bearer(key)), "Daytona create sandbox");
    const id = created?.id;
    const proxy = created?.toolbox_proxy_url;
    if (!id || !proxy) throw new Error("Daytona: the create answer had no sandbox id or toolbox URL.");
    for (let tries = 0; tries < 20; tries += 1) {
      if (created.status === "started" || created.status === "running") break;
      await new Promise((done) => setTimeout(done, 1500));
      const now = await callJson(`${API}/sandboxes/${encodeURIComponent(id)}`, { headers: bearer(key) }, "Daytona sandbox status");
      if (now?.status === "started" || now?.status === "running") break;
      if (now?.status === "error") throw new Error("Daytona: the sandbox failed to start.");
    }
    return cloudMachine("daytona", "http", { id, sandbox: id, toolbox: proxy });
  },
  async exec(key, machine, command): Promise<ExecOutcome> {
    const process = await callJson(`${toolbox(machine)}/processes?waitMs=30000&logs=text`, jsonBody("POST", { kind: "exec", shellCommand: command }, bearer(key)), "Daytona command");
    let output = logsOf(process.logs);
    let code = typeof process.exitCode === "number" ? process.exitCode : null;
    if (code === null && process.id) {
      const end = await callJson(`${toolbox(machine)}/processes/${encodeURIComponent(process.id)}/wait?timeoutMs=30000`, { headers: bearer(key) }, "Daytona command result");
      code = typeof end?.exitCode === "number" ? end.exitCode : null;
      if (!output.stdout && !output.stderr) {
        const logs = await callJson(`${toolbox(machine)}/processes/${encodeURIComponent(process.id)}/logs?encoding=text`, { headers: bearer(key) }, "Daytona command logs");
        output = logsOf(logs);
      }
    }
    if (code === null) throw new Error("Daytona: the command ended without an exit code.");
    return { code, stdout: output.stdout, stderr: output.stderr };
  },
  async put(key, machine, path, data) {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(data)]), path.split("/").pop() || "file");
    const answer = await fetch(`${toolbox(machine)}/files/upload?path=${encodeURIComponent(path)}`, {
      method: "POST", headers: bearer(key), body: form, signal: AbortSignal.timeout(60_000),
    });
    if (!answer.ok) throw new Error(`Daytona write file: HTTP ${answer.status} ${(await answer.text()).slice(0, 200)}`);
  },
  async get(key, machine, path) {
    return callBytes(`${toolbox(machine)}/files/download?path=${encodeURIComponent(path)}`, { headers: bearer(key) }, "Daytona read file");
  },
  async stop(key, machine) {
    await callText(`${API}/sandboxes/${encodeURIComponent(machine.data.sandbox)}`, { method: "DELETE", headers: bearer(key) }, "Daytona delete sandbox");
  },
};

void NAME;
