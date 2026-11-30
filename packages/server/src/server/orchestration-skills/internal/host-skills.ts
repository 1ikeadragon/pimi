import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import type { SkillTargets } from "./operations.js";

export type SkillHome = "claude" | "agents" | "codex";

export interface HostSkill {
  name: string;
  description: string;
  homes: SkillHome[];
}

/**
 * Every skill an agent on this host can load: a folder with a SKILL.md directly in one of
 * the agent homes, the same layout the harnesses read. Sorted by name.
 */
export async function listHostSkills(targets: SkillTargets): Promise<HostSkill[]> {
  const homes = homeDirs(targets);
  const byName = new Map<string, HostSkill>();
  for (const [home, dir] of homes) {
    const entries = await readdir(dir).catch(() => [] as string[]);
    for (const name of entries) {
      const markdown = await readFile(path.join(dir, name, "SKILL.md"), "utf8").catch(() => null);
      if (markdown === null) continue;
      const existing = byName.get(name);
      if (existing) {
        existing.homes.push(home);
        if (!existing.description) existing.description = readDescription(markdown);
      } else {
        byName.set(name, { name, description: readDescription(markdown), homes: [home] });
      }
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The frontmatter `description`, as a plain line, block scalar, or quoted string. */
function readDescription(markdown: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!match) return "";
  const lines = match[1]!.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith("description:"));
  if (start === -1) return "";
  let value = lines[start]!.slice("description:".length).trim();
  if (value === "" || /^[>|][-+]?$/.test(value)) {
    const rest: string[] = [];
    for (const line of lines.slice(start + 1)) {
      if (!/^\s/.test(line)) break;
      rest.push(line.trim());
    }
    value = rest.join(" ");
  }
  return value.replace(/^(["'])(.*)\1$/, "$2").trim();
}

function homeDirs(targets: SkillTargets): [SkillHome, string][] {
  return [
    ["claude", targets.claudeDir],
    ["agents", targets.agentsDir],
    ["codex", targets.codexDir],
  ];
}

/** The folder-name rule the harnesses share: lowercase letters, digits and hyphens. */
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

export class SkillEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillEditError";
  }
}

function assertSkillName(name: string): void {
  if (!SKILL_NAME.test(name)) {
    throw new SkillEditError(
      `"${name}" is not a skill name. Use lowercase letters, digits and hyphens, up to 64.`,
    );
  }
}

/** `name` from the frontmatter, the folder name every harness expects it to match. */
function readName(markdown: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  const line = match?.[1]!.split(/\r?\n/).find((entry) => entry.startsWith("name:"));
  if (!line) return null;
  return line
    .slice("name:".length)
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .trim();
}

export interface HostSkillSource {
  name: string;
  markdown: string;
  homes: SkillHome[];
}

/** One skill's SKILL.md, from the first home that holds it, and every home that does. */
export async function readHostSkill(targets: SkillTargets, name: string): Promise<HostSkillSource> {
  assertSkillName(name);
  let markdown: string | null = null;
  const homes: SkillHome[] = [];
  for (const [home, dir] of homeDirs(targets)) {
    const text = await readFile(path.join(dir, name, "SKILL.md"), "utf8").catch(() => null);
    if (text === null) continue;
    homes.push(home);
    markdown ??= text;
  }
  if (markdown === null) throw new SkillEditError(`No skill named ${name} on this host.`);
  return { name, markdown, homes };
}

/**
 * Writes SKILL.md into each home in `homes` and removes the skill folder from the others. A
 * folder that is a link is unlinked, never followed. A folder another kept home links to is
 * left alone, so removing one home never breaks another.
 */
export async function writeHostSkill(
  targets: SkillTargets,
  input: { name: string | null; markdown: string; homes: SkillHome[]; reserved: Set<string> },
): Promise<void> {
  const keep = new Set(input.homes);
  let name = input.name;
  if (keep.size > 0) {
    const declared = readName(input.markdown);
    if (!declared) throw new SkillEditError("SKILL.md needs frontmatter with a name line.");
    if (!readDescription(input.markdown)) {
      throw new SkillEditError("SKILL.md needs a description in its frontmatter.");
    }
    if (name !== null && declared !== name) {
      throw new SkillEditError(`Keep "name: ${name}". Renaming a skill is not supported.`);
    }
    name = declared;
  }
  if (name === null) throw new SkillEditError("Name the skill to delete.");
  assertSkillName(name);
  if (input.reserved.has(name)) {
    throw new SkillEditError(`${name} is a Pimi skill. Manage it under Pimi skills.`);
  }
  const homes = homeDirs(targets);
  const folders = homes.map(([home, dir]) => ({ home, folder: path.join(dir, name) }));
  if (input.name === null) {
    for (const { folder } of folders) {
      if (await lstat(folder).catch(() => null)) {
        throw new SkillEditError(`A skill named ${name} already exists.`);
      }
    }
  }
  const kept = new Set<string>();
  for (const { home, folder } of folders) {
    if (!keep.has(home)) continue;
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, "SKILL.md");
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, input.markdown, "utf8");
    await rename(temporary, file);
    kept.add(await realpath(folder));
  }
  for (const { home, folder } of folders) {
    if (keep.has(home)) continue;
    const info = await lstat(folder).catch(() => null);
    if (!info) continue;
    if (info.isSymbolicLink()) {
      await unlink(folder);
      continue;
    }
    if (kept.has(await realpath(folder))) continue;
    await rm(folder, { recursive: true });
  }
}
