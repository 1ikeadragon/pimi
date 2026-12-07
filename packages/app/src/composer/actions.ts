import { restoreSentChips } from "@/composer/chips/model";
import type { SelectedFile } from "@/attachments/selected-file";
import { FILE_UPLOAD_MAX_BYTES } from "@/attachments/upload-limit";
import type {
  ActiveTurnBehavior,
  AgentAttachment,
  ForgeSearchItem,
  QueuedAgentMessage,
} from "@pimi/protocol/messages";
import type { AgentImageRef } from "@pimi/protocol/agent-types";
import type {
  AttachmentMetadata,
  ComposerAttachment,
  UserComposerAttachment,
} from "@/attachments/types";
import {
  isWorkspaceAttachment,
  userAttachmentsOnly,
} from "@/attachments/workspace-attachment-utils";
import { prepareComposerSubmission } from "@/composer/attachments/submit";
import { createUserMessage, generateMessageId, type UserMessageItem } from "@/types/stream";
import type { MessageSubmissionRejectionOutcome } from "@/composer/submission/model";
import type { PickedImageAttachmentInput } from "@/hooks/image-attachment-picker";
import { i18n } from "@/i18n/i18next";

export interface QueuedComposerMessage {
  id: string;
  text: string;
  attachments: ComposerAttachment[];
  sentAttachments?: AgentAttachment[];
  sentImages?: AgentImageRef[];
  syncedFromServer?: boolean;
  optimistic?: boolean;
}

function agentAttachmentsToComposerAttachments(
  attachments: readonly AgentAttachment[] | undefined,
): ComposerAttachment[] {
  if (!attachments?.length) return [];
  const result: ComposerAttachment[] = [];
  for (const attachment of attachments) {
    if (attachment.type === "uploaded_file") {
      result.push({ kind: "file", attachment });
    }
  }
  return result;
}

export function serverQueuedMessageToComposer(
  item: QueuedAgentMessage,
  existing?: QueuedComposerMessage,
): QueuedComposerMessage {
  // Keep local chip-encoded text and full composer attachments on the originating device so
  // server sync doesn't overwrite inline PUA chips with `[annotation N]` and duplicate chips on Edit.
  if (existing && existing.attachments.length > 0) {
    return {
      id: item.id,
      text: existing.text,
      attachments: existing.attachments,
      ...(item.attachments?.length ? { sentAttachments: item.attachments } : {}),
      ...(item.images?.length ? { sentImages: item.images } : {}),
      syncedFromServer: true,
      optimistic: false,
    };
  }
  const files = agentAttachmentsToComposerAttachments(item.attachments);
  const restored = restoreSentChips({
    text: item.text,
    attachments: item.attachments ?? [],
    reserved: [],
    newId: generateMessageId,
  });
  return {
    id: item.id,
    text: restored.text,
    attachments: [...files, ...restored.annotations],
    ...(item.attachments?.length ? { sentAttachments: item.attachments } : {}),
    ...(item.images?.length ? { sentImages: item.images } : {}),
    syncedFromServer: true,
    optimistic: false,
  };
}

export function reconcileServerQueuedMessages(
  current: readonly QueuedComposerMessage[] | undefined,
  incoming: readonly QueuedAgentMessage[] | undefined,
): QueuedComposerMessage[] | undefined {
  if (incoming === undefined) return current ? [...current] : undefined;
  const existingById = new Map((current ?? []).map((entry) => [entry.id, entry]));
  const incomingIds = new Set(incoming.map((entry) => entry.id));
  const reconciled = incoming.map((entry) =>
    serverQueuedMessageToComposer(entry, existingById.get(entry.id)),
  );
  // Preserve still-in-flight optimistic items until their queue RPC completes.
  for (const entry of current ?? []) {
    if (entry.optimistic && !incomingIds.has(entry.id)) {
      reconciled.push(entry);
    }
  }
  return reconciled;
}

export interface AttachmentPersister {
  persistFromBlob: (input: {
    blob: Blob;
    mimeType: string;
    fileName: string | null;
  }) => Promise<AttachmentMetadata>;
  persistFromFileUri: (input: {
    uri: string;
    mimeType: string;
    fileName: string | null;
  }) => Promise<AttachmentMetadata>;
  persistFromDataUrl: (input: {
    dataUrl: string;
    mimeType: string;
    fileName: string | null;
  }) => Promise<AttachmentMetadata>;
  deleteAttachments: (metadata: AttachmentMetadata[]) => Promise<void> | void;
}

export interface ComposerSendClient {
  sendAgentMessage: (
    agentId: string,
    text: string,
    options: {
      messageId: string;
      activeTurnBehavior?: ActiveTurnBehavior;
      images: Array<{ data: string; mimeType: string }>;
      attachments: ReturnType<typeof prepareComposerSubmission>["attachments"];
    },
  ) => Promise<unknown>;
  uploadFile: (input: { fileName: string; mimeType: string; bytes: Uint8Array }) => Promise<{
    requestId: string;
    file: {
      type: "uploaded_file";
      id: string;
      fileName: string;
      mimeType: string;
      size: number;
      path: string;
    } | null;
    error: string | null;
  }>;
}

export interface ComposerCancelClient {
  cancelAgent: (agentId: string) => Promise<void> | void;
}

export interface MessageSubmissionWriter {
  begin: (agentId: string, message: UserMessageItem) => void;
  accept: (agentId: string, clientMessageId: string) => void;
  reject: (agentId: string, clientMessageId: string) => MessageSubmissionRejectionOutcome;
}

export interface QueueWriter {
  read: (agentId: string) => QueuedComposerMessage[];
  write: (
    updater: (prev: Map<string, QueuedComposerMessage[]>) => Map<string, QueuedComposerMessage[]>,
  ) => void;
}

export async function pickAndPersistImages(input: {
  pickImages: () => Promise<PickedImageAttachmentInput[] | null>;
  persister: Pick<
    AttachmentPersister,
    "persistFromBlob" | "persistFromFileUri" | "persistFromDataUrl"
  >;
}): Promise<AttachmentMetadata[]> {
  const result = await input.pickImages();
  if (!result?.length) return [];
  return await Promise.all(
    result.map(async (picked) => {
      const fileName = picked.fileName ?? null;
      const mimeType = picked.mimeType;
      if (picked.source.kind === "blob") {
        return await input.persister.persistFromBlob({
          blob: picked.source.blob,
          mimeType,
          fileName,
        });
      }
      if (picked.source.kind === "data_url") {
        return await input.persister.persistFromDataUrl({
          dataUrl: picked.source.dataUrl,
          mimeType,
          fileName,
        });
      }
      return await input.persister.persistFromFileUri({
        uri: picked.source.uri,
        mimeType,
        fileName,
      });
    }),
  );
}

export async function uploadFileAttachments(input: {
  client: ComposerSendClient;
  files: SelectedFile[];
}): Promise<Extract<ComposerAttachment, { kind: "file" }>[]> {
  const result: Extract<ComposerAttachment, { kind: "file" }>[] = [];
  const prepared: Array<{ fileName: string; mimeType: string; bytes: Uint8Array }> = [];

  for (const file of input.files) {
    const bytes = await file.readBytes();
    if (bytes.byteLength > FILE_UPLOAD_MAX_BYTES) {
      throw new Error(
        i18n.t("composer.errors.fileTooLarge", { size: "50MB", fileName: file.fileName }),
      );
    }
    prepared.push({
      fileName: file.fileName,
      mimeType: file.mimeType,
      bytes,
    });
  }

  for (const file of prepared) {
    const response = await input.client.uploadFile(file);
    if (response.error || !response.file) {
      throw new Error(response.error ?? "Upload failed.");
    }
    result.push({ kind: "file", attachment: response.file });
  }

  return result;
}

export function removeComposerAttachmentAtIndex<T extends ComposerAttachment>(input: {
  attachments: T[];
  index: number;
  deleteAttachments: AttachmentPersister["deleteAttachments"];
}): T[] {
  const removed = input.attachments[input.index];
  if (removed?.kind === "image") {
    void input.deleteAttachments([removed.metadata]);
  }
  return input.attachments.filter((_, i) => i !== input.index);
}

export interface CancelComposerAgentInput {
  client: ComposerCancelClient | null;
  agentId: string;
  isAgentRunning: boolean;
  isCancellingAgent: boolean;
  isConnected: boolean;
}

export function cancelComposerAgent(input: CancelComposerAgentInput): Promise<void> | null {
  if (!input.isAgentRunning || input.isCancellingAgent) return null;
  if (!input.isConnected || !input.client) return null;
  try {
    return Promise.resolve(input.client.cancelAgent(input.agentId));
  } catch (error) {
    return Promise.reject(error);
  }
}

export interface DispatchComposerAgentMessageInput {
  client: ComposerSendClient;
  agentId: string;
  text: string;
  attachments: ComposerAttachment[];
  encodeImages: (
    images: AttachmentMetadata[],
  ) => Promise<Array<{ data: string; mimeType: string }> | undefined>;
  submission: MessageSubmissionWriter;
  activeTurnBehavior?: ActiveTurnBehavior;
  activeTurnId?: string;
  clientMessageId?: string;
}

export async function dispatchComposerAgentMessage(
  input: DispatchComposerAgentMessageInput,
): Promise<void> {
  const wirePayload = prepareComposerSubmission({
    text: input.text,
    attachments: input.attachments,
  });
  const clientMessageId = input.clientMessageId ?? generateMessageId();
  const userMessage = createUserMessage({
    clientMessageId,
    text: wirePayload.text,
    timestamp: new Date(),
    images: wirePayload.images,
    attachments: wirePayload.attachments,
    ...(input.activeTurnBehavior === "steer" && input.activeTurnId
      ? { turnId: input.activeTurnId }
      : {}),
  });
  input.submission.begin(input.agentId, userMessage);
  try {
    const imagesData = await input.encodeImages(wirePayload.images);
    await input.client.sendAgentMessage(input.agentId, wirePayload.text, {
      messageId: clientMessageId,
      ...(input.activeTurnBehavior ? { activeTurnBehavior: input.activeTurnBehavior } : {}),
      images: imagesData ?? [],
      attachments: wirePayload.attachments,
    });
    input.submission.accept(input.agentId, clientMessageId);
  } catch (error) {
    input.submission.reject(input.agentId, clientMessageId);
    throw error;
  }
}

export interface QueueComposerMessageInput {
  agentId: string;
  text: string;
  attachments: ComposerAttachment[];
  queue: QueueWriter;
}

export interface QueueComposerMessageResult {
  queued: QueuedComposerMessage | null;
}

export function queueComposerMessage(input: QueueComposerMessageInput): QueueComposerMessageResult {
  const trimmed = input.text.trim();
  if (!trimmed && input.attachments.length === 0) {
    return { queued: null };
  }
  const item: QueuedComposerMessage = {
    id: generateMessageId(),
    text: trimmed,
    attachments: input.attachments,
  };
  input.queue.write((prev) => {
    const next = new Map(prev);
    next.set(input.agentId, [...(prev.get(input.agentId) ?? []), item]);
    return next;
  });
  return { queued: item };
}

export interface EditQueuedComposerMessageInput {
  agentId: string;
  messageId: string;
  queue: QueueWriter;
}

export interface EditQueuedComposerMessageResult {
  text: string;
  attachments: UserComposerAttachment[];
}

export function editQueuedComposerMessage(
  input: EditQueuedComposerMessageInput,
): EditQueuedComposerMessageResult | null {
  const item = removeQueuedComposerMessage(input);
  return item ? { text: item.text, attachments: userAttachmentsOnly(item.attachments) } : null;
}

export function removeQueuedComposerMessage(
  input: EditQueuedComposerMessageInput,
): QueuedComposerMessage | null {
  const item = input.queue.read(input.agentId).find((message) => message.id === input.messageId);
  if (!item) return null;
  input.queue.write((prev) => {
    const next = new Map(prev);
    next.set(
      input.agentId,
      (prev.get(input.agentId) ?? []).filter((q) => q.id !== input.messageId),
    );
    return next;
  });
  return item;
}

export interface ReorderQueuedComposerMessagesInput {
  agentId: string;
  orderedIds: readonly string[];
  queue: QueueWriter;
}

export interface ReorderQueuedComposerMessagesResult {
  previousIds: string[];
  nextIds: string[];
  changed: boolean;
}

export function reorderQueuedComposerMessages(
  input: ReorderQueuedComposerMessagesInput,
): ReorderQueuedComposerMessagesResult {
  const current = input.queue.read(input.agentId);
  const previousIds = current.map((entry) => entry.id);
  if (current.length <= 1 || input.orderedIds.length === 0) {
    return { previousIds, nextIds: previousIds, changed: false };
  }
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  const placed = new Set<string>();
  const reordered: QueuedComposerMessage[] = [];
  for (const id of input.orderedIds) {
    if (placed.has(id)) continue;
    const match = byId.get(id);
    if (!match) continue;
    placed.add(id);
    reordered.push(match);
  }
  for (const entry of current) {
    if (!placed.has(entry.id)) reordered.push(entry);
  }
  const nextIds = reordered.map((entry) => entry.id);
  const changed = nextIds.some((id, idx) => id !== previousIds[idx]);
  if (!changed) {
    return { previousIds, nextIds, changed: false };
  }
  input.queue.write((prev) => {
    const next = new Map(prev);
    next.set(input.agentId, reordered);
    return next;
  });
  return { previousIds, nextIds, changed: true };
}

export interface SendQueuedComposerMessageNowInput {
  agentId: string;
  messageId: string;
  queue: QueueWriter;
  submitMessage: (input: { text: string; attachments: ComposerAttachment[] }) => Promise<void>;
  failedToSendMessage?: string;
}

export type SendQueuedComposerMessageNowResult =
  | { status: "missing" }
  | { status: "submitted" }
  | { status: "failed"; errorMessage: string };

export async function sendQueuedComposerMessageNow(
  input: SendQueuedComposerMessageNowInput,
): Promise<SendQueuedComposerMessageNowResult> {
  const item = removeQueuedComposerMessage(input);
  if (!item) return { status: "missing" };
  try {
    await input.submitMessage({ text: item.text, attachments: item.attachments });
    return { status: "submitted" };
  } catch (error) {
    input.queue.write((prev) => {
      const next = new Map(prev);
      next.set(input.agentId, [item, ...(prev.get(input.agentId) ?? [])]);
      return next;
    });
    return {
      status: "failed",
      errorMessage:
        error instanceof Error
          ? error.message
          : (input.failedToSendMessage ?? i18n.t("composer.errors.failedToSend")),
    };
  }
}

export interface OpenComposerAttachmentInput {
  attachment: ComposerAttachment;
  setLightboxMetadata: (metadata: AttachmentMetadata) => void;
  openWorkspaceAttachment: (input: { attachment: ComposerAttachment }) => boolean;
  openExternalUrl: (url: string) => void;
}

export function openComposerAttachment(input: OpenComposerAttachmentInput): void {
  if (input.attachment.kind === "image") {
    input.setLightboxMetadata(input.attachment.metadata);
    return;
  }
  if (
    input.attachment.kind === "annotation" ||
    input.attachment.kind === "file" ||
    input.attachment.kind === "workspace_file"
  ) {
    return;
  }
  if (isWorkspaceAttachment(input.attachment)) {
    input.openWorkspaceAttachment({ attachment: input.attachment });
    return;
  }
  input.openExternalUrl(input.attachment.item.url);
}

export function buildForgeAttachment(item: ForgeSearchItem): UserComposerAttachment {
  return item.kind === "change_request"
    ? { kind: "forge_change_request", item }
    : { kind: "forge_issue", item };
}

function isForgeAttachment(
  attachment: UserComposerAttachment,
): attachment is Extract<
  UserComposerAttachment,
  { kind: "forge_issue" | "forge_change_request" | "github_issue" | "github_pr" }
> {
  return (
    attachment.kind === "forge_issue" ||
    attachment.kind === "forge_change_request" ||
    // COMPAT(githubAttachmentKinds): accept legacy persisted attachment kinds
    // until 2027-01-17, when supported floors are >= v0.2.0 and old drafts no
    // longer require them.
    attachment.kind === "github_issue" ||
    attachment.kind === "github_pr"
  );
}

export function toggleForgeAttachment(
  current: UserComposerAttachment[],
  item: ForgeSearchItem,
): UserComposerAttachment[] {
  const matches = (attachment: UserComposerAttachment) =>
    isForgeAttachment(attachment) &&
    attachment.item.kind === item.kind &&
    attachment.item.number === item.number;
  if (current.some(matches)) {
    return current.filter((attachment) => !matches(attachment));
  }
  return [...current, buildForgeAttachment(item)];
}

interface ToggleForgeAttachmentFromPickerInput {
  current: UserComposerAttachment[];
  item: ForgeSearchItem;
  markForgeAttachmentRemoved: (attachment: UserComposerAttachment) => void;
}

export function toggleForgeAttachmentFromPicker({
  current,
  item,
  markForgeAttachmentRemoved,
}: ToggleForgeAttachmentFromPickerInput): UserComposerAttachment[] {
  const existingAttachment = current.find(
    (attachment) =>
      isForgeAttachment(attachment) &&
      attachment.item.kind === item.kind &&
      attachment.item.number === item.number,
  );
  if (existingAttachment) {
    markForgeAttachmentRemoved(existingAttachment);
  }
  return toggleForgeAttachment(current, item);
}

export function findForgeItemByOption(
  items: readonly ForgeSearchItem[],
  optionId: string,
): ForgeSearchItem | undefined {
  return items.find((candidate) => `${candidate.kind}:${candidate.number}` === optionId);
}

export function isAttachmentSelectedForForgeItem(
  current: readonly ComposerAttachment[],
  item: ForgeSearchItem,
): boolean {
  return userAttachmentsOnly(current).some(
    (attachment) =>
      isForgeAttachment(attachment) &&
      attachment.item.kind === item.kind &&
      attachment.item.number === item.number,
  );
}
