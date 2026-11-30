import { access } from "node:fs/promises";
import path from "node:path";

import type { AgentSkillSelection } from "@pimi/protocol/messages";

import type { DaemonConfigStore } from "../daemon-config-store.js";
import {
  createSkillsController,
  type SkillsController,
  type SkillsSaveResult as ControllerSaveResult,
  type SkillsSnapshot as ControllerSnapshot,
} from "./internal/controller.js";
import {
  type HostSkill,
  type HostSkillSource,
  listHostSkills,
  readHostSkill,
  type SkillHome,
  writeHostSkill,
} from "./internal/host-skills.js";
import { resolveSkillTargets } from "./internal/paths.js";
import { coerceSkillSelection, createSkillSelectionStore } from "./internal/selection-store.js";

export type SkillsSnapshot = ControllerSnapshot & { hostSkills: HostSkill[] };
export type SkillsSaveResult = ControllerSaveResult & { hostSkills: HostSkill[] };

export interface OrchestrationSkills {
  getStatus(): Promise<SkillsSnapshot>;
  reconcile(): Promise<SkillsSnapshot>;
  uninstall(): Promise<SkillsSnapshot>;
  saveSelection(
    selection: AgentSkillSelection,
    confirmedRemovals?: readonly string[],
  ): Promise<SkillsSaveResult>;
  importLegacySelectionIfUnset(selection: AgentSkillSelection): Promise<{
    imported: boolean;
    selection: AgentSkillSelection;
  }>;
  autoUpdate(): Promise<SkillsSnapshot>;
  /** A skill the user keeps on this host, for the editor. */
  readHostSkill(name: string): Promise<HostSkillSource>;
  /** Saves a user skill into `homes` and removes it from the rest; no homes deletes it. */
  writeHostSkill(input: {
    name: string | null;
    markdown: string;
    homes: SkillHome[];
  }): Promise<SkillsSnapshot>;
  /** Selected in settings and present on disk, so an agent that reads skills can load it. */
  isSkillAvailable(name: string): Promise<boolean>;
}

export function createOrchestrationSkills(
  configStore: DaemonConfigStore,
  resolveTargets = resolveSkillTargets,
): OrchestrationSkills {
  const controller: SkillsController = createSkillsController({
    resolveTargets,
    selectionStore: createSkillSelectionStore(configStore),
  });
  async function withHostSkills<T extends ControllerSnapshot>(
    operation: Promise<T>,
  ): Promise<T & { hostSkills: HostSkill[] }> {
    const snapshot = await operation;
    return { ...snapshot, hostSkills: await listHostSkills(resolveTargets()) };
  }
  return {
    getStatus: () => withHostSkills(controller.status()),
    reconcile: () => withHostSkills(controller.update()),
    uninstall: () => withHostSkills(controller.uninstall()),
    saveSelection: (selection, confirmedRemovals = []) =>
      withHostSkills(controller.save({ ...selection, confirmedRemovals })),
    importLegacySelectionIfUnset: (selection) => controller.importLegacySelectionIfUnset(selection),
    autoUpdate: () => withHostSkills(controller.autoUpdate()),
    readHostSkill: (name) => readHostSkill(resolveTargets(), name),
    writeHostSkill: async (input) => {
      // Pimi's own skills are rewritten by every update, so edits there would be lost.
      const status = await controller.status();
      const reserved = new Set([...status.available, ...status.installed]);
      await writeHostSkill(resolveTargets(), { ...input, reserved });
      return withHostSkills(controller.status());
    },
    isSkillAvailable: async (name) => {
      const selection = coerceSkillSelection(configStore.get().skills?.selection);
      if (selection.mode === "custom" && !selection.skills.includes(name)) return false;
      const targets = resolveTargets();
      for (const dir of [targets.claudeDir, targets.agentsDir]) {
        const present = await access(path.join(dir, name, "SKILL.md")).then(
          () => true,
          () => false,
        );
        if (present) return true;
      }
      return false;
    },
  };
}
