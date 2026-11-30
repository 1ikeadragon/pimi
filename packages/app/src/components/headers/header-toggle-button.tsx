import { type ReactElement, type ReactNode } from "react";
import { Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Shortcut } from "@/components/ui/shortcut";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { isWeb } from "@/constants/platform";
import {
  iconButtonChromeFrameStyle,
  useIconButtonChromeStyle,
  type IconButtonChromeSize,
} from "@/components/ui/icon-button-chrome";

interface HeaderToggleButtonState {
  hovered: boolean;
  pressed: boolean;
}

interface HeaderToggleButtonProps extends Omit<PressableProps, "style" | "onPress" | "children"> {
  onPress: NonNullable<PressableProps["onPress"]>;
  tooltipLabel: string;
  tooltipContent?: ReactNode;
  /** A shortcut help id from the binding table. The tooltip shows the keys that fire it now. */
  tooltipAction?: string;
  /** Fixed keys, for a control whose key is not in the binding table. */
  tooltipKeys?: ShortcutKey[];
  tooltipSide: "left" | "right" | "top" | "bottom";
  tooltipDelayDuration?: number;
  style?: StyleProp<ViewStyle>;
  /** Defaults to the titlebar's large chrome. */
  size?: IconButtonChromeSize;
  /** Keeps the highlight on while what the button opens is showing. */
  active?: boolean;
  children: ReactNode | ((state: HeaderToggleButtonState) => ReactNode);
}

export function HeaderToggleButton({
  onPress,
  tooltipLabel,
  tooltipContent,
  tooltipAction,
  tooltipKeys,
  tooltipSide,
  tooltipDelayDuration = 0,
  style,
  size = "large",
  active,
  disabled,
  children,
  ...props
}: HeaderToggleButtonProps): ReactElement {
  const tooltipTestID =
    typeof props.testID === "string" && props.testID.length > 0
      ? `${props.testID}-tooltip`
      : undefined;
  const expandedState = (props.accessibilityState as { expanded?: boolean } | undefined)?.expanded;
  const ariaExpandedProps =
    isWeb && typeof expandedState === "boolean"
      ? ({ "aria-expanded": expandedState } as Record<string, boolean>)
      : null;

  const combinedStyle = useIconButtonChromeStyle({
    size,
    active,
    disabled: Boolean(disabled),
    style,
  });

  return (
    <Tooltip delayDuration={tooltipDelayDuration} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger
        {...props}
        {...ariaExpandedProps}
        disabled={disabled}
        onPress={onPress}
        style={combinedStyle}
      >
        {typeof children === "function"
          ? (state: { pressed: boolean; hovered?: boolean }) =>
              children({ hovered: Boolean(state.hovered), pressed: state.pressed })
          : children}
      </TooltipTrigger>
      <TooltipContent testID={tooltipTestID} side={tooltipSide} align="center" offset={8}>
        {tooltipContent ?? (
          <View style={styles.tooltipRow}>
            <Text style={styles.tooltipText}>{tooltipLabel}</Text>
            <Shortcut action={tooltipAction} keys={tooltipKeys} style={styles.shortcut} />
          </View>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

const styles = StyleSheet.create((theme) => ({
  tooltipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
  shortcut: {},
}));

export const headerIconSlotStyle = {
  slot: iconButtonChromeFrameStyle("large"),
};
