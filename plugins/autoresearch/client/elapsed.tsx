import { ProgressBar } from "@pimi/plugin/client/ui";
import { useEffect, useState } from "react";
import { Text, type TextStyle } from "react-native";
import { formatClock, formatDuration, limitTone } from "./format.js";

/** The current time, refreshed every `intervalMs`. Only the component that calls it rerenders. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** `00:42:10`, ticking every second. One `Text`, so a tick rerenders nothing else. */
export function Elapsed(props: { since: number; style: TextStyle }) {
  const now = useNow(1000);
  return <Text style={props.style}>{formatClock(now - props.since)}</Text>;
}

/** Active run time against the time limit, refreshed every 30 s. */
export function TimeBudget(props: { activeMs: number; at: number | null; maxMinutes: number }) {
  const now = useNow(30_000);
  const used = props.activeMs + (props.at === null ? 0 : Math.max(0, now - props.at));
  const limit = props.maxMinutes * 60_000;
  return (
    <ProgressBar
      label={`Time ${formatDuration(used)} of ${formatDuration(limit)}`}
      value={Math.min(used, limit)}
      max={limit}
      tone={limitTone(used, limit)}
    />
  );
}
