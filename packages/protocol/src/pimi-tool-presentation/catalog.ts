/**
 * One entry per Pimi MCP tool: the timeline label, the context shown after it,
 * and how the expanded details lay out the call.
 *
 * Labels are fixed text so truncation never hides them. Actions read verb-first
 * ("Send message"); the context goes in the summary.
 */

type ToolInput = Readonly<Record<string, unknown>>;

/**
 * `targetAgent` is the target agent's title when known, else its ID. `output` is the call's
 * result once it has one.
 */
export type PimiToolContext = (
  input: ToolInput,
  targetAgent: string | undefined,
  output: ToolInput,
) => unknown;

export interface PimiToolDetailSpec {
  promptField?: string;
  inputOrder?: readonly string[];
  outputFields?: readonly string[];
}

export interface PimiToolEntry {
  label: string;
  completedLabel: string;
  context?: PimiToolContext;
  detail?: PimiToolDetailSpec;
}

const CHAT_FIELDS = [
  "title",
  "chatId",
  "project",
  "isolation",
  "path",
  "mode",
  "worktreeSlug",
  "branchName",
  "baseBranch",
  "branch",
  "prNumber",
  "forge",
  "provider",
  "profile",
  "initialPrompt",
] as const;
const AGENT_FIELDS = [
  "title",
  "agentId",
  "provider",
  "chatId",
  "cwd",
  "sessionMode",
  "modeId",
  "background",
  "notifyOnFinish",
  "internal",
  "settings",
  "labels",
] as const;
const AUTOMATION_FIELDS = [
  "name",
  "id",
  "cron",
  "timezone",
  "pullRequest",
  "manual",
  "provider",
  "profile",
  "cwd",
  "workspace",
  "steps",
  "edges",
  "maxRuns",
  "expiresIn",
] as const;
const HEARTBEAT_FIELDS = [
  "name",
  "cron",
  "timezone",
  "every",
  "in",
  "at",
  "maxRuns",
  "expiresIn",
] as const;
const BROWSER_FIELDS = [
  "browserId",
  "url",
  "ref",
  "sourceRef",
  "targetRef",
  "value",
  "text",
  "key",
  "button",
  "doubleClick",
  "modifiers",
  "filePaths",
  "fullPage",
  "maxEntries",
  "timeoutMs",
  "deltaX",
  "deltaY",
  "width",
  "height",
  "function",
] as const;

const AUTOMATION_OUTPUT = ["id", "status", "nextRunAt", "expiresAt"] as const;

function field(...keys: string[]): PimiToolContext {
  return (input) => keys.map((key) => input[key]).find(isPresent);
}

function targetAgent(): PimiToolContext {
  return (_input, agent) => agent;
}

/** "Allowed for Fix login · Shell npm test" once the call returns; the target agent until then. */
function permissionResponseContext(): PimiToolContext {
  return (_input, agent, output) => {
    const { decision, tool, summary } = output;
    if (decision !== "allow" && decision !== "deny") return agent;
    const verb = decision === "allow" ? "Allowed" : "Denied";
    const subject = [tool, summary].filter((part) => typeof part === "string" && part).join(" ");
    return [agent ? `${verb} for ${agent}` : verb, subject].filter(Boolean).join(" · ");
  };
}

function fieldOrTargetAgent(key: string): PimiToolContext {
  return (input, agent) => (isPresent(input[key]) ? input[key] : agent);
}

function chatContext(): PimiToolContext {
  return (input) =>
    [input.title, input.branchName, input.branch, baseName(input.path)].find(isPresent);
}

function viewportContext(): PimiToolContext {
  return (input) =>
    typeof input.width === "number" && typeof input.height === "number"
      ? `${input.width}×${input.height}`
      : undefined;
}

function isPresent(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "number";
}

function baseName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.split(/[\\/]/).findLast((segment) => segment.length > 0);
}

function browser(label: string, completedLabel: string, context?: PimiToolContext): PimiToolEntry {
  return {
    label,
    completedLabel,
    ...(context ? { context } : {}),
    detail: { inputOrder: BROWSER_FIELDS },
  };
}

export const PIMI_TOOL_CATALOG = {
  // Agents
  create_agent: {
    label: "Create agent",
    completedLabel: "Created agent",
    context: field("title", "initialPrompt"),
    detail: {
      promptField: "initialPrompt",
      inputOrder: AGENT_FIELDS,
      outputFields: ["agentId", "status", "currentModeId", "cwd"],
    },
  },
  delegate: {
    label: "Delegate",
    completedLabel: "Delegated",
    context: field("goal"),
    detail: {
      promptField: "goal",
      inputOrder: ["role", "goal", "context", "files", "doneWhen", "constraints", "worktree"],
      outputFields: ["agentId", "role", "provider", "note"],
    },
  },
  send_agent_prompt: {
    label: "Send message",
    completedLabel: "Sent message",
    context: field("prompt"),
    detail: {
      promptField: "prompt",
      inputOrder: AGENT_FIELDS,
      outputFields: ["status", "lastMessage", "permission"],
    },
  },
  get_agent_status: {
    label: "Check agent",
    completedLabel: "Checked agent",
    context: targetAgent(),
    detail: { inputOrder: ["agentId"] },
  },
  get_agent_activity: {
    label: "Read agent activity",
    completedLabel: "Read agent activity",
    context: targetAgent(),
    detail: { inputOrder: ["agentId", "limit"] },
  },
  list_agents: {
    label: "List agents",
    completedLabel: "Listed agents",
    detail: { inputOrder: ["chatId", "cwd", "statuses", "sinceHours", "limit", "includeArchived"] },
  },
  update_agent: {
    label: "Update agent",
    completedLabel: "Updated agent",
    context: fieldOrTargetAgent("name"),
    detail: { inputOrder: AGENT_FIELDS },
  },
  set_agent_mode: {
    label: "Set agent mode",
    completedLabel: "Set agent mode",
    context: field("modeId"),
    detail: { inputOrder: ["agentId", "modeId"] },
  },
  cancel_agent: {
    label: "Cancel agent",
    completedLabel: "Canceled agent",
    context: targetAgent(),
    detail: { inputOrder: ["agentId"] },
  },
  archive_agent: {
    label: "Archive agent",
    completedLabel: "Archived agent",
    context: targetAgent(),
    detail: { inputOrder: ["agentId"] },
  },
  kill_agent: {
    label: "Kill agent",
    completedLabel: "Killed agent",
    context: targetAgent(),
    detail: { inputOrder: ["agentId"] },
  },
  list_pending_permissions: { label: "List permissions", completedLabel: "Listed permissions" },
  respond_to_permission: {
    label: "Respond to permission",
    completedLabel: "Responded to permission",
    context: permissionResponseContext(),
    detail: { inputOrder: ["agentId", "requestId", "response"] },
  },

  // Chats and scripts
  create_chat: {
    label: "Create chat",
    completedLabel: "Created chat",
    context: chatContext(),
    detail: {
      promptField: "initialPrompt",
      inputOrder: CHAT_FIELDS,
      outputFields: ["chatId", "projectId", "agentId"],
    },
  },
  list_hosts: { label: "List hosts", completedLabel: "Listed hosts" },
  list_chats: { label: "List chats", completedLabel: "Listed chats" },
  list_projects: { label: "List projects", completedLabel: "Listed projects" },
  rename_chat: {
    label: "Rename chat",
    completedLabel: "Renamed chat",
    context: field("title"),
    detail: { inputOrder: ["title", "chatId"] },
  },
  archive_chat: {
    label: "Archive chat",
    completedLabel: "Archived chat",
    context: field("chatId"),
    detail: {
      inputOrder: ["chatId"],
      outputFields: ["chatId", "archivedAgentIds", "removedDirectory"],
    },
  },
  list_scripts: {
    label: "List scripts",
    completedLabel: "Listed scripts",
    detail: { inputOrder: ["chatId"] },
  },
  start_script: {
    label: "Start script",
    completedLabel: "Started script",
    context: field("scriptName"),
    detail: { inputOrder: ["chatId", "scriptName"] },
  },
  stop_script: {
    label: "Stop script",
    completedLabel: "Stopped script",
    context: field("scriptName"),
    detail: { inputOrder: ["chatId", "scriptName"] },
  },

  // Terminals
  create_terminal: {
    label: "Create terminal",
    completedLabel: "Created terminal",
    context: field("name", "command"),
    detail: { inputOrder: ["cwd", "chatId", "name", "command"] },
  },
  list_terminals: {
    label: "List terminals",
    completedLabel: "Listed terminals",
    detail: { inputOrder: ["cwd", "all"] },
  },
  capture_terminal: {
    label: "Read terminal",
    completedLabel: "Read terminal",
    context: field("terminalId"),
    detail: { inputOrder: ["terminalId", "lines"] },
  },
  send_terminal_keys: {
    label: "Send keys",
    completedLabel: "Sent keys",
    context: field("keys"),
    detail: { inputOrder: ["terminalId", "keys", "literal"] },
  },
  kill_terminal: {
    label: "Kill terminal",
    completedLabel: "Killed terminal",
    context: field("terminalId"),
    detail: { inputOrder: ["terminalId"] },
  },

  // Automations and heartbeats
  create_automation: {
    label: "Create automation",
    completedLabel: "Created automation",
    context: field("name", "cron"),
    detail: {
      promptField: "prompt",
      inputOrder: AUTOMATION_FIELDS,
      outputFields: AUTOMATION_OUTPUT,
    },
  },
  create_heartbeat: {
    label: "Create heartbeat",
    completedLabel: "Created heartbeat",
    context: field("name", "cron", "every", "in", "at"),
    detail: {
      promptField: "prompt",
      inputOrder: HEARTBEAT_FIELDS,
      outputFields: ["id", "nextRunAt", "expiresAt"],
    },
  },
  update_automation: {
    label: "Update automation",
    completedLabel: "Updated automation",
    context: field("id", "name"),
    detail: {
      promptField: "prompt",
      inputOrder: AUTOMATION_FIELDS,
      outputFields: AUTOMATION_OUTPUT,
    },
  },
  retry_automation_run: {
    label: "Retry automation run",
    completedLabel: "Retried automation run",
    context: field("id", "runId"),
    detail: { inputOrder: ["id", "runId"] },
  },
  list_automations: { label: "List automations", completedLabel: "Listed automations" },
  inspect_automation: {
    label: "Inspect automation",
    completedLabel: "Inspected automation",
    context: field("id"),
    detail: { inputOrder: ["id"] },
  },
  automation_runs: {
    label: "Read automation runs",
    completedLabel: "Read automation runs",
    context: field("id"),
    detail: { inputOrder: ["id"] },
  },
  run_automation_once: {
    label: "Run automation",
    completedLabel: "Started automation run",
    context: field("id"),
    detail: { inputOrder: ["id"] },
  },
  list_flows: { label: "List flows", completedLabel: "Listed flows" },
  run_flow: {
    label: "Run flow",
    completedLabel: "Started flow run",
    context: field("name"),
    detail: { inputOrder: ["name", "input"], outputFields: ["runId", "status"] },
  },
  save_flow: {
    label: "Save flow",
    completedLabel: "Saved flow",
    context: field("name"),
    detail: {
      promptField: "prompt",
      inputOrder: ["name", "description", "argumentHint", "provider", "profile"],
      outputFields: ["id", "approved", "revision"],
    },
  },
  submit_verdict: {
    label: "Submit verdict",
    completedLabel: "Submitted verdict",
    context: field("pass"),
    detail: { inputOrder: ["pass", "feedback"] },
  },
  pause_automation: {
    label: "Pause automation",
    completedLabel: "Paused automation",
    context: field("id"),
    detail: { inputOrder: ["id"] },
  },
  delete_automation: {
    label: "Delete automation",
    completedLabel: "Deleted automation",
    context: field("id"),
    detail: { inputOrder: ["id"] },
  },
  delete_heartbeat: {
    label: "Delete heartbeat",
    completedLabel: "Deleted heartbeat",
    context: field("id"),
    detail: { inputOrder: ["id"] },
  },
  list_heartbeats: { label: "List heartbeats", completedLabel: "Listed heartbeats" },

  // Providers
  list_providers: { label: "List providers", completedLabel: "Listed providers" },
  list_models: {
    label: "List models",
    completedLabel: "Listed models",
    context: field("provider"),
    detail: { inputOrder: ["provider"] },
  },
  list_profiles: { label: "List profiles", completedLabel: "Listed profiles" },
  inspect_provider: {
    label: "Inspect provider",
    completedLabel: "Inspected provider",
    context: field("provider"),
    detail: { inputOrder: ["provider", "cwd", "settings"] },
  },

  search_pimi_codebase: {
    label: "Search code",
    completedLabel: "Searched code",
    context: field("query"),
  },
  list_pimi_spaces: {
    label: "List Spaces",
    completedLabel: "Listed Spaces",
  },
  search_pimi_spaces: {
    label: "Search Spaces",
    completedLabel: "Searched Spaces",
    context: field("query"),
  },
  read_pimi_space_item: {
    label: "Read Spaces card",
    completedLabel: "Read Spaces card",
  },
  list_pimi_space_icons: {
    label: "Browse Spaces icons",
    completedLabel: "Browsed Spaces icons",
    context: field("query"),
  },
  create_pimi_space_diagram: {
    label: "Draw Spaces diagram",
    completedLabel: "Drew Spaces diagram",
    context: field("title"),
  },
  edit_pimi_space_diagram: {
    label: "Edit Spaces diagram",
    completedLabel: "Edited Spaces diagram",
    context: field("id"),
  },
  create_pimi_space_note: {
    label: "Add Spaces note",
    completedLabel: "Added Spaces note",
  },
  edit_pimi_space_note: {
    label: "Edit Spaces note",
    completedLabel: "Edited Spaces note",
    context: field("id"),
  },
  add_pimi_space_image: {
    label: "Add Spaces image",
    completedLabel: "Added Spaces image",
    context: field("filePath"),
  },
  arrange_pimi_spaces: {
    label: "Arrange Spaces canvas",
    completedLabel: "Arranged Spaces canvas",
  },
  delete_pimi_space_item: {
    label: "Remove Spaces card",
    completedLabel: "Removed Spaces card",
    context: field("id"),
  },
  suggest_pimi_review: { label: "Suggest review", completedLabel: "Suggested review" },
  get_pimi_visualization_guide: { label: "Load chart guide", completedLabel: "Loaded chart guide" },

  // Browser
  browser_list_tabs: browser("List browser tabs", "Listed browser tabs"),
  browser_new_tab: browser("Open browser tab", "Opened browser tab", field("url")),
  browser_show: browser("Show page", "Showed page", field("url")),
  browser_close_tab: browser("Close browser tab", "Closed browser tab", field("browserId")),
  browser_navigate: browser("Navigate", "Navigated", field("url")),
  browser_back: browser("Go back", "Went back"),
  browser_forward: browser("Go forward", "Went forward"),
  browser_reload: browser("Reload page", "Reloaded page"),
  browser_snapshot: browser("Snapshot page", "Snapshotted page"),
  browser_screenshot: browser("Take screenshot", "Took screenshot"),
  browser_click: browser("Click element", "Clicked element", field("ref")),
  browser_hover: browser("Hover element", "Hovered element", field("ref")),
  browser_drag: browser("Drag element", "Dragged element", field("sourceRef")),
  browser_fill: browser("Fill field", "Filled field", field("ref")),
  browser_select: browser("Select option", "Selected option", field("value", "ref")),
  browser_type: browser("Type text", "Typed text", field("text")),
  browser_keypress: browser("Press key", "Pressed key", field("key")),
  browser_upload: browser("Upload files", "Uploaded files", field("filePaths")),
  browser_wait: browser("Wait for page", "Waited for page", field("text", "url")),
  browser_scroll: browser("Scroll page", "Scrolled page"),
  browser_resize: browser("Resize browser", "Resized browser", viewportContext()),
  browser_logs: browser("Read browser logs", "Read browser logs"),
  browser_evaluate: browser("Run JavaScript", "Ran JavaScript", field("function")),
} satisfies Record<string, PimiToolEntry>;

export type PimiToolName = keyof typeof PIMI_TOOL_CATALOG;

export function getPimiToolEntry(leafName: string): PimiToolEntry | undefined {
  return Object.prototype.hasOwnProperty.call(PIMI_TOOL_CATALOG, leafName)
    ? PIMI_TOOL_CATALOG[leafName as PimiToolName]
    : undefined;
}
