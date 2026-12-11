import { useCallback, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import { ArrowDownLeft, ArrowUpRight, ExternalLink, X } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type {
  ContractParamDiff,
  ReviewWalkthroughGraph,
  SchemaFieldDiff,
  WalkthroughDeltaStatus,
  WalkthroughFileEdge,
  WalkthroughFileNode,
  WalkthroughSymbolNode,
} from "@pimi/protocol/review-walkthrough";
import { Button } from "@/components/ui/button";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { PressHighlight } from "@/components/ui/press-highlight";
import type { Theme } from "@/styles/theme";
import type { ReviewJumpTo } from "../types";

const ThemedArrowDownLeft = withUnistyles(ArrowDownLeft);
const ThemedArrowUpRight = withUnistyles(ArrowUpRight);
const ThemedExternalLink = withUnistyles(ExternalLink);
const ThemedX = withUnistyles(X);

const accentIconProps = (theme: Theme) => ({ color: theme.colors.accent });
const successIconProps = (theme: Theme) => ({ color: theme.colors.statusSuccess });
const foregroundIconProps = (theme: Theme) => ({ color: theme.colors.foreground });
const mutedIconProps = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

interface InspectorProps {
  graph: ReviewWalkthroughGraph;
  selectedNodeId: string | null;
  granularity: "symbols" | "files";
  onSelectNode: (id: string) => void;
  onClose: () => void;
  onJumpTo: ReviewJumpTo;
}

function deltaPrefix(status: WalkthroughDeltaStatus): string {
  if (status === "added") return "+";
  if (status === "removed") return "-";
  if (status === "changed") return "~";
  return "·";
}

function tierBadgeLabel(tier: WalkthroughSymbolNode["analysisTier"]): string {
  if (tier === "ts-ast") return "TS Compiler AST";
  if (tier === "lezer-cst") return "Lezer CST";
  return "File diff";
}

function contractRowStyle(status: WalkthroughDeltaStatus | undefined) {
  if (status === "added") return styles.contractRowAdded;
  if (status === "removed") return styles.contractRowRemoved;
  if (status === "changed") return styles.contractRowChanged;
  return styles.contractRow;
}

function FieldRow({ field }: { field: SchemaFieldDiff }) {
  const prefix = deltaPrefix(field.status);
  const typeText =
    field.status === "changed"
      ? `${field.beforeType ?? "?"} → ${field.afterType ?? "?"}`
      : (field.afterType ?? field.beforeType ?? "unknown");
  const opt = (field.optionalAfter ?? field.optionalBefore) ? "?" : "";
  return (
    <View style={contractRowStyle(field.status)}>
      <Text style={styles.deltaSign}>{prefix}</Text>
      <Text style={styles.monoName} numberOfLines={1}>
        {field.name}
        {opt}
      </Text>
      <Text style={styles.monoType} numberOfLines={2}>
        {typeText}
      </Text>
      {field.breaking ? (
        <View style={styles.breakingPill}>
          <Text style={styles.breakingText}>BREAKING</Text>
        </View>
      ) : null}
    </View>
  );
}

function ParamRow({ param }: { param: ContractParamDiff }) {
  const prefix = deltaPrefix(param.status);
  const typeText =
    param.status === "changed"
      ? `${param.beforeType ?? "?"} → ${param.afterType ?? "?"}`
      : (param.afterType ?? param.beforeType ?? "unknown");
  const opt = (param.optionalAfter ?? param.optionalBefore) ? "?" : "";
  return (
    <View style={contractRowStyle(param.status)}>
      <Text style={styles.deltaSign}>{prefix}</Text>
      <Text style={styles.monoName} numberOfLines={1}>
        {param.name}
        {opt}
      </Text>
      <Text style={styles.monoType} numberOfLines={2}>
        {typeText}
      </Text>
    </View>
  );
}

function SymbolPeerRow({
  peer,
  meta,
  direction,
  onSelectNode,
}: {
  peer: WalkthroughSymbolNode;
  meta: string;
  direction: "in" | "out";
  onSelectNode: (id: string) => void;
}) {
  const handlePress = useCallback(() => onSelectNode(peer.id), [onSelectNode, peer.id]);
  return (
    <PressHighlight onPress={handlePress} style={styles.flowItem}>
      {direction === "in" ? (
        <ThemedArrowDownLeft size={13} uniProps={accentIconProps} />
      ) : (
        <ThemedArrowUpRight size={13} uniProps={successIconProps} />
      )}
      <View style={styles.flowMain}>
        <Text style={styles.flowName} numberOfLines={1}>
          {peer.qualifiedName}
        </Text>
        <Text style={styles.flowMeta} numberOfLines={1}>
          {meta}
        </Text>
      </View>
    </PressHighlight>
  );
}

function FilePeerRow({
  targetPath,
  edge,
  direction,
  onSelectNode,
}: {
  targetPath: string;
  edge: WalkthroughFileEdge;
  direction: "in" | "out";
  onSelectNode: (id: string) => void;
}) {
  const handlePress = useCallback(() => onSelectNode(targetPath), [onSelectNode, targetPath]);
  return (
    <PressHighlight onPress={handlePress} style={styles.flowItem}>
      {direction === "in" ? (
        <ThemedArrowDownLeft size={13} uniProps={accentIconProps} />
      ) : (
        <ThemedArrowUpRight size={13} uniProps={successIconProps} />
      )}
      <View style={styles.flowMain}>
        <Text style={styles.flowName} numberOfLines={1}>
          {targetPath}
        </Text>
        <Text style={styles.flowMeta} numberOfLines={2}>
          {edge.kind}: {edge.symbols.join(", ") || "module import"}
        </Text>
      </View>
    </PressHighlight>
  );
}

function FileSymbolRow({
  symbol,
  onJumpTo,
}: {
  symbol: WalkthroughSymbolNode;
  onJumpTo: ReviewJumpTo;
}) {
  const handlePress = useCallback(
    () => onJumpTo(symbol.filePath, symbol.startLine),
    [onJumpTo, symbol.filePath, symbol.startLine],
  );
  return (
    <PressHighlight onPress={handlePress} style={styles.flowItem}>
      <View style={styles.flowMain}>
        <Text style={styles.flowName} numberOfLines={1}>
          {symbol.qualifiedName}
        </Text>
        <Text style={styles.flowMeta}>
          {symbol.kind} · L{symbol.startLine} · +{symbol.additions}/-{symbol.deletions}
        </Text>
      </View>
    </PressHighlight>
  );
}

function SymbolInspector({
  graph,
  node,
  onSelectNode,
  onClose,
  onJumpTo,
}: {
  graph: ReviewWalkthroughGraph;
  node: WalkthroughSymbolNode;
  onSelectNode: (id: string) => void;
  onClose: () => void;
  onJumpTo: ReviewJumpTo;
}) {
  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);
  const incoming = useMemo(
    () =>
      graph.edges
        .filter((e) => e.to === node.id)
        .map((e) => ({ edge: e, peer: nodeById.get(e.from) }))
        .filter((item): item is { edge: typeof item.edge; peer: WalkthroughSymbolNode } =>
          Boolean(item.peer),
        ),
    [graph.edges, node.id, nodeById],
  );
  const outgoing = useMemo(
    () =>
      graph.edges
        .filter((e) => e.from === node.id)
        .map((e) => ({ edge: e, peer: nodeById.get(e.to) }))
        .filter((item): item is { edge: typeof item.edge; peer: WalkthroughSymbolNode } =>
          Boolean(item.peer),
        ),
    [graph.edges, node.id, nodeById],
  );

  const handleOpenDiff = useCallback(
    () => onJumpTo(node.filePath, node.startLine),
    [node.filePath, node.startLine, onJumpTo],
  );

  const outputText =
    node.output?.status === "changed"
      ? `${node.output.beforeType ?? "?"} → ${node.output.afterType ?? "?"}`
      : (node.output?.afterType ?? node.output?.beforeType ?? null);

  return (
    <View style={styles.panel} testID="walkthrough-inspector">
      <View style={styles.head}>
        <View style={styles.headMain}>
          <View style={styles.badgeRow}>
            <View style={styles.kindBadge}>
              <Text style={styles.kindBadgeText}>{node.kind.toUpperCase()}</Text>
            </View>
            <View style={styles.tierBadge}>
              <Text style={styles.tierBadgeText}>{tierBadgeLabel(node.analysisTier)}</Text>
            </View>
            {node.breakingChange ? (
              <View style={styles.breakingPill}>
                <Text style={styles.breakingText}>BREAKING</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.title} numberOfLines={2}>
            {node.qualifiedName}
          </Text>
          <Text style={styles.pathText} numberOfLines={2}>
            {node.filePath}:{node.startLine}–{node.endLine}
          </Text>
        </View>
        <ToolbarButton label="Close inspector" onPress={onClose}>
          <ThemedX size={15} uniProps={mutedIconProps} />
        </ToolbarButton>
      </View>

      <View style={styles.actionRow}>
        <Text style={styles.statChip}>
          +{node.additions} / -{node.deletions}
        </Text>
        <Text style={styles.statChip}>Layer {node.layer}</Text>
        <Text style={styles.statChip}>Blast radius: {node.blastRadius}</Text>
        <View style={styles.spacer} />
        <Button
          size="sm"
          variant="secondary"
          onPress={handleOpenDiff}
          testID="walkthrough-open-in-github"
        >
          <ThemedExternalLink size={12} uniProps={foregroundIconProps} />
          <Text style={styles.jumpLabel}>Open diff</Text>
        </Button>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {node.fields.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Schema Fields ({node.fields.length})</Text>
            <View style={styles.contractList}>
              {node.fields.map((f) => (
                <FieldRow key={f.name} field={f} />
              ))}
            </View>
          </View>
        ) : null}

        {node.inputs.length > 0 || outputText ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Inputs & Outputs</Text>
            {node.inputs.length > 0 ? (
              <View style={styles.contractList}>
                <Text style={styles.subLabel}>IN (Parameters)</Text>
                {node.inputs.map((p) => (
                  <ParamRow key={p.name} param={p} />
                ))}
              </View>
            ) : null}
            {outputText ? (
              <View style={styles.contractList}>
                <Text style={styles.subLabel}>OUT (Return / Definition)</Text>
                <View style={contractRowStyle(node.output?.status)}>
                  <Text style={styles.deltaSign}>
                    {node.output ? deltaPrefix(node.output.status) : "→"}
                  </Text>
                  <Text style={styles.monoType}>{outputText}</Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>What Goes In ({incoming.length})</Text>
          {incoming.length === 0 ? (
            <Text style={styles.emptyText}>No upstream changed symbols feed into this node.</Text>
          ) : (
            incoming.map(({ edge, peer }) => (
              <SymbolPeerRow
                key={edge.id}
                peer={peer}
                meta={`${edge.label ?? edge.kind} · ${peer.filePath}`}
                direction="in"
                onSelectNode={onSelectNode}
              />
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>What Comes Out ({outgoing.length})</Text>
          {outgoing.length === 0 ? (
            <Text style={styles.emptyText}>No downstream changed symbols consume this node.</Text>
          ) : (
            outgoing.map(({ edge, peer }) => (
              <SymbolPeerRow
                key={edge.id}
                peer={peer}
                meta={`${edge.label ?? edge.kind} · ${peer.filePath}`}
                direction="out"
                onSelectNode={onSelectNode}
              />
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function FileInspector({
  graph,
  file,
  onSelectNode,
  onClose,
  onJumpTo,
}: {
  graph: ReviewWalkthroughGraph;
  file: WalkthroughFileNode;
  onSelectNode: (id: string) => void;
  onClose: () => void;
  onJumpTo: ReviewJumpTo;
}) {
  const incoming = useMemo(
    () => graph.fileEdges.filter((e) => e.toFile === file.path),
    [file.path, graph.fileEdges],
  );
  const outgoing = useMemo(
    () => graph.fileEdges.filter((e) => e.fromFile === file.path),
    [file.path, graph.fileEdges],
  );
  const fileSymbols = useMemo(
    () => graph.nodes.filter((n) => n.filePath === file.path),
    [file.path, graph.nodes],
  );
  const handleOpenDiff = useCallback(() => onJumpTo(file.path, null), [file.path, onJumpTo]);

  return (
    <View style={styles.panel} testID="walkthrough-inspector">
      <View style={styles.head}>
        <View style={styles.headMain}>
          <View style={styles.badgeRow}>
            <View style={styles.kindBadge}>
              <Text style={styles.kindBadgeText}>{file.language.toUpperCase()}</Text>
            </View>
            <View style={styles.tierBadge}>
              <Text style={styles.tierBadgeText}>{tierBadgeLabel(file.analysisTier)}</Text>
            </View>
          </View>
          <Text style={styles.title} numberOfLines={2}>
            {file.path.split("/").pop()}
          </Text>
          <Text style={styles.pathText} numberOfLines={2}>
            {file.path}
          </Text>
        </View>
        <ToolbarButton label="Close inspector" onPress={onClose}>
          <ThemedX size={15} uniProps={mutedIconProps} />
        </ToolbarButton>
      </View>

      <View style={styles.actionRow}>
        <Text style={styles.statChip}>
          +{file.additions} / -{file.deletions}
        </Text>
        <Text style={styles.statChip}>{fileSymbols.length} symbols</Text>
        <View style={styles.spacer} />
        <Button size="sm" variant="secondary" onPress={handleOpenDiff}>
          <ThemedExternalLink size={12} uniProps={foregroundIconProps} />
          <Text style={styles.jumpLabel}>Open diff</Text>
        </Button>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Incoming Dependencies ({incoming.length})</Text>
          {incoming.length === 0 ? (
            <Text style={styles.emptyText}>No changed files feed into this file.</Text>
          ) : (
            incoming.map((e) => (
              <FilePeerRow
                key={e.id}
                targetPath={e.fromFile}
                edge={e}
                direction="in"
                onSelectNode={onSelectNode}
              />
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Outgoing Consumers ({outgoing.length})</Text>
          {outgoing.length === 0 ? (
            <Text style={styles.emptyText}>No changed files import from this file.</Text>
          ) : (
            outgoing.map((e) => (
              <FilePeerRow
                key={e.id}
                targetPath={e.toFile}
                edge={e}
                direction="out"
                onSelectNode={onSelectNode}
              />
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Changed Symbols ({fileSymbols.length})</Text>
          {fileSymbols.map((s) => (
            <FileSymbolRow key={s.id} symbol={s} onJumpTo={onJumpTo} />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export function WalkthroughInspector({
  graph,
  selectedNodeId,
  granularity,
  onSelectNode,
  onClose,
  onJumpTo,
}: InspectorProps) {
  if (!selectedNodeId) return null;
  if (granularity === "files") {
    const file = graph.files.find((f) => f.path === selectedNodeId);
    if (!file) return null;
    return (
      <FileInspector
        graph={graph}
        file={file}
        onSelectNode={onSelectNode}
        onClose={onClose}
        onJumpTo={onJumpTo}
      />
    );
  }
  const node = graph.nodes.find((n) => n.id === selectedNodeId);
  if (!node) return null;
  return (
    <SymbolInspector
      graph={graph}
      node={node}
      onSelectNode={onSelectNode}
      onClose={onClose}
      onJumpTo={onJumpTo}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  panel: {
    width: 340,
    borderLeftWidth: 1,
    borderLeftColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
    flexShrink: 0,
  },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[3],
    paddingBottom: theme.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  headMain: { flex: 1, minWidth: 0, gap: 4 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  kindBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface2,
  },
  kindBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: theme.colors.foreground,
    letterSpacing: 0.4,
  },
  tierBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  tierBadgeText: {
    fontSize: 10,
    fontWeight: "600",
    color: theme.colors.foregroundMuted,
  },
  breakingPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.statusDanger,
  },
  breakingText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#ffffff",
  },
  title: {
    fontSize: theme.fontSize.base,
    fontWeight: "600",
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
  },
  pathText: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  statChip: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
  },
  spacer: { flex: 1 },
  jumpLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.colors.foreground,
    marginLeft: 4,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: theme.spacing[3], gap: theme.spacing[4] },
  section: { gap: theme.spacing[2] },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: theme.colors.foregroundMuted,
  },
  subLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: theme.colors.foregroundExtraMuted,
    marginBottom: 2,
  },
  contractList: { gap: 4 },
  contractRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  contractRowAdded: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.statusSuccess,
  },
  contractRowRemoved: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.statusDanger,
  },
  contractRowChanged: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.statusWarning,
  },
  deltaSign: {
    width: 12,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
    textAlign: "center",
  },
  monoName: {
    fontSize: 11,
    fontWeight: "600",
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foreground,
    maxWidth: 115,
  },
  monoType: {
    flex: 1,
    fontSize: 11,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  flowItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  flowMain: { flex: 1, minWidth: 0, gap: 2 },
  flowName: {
    fontSize: 12,
    fontWeight: "600",
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
  },
  flowMeta: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
  },
  emptyText: {
    fontSize: 12,
    color: theme.colors.foregroundMuted,
    fontStyle: "italic",
  },
}));
