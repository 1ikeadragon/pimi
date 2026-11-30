import { Modal, SettingsInput } from "@pimi/plugin/client/ui";
import { useCallback, useRef } from "react";
import { Text } from "react-native";
import { ActionButton } from "./action-button.js";
import type { Styles } from "./styles.js";

export function DeleteModal(props: {
  runId: string;
  open: boolean;
  styles: Styles;
  onOpenChange(open: boolean): void;
  onConfirm(): void;
}) {
  return (
    <Modal title="Delete run" open={props.open} onOpenChange={props.onOpenChange}>
      <Modal.Content>
        <Text style={props.styles.body}>
          Deletes the records of this run and its autoresearch/{props.runId}/ branches. A finalized
          branch stays.
        </Text>
        <ActionButton label="Delete run" styles={props.styles} danger onPress={props.onConfirm} />
      </Modal.Content>
    </Modal>
  );
}

export function FinalizeModal(props: {
  open: boolean;
  styles: Styles;
  onOpenChange(open: boolean): void;
  onConfirm(branchName: string | undefined): void;
}) {
  const branchName = useRef("");
  const { onConfirm } = props;
  const onChangeText = useCallback((text: string) => {
    branchName.current = text;
  }, []);
  const onCreate = useCallback(
    () => onConfirm(branchName.current.trim() || undefined),
    [onConfirm],
  );
  return (
    <Modal title="Finalize" open={props.open} onOpenChange={props.onOpenChange}>
      <Modal.Content>
        <Text style={props.styles.body}>
          Creates a branch with one commit: the best candidate on top of the baseline. Your checkout
          is not touched.
        </Text>
        <SettingsInput
          label="Branch name"
          hint="Empty uses autoresearch/<name>-final"
          onChangeText={onChangeText}
        />
        <ActionButton label="Create branch" styles={props.styles} onPress={onCreate} />
      </Modal.Content>
    </Modal>
  );
}
