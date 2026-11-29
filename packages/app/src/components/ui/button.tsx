import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useContainedControlSize } from "@/components/ui/control-size";
import {
  default as React,
  useCallback,
  useMemo,
  useState,
  type ComponentType,
  type PropsWithChildren,
  type ReactElement,
  type ReactNode,
} from "react";
import { Pressable, Text, View } from "react-native";
import type {
  PressableProps,
  PressableStateCallbackType,
  StyleProp,
  TextStyle,
  ViewStyle,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { createControlGeometry } from "@/components/ui/control-geometry";
import type { Theme } from "@/styles/theme";
import { BUTTON_CLASS_NAME, PRESS_CLASS_NAME, SOLID_BUTTON_CLASS_NAME } from "@/styles/motion";
import { isNative } from "@/constants/platform";

/** `xs` is for chips and in-row actions, `sm` for bars and cards, `md` for forms and dialogs. */
export type ButtonSize = "xs" | "sm" | "md";
type ButtonVariant = "primary" | "accent" | "secondary" | "ghost" | "destructive";

type LeftIcon =
  | ReactElement
  | ComponentType<{ color: string; size: number }>
  | ((color: string) => ReactElement)
  | null;

interface ButtonIconProps {
  loading: boolean;
  leftIcon?: LeftIcon;
  iconSize: number;
  iconColor: string;
}

function ButtonIcon({ loading, leftIcon, iconSize, iconColor }: ButtonIconProps) {
  if (loading) {
    return (
      <View>
        <LoadingSpinner size="small" color={iconColor} />
      </View>
    );
  }

  if (!leftIcon) return null;

  if (typeof leftIcon === "object" && "type" in leftIcon) {
    return <View>{leftIcon}</View>;
  }

  if (
    typeof leftIcon === "function" &&
    !leftIcon.prototype?.isReactComponent &&
    leftIcon.length > 0
  ) {
    return <View>{(leftIcon as (color: string) => ReactElement)(iconColor)}</View>;
  }

  const Icon = leftIcon as ComponentType<{ color: string; size: number }>;
  return (
    <View>
      <Icon color={iconColor} size={iconSize} />
    </View>
  );
}

const ThemedButtonIcon = withUnistyles(ButtonIcon);

const foregroundIconMapping = (theme: Theme) => ({ iconColor: theme.colors.foreground });
const primaryIconMapping = (theme: Theme) => ({ iconColor: theme.colors.surface0 });
const destructiveIconMapping = (theme: Theme) => ({ iconColor: theme.colors.destructive });
const foregroundMutedIconMapping = (theme: Theme) => ({
  iconColor: theme.colors.foregroundMuted,
});
const accentForegroundIconMapping = (theme: Theme) => ({
  iconColor: theme.colors.accentForeground,
});

const styles = StyleSheet.create((theme) => {
  const geometry = createControlGeometry(theme);

  return {
    base: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderRadius: theme.borderRadius.lg,
      borderWidth: theme.skin.border.control,
      borderColor: "transparent",
      borderStyle: theme.skin.dashed ? "dashed" : "solid",
      _web: { _classNames: [PRESS_CLASS_NAME, BUTTON_CLASS_NAME] },
    },
    xs: { ...geometry.buttonXs },
    md: { ...geometry.buttonMd },
    sm: { ...geometry.buttonSm },
    iconOnlyXs: geometry.buttonIconOnlyXs,
    iconOnlySm: geometry.buttonIconOnlySm,
    iconOnlyMd: geometry.buttonIconOnlyMd,
    primary: {
      backgroundColor: theme.colors.foreground,
      borderColor: theme.colors.foreground,
      _web: { _classNames: SOLID_BUTTON_CLASS_NAME },
    },
    primaryHovered: { opacity: 0.9 },
    accent: {
      backgroundColor: theme.colors.accent,
      borderColor: theme.colors.accent,
      _web: { _classNames: SOLID_BUTTON_CLASS_NAME },
    },
    accentHovered: {
      backgroundColor: theme.colors.accentBright,
      borderColor: theme.colors.accentBright,
    },
    secondary: {
      backgroundColor: "transparent",
      borderColor: theme.colors.borderAccent,
    },
    secondaryHovered: { backgroundColor: theme.colors.surface2 },
    ghost: {
      backgroundColor: "transparent",
      borderColor: "transparent",
    },
    ghostHovered: { backgroundColor: theme.colors.surface3 },
    destructive: {
      backgroundColor: "transparent",
      borderColor: `${theme.colors.destructive}66`,
    },
    destructiveHovered: { backgroundColor: `${theme.colors.destructive}1a` },
    pressed: {
      opacity: 0.85,
    },
    pressedWeb: {
      transform: [{ scale: theme.skin.pressScale }, { translateY: theme.skin.pressOffset }],
    },
    pressedGhostWeb: {
      transform: [
        { scale: theme.skin.pressScale < 1 ? theme.skin.pressScale - 0.01 : 1 },
        { translateY: theme.skin.pressOffset },
      ],
    },
    disabled: {
      opacity: theme.opacity[50],
    },
    text: {
      color: theme.colors.foreground,
      ...geometry.buttonTextMd,
      fontWeight: theme.fontWeight.medium,
      textTransform: theme.skin.labelUpper ? "uppercase" : "none",
      letterSpacing: theme.skin.labelUpper ? theme.skin.labelTracking : 0,
    },
    textSm: {
      ...geometry.buttonTextSm,
    },
    textXs: {
      ...geometry.buttonTextXs,
    },
    textPrimary: {
      color: theme.colors.surface0,
    },
    textAccent: {
      color: theme.colors.accentForeground,
    },
    textDestructive: {
      color: theme.colors.destructive,
    },
    textGhost: {
      color: theme.colors.foregroundMuted,
    },
    textGhostHovered: {
      color: theme.colors.foreground,
    },
  };
});

// Web answers a press with a scale that PRESS_CLASS_NAME eases; native dims.
function resolvePressedStyle(variant: ButtonVariant): ViewStyle {
  if (isNative) return styles.pressed;
  return variant === "ghost" ? styles.pressedGhostWeb : styles.pressedWeb;
}

// Looked up per render: Unistyles resolves `styles.*` against the current theme when read.
const ICON_ONLY_KEY = { xs: "iconOnlyXs", sm: "iconOnlySm", md: "iconOnlyMd" } as const;
function variantStyleOf(variant: ButtonVariant): ViewStyle {
  return styles[variant];
}
function hoverStyleOf(variant: ButtonVariant): ViewStyle {
  return styles[`${variant}Hovered`];
}
function sizeStyleOf(size: ButtonSize): ViewStyle {
  return styles[size];
}
function iconOnlyStyleOf(size: ButtonSize): ViewStyle {
  return styles[ICON_ONLY_KEY[size]];
}
const ICON_SIZES: Record<ButtonSize, number> = { xs: 13, sm: 14, md: 15 };

export function Button({
  children,
  variant = "secondary",
  size: sizeProp,
  leftIcon,
  trailing,
  style,
  textStyle,
  numberOfLines,
  disabled,
  loading = false,
  accessibilityRole,
  accessibilityState: accessibilityStateProp,
  onHoverIn,
  onHoverOut,
  ...props
}: PropsWithChildren<
  Omit<PressableProps, "style"> & {
    ref?: React.Ref<View>;
    variant?: ButtonVariant;
    size?: ButtonSize;
    leftIcon?: LeftIcon;
    trailing?: ReactNode;
    style?: StyleProp<ViewStyle>;
    textStyle?: StyleProp<TextStyle>;
    numberOfLines?: number;
    loading?: boolean;
  }
>) {
  const [hovered, setHovered] = useState(false);
  const containedSize = useContainedControlSize();
  const size: ButtonSize = sizeProp ?? containedSize ?? "md";
  const isDisabled = disabled || loading;

  const variantStyle = variantStyleOf(variant);
  const hoverStyle = hovered && !isDisabled ? hoverStyleOf(variant) : null;
  const isIconOnly = children == null && leftIcon != null;
  const sizeStyle = sizeStyleOf(size);
  const iconOnlyStyle = iconOnlyStyleOf(size);
  const isGhostHovered = hovered && variant === "ghost";

  // The caller's handlers run too: a button that warms data on hover must not lose them here.
  const handleHoverIn = useCallback<NonNullable<PressableProps["onHoverIn"]>>(
    (event) => {
      setHovered(true);
      onHoverIn?.(event);
    },
    [onHoverIn],
  );
  const handleHoverOut = useCallback<NonNullable<PressableProps["onHoverOut"]>>(
    (event) => {
      setHovered(false);
      onHoverOut?.(event);
    },
    [onHoverOut],
  );

  const pressableStyle = useCallback(
    ({ pressed }: PressableStateCallbackType): StyleProp<ViewStyle> => [
      styles.base,
      sizeStyle,
      isIconOnly ? iconOnlyStyle : null,
      variantStyle,
      hoverStyle,
      pressed ? resolvePressedStyle(variant) : null,
      isDisabled ? styles.disabled : null,
      style,
    ],
    [sizeStyle, isIconOnly, iconOnlyStyle, variantStyle, hoverStyle, variant, isDisabled, style],
  );

  const resolvedTextStyle = useMemo(
    () => [
      styles.text,
      size === "sm" ? styles.textSm : null,
      size === "xs" ? styles.textXs : null,
      variant === "primary" ? styles.textPrimary : null,
      variant === "accent" ? styles.textAccent : null,
      variant === "destructive" ? styles.textDestructive : null,
      variant === "ghost" ? styles.textGhost : null,
      textStyle,
      isGhostHovered ? styles.textGhostHovered : null,
    ],
    [size, variant, textStyle, isGhostHovered],
  );

  const accessibilityState = useMemo(
    () => ({ ...accessibilityStateProp, disabled: isDisabled, busy: loading }),
    [accessibilityStateProp, isDisabled, loading],
  );

  function resolveIconMapping() {
    if (variant === "primary") return primaryIconMapping;
    if (variant === "accent") return accentForegroundIconMapping;
    if (variant === "destructive") return destructiveIconMapping;
    if (variant === "ghost") {
      return isGhostHovered ? foregroundIconMapping : foregroundMutedIconMapping;
    }
    return foregroundIconMapping;
  }

  return (
    <Pressable
      {...props}
      accessibilityRole={accessibilityRole ?? "button"}
      accessibilityState={accessibilityState}
      disabled={isDisabled}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      style={pressableStyle}
    >
      <ThemedButtonIcon
        loading={loading}
        leftIcon={leftIcon}
        iconSize={ICON_SIZES[size]}
        uniProps={resolveIconMapping()}
      />
      {children != null ? (
        <Text numberOfLines={numberOfLines} style={resolvedTextStyle}>
          {children}
        </Text>
      ) : null}
      {trailing}
    </Pressable>
  );
}
