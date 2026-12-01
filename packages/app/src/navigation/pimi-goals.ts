import { router, type Href } from "expo-router";

export const PIMI_GOALS_ROUTE = "/pimi-goals";

export interface PimiGoalsRouteOptions {
  serverId?: string;
  goalId?: string;
  newGoal?: boolean;
  objective?: string;
  cwd?: string;
  agent?: string;
}

export function buildPimiGoalsHref(options: PimiGoalsRouteOptions = {}): Href {
  const params = new URLSearchParams();
  if (options.serverId) params.set("serverId", options.serverId);
  if (options.goalId) {
    params.set("goalId", options.goalId);
  } else if (options.newGoal) {
    params.set("new", "1");
    if (options.objective) params.set("objective", options.objective);
    if (options.cwd) params.set("cwd", options.cwd);
    if (options.agent) params.set("agent", options.agent);
  }
  const query = params.toString();
  return (query ? `${PIMI_GOALS_ROUTE}?${query}` : PIMI_GOALS_ROUTE) as Href;
}

export function openPimiGoals(options: PimiGoalsRouteOptions = {}): void {
  router.navigate(buildPimiGoalsHref(options));
}

export function pushPimiGoal(serverId: string, goalId: string): void {
  router.push(buildPimiGoalsHref({ serverId, goalId }));
}

export function pushNewPimiGoal(
  options: Omit<PimiGoalsRouteOptions, "goalId" | "newGoal"> = {},
): void {
  router.push(buildPimiGoalsHref({ ...options, newGoal: true }));
}

export function closePimiGoalView(): void {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(buildPimiGoalsHref());
}
