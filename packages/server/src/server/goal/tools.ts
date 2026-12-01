import { z } from "zod";
import type { AgentManager } from "../agent/agent-manager.js";
import {
  PimiToolInputError,
  type PimiToolConfig,
  type PimiToolExecutionContext,
  type PimiToolResult,
} from "../agent/tools/types.js";
import { GoalNotFoundError, GoalStateError, type GoalService } from "./service.js";

export type RegisterPimiToolFn = (
  name: string,
  config: PimiToolConfig,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches pimi-tools registerTool signature
  handler: (input: any, context: PimiToolExecutionContext) => Promise<PimiToolResult>,
) => void;

function wrapGoalError<T>(promise: Promise<T>): Promise<T> {
  return promise.catch((error: unknown) => {
    if (error instanceof GoalNotFoundError || error instanceof GoalStateError) {
      throw new PimiToolInputError(error.message);
    }
    throw error;
  });
}

function jsonResult(value: unknown): PimiToolResult {
  const clean = JSON.parse(JSON.stringify(value)) as unknown;
  return {
    content: [{ type: "text", text: JSON.stringify(clean, null, 2) }],
    structuredContent: clean,
  };
}

export function registerGoalTools(options: {
  registerTool: RegisterPimiToolFn;
  goalService: GoalService | null | undefined;
  agentManager: AgentManager;
  callerAgentId?: string;
}): void {
  const { registerTool, goalService, agentManager, callerAgentId } = options;

  function requireGoalService(): GoalService {
    if (!goalService) {
      throw new PimiToolInputError("Goal Mode is not available in this session");
    }
    return goalService;
  }

  const callerAgent = callerAgentId ? agentManager.getAgent(callerAgentId) : undefined;
  const callerGoalRole = callerAgent?.labels?.["pimi:goal-role"];

  registerTool(
    "goal_start",
    {
      title: "Start a Goal Mode run",
      description:
        "Launch an autonomous, fresh-context Goal Mode loop that iterates toward an objective, runs deterministic verification commands, and gates completion with an independent adversarial verifier. Defaults worker/verifier provider to the caller agent's provider when omitted.",
      inputSchema: {
        objective: z.string().trim().min(1).describe("Clear description of the desired end state."),
        cwd: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Project directory; defaults to the caller agent's working directory."),
        title: z.string().trim().min(1).optional().describe("Short title for the goal."),
        acceptanceCriteria: z
          .array(z.string().trim().min(1))
          .optional()
          .describe("Concrete, verifiable acceptance criteria."),
        verifyCommands: z
          .array(z.string().trim().min(1))
          .optional()
          .describe("Shell commands that must all exit 0 before the goal can be achieved."),
        workspaceMode: z
          .enum(["worktree", "local"])
          .optional()
          .describe("'worktree' (default, isolated git branch) or 'local' (edit in place)."),
        baseBranch: z.string().trim().min(1).optional(),
        branchName: z.string().trim().min(1).optional(),
        workerAgent: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Worker provider or provider/model (e.g. 'claude', 'codex/gpt-5.4')."),
        verifierAgent: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Independent verifier provider or provider/model."),
        independentVerifier: z.boolean().optional(),
        maxIterations: z.number().int().min(1).max(100).optional(),
        maxWallClockMin: z.number().int().min(1).max(1440).optional(),
        iterationTimeoutSec: z.number().int().min(30).max(7200).optional(),
        verifyCommandTimeoutSec: z.number().int().min(10).max(3600).optional(),
        maxStallIterations: z.number().int().min(1).max(20).optional(),
        contextNotes: z.string().optional(),
      },
    },
    async (input) => {
      const cwd = input.cwd ?? callerAgent?.cwd;
      if (!cwd) {
        throw new PimiToolInputError("cwd is required when not called from an agent with a cwd");
      }
      let callerSpec: string | undefined;
      if (callerAgent) {
        const callerModel =
          "model" in callerAgent && typeof callerAgent.model === "string"
            ? callerAgent.model
            : undefined;
        callerSpec = callerModel ? `${callerAgent.provider}/${callerModel}` : callerAgent.provider;
      }
      const goal = await wrapGoalError(
        requireGoalService().create({
          ...input,
          cwd,
          workerAgent: input.workerAgent ?? callerSpec,
          verifierAgent: input.verifierAgent ?? input.workerAgent ?? callerSpec,
        }),
      );
      return jsonResult(goal);
    },
  );

  registerTool(
    "goal_status",
    {
      title: "Inspect Goal Mode runs",
      description:
        "List all Goal Mode runs or inspect one goal's full state (criteria, verification command outputs, verdicts, steering, iterations).",
      inputSchema: {
        goalId: z.string().trim().min(1).optional().describe("Omit to list all goals."),
      },
    },
    async ({ goalId }) => {
      const service = requireGoalService();
      if (goalId) {
        return jsonResult(await wrapGoalError(service.get(goalId)));
      }
      return jsonResult({ goals: await service.list() });
    },
  );

  registerTool(
    "goal_steer",
    {
      title: "Steer a Goal Mode run",
      description:
        "Inject high-priority steering notes, add/remove acceptance criteria, update verification commands or budgets, and optionally resume a paused or blocked goal.",
      inputSchema: {
        goalId: z.string().trim().min(1),
        note: z.string().trim().min(1).optional(),
        addCriteria: z.array(z.string().trim().min(1)).optional(),
        removeCriteria: z.array(z.string().trim().min(1)).optional(),
        verifyCommands: z.array(z.string().trim().min(1)).optional(),
        maxIterations: z.number().int().min(1).max(100).optional(),
        maxWallClockMin: z.number().int().min(1).max(1440).optional(),
        resume: z.boolean().optional(),
      },
    },
    async ({ goalId, ...patch }) => {
      const goal = await wrapGoalError(requireGoalService().steer(goalId, patch));
      return jsonResult(goal);
    },
  );

  registerTool(
    "goal_control",
    {
      title: "Control a Goal Mode run",
      description: "Pause, resume, stop, finalize a git branch for, or delete a Goal Mode run.",
      inputSchema: {
        goalId: z.string().trim().min(1),
        action: z.enum(["pause", "resume", "stop", "finalize", "delete"]),
        branchName: z.string().trim().min(1).optional(),
      },
    },
    async ({ goalId, action, branchName }) => {
      const service = requireGoalService();
      switch (action) {
        case "pause":
          return jsonResult(await wrapGoalError(service.pause(goalId)));
        case "resume":
          return jsonResult(await wrapGoalError(service.resume(goalId)));
        case "stop":
          return jsonResult(await wrapGoalError(service.stopGoal(goalId)));
        case "finalize":
          return jsonResult(await wrapGoalError(service.finalize(goalId, branchName)));
        case "delete":
          await wrapGoalError(service.delete(goalId));
          return jsonResult({ deleted: true, goalId });
        default:
          throw new PimiToolInputError(`Unknown goal action: ${String(action)}`);
      }
    },
  );

  registerTool(
    "goal_configure",
    {
      title: "Configure Goal Mode criteria and verification commands",
      description:
        "Only for the active worker agent of a Goal Mode iteration. Automatically populate or refine acceptanceCriteria, verifyCommands, title, or maxIterations after inspecting the repository or receiving plain-English user steering.",
      ...(callerGoalRole === "worker" ? { listed: true as const } : {}),
      inputSchema: {
        title: z.string().trim().min(1).max(100).optional(),
        acceptanceCriteria: z.array(z.string().trim().min(1)).optional(),
        verifyCommands: z.array(z.string().trim().min(1)).optional(),
        maxIterations: z.number().int().min(1).max(100).optional(),
      },
    },
    async (input) => {
      if (!callerAgentId) {
        throw new PimiToolInputError(
          "Only an active Goal Mode worker agent can call goal_configure",
        );
      }
      const goal = await wrapGoalError(
        requireGoalService().configureFromWorker(callerAgentId, input),
      );
      return jsonResult({
        configured: true,
        title: goal.title,
        criteriaCount: goal.criteria.length,
        verifyCommands: goal.config.verifyCommands,
      });
    },
  );

  registerTool(
    "goal_checkpoint",
    {
      title: "Report Goal Mode worker checkpoint",
      description:
        "Only for the active worker agent of a Goal Mode iteration. Report what you accomplished, which acceptance criteria are complete, any blockers, and whether you want another iteration ('continue'), are ready for independent verification ('ready_for_verification'), or need human help ('blocked').",
      ...(callerGoalRole === "worker" ? { listed: true as const } : {}),
      inputSchema: {
        summary: z.string().trim().min(1).max(4000),
        status: z.enum(["continue", "ready_for_verification", "blocked"]),
        completedCriteria: z.array(z.string()).default([]),
        blockers: z.array(z.string()).default([]),
        nextStep: z.string().default(""),
        filesTouched: z.array(z.string()).default([]),
      },
    },
    async (input) => {
      if (!callerAgentId) {
        throw new PimiToolInputError(
          "Only an active Goal Mode worker agent can call goal_checkpoint",
        );
      }
      const outcome = requireGoalService().submitCheckpoint(callerAgentId, {
        summary: input.summary,
        status: input.status,
        completedCriteria: input.completedCriteria ?? [],
        blockers: input.blockers ?? [],
        nextStep: input.nextStep ?? "",
        filesTouched: input.filesTouched ?? [],
      });
      if (outcome === "not_assigned") {
        throw new PimiToolInputError(
          "Only an active Goal Mode worker agent can call goal_checkpoint",
        );
      }
      return jsonResult({ recorded: true });
    },
  );

  registerTool(
    "goal_submit_verification",
    {
      title: "Submit Goal Mode independent verification verdict",
      description:
        "Only for the active independent verifier agent of a Goal Mode run. Submit your structured verdict after inspecting actual files and running checks. Approve ONLY when every acceptance criterion genuinely holds.",
      ...(callerGoalRole === "verifier" ? { listed: true as const } : {}),
      inputSchema: {
        approved: z.boolean(),
        summary: z.string().trim().min(1).max(4000),
        criteria: z
          .array(
            z.object({
              criterion: z.string().min(1),
              passed: z.boolean(),
              evidence: z.string().min(1),
              gap: z.string().optional(),
            }),
          )
          .default([]),
        blockingIssues: z.array(z.string()).default([]),
        suggestedNextStep: z.string().optional(),
      },
    },
    async (input) => {
      if (!callerAgentId) {
        throw new PimiToolInputError(
          "Only an active Goal Mode verifier agent can call goal_submit_verification",
        );
      }
      const outcome = requireGoalService().submitVerification(callerAgentId, {
        approved: input.approved,
        summary: input.summary,
        criteria: input.criteria ?? [],
        blockingIssues: input.blockingIssues ?? [],
        ...(input.suggestedNextStep ? { suggestedNextStep: input.suggestedNextStep } : {}),
      });
      if (outcome === "not_assigned") {
        throw new PimiToolInputError(
          "Only an active Goal Mode verifier agent can call goal_submit_verification",
        );
      }
      if (outcome === "already_recorded") {
        throw new PimiToolInputError("Verification verdict was already recorded");
      }
      return jsonResult({ recorded: true });
    },
  );
}
