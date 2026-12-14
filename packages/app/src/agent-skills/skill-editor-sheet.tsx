import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useQueryClient } from "@tanstack/react-query";
import type { SkillHome } from "@pimi/protocol/messages";
import { agentCommandsQueryRoot } from "@/agent-commands/cache";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { SettingsCard, SettingsRow, SettingsSection } from "@/components/settings";
import { Button } from "@/components/ui/button";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { Switch } from "@/components/ui/switch";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { confirmDialog } from "@/utils/confirm-dialog";

/** The skill being edited, or a new one. */
export type SkillEditorTarget = { kind: "new" } | { kind: "edit"; name: string };

const NEW_SKILL = `---
name: my-skill
description: What this skill does and when the agent should use it.
---

# My skill

The steps the agent follows.
`;

// Which agents read each folder. OpenCode reads both shared folders.
const HOMES: { home: SkillHome; label: string; hint: string }[] = [
  { home: "claude", label: "Claude Code", hint: "~/.claude/skills. OpenCode reads it too." },
  { home: "agents", label: "Codex and Copilot", hint: "~/.agents/skills. OpenCode reads it too." },
  { home: "codex", label: "Codex, old folder", hint: "~/.codex/skills" },
];

interface Loaded {
  markdown: string;
  homes: SkillHome[];
}

// A daemon RPC error carries the sentence as userMessage; message adds request details, and
// the session's handler prefixes "Request failed: ".
function errorText(error: unknown): string {
  let message = String(error);
  if (error && typeof error === "object" && "userMessage" in error) {
    message = String(error.userMessage);
  } else if (error instanceof Error) message = error.message;
  return message.replace(/^Request failed: /, "");
}

export function SkillEditorSheet({
  serverId,
  target,
  onClose,
}: {
  serverId: string;
  target: SkillEditorTarget;
  onClose: () => void;
}) {
  const client = useHostRuntimeClient(serverId);
  const queryClient = useQueryClient();
  const editing = target.kind === "edit" ? target.name : null;
  const [loaded, setLoaded] = useState<Loaded | null>(
    editing ? null : { markdown: NEW_SKILL, homes: ["claude", "agents"] },
  );
  const [markdown, setMarkdown] = useState(loaded?.markdown ?? "");
  const [homes, setHomes] = useState<SkillHome[]>(loaded?.homes ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing || !client) return;
    let live = true;
    client.readHostSkill(editing).then(
      (skill) => {
        if (!live) return;
        setLoaded(skill);
        setMarkdown(skill.markdown);
        setHomes(skill.homes);
        return undefined;
      },
      (failure: unknown) => live && setError(errorText(failure)),
    );
    return () => {
      live = false;
    };
  }, [client, editing]);

  const write = useCallback(
    async (nextHomes: SkillHome[]) => {
      if (!client) return;
      setSaving(true);
      setError(null);
      try {
        const status = await client.writeHostSkill({ name: editing, markdown, homes: nextHomes });
        queryClient.setQueryData(["host", serverId, "agent-skills"], status);
        void queryClient.invalidateQueries({ queryKey: agentCommandsQueryRoot(serverId) });
        onClose();
      } catch (failure) {
        setError(errorText(failure));
      } finally {
        setSaving(false);
      }
    },
    [client, editing, markdown, onClose, queryClient, serverId],
  );

  const save = useCallback(() => {
    if (homes.length === 0) {
      setError("Turn on at least one agent, or delete the skill.");
      return;
    }
    void write(homes);
  }, [homes, write]);

  const remove = useCallback(() => {
    void (async () => {
      const confirmed = await confirmDialog({
        title: `Delete ${editing}?`,
        message: "This removes the skill folder, and every file in it, for every agent.",
        confirmLabel: "Delete",
        destructive: true,
      });
      if (confirmed) await write([]);
    })();
  }, [editing, write]);

  const toggle = useCallback((home: SkillHome) => {
    setHomes((current) =>
      current.includes(home) ? current.filter((entry) => entry !== home) : [...current, home],
    );
  }, []);

  const dismiss = useCallback(() => {
    if (!saving) onClose();
  }, [onClose, saving]);

  const header = useMemo<SheetHeader>(
    () => ({ title: editing ? `Edit ${editing}` : "New skill" }),
    [editing],
  );
  const footer = useMemo(
    () => (
      <View style={styles.footer}>
        {editing ? (
          <Button
            variant="ghost"
            onPress={remove}
            disabled={saving || !loaded}
            testID="skill-editor-delete"
          >
            Delete
          </Button>
        ) : null}
        <View style={styles.spacer} />
        <Button variant="secondary" onPress={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onPress={save}
          loading={saving}
          disabled={!loaded}
          testID="skill-editor-save"
        >
          Save
        </Button>
      </View>
    ),
    [editing, loaded, onClose, remove, save, saving],
  );

  // Only the old Codex folder is hidden, unless this skill is already there.
  const shownHomes = HOMES.filter(
    ({ home }) => home !== "codex" || Boolean(loaded?.homes.includes("codex")),
  );

  return (
    <AdaptiveModalSheet
      visible
      header={header}
      onClose={dismiss}
      footer={footer}
      desktopMaxWidth={820}
      testID="skill-editor-sheet"
    >
      {loaded ? (
        <View style={styles.form}>
          <Field
            label="SKILL.md"
            hint="The frontmatter name is the folder name. The description tells agents when to use it."
          >
            <FormTextInput
              initialValue={loaded.markdown}
              onChangeText={setMarkdown}
              editable={!saving}
              multiline
              numberOfLines={16}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.markdown}
              accessibilityLabel="SKILL.md"
              testID="skill-editor-markdown"
            />
          </Field>
          <SettingsSection title="Agents" flush>
            <SettingsCard>
              {shownHomes.map(({ home, label, hint }) => (
                <HomeRow
                  key={home}
                  home={home}
                  label={label}
                  hint={hint}
                  checked={homes.includes(home)}
                  disabled={saving}
                  onToggle={toggle}
                />
              ))}
            </SettingsCard>
          </SettingsSection>
        </View>
      ) : (
        <Text style={styles.muted}>{error ? null : "Loading…"}</Text>
      )}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" testID="skill-editor-error">
          {error}
        </Text>
      ) : null}
    </AdaptiveModalSheet>
  );
}

function HomeRow({
  home,
  label,
  hint,
  checked,
  disabled,
  onToggle,
}: {
  home: SkillHome;
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (home: SkillHome) => void;
}) {
  const change = useCallback(() => onToggle(home), [home, onToggle]);
  return (
    <SettingsRow label={label} hint={hint}>
      <Switch
        value={checked}
        onValueChange={change}
        disabled={disabled}
        accessibilityLabel={label}
        testID={`skill-editor-home-${home}`}
      />
    </SettingsRow>
  );
}

const styles = StyleSheet.create((theme) => ({
  form: { gap: theme.spacing[4] },
  markdown: {
    minHeight: 320,
    textAlignVertical: "top",
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
  footer: { flex: 1, flexDirection: "row", gap: theme.spacing[2] },
  spacer: { flex: 1 },
  muted: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  error: { color: theme.colors.statusDanger, fontSize: theme.fontSize.sm },
}));
