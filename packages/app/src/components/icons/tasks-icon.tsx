// Pimi. PolyForm-Noncommercial-1.0.0.
import Svg, { Path, Rect } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

/** The user's own task cards, across chats: two stacked cards, nothing like a checklist. */
export function TasksIcon({ size = 24, color = "currentColor", strokeWidth = 1.75 }: IconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Rect x={3.5} y={8} width={13} height={12.5} rx={3} />
      <Path d="M7.5 3.5H17a3.5 3.5 0 0 1 3.5 3.5v9" />
      <Path d="M7.5 14.2h5" />
    </Svg>
  );
}
