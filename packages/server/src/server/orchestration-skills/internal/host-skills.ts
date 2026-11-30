import { readdir, readFile } from "node:fs/promises";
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
  const homes: [SkillHome, string][] = [
    ["claude", targets.claudeDir],
    ["agents", targets.agentsDir],
    ["codex", targets.codexDir],
  ];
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
