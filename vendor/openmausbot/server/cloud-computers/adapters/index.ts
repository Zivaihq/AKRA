// Provider id -> adapter. Adding a provider is one file and one line here.
import { providerById } from "../catalog.ts";
import type { ProviderAdapter } from "./types.ts";
import { cliSshAdapter } from "./cli-ssh.ts";
import { e2b } from "./e2b.ts";
import { daytona } from "./daytona.ts";
import { modal } from "./modal.ts";
import { vercel } from "./vercel.ts";
import { freestyle } from "./freestyle.ts";
import { sprites } from "./sprites.ts";
import { blaxel } from "./blaxel.ts";
import { browserbase } from "./browserbase.ts";
import { browserless } from "./browserless.ts";
import { steel } from "./steel.ts";
import { anchor } from "./anchor.ts";
import { kernel } from "./kernel.ts";

const ADAPTERS: Record<string, ProviderAdapter> = {
  e2b, daytona, "modal-sandboxes": modal, "vercel-sandbox": vercel, freestyle,
  "fly-io-sprites": sprites, blaxel, browserbase, browserless, steel,
  "anchor-browser": anchor, kernel,
};

export function adapterFor(providerId: string): ProviderAdapter {
  const known = ADAPTERS[providerId];
  if (known) return known;
  const provider = providerById(providerId);
  if (provider?.group === "cli-ssh") return cliSshAdapter(provider);
  return notWiredAdapter(providerId);
}

function notWiredAdapter(providerId: string): ProviderAdapter {
  const name = providerById(providerId)?.name ?? providerId;
  const stop = async (action: string): Promise<never> => {
    throw new Error(`${name}: no public API for ${action} in AKRA yet. Use its dashboard or CLI.`);
  };
  return {
    test: async () => ({ ok: false, tested: false, detail: `${name}: no public API test is wired in AKRA yet.` }),
    start: () => stop("starting a machine"),
    exec: () => stop("running a command"),
    put: () => stop("writing a file"),
    get: () => stop("reading a file"),
    stop: () => stop("stopping a machine"),
  };
}

export type { CloudMachine, CloudTestResult, ExecOutcome, ProviderAdapter } from "./types.ts";
