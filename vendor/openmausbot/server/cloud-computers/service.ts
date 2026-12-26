// One place that owns provider state for the routes, the internal route and
// the agent tool. Every result comes from a real adapter call.

import { CLOUD_PROVIDERS, providerById, setupGuide, type CloudProvider } from "./catalog.ts";
import { adapterFor, CloudKeys, type CloudMachine, type ProviderAdapter } from "./adapters.ts";

export interface Tested {
  providerId: string;
  ok: boolean;
  detail: string;
  tested: boolean;
  at: number;
}

export interface ProviderState extends CloudProvider {
  connected: boolean;
  masked: string;
  guide: string[];
  lastTest: Tested | null;
  tested: boolean;
  machine: CloudMachine | null;
}

export class CloudComputers {
  private readonly keys: CloudKeys;
  private readonly machines = new Map<string, CloudMachine>();
  private readonly results = new Map<string, Tested>();

  private readonly adapters: (providerId: string) => ProviderAdapter;

  constructor(dataDir: string, adapters: (providerId: string) => ProviderAdapter = adapterFor) {
    this.keys = new CloudKeys(dataDir);
    this.adapters = adapters;
  }

  list(): ProviderState[] {
    return CLOUD_PROVIDERS.map((provider) => this.state(provider));
  }

  keysOf(providerId: string): string {
    return this.keys.get(providerId);
  }

  saveKey(providerId: string, key: string): void {
    this.keys.set(providerId, key);
  }

  hasKey(providerId: string): boolean {
    return this.keys.has(providerId);
  }

  state(provider: CloudProvider): ProviderState {
    const last = this.results.get(provider.id) ?? null;
    return {
      ...provider,
      connected: this.keys.has(provider.id),
      masked: this.keys.masked(provider.id),
      guide: setupGuide(provider),
      lastTest: last,
      tested: Boolean(last?.tested && last.ok),
      machine: this.machines.get(provider.id) ?? null,
    };
  }

  async test(providerId: string): Promise<Tested> {
    const provider = this.provider(providerId);
    const key = this.keys.get(providerId);
    if (!key) return { providerId, ok: false, detail: `${provider.name}: save the key or credential first.`, tested: false, at: Date.now() };
    const outcome = await this.adapters(providerId).test(key);
    const result: Tested = { providerId, ...outcome, at: Date.now() };
    this.results.set(providerId, result);
    return result;
  }

  async start(providerId: string, ssh?: string): Promise<CloudMachine> {
    const provider = this.provider(providerId);
    const key = this.keys.get(providerId);
    if (!key) throw new Error(`${provider.name}: connect this provider first (save its key or SSH target).`);
    const credential = provider.group === "cli-ssh" && ssh?.trim() ? ssh.trim() : key;
    const machine = await this.adapters(providerId).start(credential);
    if (machine.shell === "ssh" && ssh?.trim()) machine.ssh = ssh.trim();
    this.machines.set(providerId, machine);
    return machine;
  }

  machine(providerId: string): CloudMachine {
    const provider = this.provider(providerId);
    const machine = this.machines.get(providerId);
    if (!machine) throw new Error(`${provider.name}: no machine is running. Start one first.`);
    return machine;
  }

  async exec(providerId: string, command: string): Promise<{ code: number; stdout: string; stderr: string }> {
    const machine = this.machine(providerId);
    return this.adapters(providerId).exec(this.keys.get(providerId), machine, command);
  }

  async put(providerId: string, path: string, data: Buffer): Promise<void> {
    const machine = this.machine(providerId);
    await this.adapters(providerId).put(this.keys.get(providerId), machine, path, data);
  }

  async get(providerId: string, path: string): Promise<Buffer> {
    const machine = this.machine(providerId);
    return this.adapters(providerId).get(this.keys.get(providerId), machine, path);
  }

  async stop(providerId: string): Promise<void> {
    const machine = this.machine(providerId);
    await this.adapters(providerId).stop(this.keys.get(providerId), machine);
    this.machines.delete(providerId);
  }

  /** Short plain words for the agent tool. */
  describe(providerId: string): string {
    const provider = this.provider(providerId);
    const state = this.state(provider);
    const machine = state.machine;
    if (!state.connected) return `${provider.name}: not connected. The person must open Settings > Cloud computers, get a key, and save it there.`;
    if (!machine) return `${provider.name}: connected${state.tested ? " and tested" : ", not tested yet"}. No machine is running.`;
    return `${provider.name}: machine ${machine.id} is running (${machine.shell === "none" ? "browser only" : machine.shell}).`;
  }

  private provider(providerId: string): CloudProvider {
    const provider = providerById(providerId);
    if (!provider) throw new Error(`Unknown provider "${providerId}". Use list first.`);
    return provider;
  }
}
