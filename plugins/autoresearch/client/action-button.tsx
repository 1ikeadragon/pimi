import { Pressable, Text } from "react-native";
import type { Styles } from "./styles.js";

export function ActionButton(props: {
  label: string;
  onPress(): void;
  styles: Styles;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      style={props.disabled ? props.styles.buttonDisabled : props.styles.button}
    >
      <Text style={props.danger ? props.styles.dangerText : props.styles.buttonText}>
        {props.label}
      </Text>
    </Pressable>
  );
}
