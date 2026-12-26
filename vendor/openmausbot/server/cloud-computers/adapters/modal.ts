// Modal Sandboxes have no public REST API for create/exec/files. The SDK and
// CLI own them. Every action says so; nothing is faked.
import { notWired, type CloudTestResult, type ProviderAdapter } from "./types.ts";

export const modal: ProviderAdapter = {
  async test(): Promise<CloudTestResult> {
    return {
      ok: false,
      tested: false,
      detail: "Modal has no public REST API for sandboxes. Use the Modal SDK or CLI (modal token set), or its dashboard.",
    };
  },
  async start() { throw notWired("Modal Sandboxes", "starting a sandbox"); },
  async exec() { throw notWired("Modal Sandboxes", "running a command"); },
  async put() { throw notWired("Modal Sandboxes", "writing a file"); },
  async get() { throw notWired("Modal Sandboxes", "reading a file"); },
  async stop() { throw notWired("Modal Sandboxes", "stopping a sandbox"); },
};
