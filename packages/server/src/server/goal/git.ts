import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trim();
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    const out = await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
    return out === "true";
  } catch {
    return false;
  }
}

export async function headSha(cwd: string): Promise<string | undefined> {
  try {
    const sha = await git(cwd, ["rev-parse", "HEAD"]);
    return sha || undefined;
  } catch {
    return undefined;
  }
}

export async function currentBranch(cwd: string): Promise<string | undefined> {
  try {
    const name = await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
    return name && name !== "HEAD" ? name : undefined;
  } catch {
    return undefined;
  }
}

export async function hasChanges(cwd: string): Promise<boolean> {
  try {
    const out = await git(cwd, ["status", "--porcelain"]);
    return out.length > 0;
  } catch {
    return false;
  }
}

export async function diffStatBetween(
  cwd: string,
  fromRef: string,
  toRef = "HEAD",
): Promise<string> {
  try {
    return await git(cwd, ["diff", "--stat", `${fromRef}..${toRef}`]);
  } catch {
    return "";
  }
}

export async function diffWorkingStat(cwd: string): Promise<string> {
  try {
    const staged = await git(cwd, ["diff", "--stat", "--cached"]);
    const unstaged = await git(cwd, ["diff", "--stat"]);
    const untracked = await git(cwd, ["ls-files", "--others", "--exclude-standard"]);
    return [staged, unstaged, untracked ? `Untracked:\n${untracked}` : ""]
      .filter(Boolean)
      .join("\n")
      .trim();
  } catch {
    return "";
  }
}

export async function diffExcerpt(
  cwd: string,
  baseSha?: string,
  maxChars = 12_000,
): Promise<string> {
  try {
    const raw = baseSha ? await git(cwd, ["diff", baseSha]) : await git(cwd, ["diff", "HEAD"]);
    if (raw.length <= maxChars) return raw;
    return `${raw.slice(0, maxChars)}\n... [diff truncated at ${maxChars} chars]`;
  } catch {
    return "";
  }
}

export async function createGoalWorktree(options: {
  repoCwd: string;
  worktreeDir: string;
  branchName: string;
  baseRef?: string;
}): Promise<{ baseSha: string }> {
  const ref = options.baseRef?.trim() || "HEAD";
  const baseSha = await git(options.repoCwd, ["rev-parse", ref]);
  await git(options.repoCwd, [
    "worktree",
    "add",
    "-B",
    options.branchName,
    options.worktreeDir,
    baseSha,
  ]);
  return { baseSha };
}

export async function removeGoalWorktree(repoCwd: string, worktreeDir: string): Promise<void> {
  try {
    await git(repoCwd, ["worktree", "remove", "--force", worktreeDir]);
  } catch {
    await rm(worktreeDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function commitSnapshot(
  cwd: string,
  message: string,
): Promise<{ committed: boolean; sha?: string }> {
  if (!(await hasChanges(cwd))) {
    return { committed: false, sha: await headSha(cwd) };
  }
  await git(cwd, ["add", "-A"]);
  if (!(await hasChanges(cwd))) {
    return { committed: false, sha: await headSha(cwd) };
  }
  await git(cwd, ["commit", "--no-verify", "-m", message]);
  return { committed: true, sha: await headSha(cwd) };
}

export async function createFinalBranch(options: {
  repoCwd: string;
  workDir: string;
  branchName: string;
}): Promise<{ branch: string; commitSha: string }> {
  const sanitized = options.branchName
    .trim()
    .replace(/[^a-zA-Z0-9._/-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!sanitized) {
    throw new Error("Branch name cannot be empty");
  }
  if (await hasChanges(options.workDir)) {
    await commitSnapshot(options.workDir, `goal: finalize snapshot on ${sanitized}`);
  }
  const sha = await headSha(options.workDir);
  if (!sha) {
    throw new Error("No commits exist in the goal workspace to finalize");
  }
  await git(options.repoCwd, ["branch", "-f", sanitized, sha]);
  return { branch: sanitized, commitSha: sha };
}
