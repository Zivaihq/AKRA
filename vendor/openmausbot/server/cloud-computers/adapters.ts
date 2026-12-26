// Keys live beside the app's data, readable only by this user. The UI only
// ever sees a masked tail; nothing is written to the repo.
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";

export { adapterFor, type CloudMachine, type CloudTestResult, type ExecOutcome, type ProviderAdapter } from "./adapters/index.ts";
export { runLocal } from "./adapters/cli-ssh.ts";

export class CloudKeys {
  private readonly file: string;
  constructor(dataDir: string) {
    this.file = join(dataDir, "cloud-computers", "keys.json");
  }
  private readAll(): Record<string, string> {
    try { return JSON.parse(readFileSync(this.file, "utf8")) as Record<string, string>; } catch { return {}; }
  }
  get(providerId: string): string {
    return this.readAll()[providerId] ?? "";
  }
  has(providerId: string): boolean {
    return Boolean(this.get(providerId));
  }
  set(providerId: string, key: string): void {
    const all = this.readAll();
    if (key.trim()) all[providerId] = key.trim();
    else delete all[providerId];
    mkdirSync(join(this.file, ".."), { recursive: true });
    writeFileSync(this.file, JSON.stringify(all), { mode: 0o600 });
    try { chmodSync(this.file, 0o600); } catch { /* best effort */ }
  }
  masked(providerId: string): string {
    const key = this.get(providerId);
    if (!key) return "";
    return key.length <= 6 ? "••••" : `${key.slice(0, 3)}…${key.slice(-2)}`;
  }
  exists(): boolean { return existsSync(this.file); }
}
