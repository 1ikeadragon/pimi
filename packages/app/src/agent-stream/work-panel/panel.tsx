import { createContext, useContext, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";

/**
 * Where a list row sits in the panel it shares with its neighbours. Rows of an opened turn are
 * separate list items, so each draws its own slice of the box: sides everywhere, the top edge on
 * the first, the bottom edge on the last.
 */
export type PanelPosition = "first" | "middle" | "last" | "only";

const InPanelContext = createContext(false);

/** True under a `WorkPanel`, where rows run full width with their meta at the right edge. */
export function useInWorkPanel(): boolean {
  return useContext(InPanelContext);
}

export function WorkPanel({
  children,
  position = "only",
  style,
}: {
  children?: ReactNode;
  position?: PanelPosition;
  style?: StyleProp<ViewStyle>;
}) {
  const top = position === "first" || position === "only";
  const bottom = position === "last" || position === "only";
  return (
    <InPanelContext.Provider value>
      <View style={[styles.panel, top && styles.top, bottom && styles.bottom, style]}>
        {children}
      </View>
    </InPanelContext.Provider>
  );
}

const RADIUS = 10;

const styles = StyleSheet.create((theme) => ({
  panel: {
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 4,
  },
  top: {
    borderTopWidth: 1,
    borderTopLeftRadius: RADIUS,
    borderTopRightRadius: RADIUS,
    paddingTop: 4,
  },
  bottom: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: RADIUS,
    borderBottomRightRadius: RADIUS,
    paddingBottom: 4,
  },
}));
