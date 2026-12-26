// One interface for every cloud computer provider. A provider with no public
// API for an action throws notWired(); it never returns a made-up success.

export interface CloudTestResult {
  ok: boolean;
  detail: string;
  /** True only when a real request reached the provider. */
  tested: boolean;
}

export interface CloudMachine {
  id: string;
  providerId: string;
  /** http = the provider's own API, ssh = a plain VM, none = a browser only. */
  shell: "http" | "ssh" | "none";
  browserUrl?: string;
  ssh?: string;
  /** Provider-specific ids and tokens needed for later calls (host, sandbox, session). */
  data: Record<string, string>;
  createdAt: number;
}

export interface ExecOutcome {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ProviderAdapter {
  test(key: string): Promise<CloudTestResult>;
  start(key: string): Promise<CloudMachine>;
  exec(key: string, machine: CloudMachine, command: string): Promise<ExecOutcome>;
  put(key: string, machine: CloudMachine, path: string, data: Buffer): Promise<void>;
  get(key: string, machine: CloudMachine, path: string): Promise<Buffer>;
  stop(key: string, machine: CloudMachine): Promise<void>;
}

export const TIMEOUT_MS = 40_000;
const CUT = 300;

export function notWired(provider: string, action: string): Error {
  return new Error(`${provider}: no public API for ${action} in AKRA yet. Use its dashboard or CLI.`);
}

export function cloudMachine(providerId: string, shell: CloudMachine["shell"], data: Record<string, string> = {}, extra: Partial<CloudMachine> = {}): CloudMachine {
  return { id: data.id || `${providerId}-${Date.now().toString(36)}`, providerId, shell, data, createdAt: Date.now(), ...extra };
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").slice(0, CUT);
}

export async function callText(url: string, init: RequestInit, what: string): Promise<{ answer: Response; text: string }> {
  const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${what}: HTTP ${answer.status} ${clean(text)}`);
  return { answer, text };
}

export async function callJson(url: string, init: RequestInit, what: string): Promise<any> {
  const { text } = await callText(url, init, what);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what}: answer was not JSON (${clean(text)})`);
  }
}

export async function callBytes(url: string, init: RequestInit, what: string): Promise<Buffer> {
  const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const data = Buffer.from(await answer.arrayBuffer());
  if (!answer.ok) throw new Error(`${what}: HTTP ${answer.status} ${clean(data.toString("utf8"))}`);
  return data;
}

export function jsonBody(method: string, body: unknown, headers: Record<string, string> = {}): RequestInit {
  return { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) };
}

export function bearer(key: string, headers: Record<string, string> = {}): Record<string, string> {
  return { authorization: `Bearer ${key}`, ...headers };
}
