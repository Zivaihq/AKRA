// Git worktrees and checkpoints for coding-agent sessions. Every call runs the
// git binary directly and reports git's own error text.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run("git", ["-C", cwd, ...args], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
    return { stdout: String(stdout), stderr: String(stderr) };
  } catch (cause) {
    const error = cause as { stderr?: string; message?: string };
    throw new Error((error.stderr || error.message || "git failed").trim());
  }
}

function requireExistingDir(dir: string, what: string): string {
  const resolved = path.resolve(dir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) throw new Error(`${what} is not an existing folder: ${resolved}`);
  return resolved;
}

export async function isGitRepository(repo: string): Promise<boolean> {
  try {
    const { stdout } = await git(requireExistingDir(repo, "The folder"), ["rev-parse", "--is-inside-work-tree"]);
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

export interface WorktreeInfo { path: string; head?: string; branch?: string }

export async function listWorktrees(repo: string): Promise<WorktreeInfo[]> {
  const root = requireExistingDir(repo, "The repository");
  const { stdout } = await git(root, ["worktree", "list", "--porcelain"]);
  const out: WorktreeInfo[] = [];
  let current: WorktreeInfo | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) {
      if (current) out.push(current);
      const listed = line.slice("worktree ".length);
      let resolved = listed;
      try {
        resolved = fs.realpathSync(listed);
      } catch {
        resolved = listed;
      }
      current = { path: resolved };
    } else if (current && line.startsWith("HEAD ")) {
      current.head = line.slice("HEAD ".length);
    } else if (current && line.startsWith("branch ")) {
      current.branch = line.slice("branch ".length).replace(/^refs\/heads\//, "");
    }
  }
  if (current) out.push(current);
  return out;
}

export async function createWorktree(input: { repo: string; path: string; branch?: string; ref?: string }): Promise<WorktreeInfo> {
  const root = requireExistingDir(input.repo, "The repository");
  if (!input.path || !input.path.trim()) throw new Error("A folder path for the new worktree is needed.");
  const target = path.resolve(root, input.path.trim());
  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) throw new Error(`The worktree folder is not empty: ${target}`);
  const args = ["worktree", "add"];
  if (input.branch?.trim()) args.push("-b", input.branch.trim());
  args.push(target, input.ref?.trim() || "HEAD");
  await git(root, args);
  let resolved = target;
  try {
    resolved = fs.realpathSync(target);
  } catch {
    resolved = target;
  }
  return { path: resolved, ...(input.branch?.trim() ? { branch: input.branch.trim() } : {}) };
}

export async function removeWorktree(input: { repo: string; path: string; force?: boolean }): Promise<void> {
  const root = requireExistingDir(input.repo, "The repository");
  if (!input.path || !input.path.trim()) throw new Error("A worktree path is needed.");
  let target = path.resolve(root, input.path.trim());
  try {
    target = fs.realpathSync(target);
  } catch {
    // git still reports the missing worktree itself.
  }
  await git(root, ["worktree", "remove", ...(input.force ? ["--force"] : []), target]);
}

export interface CheckpointInfo { ref: string; message: string; createdAt: string }

/** Save the working tree and index as a stash commit without touching the
 * worktree. A clean tree has nothing to save, so that is reported as an error. */
export async function createCheckpoint(input: { repo: string; message?: string }): Promise<CheckpointInfo> {
  const root = requireExistingDir(input.repo, "The repository");
  const message = input.message?.trim() || `AKRA checkpoint ${new Date().toISOString()}`;
  const created = await git(root, ["stash", "create", message]);
  const ref = created.stdout.trim();
  if (!ref) throw new Error("There are no uncommitted changes to checkpoint.");
  await git(root, ["stash", "store", "-m", message, ref]);
  return { ref, message, createdAt: new Date().toISOString() };
}

export async function applyCheckpoint(input: { repo: string; ref: string }): Promise<{ ref: string; applied: boolean }> {
  const root = requireExistingDir(input.repo, "The repository");
  if (!input.ref || !input.ref.trim()) throw new Error("A checkpoint ref is needed.");
  try {
    await git(root, ["stash", "apply", input.ref.trim()]);
    return { ref: input.ref.trim(), applied: true };
  } catch (cause) {
    const error = cause as { message?: string };
    if ((error.message ?? "").includes("would be overwritten")) {
      throw new Error(`${error.message} Commit or stash current changes first.`);
    }
    throw error;
  }
}
