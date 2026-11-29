import { useCallback, useMemo } from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import Animated, {
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { switchGeometryForLayout, type SwitchGeometry } from "@/components/ui/control-geometry";
import { useContainedControlSize } from "@/components/ui/control-size";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isNative } from "@/constants/platform";
import { motionDuration, motionEasing } from "@/styles/motion";
import type { Theme } from "@/styles/theme";

interface SwitchProps {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

const TIMING = {
  duration: motionDuration.toggle,
  easing: motionEasing.out,
  reduceMotion: ReduceMotion.System,
};

interface SwitchTrackProps {
  value: boolean;
  geometry: SwitchGeometry;
  trackOffColor: string;
  trackOnColor: string;
  thumbOffColor: string;
  thumbOnColor: string;
  square: boolean;
}

function SwitchTrack({
  value,
  geometry,
  trackOffColor,
  trackOnColor,
  thumbOffColor,
  thumbOnColor,
  square,
}: SwitchTrackProps) {
  const progress = useDerivedValue(() => withTiming(value ? 1 : 0, TIMING));

  const trackAnimatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [trackOffColor, trackOnColor]),
  }));

  const { thumbTravel } = geometry;
  const thumbAnimatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [thumbOffColor, thumbOnColor]),
    transform: [{ translateX: progress.value * thumbTravel }],
  }));

  const trackSize = useMemo(
    () => ({
      width: geometry.trackWidth,
      height: geometry.trackHeight,
      borderRadius: square ? 0 : geometry.trackHeight / 2,
      padding: (geometry.trackHeight - geometry.thumbSize) / 2,
    }),
    [geometry, square],
  );
  const thumbSize = useMemo(
    () => ({
      width: geometry.thumbSize,
      height: geometry.thumbSize,
      borderRadius: square ? 0 : geometry.thumbSize / 2,
    }),
    [geometry, square],
  );
  const trackStyle = useMemo(
    () => [styles.switchTrack, trackSize, trackAnimatedStyle],
    [trackSize, trackAnimatedStyle],
  );
  const thumbStyle = useMemo(
    () => [thumbSize, styles.thumb, thumbAnimatedStyle],
    [thumbSize, thumbAnimatedStyle],
  );

  return (
    <Animated.View style={trackStyle}>
      <Animated.View style={thumbStyle} />
    </Animated.View>
  );
}

const ThemedSwitchTrack = withUnistyles(SwitchTrack, (theme: Theme) => ({
  trackOffColor: theme.colors.surface3,
  trackOnColor: theme.colors.accent,
  thumbOffColor: theme.colors.palette.white,
  thumbOnColor: theme.colors.accentForeground,
  square: theme.skin.squareToggle === 1,
}));

export function Switch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: SwitchProps) {
  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      event.stopPropagation();
      if (disabled) return;
      if (isNative) void Haptics.selectionAsync().catch(() => {});
      onValueChange?.(!value);
    },
    [disabled, onValueChange, value],
  );

  const size = useContainedControlSize() ?? "md";
  const isCompact = useIsCompactFormFactor();
  const geometry = useMemo(() => switchGeometryForLayout(size, isCompact), [size, isCompact]);

  const accessibilityState = useMemo(() => ({ checked: value, disabled }), [value, disabled]);
  const pressableStyle = useMemo(
    () => [
      styles.switchControl,
      { minHeight: geometry.reservedHeight },
      disabled ? styles.disabled : null,
      style,
    ],
    [disabled, geometry.reservedHeight, style],
  );

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={accessibilityState}
      accessibilityLabel={accessibilityLabel}
      aria-checked={value}
      testID={testID}
      style={pressableStyle}
    >
      <ThemedSwitchTrack value={value} geometry={geometry} />
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => {
  return {
    switchControl: {
      justifyContent: "center",
    },
    switchTrack: {
      justifyContent: "center",
    },
    thumb: {
      shadowColor: "rgba(0, 0, 0, 0.25)",
      shadowOffset: { width: 0, height: 1 },
      shadowRadius: 2,
      shadowOpacity: 1,
      elevation: 2,
    },
    disabled: {
      opacity: theme.opacity[50],
    },
  };
});
