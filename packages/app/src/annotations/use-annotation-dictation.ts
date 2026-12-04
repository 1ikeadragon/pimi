import { useCallback, useEffect, useMemo, useRef } from "react";
import { useDictation } from "@/hooks/use-dictation";
import { useSessionStore } from "@/stores/session-store";
import { useToast } from "@/contexts/toast-context";
import { resolveVoiceUnavailableMessage } from "@/utils/server-info-capabilities";
import {
  createDictationAnchor,
  spliceDictationAnchor,
  type DictationAnchor,
} from "@/composer/input/state";
import type { AnnotationSource } from "./model";

interface UseAnnotationDictationOptions {
  source: AnnotationSource;
  getText: () => string;
  getSelection: () => { start: number; end: number };
  applyText: (text: string, selection?: { start: number; end: number }) => void;
  onFinalizedAndSave?: (finalText: string) => void;
}

export function useAnnotationDictation({
  source,
  getText,
  getSelection,
  applyText,
  onFinalizedAndSave,
}: UseAnnotationDictationOptions) {
  const toast = useToast();
  const preferredServerId = source.kind === "chat" ? source.serverId : undefined;
  const session = useSessionStore(
    useCallback(
      (state) => {
        if (preferredServerId) {
          const direct = state.sessions[preferredServerId];
          if (direct?.client?.isConnected) return direct;
        }
        return Object.values(state.sessions).find((entry) => entry.client?.isConnected) ?? null;
      },
      [preferredServerId],
    ),
  );
  const client = session?.client ?? null;
  const serverInfo = session?.serverInfo ?? null;
  const unavailableMessage = useMemo(
    () => resolveVoiceUnavailableMessage({ serverInfo, mode: "dictation" }),
    [serverInfo],
  );

  const anchorRef = useRef<DictationAnchor | null>(null);
  const saveAfterTranscriptRef = useRef(false);
  const getTextRef = useRef(getText);
  const getSelectionRef = useRef(getSelection);
  const applyTextRef = useRef(applyText);
  const onFinalizedAndSaveRef = useRef(onFinalizedAndSave);
  getTextRef.current = getText;
  getSelectionRef.current = getSelection;
  applyTextRef.current = applyText;
  onFinalizedAndSaveRef.current = onFinalizedAndSave;

  const restoreAnchor = useCallback(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    saveAfterTranscriptRef.current = false;
    if (!anchor) return;
    applyTextRef.current(`${anchor.prefix}${anchor.replaced}${anchor.suffix}`, anchor.selection);
  }, []);

  const handlePartialTranscript = useCallback((text: string) => {
    let anchor = anchorRef.current;
    if (!anchor) {
      anchor = createDictationAnchor(getTextRef.current(), getSelectionRef.current());
      anchorRef.current = anchor;
    }
    const spliced = spliceDictationAnchor(anchor, text);
    applyTextRef.current(spliced.nextText, { start: spliced.caret, end: spliced.caret });
  }, []);

  const handleTranscript = useCallback((text: string) => {
    const shouldSave = saveAfterTranscriptRef.current;
    saveAfterTranscriptRef.current = false;
    const anchor = anchorRef.current;
    anchorRef.current = null;
    const trimmed = text.trim();
    let finalText: string;
    if (anchor) {
      const spliced = spliceDictationAnchor(anchor, trimmed);
      finalText = spliced.nextText;
      applyTextRef.current(finalText, { start: spliced.caret, end: spliced.caret });
    } else {
      const current = getTextRef.current();
      const pad = current.length > 0 && !/\s$/.test(current) ? " " : "";
      finalText = trimmed ? `${current}${pad}${trimmed}` : current;
      applyTextRef.current(finalText, { start: finalText.length, end: finalText.length });
    }
    if (shouldSave) {
      onFinalizedAndSaveRef.current?.(finalText);
    }
  }, []);

  const handleError = useCallback(
    (error: Error) => {
      toast.error(error.message);
    },
    [toast],
  );

  const canStart = useCallback(
    () => Boolean(client?.isConnected && !unavailableMessage),
    [client, unavailableMessage],
  );
  const canConfirm = useCallback(() => Boolean(client?.isConnected), [client]);

  const dictation = useDictation({
    client,
    onPartialTranscript: handlePartialTranscript,
    onTranscript: handleTranscript,
    onError: handleError,
    canStart,
    canConfirm,
    enableDuration: true,
  });

  useEffect(() => {
    if (!dictation.isRecording && !dictation.isProcessing && dictation.status === "idle") {
      anchorRef.current = null;
      saveAfterTranscriptRef.current = false;
    }
  }, [dictation.isRecording, dictation.isProcessing, dictation.status]);

  const start = useCallback(async () => {
    if (unavailableMessage) {
      toast.error(unavailableMessage);
      return;
    }
    if (!client?.isConnected) {
      toast.error("Connect to a host to use voice dictation.");
      return;
    }
    anchorRef.current = createDictationAnchor(getTextRef.current(), getSelectionRef.current());
    saveAfterTranscriptRef.current = false;
    await dictation.startDictation();
  }, [client, dictation, toast, unavailableMessage]);

  const cancel = useCallback(async () => {
    restoreAnchor();
    await dictation.cancelDictation();
  }, [dictation, restoreAnchor]);

  const confirm = useCallback(
    async (saveAfter = false) => {
      saveAfterTranscriptRef.current = saveAfter;
      await dictation.confirmDictation();
    },
    [dictation],
  );

  const discard = useCallback(() => {
    restoreAnchor();
    dictation.discardFailedDictation();
  }, [dictation, restoreAnchor]);

  return {
    available: Boolean(client?.isConnected),
    unavailableMessage,
    isRecording: dictation.isRecording,
    isProcessing: dictation.isProcessing,
    status: dictation.status,
    volume: dictation.volume,
    duration: dictation.duration,
    error: dictation.error,
    hasTranscript: dictation.partialTranscript.trim().length > 0,
    start,
    cancel,
    confirm,
    retry: dictation.retryFailedDictation,
    discard,
  };
}
