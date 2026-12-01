import { useLocalSearchParams } from "expo-router";
import { PimiGoalsScreen } from "@/screens/pimi-goals-screen";

export default function PimiGoalsRoute() {
  const {
    serverId,
    goalId,
    new: newGoal,
    objective,
    cwd,
    agent,
  } = useLocalSearchParams<{
    serverId?: string;
    goalId?: string;
    new?: string;
    objective?: string;
    cwd?: string;
    agent?: string;
  }>();

  return (
    <PimiGoalsScreen
      serverId={serverId}
      goalId={goalId}
      newGoal={newGoal === "1"}
      objective={objective}
      cwd={cwd}
      agent={agent}
    />
  );
}
