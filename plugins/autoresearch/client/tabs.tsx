import { ScrollView } from "@pimi/plugin/client/ui";
import { useCallback } from "react";
import { Pressable, Text } from "react-native";
import type { Styles } from "./styles.js";

export interface TabItem<Id extends string> {
  id: Id;
  label: string;
}

function Tab<Id extends string>(props: {
  item: TabItem<Id>;
  active: boolean;
  styles: Styles;
  onChange(id: Id): void;
}) {
  const { item, onChange, styles } = props;
  const press = useCallback(() => onChange(item.id), [onChange, item.id]);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={props.active ? SELECTED : UNSELECTED}
      onPress={press}
      style={props.active ? styles.tabActive : styles.tab}
    >
      <Text style={props.active ? styles.tabTextActive : styles.tabText}>{item.label}</Text>
    </Pressable>
  );
}

const SELECTED = { selected: true } as const;
const UNSELECTED = { selected: false } as const;

/** A row of tabs. Scrolls sideways when the labels do not fit. */
export function Tabs<Id extends string>(props: {
  tabs: readonly TabItem<Id>[];
  active: Id;
  styles: Styles;
  onChange(id: Id): void;
}) {
  const { styles } = props;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabsScroll}
      contentContainerStyle={styles.tabsContent}
    >
      {props.tabs.map((item) => (
        <Tab
          key={item.id}
          item={item}
          active={item.id === props.active}
          styles={styles}
          onChange={props.onChange}
        />
      ))}
    </ScrollView>
  );
}
