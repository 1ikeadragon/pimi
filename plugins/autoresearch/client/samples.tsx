import { useRpc } from "@pimi/plugin/client";
import { Card, Loading } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { BASELINE_ID, getSamples, type RunState, type Sample } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatNumber } from "./format.js";
import { useLab } from "./lab-context.js";
import { nodeTitle, orderedNodes } from "./lab.js";
import { Chip, ClampedText } from "./parts.js";
import type { Styles } from "./styles.js";

const MAX_CHIPS = 30;

/** Samples of the latest step of each candidate's kept attempt. Refetched when the run changes. */
export function useSamples(runId: string, candidateIds: readonly string[], updatedAt: number) {
  const load = useRpc(getSamples);
  const key = candidateIds.join(",");
  return useQuery({
    queryKey: ["autoresearch-samples", runId, key, updatedAt],
    queryFn: () => load({ runId, candidateIds: [...candidateIds] }),
    enabled: candidateIds.length > 0,
    placeholderData: (previous) => previous,
  });
}

/** The ids the probe and the default selection look at: the focus, its lineage, the incumbent, the baseline. */
export function defaultChoice(state: RunState, focusId: string | undefined, max: number): string[] {
  const focus = focusId ? state.nodes[focusId] : undefined;
  const wanted = [focus?.id, focus?.parentId, state.incumbentId, BASELINE_ID];
  const unique = [...new Set(wanted.filter((id): id is string => !!id && !!state.nodes[id]))];
  return unique.slice(0, max);
}

interface SampleRowData {
  key: string;
  prompt: string | undefined;
  texts: { id: string; text: string | undefined }[];
}

function sampleKey(sample: Sample, index: number): string {
  return sample.name ?? sample.prompt ?? `#${index + 1}`;
}

function buildRows(
  columns: readonly { candidateId: string; samples: readonly Sample[] }[],
): SampleRowData[] {
  const maps = columns.map(
    (column) => new Map(column.samples.map((sample, index) => [sampleKey(sample, index), sample])),
  );
  const keys = new Set<string>();
  for (const map of maps) for (const key of map.keys()) keys.add(key);
  return [...keys].map((key) => ({
    key,
    prompt: maps.map((map) => map.get(key)?.prompt).find((prompt) => prompt !== undefined),
    texts: maps.map((map, index) => ({
      id: columns[index]!.candidateId,
      text: map.get(key)?.text,
    })),
  }));
}

function Cell(props: { text: string | undefined; styles: Styles }) {
  const { styles, text } = props;
  return (
    <View style={styles.cell}>
      {text === undefined ? (
        <Text style={styles.muted}>-</Text>
      ) : (
        <ClampedText text={text} lines={12} style={styles.body} styles={styles} />
      )}
    </View>
  );
}

function SampleRow(props: { row: SampleRowData; styles: Styles }) {
  const { row, styles } = props;
  return (
    <View style={styles.stack8}>
      <Text style={styles.sectionTitle}>{row.key}</Text>
      {row.prompt && row.prompt !== row.key ? (
        <Text selectable style={styles.muted}>
          {row.prompt}
        </Text>
      ) : null}
      <View style={styles.sampleRow}>
        {row.texts.map((entry) => (
          <Cell key={entry.id} text={entry.text} styles={styles} />
        ))}
      </View>
    </View>
  );
}

function Heading(props: {
  state: RunState;
  candidateId: string;
  step: number | null;
  styles: Styles;
}) {
  const node = props.state.nodes[props.candidateId];
  const { styles } = props;
  if (!node) return null;
  return (
    <View style={styles.cell}>
      <Text style={styles.sectionTitle} numberOfLines={2}>
        {nodeTitle(node)}
      </Text>
      <Text style={styles.muted}>
        {formatNumber(node.score?.mean ?? null)}
        {props.step === null ? "" : `, step ${props.step}`}
      </Text>
    </View>
  );
}

/** Samples of up to three candidates, lined up by name. Hidden by the run view when nobody has samples. */
export function Samples(props: { focusId: string | undefined }) {
  const { state, structure, styles, compact } = useLab();
  const max = compact ? 2 : 3;
  const [override, setOverride] = useState<string[] | null>(null);
  const [single, setSingle] = useState(false);
  const [offset, setOffset] = useState(0);
  const chosen = useMemo(
    () => override ?? defaultChoice(structure, props.focusId, max),
    [override, structure, props.focusId, max],
  );
  const toggle = useCallback(
    (id: string) =>
      setOverride((current) => {
        const base = current ?? chosen;
        if (base.includes(id)) return base.length > 1 ? base.filter((entry) => entry !== id) : base;
        return [...base, id].slice(-max);
      }),
    [chosen, max],
  );
  const chips = useMemo(
    () =>
      orderedNodes(structure)
        .filter((node) => node.score !== null || chosen.includes(node.id))
        .slice(-MAX_CHIPS),
    [structure, chosen],
  );
  const query = useSamples(state.id, chosen, state.updatedAt);
  const columns = useMemo(() => query.data?.columns ?? [], [query.data]);
  const toggleSingle = useCallback(() => setSingle((current) => !current), []);
  const previous = useCallback(() => setOffset((current) => Math.max(0, current - 1)), []);
  const next = useCallback(
    () => setOffset((current) => Math.min(columns.length - 1, current + 1)),
    [columns.length],
  );
  const shown = useMemo(
    () => (compact && single ? columns.slice(offset, offset + 1) : columns),
    [compact, single, columns, offset],
  );
  const rows = useMemo(() => buildRows(shown), [shown]);
  return (
    <Card title="Samples">
      <View style={styles.stack12}>
        <View style={styles.row}>
          {chips.map((node) => (
            <Chip
              key={node.id}
              label={node.id}
              value={node.id}
              active={chosen.includes(node.id)}
              styles={styles}
              onPress={toggle}
            />
          ))}
        </View>
        {compact ? (
          <View style={styles.row}>
            <ActionButton
              label={single ? "Show side by side" : "One at a time"}
              styles={styles}
              onPress={toggleSingle}
            />
            {single ? (
              <>
                <ActionButton
                  label="Previous"
                  styles={styles}
                  onPress={previous}
                  disabled={offset === 0}
                />
                <ActionButton
                  label="Next"
                  styles={styles}
                  onPress={next}
                  disabled={offset >= columns.length - 1}
                />
              </>
            ) : null}
          </View>
        ) : null}
        {query.isPending && columns.length === 0 ? <Loading /> : null}
        <View style={styles.sampleRow}>
          {shown.map((column) => (
            <Heading
              key={column.candidateId}
              state={state}
              candidateId={column.candidateId}
              step={column.step}
              styles={styles}
            />
          ))}
        </View>
        {rows.map((row) => (
          <SampleRow key={row.key} row={row} styles={styles} />
        ))}
        {query.data && rows.length === 0 ? (
          <Text style={styles.muted}>The chosen candidates have no samples.</Text>
        ) : null}
      </View>
    </Card>
  );
}
