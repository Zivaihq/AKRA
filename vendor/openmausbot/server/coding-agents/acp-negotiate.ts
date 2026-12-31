// Layer 5: ACP v1/v2 negotiation and local command execution. Commands run
// directly (command plus literal args, no shell expansion), as docs require.
import { spawn } from "node:child_process";

export const ACP_CLIENT_VERSION = "1.0.0";

export interface AcpCommand {
  command: string;
  args: string[];
}

/** Split a command string with quote handling. No variable expansion, no globbing. */
export function parseCommandLine(input: string): AcpCommand {
  const tokens: string[] = [];
  let current = "";
  let quote: "\"" | "'" | null = null;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (quote) {
      if (char === quote) quote = null;
      else if (char === "\\" && quote === "\"" && i + 1 < input.length && (input[i + 1] === "\"" || input[i + 1] === "\\")) {
        current += input[i + 1];
        i += 1;
      } else current += char;
      continue;
    }
    if (char === "\"" || char === "'") {
      quote = char;
    } else if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
    } else if (char === "\\" && i + 1 < input.length) {
      current += input[i + 1];
      i += 1;
    } else {
      current += char;
    }
  }
  if (current) tokens.push(current);
  const [command = "", ...args] = tokens;
  if (!command) throw new Error("An ACP command is needed.");
  return { command, args };
}

/** Intersect the protocol versions the client and agent support. */
export function negotiateAcpProtocol(clientVersions: readonly number[], agentVersions: readonly number[]): number | null {
  const supported = agentVersions.filter((version) => version === 1 || version === 2);
  for (const version of clientVersions) {
    if (version === 1 || version === 2) {
      if (supported.includes(version)) return version;
    }
  }
  return null;
}

export interface AcpProbeResult {
  protocolVersion: 1 | 2;
  agentInfo?: unknown;
  agentCapabilities?: unknown;
  authMethods?: unknown;
  raw?: unknown;
}

export interface AcpProbeInput {
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  /** Protocol versions the client offers, in preference order. */
  clientVersions?: readonly number[];
}

/** Start the agent command, send an ACP initialize request, and return the
 * protocol version both sides negotiated. Tries v2 first, then v1. */
export async function probeAcpCommand(input: AcpProbeInput): Promise<AcpProbeResult> {
  const parsed = input.args?.length ? { command: input.command, args: input.args } : parseCommandLine(input.command);
  const versions = [...(input.clientVersions ?? [2, 1])];
  let lastError: Error | null = null;
  for (const version of versions) {
    try {
      const result = await initializeOnce(parsed, version, input);
      const negotiated = typeof result.protocolVersion === "number" ? result.protocolVersion : version;
      if (negotiated !== 1 && negotiated !== 2) throw new Error(`The agent answered an unknown ACP protocol version: ${String(result.protocolVersion)}`);
      return { ...result, protocolVersion: negotiated };
    } catch (cause) {
      lastError = cause instanceof Error ? cause : new Error(String(cause));
    }
  }
  throw lastError ?? new Error("The ACP agent did not answer.");
}

function initializeOnce(command: AcpCommand, version: number, input: AcpProbeInput): Promise<AcpProbeResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, command.args, {
      cwd: input.cwd?.trim() || process.cwd(),
      env: { ...process.env, ...(input.env ?? {}) },
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let settled = false;
    let buffer = "";
    let stderr = "";
    const timeoutMs = Math.max(250, input.timeoutMs ?? 5_000);
    const finish = (error: Error | null, result?: AcpProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.stdin?.end();
      } catch {
        // ignore
      }
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      if (error) reject(error);
      else resolve(result!);
    };
    const timer = setTimeout(() => {
      finish(new Error(`ACP initialize timed out after ${timeoutMs} ms.${stderr.trim() ? ` ${stderr.trim()}` : ""}`));
    }, timeoutMs);
    timer.unref?.();
    child.on("error", (error) => finish(new Error(`Could not start ${command.command}: ${error.message}`)));
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk).slice(0, 2_000);
    });
    child.stdout?.on("data", (chunk) => {
      buffer += String(chunk);
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const text = line.trim();
        if (!text) continue;
        let message: Record<string, unknown>;
        try {
          message = JSON.parse(text) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (message.id !== 1) continue;
        if (message.error) {
          const error = message.error as { message?: string; code?: number };
          finish(new Error(`ACP initialize refused (${String(error.code ?? "error")}): ${error.message ?? "unknown error"}`));
          return;
        }
        const result = (message.result ?? {}) as Record<string, unknown>;
        finish(null, {
          protocolVersion: typeof result.protocolVersion === "number" ? result.protocolVersion as 1 | 2 : version as 1 | 2,
          ...(result.agentInfo !== undefined ? { agentInfo: result.agentInfo } : {}),
          ...(result.agentCapabilities !== undefined ? { agentCapabilities: result.agentCapabilities } : {}),
          ...(result.authMethods !== undefined ? { authMethods: result.authMethods } : {}),
          raw: result,
        });
        return;
      }
    });
    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: version,
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: true },
        clientInfo: { name: "AKRA", title: "AKRA", version: ACP_CLIENT_VERSION },
      },
    };
    try {
      child.stdin?.write(`${JSON.stringify(request)}\n`);
    } catch (cause) {
      finish(cause instanceof Error ? cause : new Error(String(cause)));
    }
  });
}
