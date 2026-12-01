import { useRpc } from "@pimi/plugin/client";
import { FlatList, Loading } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { getNotes, type Note } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatTime } from "./format.js";
import { useLab } from "./lab-context.js";
import { CandidateLink, Chip } from "./parts.js";
import type { Styles } from "./styles.js";

const PAGE = 100;
const FILTERS = [
  { label: "All", value: "all" },
  { label: "Human", value: "human" },
  { label: "Researcher", value: "researcher" },
  { label: "Executor", value: "executor" },
  { label: "Evaluation", value: "evaluation" },
  { label: "Promotion", value: "promotion" },
  { label: "System", value: "system" },
  { label: "Budget", value: "budget" },
] as const;

function NoteRow(props: { note: Note; styles: Styles }) {
  const { note, styles } = props;
  return (
    <View style={styles.logRow}>
      <Text style={styles.muted}>{formatTime(note.at)}</Text>
      <Text style={styles.muted}>{note.kind}</Text>
      {note.candidateId ? <CandidateLink id={note.candidateId} /> : null}
      <Text selectable style={styles.logText}>
        {note.text}
      </Text>
    </View>
  );
}

function keyOf(note: Note, index: number): string {
  return `${note.at}:${index}`;
}

/** Newest first. The first page follows the run; older pages load on request. */
export function EventLog() {
  const { state, styles } = useLab();
  const load = useRpc(getNotes);
  const [filter, setFilter] = useState<string>("all");
  const [older, setOlder] = useState<Note[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const first = useQuery({
    queryKey: ["autoresearch-notes", state.id, state.updatedAt],
    queryFn: () => load({ runId: state.id, limit: PAGE }),
    placeholderData: (previous) => previous,
  });
  const notes = useMemo(() => {
    const newest = first.data?.notes ?? [];
    const oldestKnown = newest.at(-1)?.at ?? Infinity;
    return [...newest, ...older.filter((note) => note.at < oldestKnown)];
  }, [first.data, older]);
  const shown = useMemo(
    () => (filter === "all" ? notes : notes.filter((note) => note.kind === filter)),
    [notes, filter],
  );
  const hasMore = more ?? first.data?.more ?? false;
  const loadMore = useCallback(async () => {
    const before = notes.at(-1)?.at;
    if (before === undefined) return;
    setLoadingMore(true);
    try {
      const page = await load({ runId: state.id, before, limit: PAGE });
      setOlder((current) => [...current, ...page.notes]);
      setMore(page.more);
    } finally {
      setLoadingMore(false);
    }
  }, [notes, load, state.id]);
  const renderItem = useCallback(
    ({ item }: { item: Note }) => <NoteRow note={item} styles={styles} />,
    [styles],
  );
  const footer = useMemo(
    () =>
      hasMore ? (
        <ActionButton
          label={loadingMore ? "Loading" : "Load older"}
          styles={styles}
          onPress={loadMore}
          disabled={loadingMore}
        />
      ) : null,
    [hasMore, loadingMore, styles, loadMore],
  );
  const header = useMemo(
    () => (
      <View style={styles.row}>
        {FILTERS.map((entry) => (
          <Chip
            key={entry.value}
            label={entry.label}
            value={entry.value}
            active={filter === entry.value}
            styles={styles}
            onPress={setFilter}
          />
        ))}
      </View>
    ),
    [filter, styles],
  );
  if (!first.data) return <Loading />;
  return (
    <FlatList
      data={shown}
      keyExtractor={keyOf}
      renderItem={renderItem}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      contentContainerStyle={styles.paneContent}
    />
  );
}
