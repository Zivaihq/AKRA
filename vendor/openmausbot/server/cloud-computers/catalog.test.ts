import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLOUD_PROVIDERS, providerById, setupGuide } from "./catalog.ts";
import { adapterFor, CloudKeys } from "./adapters.ts";

describe("cloud provider catalogue", () => {
  it("lists all 41 providers from the table with unique ids", () => {
    expect(CLOUD_PROVIDERS).toHaveLength(41);
    expect(new Set(CLOUD_PROVIDERS.map((one) => one.id)).size).toBe(41);
  });

  it("keeps every provider's offer, links and card flag", () => {
    for (const provider of CLOUD_PROVIDERS) {
      expect(provider.name.length).toBeGreaterThan(0);
      expect(provider.offer.length).toBeGreaterThan(0);
      expect(provider.pricing).toMatch(/^https:\/\//);
      expect(provider.docs).toMatch(/^https:\/\//);
      expect(typeof provider.cardRequired).toBe("boolean");
    }
  });

  it("puts the plain VM providers in the CLI + SSH group and the browsers in their own group", () => {
    expect(providerById("aws")?.group).toBe("cli-ssh");
    expect(providerById("digitalocean")?.group).toBe("cli-ssh");
    expect(providerById("browserless")?.group).toBe("browser");
    expect(providerById("e2b")?.group).toBe("sandbox");
    expect(providerById("fly-io-sprites")?.group).toBe("sandbox");
    expect(providerById("fly-io-sprites")?.access).toBe("API key");
  });

  it("gives every provider a numbered plain-word guide", () => {
    for (const provider of CLOUD_PROVIDERS) {
      const guide = setupGuide(provider);
      expect(guide.length).toBeGreaterThanOrEqual(4);
      expect(guide.join(" ")).not.toMatch(/undefined/);
      expect(guide[0]).toContain(provider.docs);
    }
  });

  it("builds an adapter for every provider", () => {
    for (const provider of CLOUD_PROVIDERS) {
      expect(typeof adapterFor(provider.id).test).toBe("function");
    }
  });
});

describe("cloud key storage", () => {
  it("stores keys in a private file and only shows a mask", () => {
    const dir = mkdtempSync(join(tmpdir(), "akra-cloud-keys-"));
    const keys = new CloudKeys(dir);
    keys.set("e2b", "e2b_secret_value_123");
    expect(keys.has("e2b")).toBe(true);
    expect(keys.get("e2b")).toBe("e2b_secret_value_123");
    expect(keys.masked("e2b")).toBe("e2b…23");
    expect(statSync(join(dir, "cloud-computers", "keys.json")).mode & 0o777).toBe(0o600);
    keys.set("e2b", "");
    expect(keys.has("e2b")).toBe(false);
  });
});
