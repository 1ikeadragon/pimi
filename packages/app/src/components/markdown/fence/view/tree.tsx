import { useMemo, type ComponentType } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  FLOW_KINDS,
  type FlowKind,
  type TreeItemNode,
  type TreeNode,
} from "@pimi/protocol/chat-view";
import { identityForeground } from "@/styles/identity-colors";
import { inlineUnistylesStyle } from "@/styles/unistyles-inline-style";
import { KIND_HUE, KIND_ICON } from "./flow";

const INDENT = 18;
const ICON_SIZE = 15;

interface Row {
  key: string;
  depth: number;
  item: TreeItemNode;
}

/** Items in reading order with their depth, so the tree draws as one flat list. */
function flattenTree(items: readonly TreeItemNode[]): Row[] {
  const rows: Row[] = [];
  const pending = items.map((item, index) => ({ item, depth: 0, key: `${index}` })).toReversed();
  while (pending.length) {
    const { item, depth, key } = pending.pop()!;
    rows.push({ key, depth, item });
    const children = item.children ?? [];
    for (let index = children.length - 1; index >= 0; index--) {
      pending.push({ item: children[index], depth: depth + 1, key: `${key}.${index}` });
    }
  }
  return rows;
}

/** One themed icon component per kind, built once: the colour follows the theme. */
const KIND_ICONS = Object.fromEntries(
  FLOW_KINDS.map((kind) => {
    const hue = KIND_HUE[kind];
    return [
      kind,
      withUnistyles(KIND_ICON[kind], (theme) => ({
        color: hue ? identityForeground(hue, theme.colorScheme) : theme.colors.foregroundMuted,
      })),
    ];
  }),
) as unknown as Record<FlowKind, ComponentType<{ size: number }>>;

export function TreeView({ node }: { node: TreeNode }) {
  const rows = useMemo(() => flattenTree(node.items), [node.items]);
  return (
    <View style={styles.tree} testID="chat-view-tree">
      {rows.map(({ key, depth, item }) => {
        const kind = item.kind ?? (item.children ? "service" : "file");
        const Icon = KIND_ICONS[kind];
        return (
          <View
            key={key}
            style={[styles.row, inlineUnistylesStyle({ paddingLeft: depth * INDENT })]}
          >
            <Icon size={ICON_SIZE} />
            <Text selectable style={[styles.label, item.children ? styles.folder : null]}>
              {item.label}
            </Text>
            {item.detail ? <Text style={styles.detail}>{item.detail}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  tree: { gap: theme.spacing[1.5], minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2], minWidth: 0 },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontFamily: theme.fontFamily.mono,
    flexShrink: 0,
  },
  folder: { fontWeight: theme.fontWeight.medium },
  detail: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm, flexShrink: 1 },
}));
