import { useCallback, useEffect, useState, type ReactNode } from "react";
import { type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { OUT } from "./motion";

const NO_LIMIT = 100000;
const clip: ViewStyle = { overflow: "hidden" };

interface GrowInProps {
  children: ReactNode;
  /** Mount in the final state when false (history, rows scrolled in later). */
  enabled?: boolean;
  /** Grow from 0 to the content's height. Off for rows that only fade and rise. */
  grow?: boolean;
  duration: number;
  /** Delay of the whole motion (a stagger step). */
  delay?: number;
  /** Opacity fades over its own time, starting after `opacityDelay` (spec: peeks, 60ms). */
  opacityDelay?: number;
  opacityDuration?: number;
  opacityFrom?: number;
  /** Starts this many px lower and rises into place. */
  rise?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Plays an arrival with shared values, so it runs the same on web and native. (Reanimated's
 * custom `entering` worklets are ignored on web, which left steps and peeks jumping in.)
 * Height is only clamped while the motion runs: afterwards the row sizes itself again.
 */
export function GrowIn({
  children,
  enabled = true,
  grow = true,
  duration,
  delay = 0,
  opacityDelay = 0,
  opacityDuration = duration,
  opacityFrom = 0,
  rise = 0,
  style,
}: GrowInProps) {
  const reduceMotion = useReducedMotion();
  const [enabledAtMount] = useState(enabled);
  const play = enabledAtMount && !reduceMotion;
  const progress = useSharedValue(play ? 0 : 1);
  const opacity = useSharedValue(play ? opacityFrom : 1);
  const full = useSharedValue(0);
  useEffect(() => {
    if (!play) return;
    progress.value = withDelay(delay, withTiming(1, { duration, easing: OUT }));
    opacity.value = withDelay(delay + opacityDelay, withTiming(1, { duration: opacityDuration }));
  }, [play, delay, duration, opacityDelay, opacityDuration, opacity, progress]);
  const animated = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: (1 - progress.value) * rise }],
    maxHeight: grow && progress.value < 1 ? full.value * progress.value : NO_LIMIT,
  }));
  const measure = useCallback(
    (event: LayoutChangeEvent) => {
      full.value = event.nativeEvent.layout.height;
    },
    [full],
  );
  if (!play) return children;
  return (
    <Animated.View style={[grow ? clip : null, style, animated]}>
      <Animated.View onLayout={grow ? measure : undefined}>{children}</Animated.View>
    </Animated.View>
  );
}
