import type { ReactNode } from "react";
import type { AnnotationTarget } from "./target";

export interface MarkdownPreviewAnnotationProps {
  file: {
    serverId: string;
    workspaceId: string;
    path: string;
  };
  sourceText: string;
  target: AnnotationTarget | null;
  children: ReactNode;
}

/** Native platforms do not use web DOM selection popovers; render children as-is. */
export function MarkdownPreviewAnnotationSelection({ children }: MarkdownPreviewAnnotationProps) {
  return children;
}
