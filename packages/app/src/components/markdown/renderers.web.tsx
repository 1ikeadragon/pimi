import { Text } from "react-native";
import {
  forwardRef,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
  type MouseEvent,
} from "react";
import type {
  CodeBlockRendererProps,
  LinkRendererProps,
  MarkdownRenderers,
} from "react-native-enriched-markdown";
import { StyleSheet } from "react-native-unistyles";
import {
  useAssistantFileLinkActions,
  useAssistantFileLinkEnvironment,
  useFileLink,
} from "@/assistant-file-links";
import { getIsElectron } from "@/constants/platform";
import { toHostPath } from "@/desktop/open-in-ide";
import { useForgeShorthand } from "@/git/forge-shorthand";
import { useIsLocalDaemon } from "@/hooks/use-is-local-daemon";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  useContextMenu,
} from "@/components/ui/context-menu";
import { i18n } from "@/i18n/i18next";
import { copyToClipboard } from "@/utils/copy-to-clipboard";
import { openDesktopTarget, useDesktopOpenTargets } from "@/workspace/desktop-open-targets";
import {
  parseChatView,
  viewFenceOf,
  type ViewFence as ViewFenceName,
} from "@pimi/protocol/chat-view";
import { CodeFence } from "./fence/code";
import { MermaidFence, MermaidStreamingContext } from "./fence/mermaid";
import { ViewFence } from "./fence/view";
import { markdownLinkSource } from "./source";
import { isHttpUrl } from "@/utils/http-url";
import { openExternalUrl } from "@/utils/open-external-url";

function WebCodeBlock({ code, language }: CodeBlockRendererProps) {
  if (language?.toLowerCase() === "mermaid") return <MermaidFence code={code} />;
  return <CodeFence code={code} language={language} />;
}
/** A view block the segment splitter left in the Markdown, such as one that ended invalid. */
function ViewCodeBlock({ fence, ...props }: CodeBlockRendererProps & { fence: ViewFenceName }) {
  const streaming = useContext(MermaidStreamingContext);
  const view = useMemo(() => parseChatView(fence, props.code), [fence, props.code]);
  return <ViewFence view={view} source={props.code} failed={!view && !streaming} />;
}

function AssistantCodeBlock(props: CodeBlockRendererProps) {
  const fence = viewFenceOf(props.language);
  if (fence) return <ViewCodeBlock {...props} fence={fence} />;
  return <WebCodeBlock {...props} />;
}

// The library styles links inline, so a stylesheet :hover rule cannot underline them.
const LINK_HOVER_STYLE = { textDecoration: "underline" } as const;

function parentDirectoryPath(filePath: string): string {
  const trimmed = filePath.replace(/\/+$/, "");
  const index = trimmed.lastIndexOf("/");
  if (index <= 0) return "/";
  return trimmed.slice(0, index);
}

function WebLink({ link, anchorProps, children }: LinkRendererProps) {
  const forgeShorthand = useForgeShorthand();
  // A forge reference like `#12` carries its web URL so hover, copy and new-tab opens work.
  const forgeUrl = link.sourceType === "text" ? forgeShorthand?.resolve(link.url) : null;
  const source = forgeUrl
    ? markdownLinkSource(forgeUrl)
    : markdownLinkSource(link.url, link.sourceType);
  const { target, tooltipPath, onHoverIn } = useFileLink(source);
  const { open, canResolveFile, openInIde } = useAssistantFileLinkActions();
  const environment = useAssistantFileLinkEnvironment();
  const href = forgeUrl ?? anchorProps.href;
  const resolvedHostPath = useMemo(() => {
    const rawPath = target?.path ?? tooltipPath;
    if (!rawPath) return null;
    return toHostPath(rawPath, environment.workspaceRoot ?? "") ?? rawPath;
  }, [environment.workspaceRoot, target?.path, tooltipPath]);
  // Cmd/Ctrl-click and middle-click send a web link to the system browser instead of Pimi's.
  const opensExternally = useCallback(
    () => Boolean(href && isHttpUrl(href) && !canResolveFile(source)),
    [canResolveFile, href, source],
  );
  const { onClick } = anchorProps;
  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey) {
        if (href && opensExternally()) {
          event.preventDefault();
          void openExternalUrl(href);
          return;
        }
        if (!forgeUrl && canResolveFile(source)) {
          event.preventDefault();
          open(source, "side");
          return;
        }
      }
      onClick?.(event);
    },
    [canResolveFile, forgeUrl, href, onClick, open, opensExternally, source],
  );
  const handleAuxClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 1 || !href || !opensExternally()) return;
      event.preventDefault();
      void openExternalUrl(href);
    },
    [href, opensExternally],
  );
  const [menuPoint, setMenuPoint] = useState<MenuPoint | null>(null);
  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (forgeUrl || !canResolveFile(source)) return;
      event.preventDefault();
      setMenuPoint({ x: event.clientX, y: event.clientY });
    },
    [canResolveFile, forgeUrl, source],
  );
  const closeMenu = useCallback(() => setMenuPoint(null), []);
  const openMenuTarget = useCallback(() => open(source, "preferred"), [open, source]);
  const openMenuTargetBeside = useCallback(() => open(source, "side"), [open, source]);
  const openMenuTargetInIde = useCallback(() => openInIde?.(source), [openInIde, source]);
  const tooltip = forgeUrl ?? tooltipPath;
  const [hovered, setHovered] = useState(false);
  const handleMouseEnter = useCallback(() => setHovered(true), []);
  const handleMouseLeave = useCallback(() => setHovered(false), []);
  const anchorStyle = useMemo(
    () => ({
      ...anchorProps.style,
      overflowWrap: "anywhere" as const,
      ...(hovered ? LINK_HOVER_STYLE : null),
    }),
    [anchorProps.style, hovered],
  );
  const anchor = (
    <a
      {...anchorProps}
      href={href}
      style={anchorStyle}
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      onContextMenu={handleContextMenu}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {children}
    </a>
  );
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild onHoverIn={onHoverIn}>
        <InlineLinkTrigger>{anchor}</InlineLinkTrigger>
      </TooltipTrigger>
      {tooltip ? (
        <TooltipContent side="top" align="start" maxWidth={520}>
          <Text selectable={false} style={styles.tooltipPath}>
            {tooltip}
          </Text>
        </TooltipContent>
      ) : null}
      {menuPoint ? (
        <PathLinkMenu
          point={menuPoint}
          serverId={environment.serverId}
          hostPath={resolvedHostPath}
          onClose={closeMenu}
          onOpen={openMenuTarget}
          onOpenSide={openMenuTargetBeside}
          onOpenInIde={openInIde ? openMenuTargetInIde : null}
        />
      ) : null}
    </Tooltip>
  );
}

interface MenuPoint {
  x: number;
  y: number;
}

/** Mounted only while open, so a reply's links carry no menu state. */
function PathLinkMenu({
  point,
  serverId,
  hostPath,
  onClose,
  onOpen,
  onOpenSide,
  onOpenInIde,
}: {
  point: MenuPoint;
  serverId?: string;
  hostPath: string | null;
  onClose: () => void;
  onOpen: () => void;
  onOpenSide: () => void;
  onOpenInIde: (() => void) | null;
}) {
  const isElectron = getIsElectron();
  const isLocalDaemon = useIsLocalDaemon(serverId ?? "");
  const canUseDesktopOpen = isElectron && (!serverId || isLocalDaemon) && Boolean(hostPath);
  const { targets } = useDesktopOpenTargets({ isLocalExecution: canUseDesktopOpen });
  const fileManagerTarget = targets.find((target) => target.kind === "file-manager");

  const handleOpenChange = useCallback(
    (open: boolean) => (open ? undefined : onClose()),
    [onClose],
  );
  const handleOpenDefaultApp = useCallback(() => {
    if (!fileManagerTarget || !hostPath) return;
    void openDesktopTarget({ editorId: fileManagerTarget.id, workspacePath: hostPath }).catch(
      () => {},
    );
  }, [fileManagerTarget, hostPath]);
  const handleRevealInFileManager = useCallback(() => {
    if (!fileManagerTarget || !hostPath) return;
    void openDesktopTarget({
      editorId: fileManagerTarget.id,
      workspacePath: parentDirectoryPath(hostPath),
      filePath: hostPath,
    }).catch(() => {});
  }, [fileManagerTarget, hostPath]);
  const handleCopyPath = useCallback(() => {
    if (!hostPath) return;
    void copyToClipboard(hostPath);
  }, [hostPath]);

  return (
    <ContextMenu defaultOpen onOpenChange={handleOpenChange}>
      <MenuAnchor point={point} />
      <ContextMenuContent minWidth={196} testID="chat-path-link-menu">
        <ContextMenuItem onSelect={onOpen} testID="chat-path-link-open">
          Open
        </ContextMenuItem>
        <ContextMenuItem onSelect={onOpenSide} testID="chat-path-link-open-side">
          Open in side pane
        </ContextMenuItem>
        {onOpenInIde ? (
          <ContextMenuItem onSelect={onOpenInIde} testID="chat-path-link-open-in-ide">
            {i18n.t("ideMode.openInIde")}
          </ContextMenuItem>
        ) : null}
        {fileManagerTarget && hostPath ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={handleOpenDefaultApp} testID="chat-path-link-open-default">
              Open in default app
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={handleRevealInFileManager}
              testID="chat-path-link-reveal-in-finder"
            >
              {`Reveal in ${fileManagerTarget.label}`}
            </ContextMenuItem>
          </>
        ) : null}
        {hostPath ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={handleCopyPath} testID="chat-path-link-copy-path">
              Copy path
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function MenuAnchor({ point }: { point: MenuPoint }) {
  const { setAnchorRect } = useContextMenu();
  useLayoutEffect(() => {
    setAnchorRect({ x: point.x, y: point.y, width: 0, height: 0 });
  }, [point.x, point.y, setAnchorRect]);
  return null;
}
// TooltipTrigger also supplies native Pressable handlers; forward only DOM events.
// A View renders a div, which is invalid inside the library's prose paragraphs.
const InlineLinkTrigger = forwardRef<HTMLSpanElement, ComponentProps<"span">>(
  function InlineLinkTrigger({ children, onMouseEnter, onMouseLeave, onFocus, onBlur }, ref) {
    return (
      <span
        ref={ref}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
      </span>
    );
  },
);
const styles = StyleSheet.create((theme) => ({
  tooltipPath: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
  },
}));

export const WEB_RENDERERS: MarkdownRenderers = { codeBlock: WebCodeBlock, link: WebLink };
export const ASSISTANT_WEB_RENDERERS: MarkdownRenderers = {
  codeBlock: AssistantCodeBlock,
  link: WebLink,
};
