import { useRpc } from "@pimi/plugin/client";
import {
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@pimi/plugin/client/ui";
import { useCallback, useRef, useState, type RefObject } from "react";
import { Text, View } from "react-native";
import {
  RunConfigSchema,
  createRun,
  type MetricConstraint,
  type RunConfig,
} from "../shared/contracts.js";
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
  | "sharedPaths"
  | "constraints"
  | "checks"
  | "researcher"
  | "executor"
  | "generations"
  | "candidatesPerGeneration"
  | "parallelism"
  | "evalParallelism"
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
  repeats: "1",
  timeoutSec: "3600",
  protectedPaths: "",
  inputs: "",
  sharedPaths: "",
  constraints: "",
  checks: "",
  researcher: "",
  executor: "",
  generations: "5",
  candidatesPerGeneration: "3",
  parallelism: "2",
  evalParallelism: "1",
  attemptsPerCandidate: "3",
  minGain: "0",
  noiseFactor: "2",
  maxAgentTurns: "",
  maxCostUsd: "",
  maxMinutes: "",
};

function formatConstraints(constraints: readonly MetricConstraint[]): string {
  return constraints.map((c) => `${c.metric} ${c.op} ${c.value}`).join(", ");
}

const CONSTRAINT_PATTERN = /^(\S+)\s*(<=|>=|<|>)\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i;

function parseConstraints(
  text: string,
): { ok: true; items: MetricConstraint[] } | { ok: false; error: string } {
  const items: MetricConstraint[] = [];
  for (const raw of list(text)) {
    const match = CONSTRAINT_PATTERN.exec(raw);
    if (!match) {
      return {
        ok: false,
        error: `Invalid constraint "${raw}". Use format "metric <= value" (operators: <=, >=, <, >).`,
      };
    }
    const value = Number(match[3]);
    if (!Number.isFinite(value)) {
      return { ok: false, error: `Invalid number in constraint "${raw}".` };
    }
    items.push({
      metric: match[1]!,
      op: match[2] as MetricConstraint["op"],
      value,
    });
  }
  return { ok: true, items };
}

/** The form fields of an existing run, so a copy starts from the same settings. */
function draftFrom(config: RunConfig): Draft {
  const text = (value: number | undefined) => (value === undefined ? "" : String(value));
  return {
    name: `${config.name} copy`,
    directory: config.directory,
    baseRef: config.baseRef,
    goal: config.goal,
    command: config.evaluator.command ?? "",
    files: config.evaluator.files.join(", "),
    repeats: String(config.evaluator.repeats),
    timeoutSec: String(config.evaluator.timeoutSec),
    protectedPaths: config.protectedPaths.join(", "),
    inputs: config.inputs.join(", "),
    sharedPaths: config.sharedPaths.join(", "),
    constraints: formatConstraints(config.constraints),
    checks: config.checks.map((check) => check.command).join(" ;; "),
    researcher: config.researcher.provider,
    executor: config.executor.provider,
    generations: String(config.generations),
    candidatesPerGeneration: String(config.candidatesPerGeneration),
    parallelism: String(config.parallelism),
    evalParallelism: String(config.evalParallelism),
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

function buildConfig(
  draft: Draft,
  direction: "maximize" | "minimize",
  constraints: MetricConstraint[],
  retryScored: boolean,
) {
  const trimmedGoal = draft.goal.trim();
  const autoName = draft.name.trim() || trimmedGoal.split("\n")[0]?.slice(0, 72) || "Autoresearch";
  return {
    name: autoName,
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
    sharedPaths: list(draft.sharedPaths),
    constraints,
    checks: list(draft.checks, ";;").map((command) => ({ name: command, command })),
    researcher: { provider: draft.researcher },
    executor: { provider: draft.executor },
    generations: optionalNumber(draft.generations),
    candidatesPerGeneration: optionalNumber(draft.candidatesPerGeneration),
    parallelism: optionalNumber(draft.parallelism),
    evalParallelism: optionalNumber(draft.evalParallelism),
    attemptsPerCandidate: optionalNumber(draft.attemptsPerCandidate),
    retryScored,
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
  defaultProvider?: string;
  /** Prefills the form from an existing run. */
  initial?: RunConfig;
  onCancel(): void;
  onCreated(runId: string): void;
}) {
  const { styles } = props;
  const create = useRpc(createRun);
  const toast = useToast();
  const draft = useRef<Draft>(
    props.initial
      ? draftFrom(props.initial)
      : {
          ...EMPTY,
          directory: props.defaultDirectory,
          researcher: props.defaultProvider ?? "",
          executor: props.defaultProvider ?? "",
        },
  );
  const [direction, setDirection] = useState<"maximize" | "minimize">(
    props.initial?.evaluator.direction ?? "maximize",
  );
  const [retryScored, setRetryScored] = useState<boolean>(props.initial?.retryScored ?? false);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(Boolean(props.initial));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleAdvanced = useCallback(() => setShowAdvanced((prev) => !prev), []);

  const onDirectionChange = useCallback(
    (value: string) => setDirection(value === "minimize" ? "minimize" : "maximize"),
    [],
  );

  const { onCreated } = props;
  const submit = useCallback(async () => {
    const parsedConstraints = parseConstraints(draft.current.constraints);
    if (!parsedConstraints.ok) {
      setError(parsedConstraints.error);
      return;
    }
    const parsed = RunConfigSchema.safeParse(
      buildConfig(draft.current, direction, parsedConstraints.items, retryScored),
    );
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
  }, [create, direction, retryScored, onCreated, toast]);
  const start = useCallback(() => void submit(), [submit]);

  return (
    <View style={styles.stack16}>
      <Text style={styles.title}>New run</Text>
      <Text style={styles.muted}>
        Tip: You can also just describe your experiment in plain English inside any chat — your
        agent will inspect the repo, set up the evaluator, constraints, and shared paths, and launch
        Autoresearch automatically.
      </Text>
      <SettingsSection title="Essentials">
        <SettingsCard>
          <Field
            draft={draft}
            name="goal"
            label="Goal"
            hint="What to improve, in plain English (include any guardrails or constraints)"
          />
          <Field
            draft={draft}
            name="command"
            label="Evaluator command"
            hint="Command that writes JSON metrics to $PIMI_OUTPUT (see docs/autoresearch.md)"
          />
          <SettingsSelect
            label="Direction"
            value={direction}
            options={DIRECTION_OPTIONS}
            onValueChange={onDirectionChange}
          />
          <Field
            draft={draft}
            name="directory"
            label="Repository"
            hint="Prefilled from your active workspace"
          />
        </SettingsCard>
      </SettingsSection>
      <View style={styles.row}>
        <ActionButton
          label={showAdvanced ? "Hide advanced settings" : "Customize guardrails, agents & budgets"}
          styles={styles}
          onPress={toggleAdvanced}
        />
      </View>
      {showAdvanced ? (
        <>
          <SettingsSection title="Run & evaluator details">
            <SettingsCard>
              <Field
                draft={draft}
                name="name"
                label="Name (optional)"
                hint="Auto-derived from Goal if left blank"
              />
              <Field
                draft={draft}
                name="baseRef"
                label="Baseline"
                hint="Branch, tag, or commit. Uncommitted changes are not included"
              />
              <Field
                draft={draft}
                name="files"
                label="Evaluator files"
                hint="Comma-separated paths. Frozen from the baseline"
              />
              <Field
                draft={draft}
                name="repeats"
                label="Repeats"
                hint="1 for deterministic or expensive runs; 3+ to measure variance and gate promotion by noise"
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
                name="sharedPaths"
                label="Shared paths"
                hint="Comma-separated untracked paths symlinked without copying (datasets, weights, venvs)"
              />
              <Field
                draft={draft}
                name="inputs"
                label="Inputs"
                hint="Comma-separated untracked paths copied fresh into every worktree"
              />
              <Field
                draft={draft}
                name="constraints"
                label="Metric constraints"
                hint="Comma-separated guardrails, e.g. vram_gb <= 80, mmlu >= 0.7"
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
              <Field
                draft={draft}
                name="candidatesPerGeneration"
                label="Candidates per generation"
              />
              <Field draft={draft} name="parallelism" label="Parallel candidates" />
              <Field
                draft={draft}
                name="evalParallelism"
                label="Parallel evaluations"
                hint="Concurrent evaluations (sets PIMI_SLOT=0..N-1). Use 1 for a single GPU or CPU benchmarks"
              />
              <Field draft={draft} name="attemptsPerCandidate" label="Attempts per candidate" />
              <SettingsSwitch
                label="Retry valid misses"
                value={retryScored}
                onValueChange={setRetryScored}
              />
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
        </>
      ) : null}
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
