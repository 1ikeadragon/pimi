import { useRpc } from "@pimi/plugin/client";
import {
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  useToast,
} from "@pimi/plugin/client/ui";
import { useCallback, useRef, useState, type RefObject } from "react";
import { Text, View } from "react-native";
import { RunConfigSchema, createRun, type RunConfig } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import type { Styles } from "./styles.js";

type FieldName =
  | "name"
  | "directory"
  | "baseRef"
  | "goal"
  | "command"
  | "files"
  | "repeats"
  | "timeoutSec"
  | "protectedPaths"
  | "inputs"
  | "checks"
  | "researcher"
  | "executor"
  | "generations"
  | "candidatesPerGeneration"
  | "parallelism"
  | "attemptsPerCandidate"
  | "minGain"
  | "noiseFactor"
  | "maxAgentTurns"
  | "maxCostUsd"
  | "maxMinutes";

type Draft = Record<FieldName, string>;

const EMPTY: Draft = {
  name: "",
  directory: "",
  baseRef: "HEAD",
  goal: "",
  command: "",
  files: "",
  repeats: "3",
  timeoutSec: "600",
  protectedPaths: "",
  inputs: "",
  checks: "",
  researcher: "",
  executor: "",
  generations: "5",
  candidatesPerGeneration: "3",
  parallelism: "2",
  attemptsPerCandidate: "3",
  minGain: "0",
  noiseFactor: "2",
  maxAgentTurns: "",
  maxCostUsd: "",
  maxMinutes: "",
};

/** The form fields of an existing run, so a copy starts from the same settings. */
function draftFrom(config: RunConfig): Draft {
  const text = (value: number | undefined) => (value === undefined ? "" : String(value));
  return {
    name: `${config.name} copy`,
    directory: config.directory,
    baseRef: config.baseRef,
    goal: config.goal,
    command: config.evaluator.command,
    files: config.evaluator.files.join(", "),
    repeats: String(config.evaluator.repeats),
    timeoutSec: String(config.evaluator.timeoutSec),
    protectedPaths: config.protectedPaths.join(", "),
    inputs: config.inputs.join(", "),
    checks: config.checks.map((check) => check.command).join(" ;; "),
    researcher: config.researcher.provider,
    executor: config.executor.provider,
    generations: String(config.generations),
    candidatesPerGeneration: String(config.candidatesPerGeneration),
    parallelism: String(config.parallelism),
    attemptsPerCandidate: String(config.attemptsPerCandidate),
    minGain: String(config.minGain),
    noiseFactor: String(config.noiseFactor),
    maxAgentTurns: text(config.budget.maxAgentTurns),
    maxCostUsd: text(config.budget.maxCostUsd),
    maxMinutes: text(config.budget.maxMinutes),
  };
}

function list(text: string, separator = ","): string[] {
  return text
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Empty text means "use the default"; anything else must be a number. */
function optionalNumber(text: string): number | undefined {
  return text.trim() === "" ? undefined : Number(text);
}

function buildConfig(draft: Draft, direction: "maximize" | "minimize") {
  return {
    name: draft.name,
    directory: draft.directory,
    baseRef: draft.baseRef,
    goal: draft.goal,
    evaluator: {
      command: draft.command,
      files: list(draft.files),
      direction,
      repeats: optionalNumber(draft.repeats),
      timeoutSec: optionalNumber(draft.timeoutSec),
    },
    protectedPaths: list(draft.protectedPaths),
    inputs: list(draft.inputs),
    checks: list(draft.checks, ";;").map((command) => ({ name: command, command })),
    researcher: { provider: draft.researcher },
    executor: { provider: draft.executor },
    generations: optionalNumber(draft.generations),
    candidatesPerGeneration: optionalNumber(draft.candidatesPerGeneration),
    parallelism: optionalNumber(draft.parallelism),
    attemptsPerCandidate: optionalNumber(draft.attemptsPerCandidate),
    minGain: optionalNumber(draft.minGain),
    noiseFactor: optionalNumber(draft.noiseFactor),
    budget: {
      maxAgentTurns: optionalNumber(draft.maxAgentTurns),
      maxCostUsd: optionalNumber(draft.maxCostUsd),
      maxMinutes: optionalNumber(draft.maxMinutes),
    },
  };
}

const DIRECTION_OPTIONS = [
  { label: "Maximize", value: "maximize" },
  { label: "Minimize", value: "minimize" },
];

function Field(props: {
  draft: RefObject<Draft>;
  name: FieldName;
  label: string;
  hint?: string;
  placeholder?: string;
}) {
  const { draft, name } = props;
  const onChangeText = useCallback(
    (text: string) => {
      draft.current = { ...draft.current, [name]: text };
    },
    [draft, name],
  );
  return (
    <SettingsInput
      label={props.label}
      hint={props.hint}
      placeholder={props.placeholder}
      initialValue={draft.current[name]}
      onChangeText={onChangeText}
    />
  );
}

export function NewRun(props: {
  styles: Styles;
  defaultDirectory: string;
  /** Prefills the form from an existing run. */
  initial?: RunConfig;
  onCancel(): void;
  onCreated(runId: string): void;
}) {
  const { styles } = props;
  const create = useRpc(createRun);
  const toast = useToast();
  const draft = useRef<Draft>(
    props.initial ? draftFrom(props.initial) : { ...EMPTY, directory: props.defaultDirectory },
  );
  const [direction, setDirection] = useState<"maximize" | "minimize">(
    props.initial?.evaluator.direction ?? "maximize",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onDirectionChange = useCallback(
    (value: string) => setDirection(value === "minimize" ? "minimize" : "maximize"),
    [],
  );

  const { onCreated } = props;
  const submit = useCallback(async () => {
    const parsed = RunConfigSchema.safeParse(buildConfig(draft.current, direction));
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      setError(`${issue.path.join(".") || "config"}: ${issue.message}`);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { runId } = await create({ config: parsed.data });
      onCreated(runId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      toast.error("The run did not start");
    } finally {
      setBusy(false);
    }
  }, [create, direction, onCreated, toast]);
  const start = useCallback(() => void submit(), [submit]);

  return (
    <View style={styles.stack16}>
      <Text style={styles.title}>New run</Text>
      <SettingsSection title="Goal">
        <SettingsCard>
          <Field draft={draft} name="name" label="Name" />
          <Field
            draft={draft}
            name="directory"
            label="Repository"
            hint="A git repository, or any folder inside one"
          />
          <Field
            draft={draft}
            name="baseRef"
            label="Baseline"
            hint="Branch, tag, or commit. Uncommitted changes are not included"
          />
          <Field
            draft={draft}
            name="goal"
            label="Goal"
            hint="What to improve, in a sentence or two"
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Evaluator">
        <SettingsCard>
          <Field
            draft={draft}
            name="command"
            label="Command"
            hint="The evaluator command should write metrics, and progress lines for anything that runs longer than a minute. See docs/autoresearch.md."
          />
          <Field
            draft={draft}
            name="files"
            label="Evaluator files"
            hint="Comma-separated paths. Frozen from the baseline"
          />
          <SettingsSelect
            label="Direction"
            value={direction}
            options={DIRECTION_OPTIONS}
            onValueChange={onDirectionChange}
          />
          <Field
            draft={draft}
            name="repeats"
            label="Repeats"
            hint="Evaluations per candidate; used for the noise estimate"
          />
          <Field draft={draft} name="timeoutSec" label="Timeout (seconds)" />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Guardrails">
        <SettingsCard>
          <Field
            draft={draft}
            name="protectedPaths"
            label="Protected paths"
            hint="Comma-separated. Candidates may not change them"
          />
          <Field
            draft={draft}
            name="inputs"
            label="Inputs"
            hint="Comma-separated untracked paths copied into every worktree"
          />
          <Field
            draft={draft}
            name="checks"
            label="Checks"
            hint="Commands that must pass before scoring, separated by ;;"
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Agents">
        <SettingsCard>
          <Field
            draft={draft}
            name="researcher"
            label="Researcher"
            hint="provider/model"
            placeholder="claude/sonnet"
          />
          <Field
            draft={draft}
            name="executor"
            label="Executor"
            hint="provider/model"
            placeholder="claude/sonnet"
          />
          <Field draft={draft} name="generations" label="Generations" />
          <Field draft={draft} name="candidatesPerGeneration" label="Candidates per generation" />
          <Field draft={draft} name="parallelism" label="Parallel candidates" />
          <Field draft={draft} name="attemptsPerCandidate" label="Attempts per candidate" />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Promotion and budget">
        <SettingsCard>
          <Field draft={draft} name="minGain" label="Minimum gain" />
          <Field
            draft={draft}
            name="noiseFactor"
            label="Noise factor"
            hint="Gain must exceed this times the evaluator's stdev"
          />
          <Field
            draft={draft}
            name="maxAgentTurns"
            label="Max agent turns"
            hint="Empty for no limit"
          />
          <Field
            draft={draft}
            name="maxCostUsd"
            label="Max cost (USD)"
            hint="Counts only providers that report cost"
          />
          <Field draft={draft} name="maxMinutes" label="Max minutes" />
        </SettingsCard>
      </SettingsSection>
      {error ? (
        <Text accessibilityRole="alert" style={styles.danger}>
          {error}
        </Text>
      ) : null}
      <View style={styles.row}>
        <ActionButton label="Start run" styles={styles} onPress={start} disabled={busy} />
        <ActionButton label="Cancel" styles={styles} onPress={props.onCancel} disabled={busy} />
      </View>
    </View>
  );
}
