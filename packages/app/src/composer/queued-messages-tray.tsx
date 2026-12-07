import { useCallback, useMemo, type ReactElement } from "react";
import { Platform, Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { ArrowUp, ChevronDown, ChevronUp, GripVertical, Pencil, X } from "lucide-react-native";
import { DraggableList, type DraggableRenderItemInfo } from "@/components/draggable-list";
import type { DraggableListDragHandleProps } from "@/components/draggable-list.types";
import { PressHighlight } from "@/components/ui/press-highlight";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import {
  TOOLBAR_DISC_SIZE,
  toolbarGlyphTone,
  type ToolbarGlyph,
} from "@/components/ui/control-geometry";
import { skinRadius } from "@/styles/skin";
import type { QueuedComposerMessage } from "@/composer/actions";
import { annotationsOf, chipPreviewText } from "@/composer/chips/model";

const iconForegroundMapping = (theme: Theme) => ({ color: theme.colors.foreground });
const iconForegroundMutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const iconAccentForegroundMapping = (theme: Theme) => ({ color: theme.colors.accentForeground });

const ThemedPencil = withUnistyles(Pencil);
const ThemedArrowUp = withUnistyles(ArrowUp);
const ThemedX = withUnistyles(X);
const ThemedChevronUp = withUnistyles(ChevronUp);
const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedGripVertical = withUnistyles(GripVertical);

const QUEUE_KEY_EXTRACTOR = (item: QueuedComposerMessage): string => item.id;

function compactQueueActionStyle({
  hovered,
  pressed,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [
    styles.compactQueueActionButton,
    (hovered || pressed) && styles.compactQueueActionHovered,
  ];
}

function queuedMessageDisplayText(item: QueuedComposerMessage): string {
  const preview = chipPreviewText(item.text, annotationsOf(item.attachments));
  if (preview) return preview;
  const imageCount = item.sentImages?.length ?? 0;
  if (imageCount === 1) return "Image";
  if (imageCount > 1) return `${imageCount} images`;
  const attachmentCount = Math.max(item.attachments.length, item.sentAttachments?.length ?? 0);
  if (attachmentCount === 1) {
    const first = item.sentAttachments?.[0];
    if (first?.type === "text" && first.title?.trim()) return first.title.trim();
    if (first?.type === "uploaded_file" && first.fileName.trim()) return first.fileName.trim();
    return "Attachment";
  }
  if (attachmentCount > 1) return `${attachmentCount} attachments`;
  return "";
}

interface QueueActionButtonProps {
  icon: typeof ThemedPencil;
  label: string;
  onPress: () => void;
  glyph?: ToolbarGlyph;
  emphasized?: boolean;
  disabled?: boolean;
}

function QueueActionButton({
  icon: Icon,
  label,
  onPress,
  glyph,
  emphasized,
  disabled,
}: QueueActionButtonProps) {
  const iconSize = glyph ? glyph.size : ICON_SIZE.sm;
  const actionStyle = useMemo(
    () => [
      styles.queueActionButton,
      emphasized ? styles.queueSendButton : null,
      disabled ? styles.actionDisabled : null,
    ],
    [emphasized, disabled],
  );
  const disabledStyle = disabled ? styles.actionDisabled : null;
  if (!glyph) {
    return (
      <PressHighlight
        onPress={onPress}
        disabled={disabled}
        style={actionStyle}
        accessibilityLabel={label}
        accessibilityRole="button"
      >
        <Icon
          size={iconSize}
          uniProps={emphasized ? iconAccentForegroundMapping : iconForegroundMapping}
        />
      </PressHighlight>
    );
  }
  return (
    <Tooltip delayDuration={0} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger
        onPress={onPress}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityRole="button"
        style={compactQueueActionStyle}
      >
        {({ hovered }) => (
          <View style={disabledStyle}>
            <Icon
              size={glyph.size}
              strokeWidth={glyph.strokeWidth}
              uniProps={
                toolbarGlyphTone(glyph, Boolean(hovered) && !disabled) === "foreground"
                  ? iconForegroundMapping
                  : iconForegroundMutedMapping
              }
            />
          </View>
        )}
      </TooltipTrigger>
      <TooltipContent side="top" align="center" offset={8}>
        <Text style={styles.tooltipText}>{label}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

interface QueueDragHandleProps {
  index: number;
  label: string;
  drag?: () => void;
  dragHandleProps?: DraggableListDragHandleProps;
  glyph?: ToolbarGlyph;
}

function QueueDragHandle({
  index,
  label,
  drag,
  dragHandleProps,
  glyph,
}: QueueDragHandleProps): ReactElement {
  const webHandleProps =
    Platform.OS === "web" && dragHandleProps
      ? {
          ...(dragHandleProps.attributes as Record<string, unknown>),
          ...(dragHandleProps.listeners as Record<string, unknown>),
          ref: dragHandleProps.setActivatorNodeRef as never,
        }
      : undefined;

  const handleStyle = useMemo(
    () => (Platform.OS === "web" ? [styles.dragHandle, styles.dragHandleWeb] : styles.dragHandle),
    [],
  );

  return (
    <PressHighlight
      {...(webHandleProps ?? {})}
      onLongPress={Platform.OS === "web" ? undefined : drag}
      delayLongPress={120}
      style={handleStyle}
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      <ThemedGripVertical
        size={glyph ? Math.max(12, glyph.size - 1) : 14}
        strokeWidth={glyph?.strokeWidth ?? 1.75}
        uniProps={iconForegroundMutedMapping}
      />
      <Text style={styles.queueOrderIndex}>{index + 1}</Text>
    </PressHighlight>
  );
}

interface QueuedMessageRowProps {
  item: QueuedComposerMessage;
  index: number;
  total: number;
  onEdit: (id: string) => void;
  onSendNow: (id: string) => void;
  onMove?: (id: string, direction: "up" | "down") => void;
  onRemove?: (id: string) => void;
  editLabel: string;
  sendNowLabel: string;
  moveUpLabel: string;
  moveDownLabel: string;
  dragLabel: string;
  removeLabel?: string;
  glyph?: ToolbarGlyph;
  drag?: () => void;
  isActive?: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}

function QueuedMessageRow({
  item,
  index,
  total,
  onEdit,
  onSendNow,
  onMove,
  onRemove,
  editLabel,
  sendNowLabel,
  moveUpLabel,
  moveDownLabel,
  dragLabel,
  removeLabel,
  glyph,
  drag,
  isActive,
  dragHandleProps,
}: QueuedMessageRowProps) {
  const handleEdit = useCallback(() => onEdit(item.id), [onEdit, item.id]);
  const handleSendNow = useCallback(() => onSendNow(item.id), [onSendNow, item.id]);
  const handleMoveUp = useCallback(() => onMove?.(item.id, "up"), [onMove, item.id]);
  const handleMoveDown = useCallback(() => onMove?.(item.id, "down"), [onMove, item.id]);
  const handleRemove = useCallback(() => onRemove?.(item.id), [onRemove, item.id]);
  const canReorder = total > 1 && Boolean(onMove);

  const rowStyle = useMemo(
    () => [
      styles.queueItem,
      glyph ? styles.compactQueueItem : null,
      isActive ? styles.queueItemActive : null,
    ],
    [glyph, isActive],
  );
  const actionsStyle = useMemo(
    () => [styles.queueActions, glyph ? styles.compactQueueActions : null],
    [glyph],
  );

  return (
    <View style={rowStyle}>
      {canReorder ? (
        <QueueDragHandle
          index={index}
          label={dragLabel}
          drag={drag}
          dragHandleProps={dragHandleProps}
          glyph={glyph}
        />
      ) : null}
      <Text style={styles.queueText} numberOfLines={2} ellipsizeMode="tail">
        {queuedMessageDisplayText(item)}
      </Text>
      <View style={actionsStyle}>
        {canReorder ? (
          <>
            <QueueActionButton
              icon={ThemedChevronUp}
              onPress={handleMoveUp}
              label={moveUpLabel}
              glyph={glyph}
              disabled={index === 0}
            />
            <QueueActionButton
              icon={ThemedChevronDown}
              onPress={handleMoveDown}
              label={moveDownLabel}
              glyph={glyph}
              disabled={index === total - 1}
            />
          </>
        ) : null}
        <QueueActionButton
          icon={ThemedPencil}
          onPress={handleEdit}
          label={editLabel}
          glyph={glyph}
        />
        <QueueActionButton
          icon={ThemedArrowUp}
          onPress={handleSendNow}
          label={sendNowLabel}
          glyph={glyph}
          emphasized
        />
        {onRemove && removeLabel ? (
          <QueueActionButton
            icon={ThemedX}
            onPress={handleRemove}
            label={removeLabel}
            glyph={glyph}
          />
        ) : null}
      </View>
    </View>
  );
}

export interface QueuedMessagesTrayProps {
  queuedMessages: readonly QueuedComposerMessage[];
  onEdit: (id: string) => void;
  onSendNow: (id: string) => Promise<void>;
  onMove: (id: string, direction: "up" | "down") => void;
  onReorder: (orderedIds: string[]) => void;
  onRemove?: (id: string) => void;
  editLabel: string;
  sendNowLabel: string;
  moveUpLabel: string;
  moveDownLabel: string;
  dragLabel: string;
  removeLabel?: string;
  heading?: string;
  glyph?: ToolbarGlyph;
}

export function QueuedMessagesTray({
  queuedMessages,
  onEdit,
  onSendNow,
  onMove,
  onReorder,
  onRemove,
  editLabel,
  sendNowLabel,
  moveUpLabel,
  moveDownLabel,
  dragLabel,
  removeLabel,
  heading,
  glyph,
}: QueuedMessagesTrayProps): ReactElement | null {
  const data = useMemo(() => [...queuedMessages], [queuedMessages]);
  const total = data.length;

  const handleDragEnd = useCallback(
    (reordered: QueuedComposerMessage[]) => {
      onReorder(reordered.map((entry) => entry.id));
    },
    [onReorder],
  );

  const renderDraggableItem = useCallback(
    ({
      item,
      index,
      drag,
      isActive,
      dragHandleProps,
    }: DraggableRenderItemInfo<QueuedComposerMessage>) => (
      <QueuedMessageRow
        item={item}
        index={index}
        total={total}
        onEdit={onEdit}
        onSendNow={onSendNow}
        onMove={onMove}
        onRemove={onRemove}
        editLabel={editLabel}
        sendNowLabel={sendNowLabel}
        moveUpLabel={moveUpLabel}
        moveDownLabel={moveDownLabel}
        dragLabel={dragLabel}
        removeLabel={removeLabel}
        glyph={glyph}
        drag={drag}
        isActive={isActive}
        dragHandleProps={dragHandleProps}
      />
    ),
    [
      dragLabel,
      editLabel,
      glyph,
      moveDownLabel,
      moveUpLabel,
      onEdit,
      onMove,
      onRemove,
      onSendNow,
      removeLabel,
      sendNowLabel,
      total,
    ],
  );

  if (total === 0) return null;

  const singleRow =
    total === 1 ? (
      <QueuedMessageRow
        item={data[0]}
        index={0}
        total={1}
        onEdit={onEdit}
        onSendNow={onSendNow}
        onRemove={onRemove}
        editLabel={editLabel}
        sendNowLabel={sendNowLabel}
        moveUpLabel={moveUpLabel}
        moveDownLabel={moveDownLabel}
        dragLabel={dragLabel}
        removeLabel={removeLabel}
        glyph={glyph}
      />
    ) : null;

  if (!heading) {
    if (singleRow) {
      return <View style={styles.queueTrack}>{singleRow}</View>;
    }
    return (
      <DraggableList
        data={data}
        keyExtractor={QUEUE_KEY_EXTRACTOR}
        renderItem={renderDraggableItem}
        onDragEnd={handleDragEnd}
        useDragHandle
        scrollEnabled={false}
        contentContainerStyle={styles.queueTrack}
        testID="composer-queued-messages-list"
      />
    );
  }

  return (
    <View style={styles.compactQueue}>
      <Text style={styles.queueHeading}>{heading}</Text>
      {singleRow ? (
        <View style={styles.compactQueueRows}>{singleRow}</View>
      ) : (
        <DraggableList
          data={data}
          keyExtractor={QUEUE_KEY_EXTRACTOR}
          renderItem={renderDraggableItem}
          onDragEnd={handleDragEnd}
          useDragHandle
          scrollEnabled
          style={styles.compactQueueScroll}
          contentContainerStyle={styles.compactQueueRows}
          testID="composer-queued-messages-list"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  queueTrack: {
    flexDirection: "column",
    gap: theme.spacing[2],
  },
  compactQueue: {
    gap: theme.spacing[1],
  },
  compactQueueScroll: {
    maxHeight: 132,
  },
  compactQueueRows: {
    gap: theme.spacing[1],
  },
  queueHeading: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  queueItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.colors.surface1,
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    gap: theme.spacing[2],
  },
  compactQueueItem: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[0.5],
  },
  queueItemActive: {
    borderColor: theme.colors.accent,
    opacity: 0.94,
  },
  dragHandle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 2,
    paddingRight: 2,
  },
  dragHandleWeb: {
    cursor: "pointer",
  },
  queueOrderIndex: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
    minWidth: 12,
    textAlign: "center",
  },
  queueText: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  queueActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  compactQueueActions: {
    gap: theme.spacing[0.5],
  },
  compactQueueActionButton: {
    width: TOOLBAR_DISC_SIZE,
    height: TOOLBAR_DISC_SIZE,
    borderRadius: skinRadius(theme, 7),
    alignItems: "center",
    justifyContent: "center",
  },
  compactQueueActionHovered: {
    backgroundColor: theme.colors.surface2,
  },
  queueActionButton: {
    width: 30,
    height: 30,
    borderRadius: skinRadius(theme, 7),
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface2,
  },
  queueSendButton: {
    backgroundColor: theme.colors.accent,
  },
  actionDisabled: {
    opacity: 0.32,
  },
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
}));
