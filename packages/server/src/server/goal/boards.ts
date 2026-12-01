import type { GoalCheckpoint, GoalVerificationVerdict } from "@pimi/protocol/goal/types";

export type GoalSlotOutcome = "recorded" | "not_assigned" | "already_recorded";

interface WorkerSlot {
  goalId: string;
  checkpoint: GoalCheckpoint | null;
}

/**
 * Tracks active Goal Mode worker and verifier agents so scoped MCP tools
 * (`goal_checkpoint`, `goal_configure`, and `goal_submit_verification`) can only
 * be called by the agent currently assigned to that role.
 */
export class GoalBoard {
  private readonly workerSlots = new Map<string, WorkerSlot>();
  private readonly verifierSlots = new Map<string, GoalVerificationVerdict | null>();

  openWorker(agentId: string, goalId: string): void {
    this.workerSlots.set(agentId, { goalId, checkpoint: null });
  }

  workerGoalId(agentId: string): string | null {
    return this.workerSlots.get(agentId)?.goalId ?? null;
  }

  submitCheckpoint(agentId: string, checkpoint: GoalCheckpoint): GoalSlotOutcome {
    const slot = this.workerSlots.get(agentId);
    if (!slot) return "not_assigned";
    slot.checkpoint = checkpoint;
    return "recorded";
  }

  takeCheckpoint(agentId: string): GoalCheckpoint | null {
    const slot = this.workerSlots.get(agentId);
    this.workerSlots.delete(agentId);
    return slot?.checkpoint ?? null;
  }

  discardWorker(agentId: string): void {
    this.workerSlots.delete(agentId);
  }

  openVerifier(agentId: string): void {
    this.verifierSlots.set(agentId, null);
  }

  submitVerification(agentId: string, verdict: GoalVerificationVerdict): GoalSlotOutcome {
    if (!this.verifierSlots.has(agentId)) return "not_assigned";
    if (this.verifierSlots.get(agentId) !== null) return "already_recorded";
    this.verifierSlots.set(agentId, verdict);
    return "recorded";
  }

  takeVerification(agentId: string): GoalVerificationVerdict | null {
    const verdict = this.verifierSlots.get(agentId) ?? null;
    this.verifierSlots.delete(agentId);
    return verdict;
  }

  discardVerifier(agentId: string): void {
    this.verifierSlots.delete(agentId);
  }

  isGoalAgent(agentId: string): boolean {
    return this.workerSlots.has(agentId) || this.verifierSlots.has(agentId);
  }
}
