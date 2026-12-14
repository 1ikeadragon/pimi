import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import type { AgentSlashCommand } from "./agent-sdk-types.js";

/** How long cached slash commands are served without a background refresh. */
const FRESH_MS = 15_000;

/**
 * Directories whose contents decide a provider's slash commands and skills. We stat both the
 * directory itself and direct child `SKILL.md` / `.md` entries so adding, renaming, or editing
 * a skill file inside an existing subfolder immediately invalidates the cache.
 */
const COMMAND_DIRS = [
  ".claude/commands",
  ".claude/skills",
  ".codex/prompts",
  ".codex/skills",
  ".agents/skills",
  ".opencode/command",
  ".opencode/skills",
  ".gemini/skills",
  ".pi/agent/skills",
];

async function safeMtime(targetPath: string): Promise<number> {
  try {
    return (await stat(targetPath)).mtimeMs;
  } catch {
    return 0;
  }
}

async function fingerprintDir(dirPath: string): Promise<string> {
  const dirMtime = await safeMtime(dirPath);
  if (!dirMtime) return "0";
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch {
    return String(dirMtime);
  }
  const childParts = await Promise.all(
    entries
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(async (entry) => {
        const entryPath = path.join(dirPath, entry.name);
        if (entry.isDirectory() || entry.isSymbolicLink()) {
          const [subMtime, skillMtime] = await Promise.all([
            safeMtime(entryPath),
            safeMtime(path.join(entryPath, "SKILL.md")),
          ]);
          return `${entry.name}:${subMtime}:${skillMtime}`;
        }
        return `${entry.name}:${await safeMtime(entryPath)}`;
      }),
  );
  return `${dirMtime}[${childParts.join("|")}]`;
}

async function resolveFingerprintRoots(cwd: string): Promise<string[]> {
  const roots = new Set<string>();
  const home = homedir();
  if (cwd) {
    roots.add(cwd);
    // Include nearest ancestor repo root when cwd is a nested package/subdir.
    let cursor = path.dirname(cwd);
    for (let depth = 0; depth < 6 && cursor && cursor !== path.dirname(cursor); depth += 1) {
      if (await safeMtime(path.join(cursor, ".git"))) {
        roots.add(cursor);
        break;
      }
      cursor = path.dirname(cursor);
    }
  }
  if (home) roots.add(home);
  return Array.from(roots);
}

async function fingerprint(cwd: string): Promise<string> {
  const roots = await resolveFingerprintRoots(cwd);
  const parts = await Promise.all(
    roots.flatMap((root) => COMMAND_DIRS.map((dir) => fingerprintDir(path.join(root, dir)))),
  );
  return parts.join(",");
}

interface Entry {
  commands: AgentSlashCommand[];
  at: number;
  fingerprint: string;
}

/**
 * Slash commands last read from a live session, per provider and folder, shared by every chat
 * there. A read in flight is shared too, so a request arriving during a chat's load waits for
 * the one read instead of starting another provider process.
 */
export class SlashCommandsCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inFlight = new Map<string, Promise<AgentSlashCommand[]>>();

  private key(provider: string, cwd: string): string {
    return `${provider}\0${cwd}`;
  }

  /** Drop all cached entries (e.g. after skills are written, installed, or removed). */
  clear(): void {
    this.entries.clear();
  }

  /** Cached commands, or null when none exist or the command directories changed since. */
  async get(
    provider: string,
    cwd: string,
  ): Promise<{ commands: AgentSlashCommand[]; stale: boolean } | null> {
    const entry = this.entries.get(this.key(provider, cwd));
    if (!entry) return null;
    if (entry.fingerprint !== (await fingerprint(cwd))) return null;
    return { commands: entry.commands, stale: Date.now() - entry.at > FRESH_MS };
  }

  /** Read through `read`, sharing a read already in flight, and remember the result. */
  read(
    provider: string,
    cwd: string,
    read: () => Promise<AgentSlashCommand[]>,
  ): Promise<AgentSlashCommand[]> {
    const key = this.key(provider, cwd);
    const existing = this.inFlight.get(key);
    if (existing) return existing;
    // The fingerprint is taken before the read, so a directory change during the read
    // invalidates the result instead of being masked by it.
    const run = (async () => {
      const before = await fingerprint(cwd);
      const commands = await read();
      this.entries.set(key, { commands, at: Date.now(), fingerprint: before });
      return commands;
    })();
    this.inFlight.set(key, run);
    const clear = () => {
      if (this.inFlight.get(key) === run) this.inFlight.delete(key);
    };
    run.then(clear, clear);
    return run;
  }
}
