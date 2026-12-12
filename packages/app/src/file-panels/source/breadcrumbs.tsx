import { Fragment } from "react";
import { Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { Theme } from "@/styles/theme";

const ThemedChevron = withUnistyles(ChevronRight);
const chevronMapping = (theme: Theme) => ({ color: theme.colors.foregroundExtraMuted });

/** The file's path under the editor tabs, one segment per folder, as VS Code shows it. */
export function Breadcrumbs({ path }: { path: string }) {
  const segments = path.split("/").filter((segment) => segment.length > 0);
  const last = segments.length - 1;
  return (
    <View style={styles.bar} testID="file-breadcrumbs">
      {segments.map((segment, index) => (
        // eslint-disable-next-line react/no-array-index-key -- a path's segments are positional
        <Fragment key={index}>
          {index > 0 ? <ThemedChevron size={12} uniProps={chevronMapping} /> : null}
          <Text style={index === last ? styles.current : styles.segment} numberOfLines={1}>
            {segment}
          </Text>
        </Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  bar: {
    height: 20,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 10,
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.borderWindow,
    backgroundColor: theme.colors.surfaceWindow,
    overflow: "hidden",
  },
  segment: { color: theme.colors.foregroundMuted, fontSize: 11, flexShrink: 1 },
  current: { color: theme.colors.foreground, fontSize: 11, fontWeight: "500", flexShrink: 0 },
}));
