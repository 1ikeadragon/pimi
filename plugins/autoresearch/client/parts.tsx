import { copyText, Icon, useToast } from "@pimi/plugin/client/ui";
import { useCallback, useState, type ReactNode } from "react";
import { Pressable, Text, View, type TextStyle } from "react-native";
import { ActionButton } from "./action-button.js";
import { useLab } from "./lab-context.js";
import type { StatusDot } from "./format.js";
import type { Styles } from "./styles.js";

const DOT_STYLE = { running: "dotRunning", success: "dotSuccess", danger: "dotDanger" } as const;

/** A status as the sidebar shows an agent's: a colored dot and a plain label. */
export function Status(props: { label: string; dot: StatusDot; styles: Styles }) {
  const { styles, dot } = props;
  return (
    <View style={styles.status}>
      {dot === "idle" ? null : <View style={styles[DOT_STYLE[dot]]} />}
      <Text style={styles.muted}>{props.label}</Text>
    </View>
  );
}

/** Pressable text that reports its own `value`. */
export function LinkText(props: {
  label: string;
  value: string;
  style: TextStyle;
  onPress(value: string): void;
}) {
  const { value, onPress } = props;
  const press = useCallback(() => onPress(value), [onPress, value]);
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={props.label} onPress={press}>
      <Text style={props.style}>{props.label}</Text>
    </Pressable>
  );
}

/** A candidate id that selects the candidate when pressed. */
export function CandidateLink(props: { id: string; label?: string }) {
  const { styles, select } = useLab();
  return (
    <LinkText
      label={props.label ?? props.id}
      value={props.id}
      style={styles.link}
      onPress={select}
    />
  );
}

export function Chip(props: {
  label: string;
  value: string;
  active: boolean;
  styles: Styles;
  onPress(value: string): void;
}) {
  const { value, onPress, styles } = props;
  const press = useCallback(() => onPress(value), [onPress, value]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={props.active ? SELECTED : UNSELECTED}
      onPress={press}
      style={props.active ? styles.chipActive : styles.chip}
    >
      <Text style={props.active ? styles.chipTextActive : styles.chipText}>{props.label}</Text>
    </Pressable>
  );
}

const SELECTED = { selected: true } as const;
const UNSELECTED = { selected: false } as const;

export function Collapsible(props: {
  title: string;
  styles: Styles;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  const { styles } = props;
  const [open, setOpen] = useState(props.initiallyOpen ?? false);
  const toggle = useCallback(() => setOpen((current) => !current), []);
  return (
    <View style={styles.stack4}>
      <Pressable accessibilityRole="button" accessibilityLabel={props.title} onPress={toggle}>
        <Text style={styles.link}>{`${open ? "Hide" : "Show"} ${props.title}`}</Text>
      </Pressable>
      {open ? props.children : null}
    </View>
  );
}

/** Selectable text cut to `lines`, with a Show more toggle when it is long enough to need one. */
export function ClampedText(props: {
  text: string;
  lines: number;
  style: TextStyle;
  styles: Styles;
}) {
  const { text, lines, styles } = props;
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((current) => !current), []);
  // Not measured: a text counts as long when it has more line breaks or characters than fit.
  const long = text.split("\n").length > lines || text.length > lines * 70;
  return (
    <View style={styles.stack4}>
      <Text selectable style={props.style} numberOfLines={open ? undefined : lines}>
        {text}
      </Text>
      {long ? (
        <Pressable accessibilityRole="button" onPress={toggle}>
          <Text style={styles.link}>{open ? "Show less" : "Show more"}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function CopyButton(props: { label: string; text: string; styles: Styles }) {
  const toast = useToast();
  const { text } = props;
  const press = useCallback(() => {
    copyText(text).then(
      () => toast.show("Copied", { variant: "success" }),
      () => toast.error("Copy is not available here"),
    );
  }, [text, toast]);
  return <ActionButton label={props.label} styles={props.styles} onPress={press} />;
}

export function OpenChatButton(props: { agentId: string | null }) {
  const { styles, openAgent } = useLab();
  const { agentId } = props;
  const open = useCallback(() => {
    if (agentId) openAgent?.(agentId);
  }, [agentId, openAgent]);
  if (!agentId || !openAgent) return null;
  return <ActionButton label="Open chat" styles={styles} onPress={open} />;
}

const OPEN_HIT_SLOP = 8;

/** External-link icon that opens the candidate in the full view. */
export function OpenFullView(props: { id: string }) {
  const { styles, open } = useLab();
  const { id } = props;
  const press = useCallback(() => open(id), [open, id]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${id} in full view`}
      hitSlop={OPEN_HIT_SLOP}
      onPress={press}
    >
      <Icon name="ExternalLink" size={15} color={String(styles.muted.color)} />
    </Pressable>
  );
}
