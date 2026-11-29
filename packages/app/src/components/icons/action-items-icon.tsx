// Pimi. PolyForm-Noncommercial-1.0.0.
import Svg, { Path } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

/** What the agent is tracking for this chat: a ring with a check and a dotted run of progress. */
export function ActionItemsIcon({
  size = 24,
  color = "currentColor",
  strokeWidth = 1.75,
}: IconProps) {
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
      <Path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5" />
      <Path d="M12 3.5a8.5 8.5 0 0 0-6 2.5" strokeDasharray="0.1 3.2" />
      <Path d="M8.3 12.3l2.6 2.6 4.8-5.3" />
    </Svg>
  );
}
