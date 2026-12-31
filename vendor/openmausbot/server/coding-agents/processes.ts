// Local process supervisor for terminal sessions and ACP probes. Commands run
// directly with spawn (no shell), so arguments are literal.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";

export interface ManagedProcessInfo {
  id: string;
  label: string;
  command: string;
  args: string[];
  cwd: string;
  pid?: number;
  running: boolean;
  exitCode: number | null;
  signal: string | null;
  startedAt: string;
  endedAt?: string;
  outputTail: string[];
}

interface ManagedProcess extends ManagedProcessInfo {
  child: ChildProcess;
  listeners: Set<(chunk: string) => void>;
  exitListeners: Set<(code: number | null, signal: string | null) => void>;
}

const MAX_TAIL_LINES = 200;

export class ProcessSupervisor {
  private readonly processes = new Map<string, ManagedProcess>();

  start(input: { command: string; args?: string[]; cwd?: string; env?: NodeJS.ProcessEnv; label?: string }): ManagedProcessInfo {
    const command = input.command.trim();
    if (!command) throw new Error("A command is needed.");
    const id = randomUUID();
    const cwd = input.cwd?.trim() || process.cwd();
    const args = [...(input.args ?? [])];
    const child = spawn(command, args, { cwd, env: { ...process.env, ...(input.env ?? {}) }, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const record: ManagedProcess = {
      id,
      label: input.label?.trim() || command,
      command,
      args,
      cwd,
      ...(child.pid ? { pid: child.pid } : {}),
      running: true,
      exitCode: null,
      signal: null,
      startedAt: new Date().toISOString(),
      outputTail: [],
      child,
      listeners: new Set(),
      exitListeners: new Set(),
    };
    this.processes.set(id, record);
    const onData = (chunk: Buffer | string) => {
      const text = String(chunk);
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        if (line === "" && lines.length > 1) continue;
        record.outputTail.push(line.length > 2_000 ? `${line.slice(0, 1_999)}…` : line);
      }
      while (record.outputTail.length > MAX_TAIL_LINES) record.outputTail.shift();
      for (const listener of record.listeners) listener(text);
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (!record.running) return;
      record.running = false;
      record.exitCode = code;
      record.signal = signal;
      record.endedAt = new Date().toISOString();
      for (const listener of record.exitListeners) listener(code, signal);
      record.listeners.clear();
      record.exitListeners.clear();
    };
    child.on("exit", (code, signal) => finish(code, signal));
    child.on("error", (error) => {
      record.outputTail.push(`error: ${error.message}`);
      finish(-1, null);
    });
    child.stdin?.on("error", () => undefined);
    return this.info(record);
  }

  private info(record: ManagedProcess): ManagedProcessInfo {
    const { child: _child, listeners: _listeners, exitListeners: _exitListeners, ...info } = record;
    return info;
  }

  get(id: string): ManagedProcessInfo | undefined {
    const record = this.processes.get(id);
    return record ? this.info(record) : undefined;
  }

  list(): ManagedProcessInfo[] {
    return [...this.processes.values()].map((record) => this.info(record));
  }

  write(id: string, data: string): boolean {
    const record = this.processes.get(id);
    if (!record || !record.running || !record.child.stdin) return false;
    record.child.stdin.write(data);
    return true;
  }

  onOutput(id: string, listener: (chunk: string) => void): () => void {
    const record = this.processes.get(id);
    if (!record) return () => {};
    record.listeners.add(listener);
    return () => record.listeners.delete(listener);
  }

  onExit(id: string, listener: (code: number | null, signal: string | null) => void): () => void {
    const record = this.processes.get(id);
    if (!record) return () => {};
    if (!record.running) {
      listener(record.exitCode, record.signal);
      return () => {};
    }
    record.exitListeners.add(listener);
    return () => record.exitListeners.delete(listener);
  }

  kill(id: string, signal: NodeJS.Signals = "SIGTERM"): boolean {
    const record = this.processes.get(id);
    if (!record || !record.running) return false;
    try {
      record.child.kill(signal);
    } catch {
      return false;
    }
    return true;
  }

  async stop(id: string, graceMs = 2_000): Promise<boolean> {
    const record = this.processes.get(id);
    if (!record || !record.running) return false;
    const exited = new Promise<void>((resolve) => {
      this.onExit(id, () => resolve());
    });
    this.kill(id, "SIGTERM");
    const timed = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.max(50, graceMs));
      timer.unref?.();
    });
    await Promise.race([exited, timed]);
    if (record.running) this.kill(id, "SIGKILL");
    return true;
  }

  async disposeAll(): Promise<void> {
    await Promise.all([...this.processes.keys()].map((id) => this.stop(id, 500)));
  }
}

export const processSupervisor = new ProcessSupervisor();
