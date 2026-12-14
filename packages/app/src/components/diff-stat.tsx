import { View, Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { formatDiffCount } from "@/git/file-header-presentation";

interface DiffStatProps {
  additions: number;
  deletions: number;
  additionsIncomplete?: boolean;
  testID?: string;
}

export function DiffStat({ additions, deletions, additionsIncomplete, testID }: DiffStatProps) {
  const showAdditions = additions > 0 || deletions === 0;
  const showDeletions = deletions > 0 || additions === 0;
  return (
    <View style={styles.row} testID={testID}>
      {showAdditions ? (
        <Text style={styles.additions}>
          +{formatDiffCount(additions)}
          {additionsIncomplete ? "…" : null}
        </Text>
      ) : null}
      {showDeletions ? <Text style={styles.deletions}>-{formatDiffCount(deletions)}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    height: 20,
    gap: 4,
    flexShrink: 0,
  },
  additions: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
    fontVariant: ["tabular-nums"],
    color: theme.colors.statusSuccess,
  },
  deletions: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
    fontVariant: ["tabular-nums"],
    color: theme.colors.statusDanger,
  },
}));
