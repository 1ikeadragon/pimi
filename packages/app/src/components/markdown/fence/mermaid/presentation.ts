import type { TextStyle, ViewStyle } from "react-native";

/**
 * The smallest scale a diagram is drawn at to fit its column; below it the diagram keeps this
 * scale and scrolls sideways. At 0.9 Mermaid's 14px labels draw at 12.6px.
 */
export const MIN_FIT_SCALE = 0.9;

export function getDiagramBoxStyle(style: TextStyle): ViewStyle {
  return {
    backgroundColor: style.backgroundColor,
    borderColor: style.borderColor,
    borderRadius: style.borderRadius,
    borderWidth: style.borderWidth,
    padding: style.padding,
  };
}
