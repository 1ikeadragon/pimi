import { useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { markdownCopyImageSourcesDataSet } from "@/assistant-selection-copy/markup";
import { isWeb } from "@/constants/platform";
import { density } from "@/styles/density";

// The Markdown library styles web tables inline with a full grid and has no table override.
// Scoped to reply blocks, this keeps only horizontal rules and a quiet uppercase header; the
// inline border colour is kept, only its width changes.
const TABLE_STYLE_ID = "pimi-markdown-tables";
const TABLE_RULES =
  "[data-pmd-stack] table{border-width:0!important}" +
  "[data-pmd-stack] th,[data-pmd-stack] td{border-width:0 0 1px 0!important}" +
  "[data-pmd-stack] tr:last-child td{border-bottom-width:0!important}" +
  "[data-pmd-stack] th{text-transform:uppercase;font-size:11px!important;letter-spacing:.04em;font-weight:600!important}";
const STACK_DATASET = { pmdStack: "" } as const;

function ensureTableRules() {
  if (!isWeb || typeof document === "undefined" || document.getElementById(TABLE_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = TABLE_STYLE_ID;
  style.textContent = TABLE_RULES;
  document.head.appendChild(style);
}
ensureTableRules();

/** Stacks Markdown blocks rendered as separate views with the same gap the text puts between its blocks. */
export function MarkdownBlockStack({
  imageSources,
  children,
}: {
  imageSources?: Record<string, string>;
  children: ReactNode;
}) {
  const dataSet = useMemo(() => {
    if (!isWeb) return undefined;
    return imageSources
      ? { ...STACK_DATASET, ...markdownCopyImageSourcesDataSet(imageSources) }
      : STACK_DATASET;
  }, [imageSources]);
  return (
    <View style={styles.stack} dataSet={dataSet}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: density.blockGap },
});
