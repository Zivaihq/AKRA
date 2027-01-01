// ACP session management: list, sign-out and delete this agent's own sessions
// on disk. Every coding agent stores its session folder in a known place;
// reading those files is enough for the settings panel. Delete moves the
// file into an AKRA trash folder under the agent's data dir so a one-shot
// mistake stays reversible. Sign-out clears the agent's own credential file
// when it has one (Claude credentials, Codex auth.json, kiro session metadata)
// and otherwise is a no-op that still updates the row.

import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import type { AcpSessionRow } from "./provider.ts";

/** One known place an agent stores its sessions and credentials. */
interface AgentStore {
  /** Session folder (one JSON file per session, or sub-folders). */
  sessions: (home: string) => string;
  /** Path to a session file inside `sessions` for the given id. */
  sessionPath?: (sessions: string, sessionId: string) => string | null;
  /** Credential file to clear on sign-out. May be undefined (no key to drop). */
  credentials?: (home: string) => string;
}

const STORE_BY_DRIVER: Record<string, AgentStore> = {
  // Claude Code: ~/.claude/projects/<workdir>/<sessionId>.jsonl
  claudeAgent: {
    sessions: (h) => join(h, ".claude", "projects"),
    sessionPath: (dir, id) => {
      const safe = id.replace(/[^A-Za-z0-9._-]/g, "_");
      const candidate = join(dir, safe + ".jsonl");
      return existsSync(candidate) ? candidate : null;
    },
    credentials: (h) => join(h, ".claude", ".credentials.json"),
  },
  // Codex CLI: ~/.codex/sessions/YYYY/MM/DD/rollout-<...>.jsonl. The folder name starts with "rollout-".
  codex: {
    sessions: (h) => join(h, ".codex", "sessions"),
    sessionPath: () => null, // multi-level; we list via dir, delete via id match.
    credentials: (h) => join(h, ".codex", "auth.json"),
  },
  // OpenCode: ~/.config/opencode/storage/sessions/<sessionId>/*.db; the db folder carries the id.
  opencodeGo: {
    sessions: (h) => join(h, ".config", "opencode", "storage", "session"),
    credentials: (h) => join(h, ".config", "opencode", "auth.json"),
  },
  // Kiro CLI: ~/.kiro/sessions/<id>.json
  kiroAgent: {
    sessions: (h) => join(h, ".kiro", "sessions"),
    credentials: (h) => join(h, ".kiro", "credentials.json"),
  },
  // Antigravity: ~/.gemini/antigravity/sessions/<id>/
  antigravityAgent: {
    sessions: (h) => join(h, ".gemini", "antigravity", "sessions"),
  },
  // Grok Build: ~/.cursor/sessions/<id>.jsonl
  grokBuild: {
    sessions: (h) => join(h, ".cursor", "sessions"),
  },
};

/** Read every session this driver has on disk. Safe-by-default: no throws. */
export async function listAcpSessionsForDriver(driverKind: string, home = homedir()): Promise<AcpSessionRow[]> {
  const { stat } = await import("node:fs/promises");
  const store = STORE_BY_DRIVER[driverKind];
  if (!store) return [];
  const sessionsRoot = store.sessions(home);
  if (!existsSync(sessionsRoot)) return [];
  const rows: AcpSessionRow[] = [];
  try {
    for await (const entry of walk(sessionsRoot, driverKind)) {
      try {
        const info = await stat(entry.path).catch(() => null);
        rows.push({
          sessionId: entry.id,
          title: entry.title,
          cwd: entry.cwd,
          updatedAt: info ? info.mtimeMs : undefined,
          provider: driverKind,
        });
      } catch {
        // a single unreadable entry does not hide the rest
      }
    }
  } catch {
    return rows;
  }
  return rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

async function* walk(root: string, driverKind: string): AsyncIterable<{ id: string; path: string; title?: string; cwd?: string }> {
  const { readdir, stat } = await import("node:fs/promises");
  const seen = new Set<string>();
  // One level deep is enough: every known store keeps sessions in its root or one sub-folder in.
  let entries: string[] = [];
  try { entries = await readdir(root); } catch { return; }
  for (const name of entries) {
    const path = join(root, name);
    let info;
    try { info = await stat(path); } catch { continue; }
    if (info.isDirectory()) {
      if (name === ".akra-trash") continue;
      if (driverKind === "opencodeGo") {
        // storage/session/<id>/<files>: the folder is the session.
        if (!seen.has(name)) { seen.add(name); yield { id: name, path, title: name }; }
        continue;
      }
      let nested: string[] = [];
      try { nested = await readdir(path); } catch { continue; }
      for (const nestedName of nested) {
        const id = sessionIdFromFile(nestedName, driverKind);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        yield { id, path: join(path, nestedName), title: nestedName };
      }
    } else if (info.isFile()) {
      const id = sessionIdFromFile(name, driverKind);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      yield { id, path, title: name };
    }
  }
}

function sessionIdFromFile(name: string, driverKind: string): string | null {
  if (driverKind === "claudeAgent") return name.endsWith(".jsonl") ? name.slice(0, -6) : null;
  if (driverKind === "kiroAgent") return name.endsWith(".json") ? name.slice(0, -5) : null;
  if (driverKind === "grokBuild") return name.endsWith(".jsonl") ? name.slice(0, -6) : null;
  if (driverKind === "codex") return name.startsWith("rollout-") && name.endsWith(".jsonl") ? name.slice(7, -6) : null;
  if (driverKind === "antigravityAgent") return name.endsWith(".db") ? name.slice(0, -3) : null;
  return null;
}

/** Move the session file(s) into <root>/.akra-trash/<iso>/<id>; reversible by the person. */
export async function deleteAcpSessionForDriver(driverKind: string, sessionId: string, home = homedir()): Promise<void> {
  const store = STORE_BY_DRIVER[driverKind];
  if (!store) throw new Error(`No ACP session store for ${driverKind}.`);
  const root = store.sessions(home);
  if (!existsSync(root)) throw new Error("This agent has no local sessions folder yet.");
  const trashRoot = join(root, ".akra-trash", new Date().toISOString().slice(0, 10));
  await mkdir(trashRoot, { recursive: true });
  let moved = 0;
  for await (const entry of walk(root, driverKind)) {
    if (entry.id !== sessionId) continue;
    const target = join(trashRoot, entry.id + "-" + Math.random().toString(36).slice(2, 8));
    try { await rename(entry.path, target); moved += 1; } catch { /* keep going */ }
  }
  if (!moved) throw new Error(`Session "${sessionId}" not found.`);
}

/** Clear the agent's own credentials file when one is present. */
export async function logoutAcpSessionForDriver(driverKind: string, _sessionId: string, home = homedir()): Promise<void> {
  const store = STORE_BY_DRIVER[driverKind];
  if (!store?.credentials) return; // no key to drop; a no-op keeps the row consistent
  const path = store.credentials(home);
  if (!existsSync(path)) return;
  try { await writeFile(path, "{}", { mode: 0o600 }); } catch { /* leave alone if not writable */ }
}

/** Build the runtime hooks for a driver kind. Returns undefined when this driver has no local session store. */
export function acpSessionHooksForDriver(driverKind: string): {
  listAcpSessions: () => Promise<readonly AcpSessionRow[]>;
  logoutAcpSession: (sessionId: string) => Promise<void>;
  deleteAcpSession: (sessionId: string) => Promise<void>;
} | undefined {
  if (!STORE_BY_DRIVER[driverKind]) return undefined;
  return {
    listAcpSessions: () => listAcpSessionsForDriver(driverKind),
    logoutAcpSession: (sessionId: string) => logoutAcpSessionForDriver(driverKind, sessionId),
    deleteAcpSession: (sessionId: string) => deleteAcpSessionForDriver(driverKind, sessionId),
  };
}
