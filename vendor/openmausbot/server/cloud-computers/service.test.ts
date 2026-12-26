import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CloudComputers } from "./service.ts";
import type { CloudMachine, ProviderAdapter } from "./adapters.ts";

/** An in-memory adapter: real method calls, no network. */
function fakeAdapter(): ProviderAdapter & { stopped: boolean } {
  const files = new Map<string, Buffer>();
  let machine: CloudMachine | null = null;
  const adapter = {
    stopped: false,
    async test() { return { ok: true, detail: "fake key accepted", tested: true }; },
    async start() {
      machine = { id: "fake-1", providerId: "e2b", shell: "http", data: {}, createdAt: Date.now() };
      return machine;
    },
    async exec(_key: string, _machine: CloudMachine, command: string) {
      return { code: command === "fail" ? 3 : 0, stdout: `ran ${command}\n`, stderr: "" };
    },
    async put(_key: string, _machine: CloudMachine, path: string, data: Buffer) { files.set(path, data); },
    async get(_key: string, _machine: CloudMachine, path: string) { return files.get(path) ?? Buffer.alloc(0); },
    async stop() { adapter.stopped = true; machine = null; },
  };
  return adapter;
}

function cloudWithFake() {
  const adapter = fakeAdapter();
  const cloud = new CloudComputers(mkdtempSync(join(tmpdir(), "akra-cloud-service-")), () => adapter);
  cloud.saveKey("e2b", "fake-key");
  return { cloud, adapter };
}

describe("CloudComputers service", () => {
  it("runs a command end to end through a started machine", async () => {
    const { cloud } = cloudWithFake();
    expect(cloud.state(cloud.list().find((one) => one.id === "e2b")!).connected).toBe(true);
    expect(cloud.state(cloud.list().find((one) => one.id === "daytona")!).connected).toBe(false);
    const machine = await cloud.start("e2b");
    expect(machine.id).toBe("fake-1");
    const result = await cloud.exec("e2b", "echo hi");
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("ran echo hi");
    expect(cloud.describe("e2b")).toContain("machine fake-1");
  });

  it("writes and reads a file", async () => {
    const { cloud } = cloudWithFake();
    await cloud.start("e2b");
    await cloud.put("e2b", "/tmp/a.txt", Buffer.from("hello file"));
    expect((await cloud.get("e2b", "/tmp/a.txt")).toString()).toBe("hello file");
  });

  it("stops the machine and then refuses commands honestly", async () => {
    const { cloud, adapter } = cloudWithFake();
    await cloud.start("e2b");
    await cloud.stop("e2b");
    expect(adapter.stopped).toBe(true);
    await expect(cloud.exec("e2b", "echo hi")).rejects.toThrow(/no machine is running/);
  });

  it("refuses a provider with no key", async () => {
    const { cloud } = cloudWithFake();
    await expect(cloud.start("daytona")).rejects.toThrow(/connect this provider first/);
    const result = await cloud.test("daytona");
    expect(result.ok).toBe(false);
    expect(result.tested).toBe(false);
  });
});

describe("internal route end to end with a fake adapter", () => {
  it("lists, starts, runs and reads through HTTP", async () => {
    const { createServer } = await import("node:http");
    const { createCloudComputerRoutes } = await import("./routes.ts");
    const { json: sendJson, readBody } = await import("../harness/http.ts");
    const adapter = fakeAdapter();
    const cloud = new CloudComputers(mkdtempSync(join(tmpdir(), "akra-cloud-route-")), () => adapter);
    cloud.saveKey("e2b", "fake-key");
    const route = createCloudComputerRoutes({ cloud });
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      void route({ req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback" } as never, json: sendJson, readBody })
        .then((out) => { if (out === undefined && !res.writableEnded) { res.statusCode = 404; res.end(); } });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as { port: number }).port;
    const call = async (body: unknown) => {
      const answer = await fetch(`http://127.0.0.1:${port}/api/internal/cloud-computers`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return (await answer.json()) as { text: string; isError?: boolean };
    };
    expect((await call({ action: "list" })).text).toContain("Cloud computer providers (41)");
    expect((await call({ action: "start", provider: "e2b" })).text).toContain("machine fake-1");
    const ran = await call({ action: "exec", provider: "e2b", command: "echo hi" });
    expect(ran.text).toContain("ran echo hi");
    expect(ran.isError).toBe(false);
    await new Promise<void>((done) => server.close(() => done()));
  });

  it("gives an honest error when a real provider has no key", async () => {
    const { createCloudComputerRoutes } = await import("./routes.ts");
    const { json: sendJson, readBody } = await import("../harness/http.ts");
    const cloud = new CloudComputers(mkdtempSync(join(tmpdir(), "akra-cloud-route-")));
    const route = createCloudComputerRoutes({ cloud });
    const call = async (body: unknown) => {
      let answered: { text: string; isError?: boolean } = { text: "" };
      const res = { statusCode: 0, headersSent: false, writableEnded: false, setHeader() {}, writeHead() {}, end(raw: string) { answered = JSON.parse(raw); } } as never;
      const req = { method: "POST", on(event: string, fn: (chunk?: Buffer) => void) { if (event === "data") fn(Buffer.from(JSON.stringify(body))); if (event === "end") fn(); return this; }, setEncoding() {} } as never;
      await route({ req, res, url: new URL("http://127.0.0.1/api/internal/cloud-computers"), path: "/api/internal/cloud-computers", method: "POST", auth: { kind: "loopback" } as never, json: sendJson, readBody });
      return answered;
    };
    const started = await call({ action: "start", provider: "e2b" });
    expect(started.isError).toBe(true);
    expect(started.text).toMatch(/connect this provider first/);
    const tested = await call({ action: "test", provider: "e2b" });
    expect(tested.isError).toBe(true);
    expect(tested.text).toMatch(/Not sent:.*save the key/i);
  });

  it("reads Kernel stdout_b64/stderr_b64 and Vercel string exitCode", async () => {
    const realFetch = globalThis.fetch;
    try {
      const { kernel } = await import("./adapters/kernel.ts");
      const { vercel } = await import("./adapters/vercel.ts");
      globalThis.fetch = async (url) => {
        if (String(url).includes("onkernel.com")) {
          return new Response(JSON.stringify({ exit_code: 0, stdout_b64: Buffer.from("ok-kernel").toString("base64"), stderr_b64: Buffer.from("warn").toString("base64") }), { status: 200 });
        }
        return new Response(JSON.stringify({ command: { exitCode: "0" } }) + "\n" + JSON.stringify({ stream: "stdout", data: "ok-vercel" }) + "\n", { status: 200 });
      };
      const kOut = await kernel.exec("k", { id: "s1", providerId: "kernel", shell: "http", data: { session: "s1" }, createdAt: 0 }, "echo hi");
      expect(kOut).toEqual({ code: 0, stdout: "ok-kernel", stderr: "warn" });
      const vOut = await vercel.exec("v", { id: "v1", providerId: "vercel-sandbox", shell: "http", data: { name: "v1", session: "s1" }, createdAt: 0 }, "echo hi");
      expect(vOut).toEqual({ code: 0, stdout: "ok-vercel", stderr: "" });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
