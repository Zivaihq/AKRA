// Fly.io Sprites 2. Docs: https://docs.fly.io/sprites/api/2026-12-01
import { bearer, callText, cloudMachine, jsonBody, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./types.ts";

const API = "https://api.sprites.dev";
const VERSION = "2026-12-01";

function headers(key: string, extra: Record<string, string> = {}): Record<string, string> {
  return { ...bearer(key), "Sprites-Api-Version": VERSION, ...extra };
}

interface SpriteEvent { type?: string; exit_status?: number; stdout?: string; stderr?: string; error?: string }

/** The exec answer is NDJSON: stdout/stderr events, then an exec event with the exit status. */
function eventsOf(text: string): SpriteEvent[] {
  const out: SpriteEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip */ }
  }
  return out;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function join(events: SpriteEvent[], field: "stdout" | "stderr"): string {
  return events.map((event) => typeof event[field] === "string" ? event[field] : "").join("");
}

export const sprites: ProviderAdapter = {
  async test(key): Promise<CloudTestResult> {
    try {
      await callText(`${API}/v1/sprites`, { headers: headers(key) }, "Sprites list");
      return { ok: true, detail: "Sprites accepted the token.", tested: true };
    } catch (error) {
      return { ok: false, detail: (error as Error).message, tested: true };
    }
  },
  async start(key) {
    const name = `akra-${Date.now().toString(36)}`;
    const created = await callText(`${API}/v1/sprites`, jsonBody("POST", { name }, headers(key)), "Sprites create");
    let id = name;
    try { id = String(JSON.parse(created.text)?.name ?? name); } catch { /* keep the asked name */ }
    return cloudMachine("fly-io-sprites", "http", { id, sprite: id });
  },
  async exec(key, machine, command): Promise<ExecOutcome> {
    const answer = await callText(`${API}/v1/sprites/${encodeURIComponent(machine.data.sprite)}/exec`, jsonBody("POST", { command, timeout_ms: 120_000 }, headers(key)), "Sprites command");
    const events = eventsOf(answer.text);
    const end = events.find((event) => typeof event.exit_status === "number");
    if (!end) {
      const failure = events.find((event) => event.error);
      throw new Error(`Sprites command failed: ${failure?.error ?? "no exit status"}`);
    }
    return { code: end.exit_status ?? 1, stdout: join(events, "stdout"), stderr: join(events, "stderr") };
  },
  async put(key, machine, path, data) {
    await callText(`${API}/v1/sprites/${encodeURIComponent(machine.data.sprite)}/fs/write?path=${encodeURIComponent(path)}&mkdir=true`, {
      method: "PUT", headers: headers(key, { "content-type": "application/octet-stream" }), body: data,
    }, "Sprites write file");
  },
  async get(key, machine, path) {
    const result = await this.exec(key, machine, `base64 < ${shellQuote(path)}`);
    if (result.code !== 0) throw new Error(`Sprites read file failed: ${result.stderr.slice(0, 200)}`);
    return Buffer.from(result.stdout.replace(/\s+/g, ""), "base64");
  },
  async stop(key, machine) {
    await callText(`${API}/v1/sprites/${encodeURIComponent(machine.data.sprite)}`, { method: "DELETE", headers: headers(key) }, "Sprites delete");
  },
};

void headers;
