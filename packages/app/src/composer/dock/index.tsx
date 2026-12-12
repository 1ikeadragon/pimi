export { ComposerDockBackground } from "./internal/background";
export { ComposerFullscreenBody, ComposerFullscreenFooter } from "./internal/fullscreen";
import { ScrollView } from "@/components/ui/scroll-view";
import { useState, useCallback, useMemo, useRef, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { resolveInlineComposerCapacity } from "./internal/capacity";
import { useFullscreenSlotFrame } from "./internal/fullscreen";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { HEADER_INNER_HEIGHT } from "@/constants/layout";

interface ComposerDockProps {
  children: [ReactNode, ReactNode, ReactNode?];
  centered?: boolean;
  /** Tighter spacing when hosted inside the narrow IDE Chat side panel. */
  ideDensity?: boolean;
  /** See the native dock: the same mounted composer fills the visible surface. */
  fullscreen?: boolean;
}

export function ComposerDock({
  children: [content, composer, overlay],
  centered = false,
  ideDensity = false,
  fullscreen = false,
}: ComposerDockProps) {
  const compact = useIsCompactFormFactor();
  const [surfaceSize, setSurfaceSize] = useState<{ width: number; height: number }>();
  const surfaceRef = useRef<View>(null);
  const fullscreenFrame = useFullscreenSlotFrame(fullscreen, surfaceRef, surfaceSize);
  const constraint = useMemo(
    () => ({ maxHeight: resolveInlineComposerCapacity(surfaceSize?.height, compact) }),
    [surfaceSize?.height, compact],
  );
  const measureViewport = useCallback((event: import("react-native").LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (height > 0) {
      setSurfaceSize((prev) =>
        prev && prev.width === width && prev.height === height ? prev : { width, height },
      );
    }
  }, []);
  if (centered) {
    return (
      <View ref={surfaceRef} style={styles.centered} onLayout={measureViewport}>
        <View style={styles.form}>
          <ScrollView style={styles.setup} keyboardShouldPersistTaps="handled">
            {content}
          </ScrollView>
          <View
            style={
              fullscreen
                ? [styles.fullscreenComposer, fullscreenFrame]
                : [styles.centeredComposer, constraint]
            }
          >
            {composer}
          </View>
          {overlay}
        </View>
      </View>
    );
  }
  return (
    <View ref={surfaceRef} style={styles.surface} onLayout={measureViewport} dataSet={DOCK_SURFACE}>
      <View style={styles.content}>{content}</View>
      <View
        style={
          fullscreen
            ? [styles.fullscreenComposer, fullscreenFrame]
            : [styles.composer, ideDensity && styles.composerIde, constraint]
        }
      >
        {fullscreen ? null : (
          <View
            pointerEvents="none"
            style={[styles.fade, ideDensity && styles.fadeIde]}
            dataSet={DOCK_FADE}
          />
        )}
        {composer}
      </View>
      {overlay}
    </View>
  );
}

// appearance.css hides the fade over a window backdrop, where it would paint a solid band, and
// while a track strip sits on the composer: the strip draws the fade above itself instead.
const DOCK_FADE = { "pimi-dock-fade": "" };
const DOCK_SURFACE = { "pimi-dock-surface": "" };

const styles = StyleSheet.create((theme) => ({
  surface: { flex: 1, overflow: "hidden" },
  content: { flex: 1, justifyContent: "flex-end" },
  composer: { width: "100%", flexShrink: 1, paddingBottom: theme.spacing[4] },
  composerIde: { paddingBottom: theme.spacing[2] },
  // Text does not end on a hard edge above the composer.
  fade: {
    position: "absolute",
    top: -28,
    left: 0,
    right: 0,
    height: 28,
    ...(isWeb
      ? ({
          backgroundImage: `linear-gradient(to bottom, transparent, ${theme.colors.surfaceWindow})`,
        } as object)
      : {}),
  },
  fadeIde: {
    top: -20,
    height: 20,
    ...(isWeb
      ? ({
          backgroundImage: `linear-gradient(to bottom, transparent, ${theme.colors.surfaceChrome})`,
        } as object)
      : {}),
  },
  // Fixed, not absolute: a touch pan that starts inside an overflow-hidden ancestor
  // never reaches the zoomed visual viewport, while a fixed box chains to the viewport
  // directly. React Native Web renders `fixed`; React Native's style type omits it.
  fullscreenComposer: { position: "fixed" as "absolute" },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: HEADER_INNER_HEIGHT + 24,
  },
  form: { flexShrink: 1, width: "100%", maxWidth: theme.contentMaxWidth },
  centeredComposer: { flexShrink: 0 },
  setup: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
}));
