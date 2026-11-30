import { execFile } from "node:child_process";
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises";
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
 * Writes `paths` (files or folders) as they are in commit `sha` under `destination`. Reads blobs
 * straight from git, so nothing in the user's working tree leaks in. Fails on a path the commit
 * does not contain.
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
      throw new Error(`"${requested}" is not in commit ${sha.slice(0, 10)}`);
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
