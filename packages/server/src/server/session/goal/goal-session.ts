import type pino from "pino";
import type { SessionInboundMessage, SessionOutboundMessage } from "../../messages.js";
import type { GoalService } from "../../goal/service.js";

export interface GoalSessionOptions {
  host: { emit(msg: SessionOutboundMessage): void };
  goalService: GoalService;
  logger: pino.Logger;
}

type GoalRequest = Extract<SessionInboundMessage, { type: `goal.${string}` }>;

export class GoalSession {
  private readonly host: GoalSessionOptions["host"];
  private readonly goals: GoalService;
  private readonly logger: pino.Logger;

  constructor(options: GoalSessionOptions) {
    this.host = options.host;
    this.goals = options.goalService;
    this.logger = options.logger;
  }

  dispatch(msg: SessionInboundMessage): Promise<void> | undefined {
    switch (msg.type) {
      case "goal.list.request":
        return this.handle(msg, async () => ({
          type: "goal.list.response",
          payload: { requestId: msg.requestId, goals: await this.goals.list() },
        }));
      case "goal.get.request":
        return this.handle(msg, async () => ({
          type: "goal.get.response",
          payload: { requestId: msg.requestId, goal: await this.goals.get(msg.goalId) },
        }));
      case "goal.create.request":
        return this.handle(msg, async () => ({
          type: "goal.create.response",
          payload: { requestId: msg.requestId, goal: await this.goals.create(msg.input) },
        }));
      case "goal.pause.request":
        return this.handle(msg, async () => ({
          type: "goal.pause.response",
          payload: { requestId: msg.requestId, goal: await this.goals.pause(msg.goalId) },
        }));
      case "goal.resume.request":
        return this.handle(msg, async () => ({
          type: "goal.resume.response",
          payload: { requestId: msg.requestId, goal: await this.goals.resume(msg.goalId) },
        }));
      case "goal.stop.request":
        return this.handle(msg, async () => ({
          type: "goal.stop.response",
          payload: { requestId: msg.requestId, goal: await this.goals.stopGoal(msg.goalId) },
        }));
      case "goal.steer.request":
        return this.handle(msg, async () => ({
          type: "goal.steer.response",
          payload: {
            requestId: msg.requestId,
            goal: await this.goals.steer(msg.goalId, msg.patch),
          },
        }));
      case "goal.finalize.request":
        return this.handle(msg, async () => ({
          type: "goal.finalize.response",
          payload: {
            requestId: msg.requestId,
            goal: await this.goals.finalize(msg.goalId, msg.branchName),
          },
        }));
      case "goal.delete.request":
        return this.handle(msg, async () => {
          await this.goals.delete(msg.goalId);
          return {
            type: "goal.delete.response",
            payload: { requestId: msg.requestId, goalId: msg.goalId },
          };
        });
      default:
        return undefined;
    }
  }

  private async handle(
    request: GoalRequest,
    respond: () => Promise<SessionOutboundMessage>,
  ): Promise<void> {
    try {
      this.host.emit(await respond());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error, requestType: request.type }, "Goal request failed");
      this.host.emit({
        type: "rpc_error",
        payload: {
          requestId: request.requestId,
          requestType: request.type,
          error: message,
          code: "goal_request_failed",
        },
      });
    }
  }
}
