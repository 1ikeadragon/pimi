// Pimi. PolyForm-Noncommercial-1.0.0.
import Svg, { Path, Rect } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

/** Changes waiting for a look: an added line over a removed one, as a diff shows them. */
export function ReviewIcon({ size = 24, color = "currentColor", strokeWidth = 1.75 }: IconProps) {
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
      <Rect x={3.5} y={3.5} width={17} height={17} rx={3.5} />
      <Path d="M7.5 9h3.5M9.25 7.25v3.5" />
      <Path d="M13.5 9h3" />
      <Path d="M7.5 15h3.5" />
      <Path d="M13.5 15h3" />
    </Svg>
  );
}
