import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { GoalState, GoalSummary } from "@pimi/protocol/goal/types";

export function toGoalSummary(goal: GoalState): GoalSummary {
  const verifiedCriteria = goal.criteria.filter((c) => c.status === "verified").length;
  const hasPendingSteering = goal.steering.some((note) => note.consumedAtIteration === undefined);
  const branch = goal.finalization?.branch ?? goal.config.branchName;
  return {
    id: goal.id,
    title: goal.title,
    objective: goal.config.objective,
    cwd: goal.config.cwd,
    workDir: goal.workDir,
    status: goal.status,
    ...(goal.statusReason ? { statusReason: goal.statusReason } : {}),
    workspaceMode: goal.config.workspaceMode,
    ...(goal.config.workerAgent ? { workerAgent: goal.config.workerAgent } : {}),
    ...(goal.config.verifierAgent ? { verifierAgent: goal.config.verifierAgent } : {}),
    iterationCount: goal.iterations.length,
    maxIterations: goal.config.maxIterations,
    verifiedCriteria,
    totalCriteria: goal.criteria.length,
    createdAt: goal.createdAt,
    updatedAt: goal.updatedAt,
    ...(goal.endedAt ? { endedAt: goal.endedAt } : {}),
    ...(branch ? { branch } : {}),
    hasPendingSteering,
  };
}

export class GoalStore {
  readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
  }

  goalDir(goalId: string): string {
    return path.join(this.rootDir, goalId);
  }

  worktreeDir(goalId: string): string {
    return path.join(this.rootDir, goalId, "worktree");
  }

  private statePath(goalId: string): string {
    return path.join(this.goalDir(goalId), "goal.json");
  }

  async save(goal: GoalState): Promise<void> {
    const dir = this.goalDir(goal.id);
    await mkdir(dir, { recursive: true });
    const target = this.statePath(goal.id);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(goal, null, 2)}\n`, "utf8");
    await rename(tmp, target);
  }

  async load(goalId: string): Promise<GoalState | null> {
    try {
      const raw = await readFile(this.statePath(goalId), "utf8");
      return JSON.parse(raw) as GoalState;
    } catch {
      return null;
    }
  }

  async list(): Promise<GoalState[]> {
    let entries: string[];
    try {
      entries = await readdir(this.rootDir);
    } catch {
      return [];
    }
    const loaded = await Promise.all(entries.map((entry) => this.load(entry)));
    const goals = loaded.filter((state): state is GoalState => state !== null);
    return goals.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async remove(goalId: string): Promise<void> {
    await rm(this.goalDir(goalId), { recursive: true, force: true });
  }
}
