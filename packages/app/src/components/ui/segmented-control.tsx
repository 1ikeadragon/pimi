import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import type { LayoutChangeEvent, StyleProp, TextStyle, ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  createControlGeometry,
  controlIconSize,
  type ControlSize,
} from "@/components/ui/control-geometry";
import { useContainedControlSize } from "@/components/ui/control-size";
import { isNative } from "@/constants/platform";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { motionDuration, motionEasing } from "@/styles/motion";
import type { Theme } from "@/styles/theme";

import { skinRadius } from "@/styles/skin";
type SegmentedControlIconRenderer = (props: { color: string; size: number }) => ReactNode;

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  accessibilityLabel?: string;
  icon?: SegmentedControlIconRenderer;
  disabled?: boolean;
  testID?: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedControlOption<T>[];
  value: T | null;
  onValueChange: (value: T) => void;
  allowReselect?: boolean;
  size?: ControlSize;
  hideLabels?: boolean;
  appearance?: "ghost" | "track";
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const THUMB_TIMING = {
  duration: motionDuration.toggle,
  easing: motionEasing.out,
  reduceMotion: ReduceMotion.System,
};

interface SegmentFrame {
  x: number;
  width: number;
}

// Segments size to their labels, so the thumb follows each one's measured frame.
function SegmentThumb({ frame }: { frame: SegmentFrame | undefined }) {
  const left = useDerivedValue(() => withTiming(frame?.x ?? 0, THUMB_TIMING));
  const width = useDerivedValue(() => withTiming(frame?.width ?? 0, THUMB_TIMING));
  const thumbStyle = useAnimatedStyle(() => ({ left: left.value, width: width.value }));
  if (!frame) return null;
  return <Animated.View pointerEvents="none" style={[styles.thumb, thumbStyle]} />;
}

interface SegmentIconProps {
  icon: SegmentedControlIconRenderer;
  iconSize: number;
  iconColor: string;
}

function SegmentIcon({ icon, iconSize, iconColor }: SegmentIconProps) {
  return <View style={styles.iconContainer}>{icon({ color: iconColor, size: iconSize })}</View>;
}

const ThemedSegmentIcon = withUnistyles(SegmentIcon);

const selectedIconMapping = (theme: Theme) => ({ iconColor: theme.colors.foreground });
const mutedIconMapping = (theme: Theme) => ({ iconColor: theme.colors.foregroundMuted });

export function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  allowReselect = false,
  size: sizeProp,
  hideLabels = false,
  appearance = "ghost",
  accessibilityLabel,
  style,
  testID,
}: SegmentedControlProps<T>) {
  const containedSize = useContainedControlSize();
  const size = sizeProp ?? containedSize ?? "md";
  const sizeStyles = {
    sm: { container: styles.containerSm, segment: styles.segmentSm, label: styles.labelSm },
    md: { container: styles.containerMd, segment: styles.segmentMd, label: styles.labelMd },
  }[size];
  const containerSizeStyle = sizeStyles.container;
  const segmentSizeStyle = sizeStyles.segment;
  const labelSizeStyle = sizeStyles.label;
  const iconSize = controlIconSize[size];
  const hasTrack = appearance === "track";
  const selectedIndex = options.findIndex((option) => option.value === value);
  const [frames, setFrames] = useState<SegmentFrame[]>([]);
  const handleFrame = useCallback((index: number, frame: SegmentFrame) => {
    setFrames((current) => {
      const previous = current[index];
      if (previous && previous.x === frame.x && previous.width === frame.width) return current;
      const next = current.slice();
      next[index] = frame;
      return next;
    });
  }, []);

  const containerStyle = useMemo(
    () => [styles.container, containerSizeStyle, hasTrack && styles.track, style],
    [containerSizeStyle, hasTrack, style],
  );

  return (
    <View
      style={containerStyle}
      testID={testID}
      role={hasTrack ? "group" : undefined}
      accessibilityLabel={accessibilityLabel}
    >
      {hasTrack && selectedIndex !== -1 ? <SegmentThumb frame={frames[selectedIndex]} /> : null}
      {options.map((option, index) => {
        const isSelected = option.value === value;

        return (
          <SegmentItem
            key={option.value}
            index={index}
            onFrame={handleFrame}
            option={option}
            isSelected={isSelected}
            iconSize={iconSize}
            hideLabels={hideLabels}
            hasTrack={hasTrack}
            segmentSizeStyle={segmentSizeStyle}
            labelSizeStyle={labelSizeStyle}
            currentValue={value}
            allowReselect={allowReselect}
            onValueChange={onValueChange}
          />
        );
      })}
    </View>
  );
}

function SegmentItem<T extends string>({
  index,
  onFrame,
  option,
  isSelected,
  iconSize,
  hideLabels,
  hasTrack,
  segmentSizeStyle,
  labelSizeStyle,
  currentValue,
  allowReselect,
  onValueChange,
}: {
  index: number;
  onFrame: (index: number, frame: SegmentFrame) => void;
  option: SegmentedControlOption<T>;
  isSelected: boolean;
  iconSize: number;
  hideLabels: boolean;
  hasTrack: boolean;
  segmentSizeStyle: StyleProp<ViewStyle>;
  labelSizeStyle: StyleProp<TextStyle>;
  currentValue: T | null;
  allowReselect: boolean;
  onValueChange: (value: T) => void;
}) {
  const labelStyle = useMemo(
    () => [styles.label, labelSizeStyle, isSelected && styles.labelSelected],
    [labelSizeStyle, isSelected],
  );
  const handlePress = useCallback(() => {
    if (!option.disabled && (allowReselect || option.value !== currentValue)) {
      if (isNative) void Haptics.selectionAsync().catch(() => {});
      onValueChange(option.value);
    }
  }, [allowReselect, option.disabled, option.value, currentValue, onValueChange]);
  const pressableStyle = useCallback(
    ({
      hovered,
      pressed,
      focused,
    }: PressableStateCallbackType & { hovered?: boolean; focused?: boolean }) => [
      styles.segment,
      segmentSizeStyle,
      hasTrack && styles.trackSegment,
      hasTrack && hideLabels && styles.trackSegmentIconOnly,
      isSelected && !hasTrack && styles.segmentSelected,
      Boolean(hovered) && !isSelected && styles.segmentHover,
      pressed && !isSelected && styles.segmentPressed,
      hasTrack && focused && styles.trackFocused,
      option.disabled && styles.segmentDisabled,
    ],
    [hasTrack, hideLabels, isSelected, option.disabled, segmentSizeStyle],
  );
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { x, width } = event.nativeEvent.layout;
      onFrame(index, { x, width });
    },
    [index, onFrame],
  );
  const accessibilityState = useMemo(
    () => ({ selected: isSelected, disabled: option.disabled }),
    [isSelected, option.disabled],
  );
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={option.accessibilityLabel ?? option.label}
      accessibilityState={accessibilityState}
      aria-selected={isSelected}
      aria-pressed={hasTrack ? isSelected : undefined}
      disabled={option.disabled}
      testID={option.testID}
      onPress={handlePress}
      onLayout={handleLayout}
      style={pressableStyle}
    >
      {option.icon ? (
        <ThemedSegmentIcon
          icon={option.icon}
          iconSize={iconSize}
          uniProps={isSelected ? selectedIconMapping : mutedIconMapping}
        />
      ) : null}
      {hideLabels ? null : (
        <Text style={labelStyle} numberOfLines={1}>
          {option.label}
        </Text>
      )}
    </Pressable>
  );

  if (!hideLabels) return button;

  return (
    <Tooltip delayDuration={250} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom" align="center" offset={6}>
        <Text style={styles.tooltipText}>{option.accessibilityLabel ?? option.label}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

const styles = StyleSheet.create((theme) => {
  const geometry = createControlGeometry(theme);

  return {
    container: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: "transparent",
      gap: theme.spacing[1],
    },
    containerSm: {
      ...geometry.segmentedContainerSm,
    },
    containerMd: {
      ...geometry.segmentedContainerMd,
    },
    track: {
      position: "relative",
      flexShrink: 0,
      gap: 0,
      padding: 2,
      borderRadius: skinRadius(theme, 7),
      backgroundColor: theme.colors.surface2,
    },
    thumb: {
      position: "absolute",
      top: 2,
      bottom: 2,
      borderRadius: skinRadius(theme, 5),
      backgroundColor: theme.colors.surfaceRaised,
      borderWidth: theme.borderWidth[1],
      borderColor: theme.colors.border,
      // Android draws an elevated view over its later siblings, which would cover the labels.
      elevation: 0,
    },
    segment: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
      gap: theme.spacing[1],
    },
    segmentSm: {
      ...geometry.segmentedSegmentSm,
    },
    segmentMd: {
      ...geometry.segmentedSegmentMd,
    },
    trackSegment: {
      // Content width: a fixed basis clipped labels longer than "Agent".
      flexBasis: "auto",
      minWidth: 56,
      borderRadius: skinRadius(theme, 5),
      borderWidth: theme.borderWidth[1],
      borderColor: "transparent",
    },
    trackSegmentIconOnly: {
      minWidth: 28,
      paddingHorizontal: 6,
    },
    tooltipText: {
      fontSize: theme.fontSize.sm,
      color: theme.colors.foreground,
    },
    trackFocused: { borderColor: theme.colors.borderAccent },
    segmentSelected: {
      backgroundColor: theme.colors.surface3,
    },
    segmentHover: {
      backgroundColor: theme.colors.surface2,
    },
    segmentPressed: {
      backgroundColor: theme.colors.surface3,
    },
    segmentDisabled: {
      opacity: theme.opacity[50],
    },
    iconContainer: {
      alignItems: "center",
      justifyContent: "center",
    },
    label: {
      color: theme.colors.foregroundMuted,
      fontWeight: theme.fontWeight.medium,
    },
    labelSm: {
      ...geometry.segmentedLabelSm,
    },
    labelMd: {
      ...geometry.segmentedLabelMd,
    },
    labelSelected: {
      color: theme.colors.foreground,
    },
  };
});
