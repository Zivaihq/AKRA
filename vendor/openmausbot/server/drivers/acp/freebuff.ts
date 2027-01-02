// Freebuff over ACP. Freebuff 0.2.39 has no ACP mode of its own (upstream issue #319), and its free
// mode refuses third-party API clients. The bundled freebuff-acp bridge (MIT, nikiz8485/freebuff-acp)
// speaks ACP v1 on stdio and drives the official `freebuff` CLI in a pseudo-terminal, using the
// person's normal CLI sign-in. Freebuff's model picker is driven by Freebuff itself, so the row
// exposes its documented default model and starts every turn through the same ACP path as the
// other agents.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ModelCatalog } from "../../contracts.ts";
import { userHome } from "../../env-path.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";

const AGENT_DEFAULT = { id: "freebuff-default", label: "Freebuff default (DeepSeek V4.1 Flash)" };
const MODELS: ModelCatalog = { default: AGENT_DEFAULT.id, options: [AGENT_DEFAULT] };
const SIGN_IN = "freebuff login";
const LOGIN_NOTE = `Freebuff is not signed in. Run ${SIGN_IN} in a terminal, then check again.`;

/** The bundled bridge entry: packaged under dist-server/freebuff-acp, or beside this source file in dev. */
export function freebuffBridgeCli(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const packaged = join(here, "freebuff-acp", "src", "cli.mjs");
  if (existsSync(packaged)) return packaged;
  return join(here, "freebuff-bridge", "src", "cli.mjs");
}

export function freebuffConfigDir(env: Record<string, string | undefined>): string {
  return env.FREEBUFF_ACP_CONFIG_DIR?.trim() || join(userHome(env), ".config", "manicode");
}

/** `freebuff login` writes the signed-in account to <config dir>/credentials.json. */
export function freebuffSignedIn(env: Record<string, string | undefined>): boolean {
  try {
    const stored = JSON.parse(readFileSync(join(freebuffConfigDir(env), "credentials.json"), "utf8")) as {
      default?: { id?: unknown; email?: unknown; name?: unknown } | null;
    } | null;
    const account = stored?.default;
    return Boolean(account && (account.email || account.id || account.name));
  } catch {
    return false;
  }
}

const SUPPORT: AcpSupport = {
  driverKind: "freebuffAgent",
  displayName: "Freebuff",
  access: "custom",
  models: MODELS,
  defaultCli: process.env.FREEBUFF_ACP_CLI?.trim() || freebuffBridgeCli(),
  nativeSource: "freebuff.acp",
  loginNote: LOGIN_NOTE,
  install: {
    command: {
      darwin: "npm install -g freebuff",
      linux: "npm install -g freebuff",
      win32: "npm install -g freebuff",
    },
    needsNode: true,
    docsUrl: "https://freebuff.com",
    signInCommand: SIGN_IN,
  },
  // The bridge takes no CLI arguments; it drives the official `freebuff` CLI (FREEBUFF_ACP_BIN overrides it).
  spawnArgs: () => [],
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: (env) => freebuffSignedIn(env),
  buildPromptText: (turn) => (turn.system ? `${turn.system}\n\n${turn.text}` : turn.text),
};

export const FreebuffDriver = createAcpDriver(SUPPORT);
