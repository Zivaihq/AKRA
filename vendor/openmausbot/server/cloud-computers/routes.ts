// Cloud Computers API. Every call here is real: a failed provider answer is
// shown as a failure, never as a success.

import { CLOUD_PROVIDERS, providerById, setupGuide } from "./catalog.ts";
import { adapterFor, CloudKeys, type CloudMachine } from "./adapters.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";

interface Tested {
  providerId: string;
  ok: boolean;
  detail: string;
  tested: boolean;
  at: number;
}

export function createCloudComputerRoutes(deps: { dataDir: string }): RouteHandler {
  const keys = new CloudKeys(deps.dataDir);
  const machines = new Map<string, CloudMachine>();
  const results = new Map<string, Tested>();

  const state = (providerId: string) => {
    const provider = providerById(providerId);
    if (!provider) return null;
    const last = results.get(providerId);
    return {
      ...provider,
      connected: keys.has(providerId),
      masked: keys.masked(providerId),
      guide: setupGuide(provider),
      lastTest: last ?? null,
      tested: Boolean(last?.tested && last.ok),
      machine: machines.get(providerId) ?? null,
    };
  };

  return async ({ method, path, req, res, json, readBody }) => {
    if (!path.startsWith("/api/cloud-computers")) return PASS;
    if (method === "GET" && path === "/api/cloud-computers") {
      json(res, 200, { providers: CLOUD_PROVIDERS.map((one) => state(one.id)) });
      return;
    }

    const route = path.slice("/api/cloud-computers/".length);
    const body = method === "POST" ? ((await readBody(req)) as Record<string, unknown> | null) : null;
    if (method === "POST" && (!body || typeof body !== "object" || Array.isArray(body))) {
      json(res, 400, { error: "A JSON body is needed." });
      return;
    }
    const fields = (body ?? {}) as Record<string, unknown>;
    const id = String(fields.id ?? "");
    const provider = providerById(id);
    if (method === "POST" && route !== "key" && !provider) {
      json(res, 404, { error: "Unknown provider." });
      return;
    }

    if (method === "POST" && route === "key") {
      if (!provider) {
        json(res, 404, { error: "Unknown provider." });
        return;
      }
      keys.set(id, String(fields.key ?? ""));
      json(res, 200, { ok: true, provider: state(id) });
      return;
    }

    if (method === "POST" && route === "test") {
      const key = keys.get(id);
      if (!key) {
        json(res, 200, { ok: false, detail: "Save the key or credential first.", tested: false });
        return;
      }
      const outcome = await adapterFor(provider!).test(key);
      results.set(id, { providerId: id, ...outcome, at: Date.now() });
      json(res, 200, { ...outcome, provider: state(id) });
      return;
    }

    if (method === "POST" && route === "start") {
      const key = keys.get(id);
      if (!key) {
        json(res, 400, { error: "Connect this provider first." });
        return;
      }
      try {
        const machine = await adapterFor(provider!).start(key, provider!);
        if (machine.shell === "ssh" && typeof fields.ssh === "string") machine.ssh = fields.ssh;
        machines.set(id, machine);
        json(res, 200, { ok: true, machine });
      } catch (error) {
        json(res, 400, { error: (error as Error).message });
      }
      return;
    }

    if (method === "POST" && route === "exec") {
      const machine = machines.get(id);
      if (!machine) {
        json(res, 400, { error: "Start a machine first." });
        return;
      }
      try {
        json(res, 200, await adapterFor(provider!).exec(machine, String(fields.command ?? "")));
      } catch (error) {
        json(res, 400, { error: (error as Error).message });
      }
      return;
    }

    if (method === "POST" && (route === "put" || route === "get")) {
      const machine = machines.get(id);
      if (!machine) {
        json(res, 400, { error: "Start a machine first." });
        return;
      }
      const target = String(fields.path ?? "");
      try {
        const adapter = adapterFor(provider!);
        if (route === "put") {
          await adapter.put(machine, target, Buffer.from(String(fields.contentBase64 ?? ""), "base64"));
          json(res, 200, { ok: true });
        } else {
          const data = await adapter.get(machine, target);
          json(res, 200, { contentBase64: data.toString("base64") });
        }
      } catch (error) {
        json(res, 400, { error: (error as Error).message });
      }
      return;
    }

    if (method === "POST" && route === "stop") {
      const machine = machines.get(id);
      if (!machine) {
        json(res, 400, { error: "No machine is running for this provider." });
        return;
      }
      await adapterFor(provider!).stop(machine);
      machines.delete(id);
      json(res, 200, { ok: true });
      return;
    }

    if (method === "GET" && route === "status") {
      json(res, 200, { providers: CLOUD_PROVIDERS.map((one) => state(one.id)) });
      return;
    }

    json(res, 404, { error: "Unknown cloud computer route." });
  };
}
