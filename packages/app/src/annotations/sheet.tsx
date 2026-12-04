import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "@/i18n/use-translation";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Check, Mic, RefreshCcw, X } from "lucide-react-native";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-field";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import { VolumeMeter } from "@/components/volume-meter";
import { annotationSourceLabel, type AnnotationAttachment } from "./model";
import { useAnnotationDictation } from "./use-annotation-dictation";

const ThemedVolumeMeter = withUnistyles(VolumeMeter, (theme) => ({
  color: theme.colors.accent,
}));
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner, (theme) => ({
  color: theme.colors.foreground,
}));

/** The note editor for compact and touch layouts, opened from the annotation's pill. */
export function AnnotationSheet({
  attachment,
  onSave,
  onClose,
}: {
  attachment: AnnotationAttachment;
  onSave(note: string): void;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const header = useMemo(() => ({ title: t("chips.sheetTitle") }), [t]);
  const [note, setNote] = useState(attachment.note);
  const noteRef = useRef(note);
  noteRef.current = note;
  const inputRef = useRef<EditingTextInputHandle>(null);

  const handleChangeNote = useCallback((text: string) => {
    setNote(text);
    noteRef.current = text;
  }, []);

  const applyDictatedNote = useCallback(
    (text: string, selection?: { start: number; end: number }) => {
      setNote(text);
      noteRef.current = text;
      inputRef.current?.replaceText(text, selection);
    },
    [],
  );

  const finishAndSave = useCallback(
    (override?: string) => {
      onSave((override ?? noteRef.current).trim());
      onClose();
    },
    [onClose, onSave],
  );

  const dictation = useAnnotationDictation({
    source: attachment.source,
    getText: () => inputRef.current?.getText() ?? noteRef.current,
    getSelection: () => {
      const len = (inputRef.current?.getText() ?? noteRef.current).length;
      return { start: len, end: len };
    },
    applyText: applyDictatedNote,
    onFinalizedAndSave: finishAndSave,
  });

  const save = useCallback(() => {
    if (dictation.isRecording) {
      void dictation.confirm(true);
      return;
    }
    if (dictation.isProcessing) return;
    finishAndSave();
  }, [dictation, finishAndSave]);

  const handleMicPress = useCallback(() => {
    if (dictation.isRecording) {
      void dictation.confirm(false);
      return;
    }
    void dictation.start();
  }, [dictation]);

  const handleDictationCancel = useCallback(() => {
    if (dictation.status === "failed") {
      dictation.discard();
      return;
    }
    void dictation.cancel();
  }, [dictation]);

  const handleDictationRetry = useCallback(() => {
    void dictation.retry();
  }, [dictation]);

  const isDictatingActive =
    dictation.isRecording || dictation.isProcessing || dictation.status === "failed";
  const isFailed = dictation.status === "failed";

  const footer = useMemo(() => {
    if (isDictatingActive) {
      let primaryControl: React.ReactNode;
      if (dictation.isProcessing) {
        primaryControl = <ThemedLoadingSpinner size="small" />;
      } else if (isFailed) {
        primaryControl = (
          <Button
            size="sm"
            variant="accent"
            leftIcon={RefreshCcw}
            onPress={handleDictationRetry}
            accessibilityLabel={t("message.dictation.retry")}
          />
        );
      } else {
        primaryControl = (
          <>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={Check}
              onPress={handleMicPress}
              accessibilityLabel={t("message.dictation.insert")}
            />
            <Button variant="accent" onPress={save} testID="annotation-save">
              {t("common.actions.save")}
            </Button>
          </>
        );
      }
      return (
        <View style={styles.dictationActions}>
          <View style={styles.dictationMeter}>
            {!isFailed ? (
              <ThemedVolumeMeter
                volume={dictation.volume}
                isMuted={false}
                isSpeaking={false}
                orientation="horizontal"
                variant="compact"
              />
            ) : (
              <Text numberOfLines={1} style={styles.errorText}>
                {dictation.error ?? "Dictation failed"}
              </Text>
            )}
          </View>
          <View style={styles.actions}>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={X}
              onPress={handleDictationCancel}
              disabled={dictation.isProcessing}
              accessibilityLabel={t("message.dictation.cancel")}
            />
            {primaryControl}
          </View>
        </View>
      );
    }
    return (
      <View style={styles.actions}>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={Mic}
          onPress={handleMicPress}
          disabled={!dictation.available}
          accessibilityLabel={t("composer.voice.dictate")}
          testID="annotation-dictate"
        />
        <Button variant="secondary" onPress={onClose} testID="annotation-cancel">
          {t("common.actions.cancel")}
        </Button>
        <Button variant="accent" onPress={save} testID="annotation-save">
          {t("common.actions.save")}
        </Button>
      </View>
    );
  }, [
    dictation.available,
    dictation.error,
    dictation.isProcessing,
    dictation.volume,
    handleDictationCancel,
    handleDictationRetry,
    handleMicPress,
    isDictatingActive,
    isFailed,
    onClose,
    save,
    t,
  ]);
  return (
    <AdaptiveModalSheet
      visible
      testID="annotation-sheet"
      header={header}
      onClose={onClose}
      footer={footer}
    >
      <View style={styles.body}>
        <Text selectable style={styles.source}>
          {annotationSourceLabel(attachment.source, t)}
        </Text>
        <Text selectable style={styles.quote} testID="annotation-quote">
          {attachment.quote}
        </Text>
        <FormTextInput
          ref={inputRef}
          autoFocus
          multiline
          editable={!dictation.isRecording && !dictation.isProcessing}
          accessibilityLabel={t("chips.noteLabel")}
          placeholder={t("chips.notePlaceholder")}
          initialValue={note}
          onChangeText={handleChangeNote}
          style={styles.input}
          testID="annotation-note-input"
        />
      </View>
    </AdaptiveModalSheet>
  );
}

/** A sent annotation on a compact or touch layout: its source, quote and note, to read. */
export function AnnotationReadSheet({
  annotation,
  onClose,
}: {
  annotation: Pick<AnnotationAttachment, "source" | "quote" | "note">;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const header = useMemo(() => ({ title: t("chips.sheetTitle") }), [t]);
  const note = annotation.note.trim();
  return (
    <AdaptiveModalSheet visible testID="annotation-read-sheet" header={header} onClose={onClose}>
      <View style={styles.body}>
        <Text selectable style={styles.source}>
          {annotationSourceLabel(annotation.source, t)}
        </Text>
        <Text selectable style={styles.quote}>
          {annotation.quote}
        </Text>
        {note ? (
          <Text selectable style={styles.note}>
            {note}
          </Text>
        ) : null}
      </View>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: { gap: theme.spacing[3] },
  source: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  quote: {
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface1,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.md,
  },
  input: { minHeight: 100, textAlignVertical: "top" },
  note: { color: theme.colors.foreground, fontSize: theme.fontSize.base },
  actions: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
  },
  dictationActions: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
  },
  dictationMeter: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
  },
  errorText: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.sm,
  },
}));
