// Cloud Computers API for the Settings page and for the bot's own tool.
// Every call is real: a failed provider answer is shown as a failure.

import { PASS, type RouteHandler } from "../routes/pass.ts";
import type { CloudComputers } from "./service.ts";

const INTERNAL = "/api/internal/cloud-computers";

export function createCloudComputerRoutes(deps: { cloud: CloudComputers }): RouteHandler {
  const { cloud } = deps;

  return async ({ method, path, req, res, json, readBody }) => {
    if (path === INTERNAL && method === "POST") {
      const body = (await readBody(req)) as Record<string, unknown> | null;
      if (!body || typeof body !== "object") {
        json(res, 400, { text: "A JSON body is needed." });
        return;
      }
      const action = String(body.action ?? "");
      const provider = String(body.provider ?? "");
      try {
        if (action === "list") {
          const rows = cloud.list().map((one) => `${one.id}\t${one.name}\t${one.group}\t${one.connected ? `connected ${one.masked}` : "not connected"}\t${one.tested ? "tested" : "not tested"}`);
          json(res, 200, { text: `Cloud computer providers (${rows.length}):\n${rows.join("\n")}\nUse the id in the first column as provider.` });
          return;
        }
        if (!provider) {
          json(res, 400, { text: "provider is needed. Call list first to get ids." });
          return;
        }
        if (action === "status") {
          json(res, 200, { text: cloud.describe(provider) });
          return;
        }
        if (action === "test") {
          const result = await cloud.test(provider);
          json(res, 200, { text: `${result.ok ? "Worked" : result.tested ? "Failed" : "Not sent"}: ${result.detail}`, isError: !result.ok });
          return;
        }
        if (action === "start") {
          const machine = await cloud.start(provider, typeof body.ssh === "string" ? body.ssh : undefined);
          json(res, 200, { text: `Started ${provider}: machine ${machine.id} (${machine.shell === "none" ? "browser only" : machine.shell}).` });
          return;
        }
        if (action === "exec") {
          const command = String(body.command ?? "").trim();
          if (!command) {
            json(res, 400, { text: "command is needed." });
            return;
          }
          const result = await cloud.exec(provider, command);
          const text = `exit ${result.code}\n${result.stdout.slice(-4000)}${result.stderr ? `\n[stderr]\n${result.stderr.slice(-2000)}` : ""}`;
          json(res, 200, { text, isError: result.code !== 0 });
          return;
        }
        if (action === "read_file") {
          const target = String(body.path ?? "").trim();
          if (!target) {
            json(res, 400, { text: "path is needed." });
            return;
          }
          const data = await cloud.get(provider, target);
          const text = data.length > 8000 ? data.subarray(0, 8000).toString("utf8") : data.toString("utf8");
          json(res, 200, { text: text.length ? text : `The file ${target} is empty.`, truncated: data.length > 8000 });
          return;
        }
        if (action === "stop") {
          await cloud.stop(provider);
          json(res, 200, { text: `Stopped ${provider}.` });
          return;
        }
        json(res, 400, { text: `Unknown action "${action}". Use list, status, test, start, exec, read_file or stop.` });
      } catch (error) {
        json(res, 400, { text: (error as Error).message, isError: true });
      }
      return;
    }

    if (!path.startsWith("/api/cloud-computers")) return PASS;

    if (method === "GET" && path === "/api/cloud-computers") {
      json(res, 200, { providers: cloud.list() });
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
    const known = cloud.list().some((one) => one.id === id);
    if (method === "POST" && route !== "key" && !known) {
      json(res, 404, { error: "Unknown provider." });
      return;
    }

    if (method === "POST" && route === "key") {
      if (!known) {
        json(res, 404, { error: "Unknown provider." });
        return;
      }
      cloud.saveKey(id, String(fields.key ?? ""));
      json(res, 200, { ok: true, provider: cloud.list().find((one) => one.id === id) });
      return;
    }

    if (method === "POST" && route === "test") {
      const result = await cloud.test(id);
      json(res, 200, { ...result, provider: cloud.list().find((one) => one.id === id) });
      return;
    }

    try {
      if (method === "POST" && route === "start") {
        const machine = await cloud.start(id, typeof fields.ssh === "string" ? fields.ssh : undefined);
        json(res, 200, { ok: true, machine });
        return;
      }
      if (method === "POST" && route === "exec") {
        json(res, 200, await cloud.exec(id, String(fields.command ?? "")));
        return;
      }
      if (method === "POST" && (route === "put" || route === "get")) {
        const target = String(fields.path ?? "");
        if (route === "put") {
          await cloud.put(id, target, Buffer.from(String(fields.contentBase64 ?? ""), "base64"));
          json(res, 200, { ok: true });
        } else {
          const data = await cloud.get(id, target);
          json(res, 200, { contentBase64: data.toString("base64") });
        }
        return;
      }
      if (method === "POST" && route === "stop") {
        await cloud.stop(id);
        json(res, 200, { ok: true });
        return;
      }
    } catch (error) {
      json(res, 400, { error: (error as Error).message });
      return;
    }

    if (method === "GET" && route === "status") {
      json(res, 200, { providers: cloud.list() });
      return;
    }

    json(res, 404, { error: "Unknown cloud computer route." });
  };
}
