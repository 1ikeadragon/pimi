import { Modal, SettingsInput } from "@pimi/plugin/client/ui";
import { useCallback, useEffect, useRef } from "react";
import { Text } from "react-native";
import type { RunConfig, SteerConfig } from "../shared/contracts.js";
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
  onConfirm(branchName: string | undefined, candidateId: string | undefined): void;
}) {
  const branchName = useRef("");
  const candidateId = useRef("");
  const { onConfirm } = props;
  const onBranchChange = useCallback((text: string) => {
    branchName.current = text;
  }, []);
  const onCandidateChange = useCallback((text: string) => {
    candidateId.current = text;
  }, []);
  const onCreate = useCallback(
    () =>
      onConfirm(branchName.current.trim() || undefined, candidateId.current.trim() || undefined),
    [onConfirm],
  );
  return (
    <Modal title="Finalize" open={props.open} onOpenChange={props.onOpenChange}>
      <Modal.Content>
        <Text style={props.styles.body}>
          Creates a branch with one commit: the chosen candidate (default: current best) on top of
          the baseline. Your checkout is not touched.
        </Text>
        <SettingsInput
          label="Branch name"
          hint="Empty uses autoresearch/<name>-final"
          onChangeText={onBranchChange}
        />
        <SettingsInput
          label="Candidate id"
          hint="Empty uses the current best"
          onChangeText={onCandidateChange}
        />
        <ActionButton label="Create branch" styles={props.styles} onPress={onCreate} />
      </Modal.Content>
    </Modal>
  );
}

export function SteerModal(props: {
  config: RunConfig;
  open: boolean;
  styles: Styles;
  onOpenChange(open: boolean): void;
  onConfirm(input: { guidance?: string; config?: SteerConfig }): void;
}) {
  const guidance = useRef("");
  const generations = useRef(String(props.config.generations));
  const evalParallelism = useRef(String(props.config.evalParallelism));
  const timeoutSec = useRef(String(props.config.evaluator.timeoutSec));
  const maxCostUsd = useRef(
    props.config.budget.maxCostUsd === undefined ? "" : String(props.config.budget.maxCostUsd),
  );
  const { config, open, onConfirm } = props;
  useEffect(() => {
    if (!open) return;
    generations.current = String(config.generations);
    evalParallelism.current = String(config.evalParallelism);
    timeoutSec.current = String(config.evaluator.timeoutSec);
    maxCostUsd.current =
      config.budget.maxCostUsd === undefined ? "" : String(config.budget.maxCostUsd);
  }, [
    open,
    config.generations,
    config.evalParallelism,
    config.evaluator.timeoutSec,
    config.budget.maxCostUsd,
  ]);
  const onGuidance = useCallback((text: string) => {
    guidance.current = text;
  }, []);
  const onGenerations = useCallback((text: string) => {
    generations.current = text;
  }, []);
  const onEvalParallelism = useCallback((text: string) => {
    evalParallelism.current = text;
  }, []);
  const onTimeout = useCallback((text: string) => {
    timeoutSec.current = text;
  }, []);
  const onMaxCostUsd = useCallback((text: string) => {
    maxCostUsd.current = text;
  }, []);
  const onApply = useCallback(() => {
    const patch: SteerConfig = {};
    const gen = Number(generations.current.trim());
    if (Number.isInteger(gen) && gen >= 1 && gen !== config.generations) {
      patch.generations = gen;
    }
    const evalP = Number(evalParallelism.current.trim());
    if (Number.isInteger(evalP) && evalP >= 1 && evalP !== config.evalParallelism) {
      patch.evalParallelism = evalP;
    }
    const timeout = Number(timeoutSec.current.trim());
    if (Number.isInteger(timeout) && timeout >= 1 && timeout !== config.evaluator.timeoutSec) {
      patch.timeoutSec = timeout;
    }
    const rawBudget = maxCostUsd.current.trim();
    if (rawBudget === "" && config.budget.maxCostUsd !== undefined) {
      patch.budget = { maxCostUsd: null };
    } else if (rawBudget !== "") {
      const parsedUsd = Number(rawBudget);
      if (Number.isFinite(parsedUsd) && parsedUsd > 0 && parsedUsd !== config.budget.maxCostUsd) {
        patch.budget = { maxCostUsd: parsedUsd };
      }
    }
    const text = guidance.current.trim();
    onConfirm({
      guidance: text || undefined,
      config: Object.keys(patch).length > 0 ? patch : undefined,
    });
    guidance.current = "";
  }, [
    config.generations,
    config.evalParallelism,
    config.evaluator.timeoutSec,
    config.budget.maxCostUsd,
    onConfirm,
  ]);

  return (
    <Modal title="Steer run" open={props.open} onOpenChange={props.onOpenChange}>
      <Modal.Content>
        <Text style={props.styles.body}>
          Send pinned guidance to the researcher for upcoming generations, or adjust limits without
          restarting the run.
        </Text>
        <SettingsInput
          label="Guidance for researcher"
          hint="Pinned at the top of the researcher prompt on every future generation"
          onChangeText={onGuidance}
        />
        <SettingsInput
          label="Budget ($ USD)"
          hint="Leave blank for no USD cap"
          initialValue={
            config.budget.maxCostUsd === undefined ? "" : String(config.budget.maxCostUsd)
          }
          onChangeText={onMaxCostUsd}
        />
        <SettingsInput
          label="Generations"
          initialValue={String(config.generations)}
          onChangeText={onGenerations}
        />
        <SettingsInput
          label="Parallel evaluations"
          initialValue={String(config.evalParallelism)}
          onChangeText={onEvalParallelism}
        />
        <SettingsInput
          label="Timeout (seconds)"
          initialValue={String(config.evaluator.timeoutSec)}
          onChangeText={onTimeout}
        />
        <ActionButton label="Apply" styles={props.styles} onPress={onApply} />
      </Modal.Content>
    </Modal>
  );
}
