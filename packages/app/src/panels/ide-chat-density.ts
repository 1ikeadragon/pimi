import { createContext, useContext } from "react";

/**
 * True when a chat panel is hosted inside IDE Mode's right-hand side pane.
 * Controls compact Cursor-grade spacing, full-width prompt cards, distinct sidebar surface,
 * and keeping Mode/Model controls visible in the narrow composer toolbar.
 */
export const IdeChatDensityContext = createContext(false);

export function useIdeChatDensity(): boolean {
  return useContext(IdeChatDensityContext);
}
