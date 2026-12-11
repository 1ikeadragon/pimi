import { memo, useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import Svg, { G, Path, Rect, Text as SvgText } from "react-native-svg";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type {
  SchemaFieldDiff,
  WalkthroughDeltaStatus,
  WalkthroughFileNode,
  WalkthroughSymbolNode,
} from "@pimi/protocol/review-walkthrough";
import {
  AutomationCanvasViewport,
  type CanvasReveal,
} from "@/components/automations/automation-canvas-viewport";
import { PressHighlight } from "@/components/ui/press-highlight";
import type { Theme } from "@/styles/theme";
import { inlineUnistylesStyle } from "@/styles/unistyles-inline-style";
import type { LayoutEdge, LayoutNode, WalkthroughGraphLayout } from "./layout";

interface GraphCanvasProps {
  layout: WalkthroughGraphLayout;
  fitKey: string;
  selectedNodeId: string | null;
  reveal: CanvasReveal | null;
  highlightedNodeIds?: ReadonlySet<string>;
  onSelectNode: (id: string | null) => void;
}

type AccentTone = "schema" | "added" | "removed" | "changed" | "modified" | "neutral";

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function shortFilePath(filePath: string): string {
  const parts = filePath.split("/");
  if (parts.length <= 2) return filePath;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

function kindShortLabel(kind: WalkthroughSymbolNode["kind"]): string {
  if (kind === "schema") return "SCHEMA";
  if (kind === "function") return "FN";
  if (kind === "method") return "METHOD";
  if (kind === "component") return "COMP";
  if (kind === "class") return "CLASS";
  if (kind === "constant") return "CONST";
  return "FILE";
}

function tierShortLabel(tier: WalkthroughFileNode["analysisTier"]): string {
  if (tier === "ts-ast") return "TS AST";
  if (tier === "lezer-cst") return "CST";
  return "FILE";
}

function deltaSymbol(status: WalkthroughDeltaStatus): string {
  if (status === "added") return "+";
  if (status === "removed") return "-";
  if (status === "changed") return "~";
  return "·";
}

function symbolTone(node: WalkthroughSymbolNode): AccentTone {
  if (node.kind === "schema") return "schema";
  if (node.breakingChange || node.changeKind === "removed") return "removed";
  if (node.changeKind === "added") return "added";
  if (node.changeKind === "signature_changed") return "changed";
  if (node.changeKind === "modified") return "modified";
  return "neutral";
}

function fileTone(file: WalkthroughFileNode): AccentTone {
  if (file.schemaChangeCount > 0) return "schema";
  if (file.signatureChangeCount > 0) return "changed";
  return "modified";
}

function edgeColor(edge: LayoutEdge, theme: Theme): string {
  if (edge.isCyclic) return theme.colors.statusDanger;
  if (edge.kind === "schema_in" || edge.kind === "schema_flow") return theme.colors.statusMerged;
  if (edge.kind === "schema_out") return theme.colors.statusSuccess;
  if (edge.kind === "schema_ref" || edge.kind === "type_imports")
    return theme.colors.chartSeries[0];
  if (edge.kind === "renders") return theme.colors.statusWarning;
  if (edge.kind === "calls") return theme.colors.foregroundMuted;
  return theme.colors.foregroundExtraMuted;
}

function formatFieldLine(field: SchemaFieldDiff): string {
  const opt = (field.optionalAfter ?? field.optionalBefore) ? "?" : "";
  const typeText =
    field.status === "changed"
      ? `${field.beforeType ?? "?"}→${field.afterType ?? "?"}`
      : (field.afterType ?? field.beforeType ?? "");
  const suffix = typeText ? `: ${typeText}` : "";
  return `${deltaSymbol(field.status)} ${field.name}${opt}${suffix}`;
}

function formatInputsLine(node: WalkthroughSymbolNode): string {
  return node.inputs
    .map((p) => {
      const opt = (p.optionalAfter ?? p.optionalBefore) ? "?" : "";
      const t = p.afterType ?? p.beforeType;
      const prefix = p.status === "unchanged" ? "" : deltaSymbol(p.status);
      return t ? `${prefix}${p.name}${opt}: ${t}` : `${prefix}${p.name}${opt}`;
    })
    .join(", ");
}

function formatOutputLine(node: WalkthroughSymbolNode): string {
  if (!node.output) return "";
  if (node.output.status === "changed") {
    return `${node.output.beforeType ?? "?"} → ${node.output.afterType ?? "?"}`;
  }
  return node.output.afterType ?? node.output.beforeType ?? "";
}

function fieldLineStyle(status: WalkthroughDeltaStatus) {
  if (status === "added") return styles.fieldAdded;
  if (status === "removed") return styles.fieldRemoved;
  if (status === "changed") return styles.fieldChanged;
  return styles.fieldUnchanged;
}

interface EdgeLayerProps {
  width: number;
  height: number;
  edges: readonly LayoutEdge[];
  selectedNodeId: string | null;
  theme: Theme;
}

const EdgeLayerInner = memo(function EdgeLayerInner({
  width,
  height,
  edges,
  selectedNodeId,
  theme,
}: EdgeLayerProps) {
  const showAllLabels = edges.length <= 16;
  return (
    <Svg width={width} height={height} style={styles.svgLayer} pointerEvents="none">
      {edges.map((edge) => {
        const isConnected =
          selectedNodeId !== null && (edge.from === selectedNodeId || edge.to === selectedNodeId);
        const dimmed = selectedNodeId !== null && !isConnected;
        const color = edgeColor(edge, theme);
        const strokeWidth = isConnected ? 2.2 : 1.4;
        let opacity = 0.72;
        if (dimmed) opacity = 0.14;
        else if (isConnected) opacity = 1;
        const labelText = edge.label ? truncate(edge.label, 22) : "";
        const pillW = labelText ? Math.max(38, labelText.length * 6 + 14) : 0;
        return (
          <G key={edge.id} opacity={opacity}>
            <Path
              d={edge.path}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeDasharray={edge.isCyclic ? "6 4" : undefined}
              strokeLinecap="round"
            />
            <Path
              d={edge.arrowPath}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {(isConnected || showAllLabels) && labelText ? (
              <G>
                <Rect
                  x={edge.labelX - pillW / 2}
                  y={edge.labelY - 9}
                  width={pillW}
                  height={18}
                  rx={9}
                  fill={theme.colors.surface0}
                  stroke={color}
                  strokeWidth={1}
                />
                <SvgText
                  x={edge.labelX}
                  y={edge.labelY + 3.5}
                  fontSize={9}
                  fontWeight="600"
                  textAnchor="middle"
                  fill={theme.colors.foreground}
                  fontFamily={theme.fontFamily.mono}
                >
                  {labelText}
                </SvgText>
              </G>
            ) : null}
          </G>
        );
      })}
    </Svg>
  );
});

const ThemedEdgeLayer = withUnistyles(EdgeLayerInner, (theme) => ({ theme }));

function accentBarStyle(tone: AccentTone) {
  if (tone === "schema") return styles.barSchema;
  if (tone === "added") return styles.barAdded;
  if (tone === "removed") return styles.barRemoved;
  if (tone === "changed") return styles.barChanged;
  if (tone === "modified") return styles.barModified;
  return styles.barNeutral;
}

function kindTextStyle(tone: AccentTone) {
  if (tone === "schema") return styles.kindTextSchema;
  if (tone === "added") return styles.kindTextAdded;
  if (tone === "removed") return styles.kindTextRemoved;
  if (tone === "changed") return styles.kindTextChanged;
  return styles.kindTextModified;
}

const SymbolNodeCard = memo(function SymbolNodeCard({
  node,
  sym,
  selected,
  dimmed,
  inActiveStep,
  onSelect,
}: {
  node: LayoutNode;
  sym: WalkthroughSymbolNode;
  selected: boolean;
  dimmed: boolean;
  inActiveStep: boolean;
  onSelect: (id: string) => void;
}) {
  const tone = symbolTone(sym);
  const handlePress = useCallback(() => onSelect(node.id), [node.id, onSelect]);
  const shownFields = useMemo(() => {
    if (sym.kind !== "schema") return [];
    const changed = sym.fields.filter((f) => f.status !== "unchanged");
    return (changed.length > 0 ? changed : sym.fields).slice(0, 5);
  }, [sym]);

  const inputLine = sym.kind !== "schema" && sym.inputs.length > 0 ? formatInputsLine(sym) : "";
  const outputLine = formatOutputLine(sym);
  const showSchemaType = sym.kind === "schema" && shownFields.length === 0 && Boolean(outputLine);
  const boxStyle = useMemo(
    () =>
      inlineUnistylesStyle({
        left: node.x,
        top: node.y,
        width: node.w,
        height: node.h,
        opacity: dimmed ? 0.24 : 1,
      }),
    [dimmed, node.h, node.w, node.x, node.y],
  );
  let cardBorderStyle = styles.cardDefault;
  if (selected) cardBorderStyle = styles.cardSelected;
  else if (inActiveStep) cardBorderStyle = styles.cardStep;
  else if (sym.kind === "schema") cardBorderStyle = styles.cardSchema;

  return (
    <View style={[styles.nodeWrap, boxStyle]}>
      <PressHighlight
        onPress={handlePress}
        style={[styles.card, cardBorderStyle]}
        testID={`walkthrough-node-${sym.name}`}
      >
        <View style={[styles.accentBar, accentBarStyle(tone)]} />
        <View style={styles.cardInner}>
          <View style={styles.cardTopRow}>
            <View style={styles.cardTopLeft}>
              <View style={styles.kindPill}>
                <Text style={[styles.kindText, kindTextStyle(tone)]}>
                  {kindShortLabel(sym.kind)}
                </Text>
              </View>
              {sym.breakingChange ? (
                <View style={styles.breakingPill}>
                  <Text style={styles.breakingText}>BREAKING</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.cardStat} numberOfLines={1}>
              {sym.blastRadius > 0
                ? `↗${sym.blastRadius} +${sym.additions}/-${sym.deletions}`
                : `+${sym.additions}/-${sym.deletions}`}
            </Text>
          </View>

          <Text style={styles.cardTitle} numberOfLines={1}>
            {sym.qualifiedName}
          </Text>
          <Text style={styles.cardPath} numberOfLines={1}>
            {shortFilePath(sym.filePath)}:{sym.startLine}
          </Text>

          {shownFields.length > 0 ? (
            <View style={styles.contractBox}>
              {shownFields.map((field) => (
                <Text key={field.name} style={fieldLineStyle(field.status)} numberOfLines={1}>
                  {formatFieldLine(field)}
                </Text>
              ))}
            </View>
          ) : null}

          {showSchemaType ? (
            <View style={styles.contractBox}>
              <Text style={styles.schemaDefText} numberOfLines={1}>
                = {outputLine}
              </Text>
            </View>
          ) : null}

          {sym.kind !== "schema" && (inputLine || outputLine) ? (
            <View style={styles.contractBox}>
              {inputLine ? (
                <View style={styles.ioRow}>
                  <Text style={styles.ioTagIn}>IN</Text>
                  <Text style={styles.ioValue} numberOfLines={1}>
                    {inputLine}
                  </Text>
                </View>
              ) : null}
              {outputLine ? (
                <View style={styles.ioRow}>
                  <Text style={styles.ioTagOut}>OUT</Text>
                  <Text
                    style={
                      sym.output?.status === "changed" ? styles.ioValueChanged : styles.ioValue
                    }
                    numberOfLines={1}
                  >
                    {outputLine}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </PressHighlight>
    </View>
  );
});

const FileNodeCard = memo(function FileNodeCard({
  node,
  file,
  selected,
  dimmed,
  onSelect,
}: {
  node: LayoutNode;
  file: WalkthroughFileNode;
  selected: boolean;
  dimmed: boolean;
  onSelect: (id: string) => void;
}) {
  const tone = fileTone(file);
  const handlePress = useCallback(() => onSelect(node.id), [node.id, onSelect]);
  const fileName = file.path.split("/").pop() ?? file.path;
  const dirName = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : ".";
  const summaryParts: string[] = [];
  if (file.schemaChangeCount > 0) summaryParts.push(`${file.schemaChangeCount} schema`);
  if (file.signatureChangeCount > 0) summaryParts.push(`${file.signatureChangeCount} sig`);

  const boxStyle = useMemo(
    () =>
      inlineUnistylesStyle({
        left: node.x,
        top: node.y,
        width: node.w,
        height: node.h,
        opacity: dimmed ? 0.24 : 1,
      }),
    [dimmed, node.h, node.w, node.x, node.y],
  );

  return (
    <View style={[styles.nodeWrap, boxStyle]}>
      <PressHighlight
        onPress={handlePress}
        style={[styles.card, selected ? styles.cardSelected : styles.cardDefault]}
      >
        <View style={[styles.accentBar, accentBarStyle(tone)]} />
        <View style={styles.cardInner}>
          <View style={styles.cardTopRow}>
            <View style={styles.kindPill}>
              <Text style={[styles.kindText, kindTextStyle(tone)]}>
                {tierShortLabel(file.analysisTier)}
              </Text>
            </View>
            <Text style={styles.cardStat}>
              +{file.additions}/-{file.deletions}
            </Text>
          </View>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {fileName}
          </Text>
          <Text style={styles.cardPath} numberOfLines={1}>
            {dirName}
          </Text>
          {summaryParts.length > 0 ? (
            <Text style={[styles.fileSummary, kindTextStyle(tone)]} numberOfLines={1}>
              {summaryParts.join(" · ")}
            </Text>
          ) : null}
          {file.exports.length > 0 ? (
            <Text style={styles.fileExports} numberOfLines={1}>
              exports: {file.exports.slice(0, 3).join(", ")}
            </Text>
          ) : null}
        </View>
      </PressHighlight>
    </View>
  );
});

export function WalkthroughGraphCanvas({
  layout,
  fitKey,
  selectedNodeId,
  reveal,
  highlightedNodeIds,
  onSelectNode,
}: GraphCanvasProps) {
  const connectedToSelection = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    for (const e of layout.edges) {
      if (e.from === selectedNodeId) set.add(e.to);
      if (e.to === selectedNodeId) set.add(e.from);
    }
    return set;
  }, [layout.edges, selectedNodeId]);

  const stageStyle = useMemo(
    () => inlineUnistylesStyle({ width: layout.width, height: layout.height }),
    [layout.height, layout.width],
  );
  const handleSelectCard = useCallback((id: string) => onSelectNode(id), [onSelectNode]);

  return (
    <View style={styles.canvas} testID="walkthrough-graph-canvas">
      <AutomationCanvasViewport
        width={layout.width}
        height={layout.height}
        topInset={0}
        bottomInset={44}
        minScale={0.35}
        fitKey={fitKey}
        reveal={reveal}
      >
        <View style={stageStyle}>
          <ThemedEdgeLayer
            width={layout.width}
            height={layout.height}
            edges={layout.edges}
            selectedNodeId={selectedNodeId}
          />
          {layout.nodes.map((node) => {
            const selected = node.id === selectedNodeId;
            const dimmed = selectedNodeId !== null && !connectedToSelection.has(node.id);
            const inActiveStep = highlightedNodeIds ? highlightedNodeIds.has(node.id) : false;
            if (node.kind === "file" && node.file) {
              return (
                <FileNodeCard
                  key={node.id}
                  node={node}
                  file={node.file}
                  selected={selected}
                  dimmed={dimmed}
                  onSelect={handleSelectCard}
                />
              );
            }
            if (node.symbol) {
              return (
                <SymbolNodeCard
                  key={node.id}
                  node={node}
                  sym={node.symbol}
                  selected={selected}
                  dimmed={dimmed}
                  inActiveStep={inActiveStep}
                  onSelect={handleSelectCard}
                />
              );
            }
            return null;
          })}
        </View>
      </AutomationCanvasViewport>

      <View style={styles.legend} pointerEvents="none">
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.swatchSchema]} />
          <Text style={styles.legendText}>Schema In</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.swatchOut]} />
          <Text style={styles.legendText}>Schema Out</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.swatchRef]} />
          <Text style={styles.legendText}>Schema Ref</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.swatchCalls]} />
          <Text style={styles.legendText}>Calls</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.swatchRenders]} />
          <Text style={styles.legendText}>Renders</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.swatchDanger]} />
          <Text style={styles.legendText}>Cycle / Breaking</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  canvas: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    backgroundColor: theme.colors.surface1,
    position: "relative",
  },
  svgLayer: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  nodeWrap: {
    position: "absolute",
  },
  card: {
    flex: 1,
    flexDirection: "row",
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: theme.colors.surface0,
    overflow: "hidden",
  },
  cardDefault: {
    borderColor: theme.colors.border,
  },
  cardSchema: {
    borderColor: theme.colors.statusMerged,
    backgroundColor: theme.colors.surface1,
  },
  cardStep: {
    borderColor: theme.colors.accent,
  },
  cardSelected: {
    borderColor: theme.colors.foreground,
    borderWidth: 2,
  },
  accentBar: {
    width: 4,
    flexShrink: 0,
  },
  barSchema: { backgroundColor: theme.colors.statusMerged },
  barAdded: { backgroundColor: theme.colors.statusSuccess },
  barRemoved: { backgroundColor: theme.colors.statusDanger },
  barChanged: { backgroundColor: theme.colors.statusWarning },
  barModified: { backgroundColor: theme.colors.accent },
  barNeutral: { backgroundColor: theme.colors.border },
  cardInner: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 9,
    paddingVertical: 7,
    gap: 2,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginBottom: 2,
  },
  cardTopLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  kindPill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: theme.colors.surface2,
  },
  kindText: {
    fontSize: 9,
    fontWeight: "700",
    fontFamily: theme.fontFamily.mono,
    letterSpacing: 0.3,
  },
  kindTextSchema: { color: theme.colors.statusMerged },
  kindTextAdded: { color: theme.colors.statusSuccess },
  kindTextRemoved: { color: theme.colors.statusDanger },
  kindTextChanged: { color: theme.colors.statusWarning },
  kindTextModified: { color: theme.colors.accent },
  breakingPill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: theme.colors.statusDanger,
  },
  breakingText: {
    fontSize: 8.5,
    fontWeight: "700",
    color: "#ffffff",
    fontFamily: theme.fontFamily.mono,
  },
  cardStat: {
    fontSize: 9.5,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: "700",
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foreground,
  },
  cardPath: {
    fontSize: 9.5,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  contractBox: {
    marginTop: 5,
    paddingTop: 5,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: 2,
  },
  fieldAdded: {
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusSuccess,
  },
  fieldRemoved: {
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusDanger,
  },
  fieldChanged: {
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusWarning,
  },
  fieldUnchanged: {
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  schemaDefText: {
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusMerged,
  },
  ioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  ioTagIn: {
    fontSize: 8.5,
    fontWeight: "700",
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusMerged,
    width: 22,
  },
  ioTagOut: {
    fontSize: 8.5,
    fontWeight: "700",
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusSuccess,
    width: 22,
  },
  ioValue: {
    flex: 1,
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  ioValueChanged: {
    flex: 1,
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.statusWarning,
  },
  fileSummary: {
    marginTop: 4,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: theme.fontFamily.mono,
  },
  fileExports: {
    fontSize: 9.5,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundExtraMuted,
  },
  legend: {
    position: "absolute",
    bottom: 12,
    left: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface0,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendSwatch: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  swatchSchema: { backgroundColor: theme.colors.statusMerged },
  swatchOut: { backgroundColor: theme.colors.statusSuccess },
  swatchRef: { backgroundColor: theme.colors.chartSeries[0] },
  swatchCalls: { backgroundColor: theme.colors.foregroundMuted },
  swatchRenders: { backgroundColor: theme.colors.statusWarning },
  swatchDanger: { backgroundColor: theme.colors.statusDanger },
  legendText: {
    fontSize: 10,
    fontWeight: "500",
    color: theme.colors.foregroundMuted,
  },
}));
