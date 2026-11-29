import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Code, PanelTopOpen, Workflow } from "lucide-react-native";
import { useTranslation } from "@/i18n/use-translation";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { HighlightedCodeBlock } from "@/components/highlighted-code-block";
import { ZoomableViewport } from "@/components/zoomable-viewport";
import type { Theme } from "@/styles/theme";
import type { MarkdownFenceRendererProps } from "./types";
import { useOpenChatVisualInTab } from "../open-in-tab";
import { MermaidIframeRuntime, type MermaidRenderedMessage } from "./iframe-runtime.web";
import { useMermaidRenderModel } from "./use-render-model";
import { getDiagramBoxStyle } from "./presentation";
import { MIN_FIT_SCALE } from "../view/flow-layout";

interface MermaidFenceHostImplProps extends MarkdownFenceRendererProps {
  colorScheme?: "light" | "dark";
}

function MermaidFenceHostImpl({
  code,
  phase,
  inheritedStyles,
  textStyle,
  colorScheme = "dark",
}: MermaidFenceHostImplProps) {
  const { t } = useTranslation();
  const { state, request, rendered, renderFailed } = useMermaidRenderModel({
    source: code,
    phase,
    colorScheme,
  });
  const [hasRuntimeContent, setHasRuntimeContent] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const showSourcePress = useCallback(() => setShowSource(true), []);
  const showDiagramPress = useCallback(() => setShowSource(false), []);
  const handleRendered = useCallback(
    (message: MermaidRenderedMessage) => {
      setHasRuntimeContent(true);
      rendered({
        revision: message.revision,
        source: message.source,
        colorScheme: message.colorScheme,
        dimensions: { height: message.height, width: message.width },
      });
    },
    [rendered],
  );
  const visible = state.visible;
  const tabVisual = useMemo(
    () => (visible ? { kind: "mermaid" as const, source: visible.source } : null),
    [visible],
  );
  const openInTab = useOpenChatVisualInTab(tabVisual, t("message.diagram.diagram"));
  const canShowDiagram = visible !== null && hasRuntimeContent;
  const diagramVisible = canShowDiagram && !showSource;
  const [columnWidth, setColumnWidth] = useState(0);
  const measureColumn = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const measured = Math.floor(nativeEvent.layout.width);
    // A hidden retained panel reports zero; keep the last real width.
    if (measured > 0) setColumnWidth(measured);
  }, []);
  const padding = typeof textStyle.padding === "number" ? textStyle.padding : 0;
  // Mermaid lays a gantt chart out across the width of its frame, so a gantt drawn in the narrow
  // measuring frame, or shrunk to a phone column, overprints its labels. A gantt gets a frame at
  // least GANTT_MIN_WIDTH wide and scrolls sideways when the column is narrower.
  const ganttWidth = GANTT_SOURCE.test(code)
    ? Math.max(columnWidth - padding * 2, GANTT_MIN_WIDTH)
    : null;
  // The box takes the drawing's own proportions at the scale it is shown: down to MIN_FIT_SCALE to
  // fit the column, scrolling sideways below that, and no taller than MAX_PREVIEW_HEIGHT, where it
  // gets narrower instead. A box wider or taller than the drawing leaves it small and off-centre.
  const columnInnerWidth = columnWidth - padding * 2;
  const box = previewBox(visible, columnInnerWidth);
  const fixedWidth = ganttWidth ?? box.width;
  const runtimeHeight = Math.max(
    (ganttWidth === null ? box.height : fittedDiagramHeight(visible, ganttWidth)) + padding * 2,
    1,
  );
  const actions = useMemo(
    () => [
      {
        icon: Code,
        label: t("message.diagram.viewSource"),
        onPress: showSourcePress,
      },
      ...(openInTab
        ? [
            {
              icon: PanelTopOpen,
              label: t("message.visualization.openInTab"),
              onPress: openInTab,
              testID: "chat-visual-open-in-tab",
            },
          ]
        : []),
    ],
    [openInTab, showSourcePress, t],
  );
  const diagramStyle = useMemo(
    () => [
      getDiagramBoxStyle(textStyle),
      containerStyle,
      { height: runtimeHeight, minHeight: MIN_DIAGRAM_BOX_HEIGHT },
      fixedWidth === null ? null : { width: fixedWidth + padding * 2 },
    ],
    [fixedWidth, padding, runtimeHeight, textStyle],
  );
  const diagramSize = useMemo(() => {
    if (visible) return { width: visible.width, height: visible.height };
    return ganttWidth === null ? MEASURING_SIZE : { ...MEASURING_SIZE, width: ganttWidth };
  }, [ganttWidth, visible]);
  const sourceVisible = !diagramVisible;
  let viewportStyle: StyleProp<ViewStyle> = diagramStyle;
  if (!diagramVisible) {
    viewportStyle = ganttWidth === null ? measuringStyle : [measuringStyle, { width: ganttWidth }];
  }
  const scrollStyle = fixedWidth !== null && diagramVisible ? sideScrollStyle : boundaryStyle;

  return (
    <>
      <View onLayout={measureColumn} style={columnProbeStyle} />
      {sourceVisible ? (
        <View style={sourceContainerStyle}>
          <HighlightedCodeBlock
            code={code}
            language="mermaid"
            inheritedStyles={inheritedStyles}
            textStyle={textStyle}
          />
          {showSource && canShowDiagram ? (
            <Pressable
              accessibilityLabel={t("message.diagram.viewDiagram")}
              accessibilityRole="button"
              hitSlop={4}
              onPress={showDiagramPress}
              style={controlStyles.sourceButton}
            >
              {({ hovered }) => (
                <Workflow
                  size={14}
                  color={hovered ? controlStyles.iconHovered.color : controlStyles.icon.color}
                />
              )}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <div inert={!diagramVisible} style={scrollStyle}>
        <ZoomableViewport
          accessibilityLabel={t("message.diagram.diagram")}
          actions={actions}
          contentSize={diagramSize}
          style={viewportStyle}
          testID="mermaid-viewport"
          wheelActivation="modifier"
        >
          <MermaidIframeRuntime
            request={request}
            onRendered={handleRendered}
            onRenderFailed={renderFailed}
          />
        </ZoomableViewport>
      </div>
    </>
  );
}

function previewBox(
  diagram: { width: number; height: number } | null,
  available: number,
): { width: number | null; height: number } {
  if (!diagram) return { width: null, height: 240 };
  const fit = available > 0 ? Math.min(1, available / diagram.width) : 1;
  const scale = Math.max(fit, MIN_FIT_SCALE);
  const width = Math.ceil(diagram.width * scale);
  const height = Math.ceil(diagram.height * scale);
  if (height > MAX_PREVIEW_HEIGHT) {
    return {
      width: Math.ceil((diagram.width * MAX_PREVIEW_HEIGHT) / diagram.height),
      height: MAX_PREVIEW_HEIGHT,
    };
  }
  return { width: width > available ? width : null, height };
}

function fittedDiagramHeight(
  diagram: { width: number; height: number } | null,
  available: number,
): number {
  if (!diagram) return 240;
  if (available <= 0 || diagram.width <= available) return diagram.height;
  return Math.ceil((diagram.height * available) / diagram.width);
}

const columnProbeStyle: ViewStyle = { alignSelf: "stretch", height: 0 };
const MEASURING_SIZE = { width: 240, height: 240 };
/**
 * The toolbar overlays the top of the box (8px offset + 32px compact buttons) and the box clips
 * with `overflow: hidden`, so a shorter box leaves the buttons half-clipped and unclickable.
 */
const MIN_DIAGRAM_BOX_HEIGHT = 56;
const MAX_PREVIEW_HEIGHT = 640;
const boundaryStyle: React.CSSProperties = { display: "contents" };
/** A diagram that starts with `gantt`, after any front matter, directive or comment lines. */
const GANTT_SOURCE = /^\s*gantt\b/m;
/** Wide enough for a year of month ticks and task labels beside their bars. */
const GANTT_MIN_WIDTH = 760;
const sideScrollStyle: React.CSSProperties = { overflowX: "auto", overflowY: "hidden" };
const sourceContainerStyle: ViewStyle = { position: "relative" };
/**
 * The viewport's own root is `flex: 1`, so as a flex item it has `flex-basis: 0%` and that basis
 * replaces the height below. In the markdown column there is no free space to grow into, so the
 * box collapses and the diagram is scaled down to fit a couple of pixels. Size it from the height.
 */
const containerStyle: ViewStyle = {
  flexBasis: "auto",
  flexGrow: 0,
  flexShrink: 0,
  overflow: "hidden",
  position: "relative",
};
const measuringStyle: ViewStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  top: 0,
  height: 240,
  opacity: 0,
  pointerEvents: "none",
};
const controlStyles = StyleSheet.create((theme) => ({
  sourceButton: {
    position: "absolute",
    top: theme.spacing[2],
    right: theme.spacing[2],
    padding: theme.spacing[1],
  },
  icon: { color: theme.colors.foregroundMuted },
  iconHovered: { color: theme.colors.foreground },
}));
const mapColorScheme = (theme: Theme) => ({ colorScheme: theme.colorScheme });
const ThemedMermaidFenceHost = withUnistyles(MermaidFenceHostImpl);

export function MermaidFenceHost(props: MarkdownFenceRendererProps) {
  return <ThemedMermaidFenceHost {...props} uniProps={mapColorScheme} />;
}
