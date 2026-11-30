// Pimi. PolyForm-Noncommercial-1.0.0.
import Svg, { Path, Rect } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

/** A skill is a saved playbook an agent can pick up: a page with a bookmark ribbon. */
export function SkillsIcon({ size = 24, color = "currentColor", strokeWidth = 1.75 }: IconProps) {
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
      <Rect x={4} y={3.5} width={16} height={17} rx={3} />
      <Path d="M13.5 3.5v6.5l2.25-1.6 2.25 1.6V3.5" />
      <Path d="M8 14h8" />
      <Path d="M8 17.2h4.5" />
    </Svg>
  );
}
