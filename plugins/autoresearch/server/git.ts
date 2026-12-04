import { execFile } from "node:child_process";
import { chmod, cp, mkdir, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Runs git and returns trimmed stdout. A non-zero exit throws with git's own message. */
export async function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  try {
    const { stdout } = await run("git", args, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (error) {
    const failure = error as { stderr?: string; message: string };
    throw new Error(`git ${args.join(" ")} failed: ${(failure.stderr || failure.message).trim()}`, {
      cause: error,
    });
  }
}

/** True when git exits 0; a non-zero exit is the answer, not an error. */
export async function gitSucceeds(cwd: string, args: string[]): Promise<boolean> {
  try {
    await run("git", args, { cwd });
    return true;
  } catch (error) {
    if (typeof (error as { code?: unknown }).code === "number") return false;
    throw error;
  }
}

export async function repoRootOf(directory: string): Promise<string> {
  return git(directory, ["rev-parse", "--show-toplevel"]);
}

export async function resolveCommit(repoRoot: string, ref: string): Promise<string> {
  if (ref === "WORKTREE") {
    // Creates a dangling commit object capturing current working-tree edits (tracked) without modifying HEAD or index.
    const stashed = await git(repoRoot, ["stash", "create"]);
    if (stashed) return stashed;
    return git(repoRoot, ["rev-parse", "--verify", "HEAD^{commit}"]);
  }
  return git(repoRoot, ["rev-parse", "--verify", `${ref}^{commit}`]);
}

export async function headOf(cwd: string): Promise<string> {
  return git(cwd, ["rev-parse", "HEAD"]);
}

export async function trackedStatus(cwd: string): Promise<string> {
  return git(cwd, ["status", "--porcelain", "--untracked-files=no"]);
}

export async function changedPaths(cwd: string, from: string, to: string): Promise<string[]> {
  const output = await git(cwd, ["diff", "--name-only", "-z", from, to]);
  return output.split("\0").filter(Boolean);
}

export function normalizeRepoPath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/** The first of `changed` that equals or sits under one of `prefixes`. */
export function firstUnderPrefix(changed: string[], prefixes: string[]): string | null {
  const normalized = prefixes.map(normalizeRepoPath);
  for (const file of changed) {
    for (const prefix of normalized) {
      if (file === prefix || file.startsWith(`${prefix}/`)) return file;
    }
  }
  return null;
}

/**
 * Writes `paths` (files or folders) into `destination`. Prefers blobs from commit `sha` so
 * baseline runs stay reproducible, and falls back to copying directly from `repoRoot` when a
 * newly created evaluator file has not been committed onto the user's git branch yet.
 */
export async function exportFromCommit(
  repoRoot: string,
  sha: string,
  paths: string[],
  destination: string,
): Promise<void> {
  await mkdir(destination, { recursive: true });
  for (const requested of paths.map(normalizeRepoPath)) {
    const listing = await git(repoRoot, ["ls-tree", "-r", "-z", sha, "--", requested]);
    const entries = listing.split("\0").filter(Boolean);
    if (entries.length === 0) {
      const worktreePath = path.join(repoRoot, requested);
      try {
        await stat(worktreePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new Error(
            `"${requested}" is neither in commit ${sha.slice(0, 10)} nor in ${repoRoot}`,
            { cause: error },
          );
        }
        throw error;
      }
      const target = path.join(destination, requested);
      await mkdir(path.dirname(target), { recursive: true });
      await cp(worktreePath, target, { recursive: true });
      continue;
    }
    for (const entry of entries) {
      const tab = entry.indexOf("\t");
      const [mode, type, object] = entry.slice(0, tab).split(" ");
      const file = entry.slice(tab + 1);
      if (type !== "blob") throw new Error(`"${file}" is a ${type}; only plain files are copied`);
      const { stdout } = await run("git", ["cat-file", "blob", object!], {
        cwd: repoRoot,
        encoding: "buffer",
        maxBuffer: 256 * 1024 * 1024,
      });
      const target = path.join(destination, file);
      await mkdir(path.dirname(target), { recursive: true });
      if (mode === "120000") {
        await symlink(stdout.toString("utf8"), target);
        continue;
      }
      await writeFile(target, stdout);
      if (mode === "100755") await chmod(target, 0o755);
    }
  }
}

const PATCH_LIMIT = 64 * 1024;

export interface CommitDiff {
  files: { path: string; added: number; removed: number }[];
  patch: string;
  truncated: boolean;
}

/** `git diff --numstat from to` plus the patch cut at 64 KB. Binary files count as 0 and 0. */
export async function diffBetween(cwd: string, from: string, to: string): Promise<CommitDiff> {
  const numstat = await git(cwd, ["diff", "--numstat", "--no-renames", "-z", from, to]);
  const files = numstat
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [added, removed, ...rest] = entry.split("\t");
      return { path: rest.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 };
    });
  let output: Buffer;
  try {
    const { stdout } = await run("git", ["diff", "--no-color", "--no-renames", from, to], {
      cwd,
      encoding: "buffer",
      maxBuffer: PATCH_LIMIT * 2,
    });
    output = stdout;
  } catch (error) {
    const failure = error as { code?: string; stdout?: Buffer; stderr?: Buffer; message: string };
    // Past the buffer, git is killed and the start of the patch is all that is shown.
    if (failure.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" || !failure.stdout) {
      throw new Error(`git diff failed: ${(failure.stderr ?? failure.message).toString().trim()}`, {
        cause: error,
      });
    }
    output = Buffer.from(failure.stdout);
  }
  const truncated = output.length > PATCH_LIMIT;
  return { files, patch: output.subarray(0, PATCH_LIMIT).toString("utf8"), truncated };
}
