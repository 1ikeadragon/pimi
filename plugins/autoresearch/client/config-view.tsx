import { SettingsCard, SettingsRow, SettingsSection } from "@pimi/plugin/client/ui";
import { Text, View } from "react-native";
import { BASELINE_ID, type RunState } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatNumber } from "./format.js";
import { useLab } from "./lab-context.js";
import { CopyButton } from "./parts.js";
import type { Styles } from "./styles.js";

function Value(props: { text: string; styles: Styles; mono?: boolean }) {
  return (
    <Text selectable style={props.mono ? props.styles.monoBody : props.styles.body}>
      {props.text}
    </Text>
  );
}

function list(items: readonly string[]): string {
  return items.length === 0 ? "none" : items.join(", ");
}

function agent(selection: { provider: string; modeId?: string }): string {
  return selection.modeId ? `${selection.provider}, ${selection.modeId}` : selection.provider;
}

/** "A candidate must gain more than 2 x 0.012 = 0.024", from the run's own numbers. */
function noiseSentence(state: RunState): string {
  const { noiseFactor, minGain } = state.config;
  // Same rule as the server's compare(): the larger stdev of the baseline and the incumbent.
  const baseline = state.nodes[BASELINE_ID]?.score;
  const incumbent = state.nodes[state.incumbentId]?.score;
  const noise = baseline && incumbent ? Math.max(baseline.stdev, incumbent.stdev) : null;
  const floor = minGain > 0 ? `, and at least ${minGain}` : "";
  if (noise === null || noise === 0) {
    return `A candidate must gain more than ${noiseFactor} x the noise of its repeats${floor}. No noise is measured yet.`;
  }
  return `A candidate must gain more than ${noiseFactor} x ${formatNumber(
    noise,
  )} = ${formatNumber(noiseFactor * noise)}${floor}.`;
}

/** The run's settings, read only. */
export function ConfigView(props: { onCopy(): void }) {
  const { state, styles } = useLab();
  const { config } = state;
  const { evaluator, budget } = config;
  return (
    <View style={styles.stack16}>
      <SettingsSection title="Goal">
        <SettingsCard>
          <SettingsRow label="Goal">
            <Value text={config.goal} styles={styles} />
          </SettingsRow>
          <SettingsRow label="Repository" hint={`Base ${config.baseRef}`}>
            <Value text={state.repoRoot} styles={styles} mono />
          </SettingsRow>
          <SettingsRow label="Baseline commit">
            <Value text={state.baselineSha.slice(0, 12)} styles={styles} mono />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Evaluator">
        <SettingsCard>
          <SettingsRow label="Command">
            <Value text={evaluator.command} styles={styles} mono />
            <CopyButton label="Copy command" text={evaluator.command} styles={styles} />
          </SettingsRow>
          <SettingsRow label="Direction">
            <Value text={evaluator.direction} styles={styles} />
          </SettingsRow>
          <SettingsRow label="Repeats">
            <Value
              text={`${evaluator.repeats}, timeout ${evaluator.timeoutSec} s`}
              styles={styles}
            />
          </SettingsRow>
          <SettingsRow label="Files">
            <Value text={list(evaluator.files)} styles={styles} mono />
          </SettingsRow>
          <SettingsRow label="Fingerprint">
            <Value text={state.evaluatorFingerprint.slice(0, 12)} styles={styles} mono />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Guards">
        <SettingsCard>
          <SettingsRow label="Protected paths">
            <Value text={list(config.protectedPaths)} styles={styles} mono />
          </SettingsRow>
          <SettingsRow label="Inputs">
            <Value text={list(config.inputs)} styles={styles} mono />
          </SettingsRow>
          <SettingsRow label="Checks">
            <Value text={list(config.checks.map((check) => check.command))} styles={styles} mono />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Agents and search">
        <SettingsCard>
          <SettingsRow label="Researcher">
            <Value text={agent(config.researcher)} styles={styles} />
          </SettingsRow>
          <SettingsRow label="Executor">
            <Value text={agent(config.executor)} styles={styles} />
          </SettingsRow>
          <SettingsRow label="Search">
            <Value
              text={`${config.generations} generations, ${config.candidatesPerGeneration} candidates each, ${config.parallelism} at a time, ${config.attemptsPerCandidate} attempts each`}
              styles={styles}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Promotion rule">
        <SettingsCard>
          <SettingsRow label="Noise rule">
            <Value text={noiseSentence(state)} styles={styles} />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Budget">
        <SettingsCard>
          <SettingsRow label="Agent turns">
            <Value text={budget.maxAgentTurns?.toString() ?? "no limit"} styles={styles} />
          </SettingsRow>
          <SettingsRow label="Cost">
            <Value
              text={budget.maxCostUsd ? `$${budget.maxCostUsd}` : "no limit"}
              styles={styles}
            />
          </SettingsRow>
          <SettingsRow label="Time">
            <Value
              text={budget.maxMinutes ? `${budget.maxMinutes} min` : "no limit"}
              styles={styles}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <View style={styles.row}>
        <ActionButton label="Start a copy" styles={styles} onPress={props.onCopy} />
      </View>
    </View>
  );
}
