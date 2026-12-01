import { createContext, useContext } from "react";
import type { RunState } from "../shared/contracts.js";
import type { Styles } from "./styles.js";

export interface Lab {
  runId: string;
  state: RunState;
  /** Same object as `state` until nodes appear, finish, are rescored, or the incumbent moves. */
  structure: RunState;
  styles: Styles;
  compact: boolean;
  /** Content wide enough for candidate detail beside the tab content. */
  wide: boolean;
  selectedId: string | undefined;
  select(id: string): void;
  /** Opens the candidate in the full view instead of beside the tab. */
  open(id: string): void;
  /** Opens the Samples tab with this candidate chosen. */
  compare(id: string): void;
  openAgent?: (agentId: string) => void;
}

export const LabContext = createContext<Lab | null>(null);

export function useLab(): Lab {
  const lab = useContext(LabContext);
  if (!lab) throw new Error("useLab must run inside the run view");
  return lab;
}
