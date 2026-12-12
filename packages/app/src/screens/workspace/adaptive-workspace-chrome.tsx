import { useCallback, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { shouldUseCompactWorkspaceHeader } from "./workspace-tab-layout";
import { WorkspaceTabMeasurementScope } from "./workspace-desktop-tabs-row";

export function AdaptiveWorkspaceChrome({
  compactHeader,
  disableCompact = false,
  children,
}: {
  compactHeader: ReactNode;
  /** When true (e.g. IDE panes), always render desktop chrome rather than swapping to mobile header below 500px. */
  disableCompact?: boolean;
  children: ReactNode;
}) {
  const [isCompact, setIsCompact] = useState<boolean>(false);
  const measure = useCallback(
    (event: LayoutChangeEvent) => {
      if (disableCompact) return;
      const measured = event.nativeEvent.layout.width;
      if (measured > 0) {
        const next = shouldUseCompactWorkspaceHeader(measured);
        setIsCompact((prev) => (prev === next ? prev : next));
      }
    },
    [disableCompact],
  );
  return (
    <WorkspaceTabMeasurementScope>
      <View onLayout={disableCompact ? undefined : measure}>
        {!disableCompact && isCompact ? compactHeader : children}
      </View>
    </WorkspaceTabMeasurementScope>
  );
}

export interface WorkspaceCompactHeaderActions {
  pane?: {
    id: string;
    splitRight?: () => void;
    splitDown?: () => void;
    toggleMaximized?: () => void;
    /** Attack mode's holding pane: hides the pane and keeps its tabs. Absent on every other pane. */
    hide?: () => void;
    /** Closes the pane's active tab. Offered on desktop, where a narrow pane has no tab row to close from. */
    close?: () => void;
    maximized: boolean;
  };
  closeAbove: (key: string) => Promise<void> | void;
  closeBelow: (key: string) => Promise<void> | void;
  closeOthers: (key: string) => Promise<void> | void;
}
