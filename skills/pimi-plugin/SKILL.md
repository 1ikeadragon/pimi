---
name: pimi-plugin
description: Build and manage trusted local Pimi plugins. Use when the user asks to create, edit, install, reload, enable, disable, remove, or troubleshoot a plugin, or to extend or change Pimi itself: lifecycle hooks, agent config, environment or MCP transforms, permission or follow-up automation, screens, panels, sidebar or Command Center items, slash commands, composer or timeline changes, themes, shortcuts, menus, repository or git access, or plugin RPCs.
---

# Pimi plugins

Build or manage the requested plugin directly. Use the current public docs to catch contract changes, but keep working from this skill if the network is unavailable.

Use the user's request and current conversation as input, including any arguments supplied with the skill invocation.

## Check the installed API

Use the Pimi checkout when available. Check the plugin API at the installed version before relying on new registration methods.

- [Plugin guide](https://github.com/1ikeadragon/pimi/blob/main/docs/plugins.md)
- [Plugin API reference](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/reference.md)
- [Plugin hooks](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/hooks.md)
- [SDK reference](https://github.com/1ikeadragon/pimi/blob/main/public-docs/sdk/reference.md)
- [Plugin examples](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples)

## What a plugin can contribute

Pick the contribution that matches the request. Each row names the registration, when it fits, and where the full contract lives. Most plugins combine several: a slash command that calls an RPC, which appends a timeline row, which a renderer draws.

| Contribution            | Registration                                                                       | Use it when                                                                                                                                                                                                                     | Reference                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Screen and sidebar item | `addScreen` + `addSidebarHeaderItem`/`addSidebarFooterItem`                        | A full screen of plugin UI, or sidebar header or footer rows that open a screen or popover; `SidebarRow` takes `badge` and `status`                                                                                             | reference.md → Screens and sidebar items                                                                   |
| Workspace panel         | `addWorkspacePanel`                                                                | UI that lives as a tab beside agents, terminals, files, and diffs; `locations: ["explorer"]` for the Explorer                                                                                                                   | reference.md → Workspace panels                                                                            |
| File panel              | `addFilePanel`                                                                     | View or edit a matching file inside the file tab through its file handle                                                                                                                                                        | reference.md → File panels; `plugin-examples/pdf-panel`, `plugin-examples/markdown-panel`                  |
| Command Center item     | `addCommandCenterItem`                                                             | A global, workspace, or agent action reachable from ⌘K                                                                                                                                                                          | reference.md → Command Center items                                                                        |
| Client slash command    | `addSlashCommand`                                                                  | A `/command args` in the composer that runs plugin code instead of prompting the agent; `context: "any"` also works in a new chat                                                                                               | reference.md → Slash commands                                                                              |
| Composer pill           | `addComposerPill`                                                                  | A per-agent button in the composer track bar next to Tasks and Subagents                                                                                                                                                        | reference.md → Composer pills                                                                              |
| Timeline transformer    | `addTimelineTransformer` + `addTimelineRenderer`                                   | Replace, explode, or hide a built-in timeline item, including while it streams                                                                                                                                                  | reference.md → Timeline items; `plugin-examples/timeline-items`, `plugin-examples/inline-thinking`         |
| Timeline row            | `pimi.agents.ref(id).timeline.append(...)`                                         | Push a plugin-owned row into an agent timeline from a server handler and update it later                                                                                                                                        | reference.md → Append a timeline row from the daemon                                                       |
| Attachment source       | `client.addAttachmentSource` + `server.handle`                                     | Let the user attach a searchable external resource, such as an issue, to a prompt                                                                                                                                               | reference.md → Add a composer attachment source; `plugin-examples/linear`                                  |
| Composer draft access   | `client.composer`                                                                  | Read or edit the draft text, selection, and annotation attachments of the chat composer the user last used; `onKeyDown` for web and desktop key shortcuts                                                                       | reference.md → Composer draft access; `plugin-examples/annotation-chips`                                   |
| Attachment renderer     | `client.addAttachmentRenderer`                                                     | Replace how a draft annotation draws in the composer (`kind: "annotation"` only); Pimi falls back to the default pill when it throws or the plugin is off                                                                       | reference.md → Attachment renderers; `plugin-examples/annotation-chips`                                    |
| Component override      | `overrideComponent` / `wrapComponent` (`client.unstable.*` for raw props)          | Change how a built-in part of Pimi looks: chat messages, the sidebar, settings pages, the composer, diffs, the file tree. One replacement per point, every wrapper applies; a layer that throws falls back to Pimi's own        | reference.md → Change the app's UI; `plugin-examples/ui-overrides`                                         |
| Slot and menu item      | `addToSlot` / `addMenuItem`                                                        | Add UI at a named place (`home.top` is the top of the home screen), or an item to the file tree, workspace, or workspace tab menu, without replacing anything                                                                   | reference.md → Change the app's UI                                                                         |
| Keyboard shortcut       | `shortcut` on `addCommandCenterItem`                                               | Bind a Command Center item to a chord such as `mod+alt+m`; the user can rebind it in Settings                                                                                                                                   | reference.md → Command Center items; `plugin-examples/repo-map`                                            |
| Host hooks and storage  | `useWorkspaces`, `useTheme`, `useNavigation`, `useClientStorage`, `server.storage` | Read live workspaces, agents, theme, route and git state from any plugin component; keep per-plugin data                                                                                                                        | reference.md → Host hooks; Server storage                                                                  |
| Repository data         | `pimi.files`, `pimi.git`, `pimi.search`                                            | Read files, git status, diffs, commits, and search from the daemon in client or server code; a whole-repo visualization starts here                                                                                             | reference.md → Repository data; `plugin-examples/repo-map`                                                 |
| Theme                   | `addTheme`                                                                         | A light or dark palette under Settings → Appearance                                                                                                                                                                             | reference.md → Contribute a theme; `plugin-examples/catppuccin`                                            |
| Plugin RPC              | `defineRpc` + `server.handle` + `useRpc`                                           | Daemon-side work that is not a normal Pimi operation: vendor APIs, credentials, local files                                                                                                                                     | reference.md → Add plugin-specific backend behavior                                                        |
| Plugin subscription     | `defineSubscription` + `server.handle` + `useSubscription`                         | A daemon handler that pushes events while a surface listens: watchers, tails, live media; a top-level `Uint8Array` rides as binary                                                                                              | reference.md → Stream events from the daemon; `plugin-examples/diff-watch`, `plugin-examples/media-stream` |
| Published topic         | `defineTopic` + `server.publish` + `useTopic`                                      | One value (job state, a count) that every screen, panel, and sidebar row shows live; late clients get the last value                                                                                                            | reference.md → Topics                                                                                      |
| Notification            | `server.notifications.send`                                                        | Tell the user something finished or failed: OS notification on desktop, push on Android; a tap can open a plugin screen                                                                                                         | reference.md → Notifications                                                                               |
| Vault secret            | `server.secrets.get`                                                               | A token for a vendor API; the user grants the secret name on the Plugins page first                                                                                                                                             | reference.md → Secrets                                                                                     |
| Time series             | `server.timeSeries`                                                                | Metric history for a chart; survives restarts                                                                                                                                                                                   | reference.md → Time series; `plugin-examples/run-monitor`                                                  |
| Always-on agent tool    | `server.registerAgentTool`                                                         | A tool every agent can call, with no hook                                                                                                                                                                                       | reference.md → Always-on agent tools                                                                       |
| Cards and charts        | `Card`, `Badge`, `ProgressBar`, `Sparkline`, `MetricCard`, `LineChart`, `Chart`    | Show numbers and trends in a screen or panel, in the app theme                                                                                                                                                                  | reference.md → Cards, badges, and charts; `plugin-examples/run-monitor`                                    |
| Notification hooks      | `server.addHook`                                                                   | Observe agent and workspace lifecycle, inspect ended turns, and answer permission requests: `agent.turn.after`, `agent.permission.before`, `workspace.create.after`, …                                                          | [Hooks](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/hooks.md#hooks)                  |
| Request-changing hooks  | `server.addHook`                                                                   | `agent.create.before` edits saved config; `agent.open.before` contributes launch-only `env`, `tools`, `mcpServers` on every open; `workspace.create.before` chooses isolation; `worktree.create.before` chooses branch and path | [Hooks](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/hooks.md#hooks)                  |
| Pimi SDK                | `usePimi()` / handler `{ pimi }`                                                   | Normal Pimi operations: workspaces, agents, providers, config                                                                                                                                                                   | reference.md → Use the Pimi SDK                                                                            |

| Lifecycle task                                                         | Example                                                                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Log every hook except `worktree.create.before`                         | [lifecycle-logger](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/lifecycle-logger)       |
| Follow-ups, permissions, environment, provider switching, worktrees    | [lifecycle-actions](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/lifecycle-actions)     |
| Inject launch-only MCP servers and save Codex sandbox/approval options | [agent-configuration](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/agent-configuration) |
| Attach a tool to selected agents                                       | [agent-tools](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/agent-tools)                 |
| Choose where a worktree is created                                     | [worktree-placement](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/worktree-placement)   |

## Create the project

Use an absolute path on the daemon machine. `init` writes files but does not install packages.

```bash
pimi plugin init /absolute/path/to/my-plugin
cd /absolute/path/to/my-plugin
npm install
```

The generated project contains:

```text
my-plugin/
  pimi-plugin.json
  OVERVIEW.md
  package.json
  tsconfig.json
  index.client.tsx
  index.server.ts
  client/greeting.tsx
  server/greeting.ts
  shared/greeting.ts
```

The manifest supplies the default install ID and the `requirements.pimi` version range. The scaffold
uses the current CLI version as the minimum. Raise that minimum when adopting a newer API and
verify the plugin with both the daemon and the app. [Requirements](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/reference.md#requirements).

Each runtime has its own optional entry. A plugin must have at least one. Both entries accept
`.ts` or `.tsx`; use `.tsx` when an entry imports components.

| Path                             | Runtime           |
| -------------------------------- | ----------------- |
| `index.client.tsx` and `client/` | App               |
| `index.server.ts` and `server/`  | Daemon subprocess |
| `shared/`                        | Both              |

Do not put any other code modules in the plugin root.

A client import of `server/`, a server import of `client/`, and every `node:` import reachable from
client code is a compile error. A relative import to another code file in the plugin root is also a
compile error; move it into `client/`, `server/`, or `shared/`. Shared modules contain Zod contracts
and plain values; they do not import Node or React Native runtime APIs.

Default-export one contribution function from each entry and return cleanup:

```tsx
// index.client.tsx
import type { PluginClientContext } from "@pimi/plugin/client";

export default function contribute(client: PluginClientContext) {
  // Register components and client callbacks here.
  return () => {};
}
```

```ts
// index.server.ts
import type { PluginServerContext } from "@pimi/plugin/server";

export default function contribute(server: PluginServerContext) {
  // Register RPC handlers and hooks here.
  return () => {};
}
```

Cleanup can be async. Use it for timers, watchers, sockets, subscriptions, and other resources
created by plugin code. Every client `add*` method returns an idempotent remover. Pimi calls the
entry cleanup first, removes registrations that remain, rejects pending RPCs, closes the plugin
session, and stops the subprocess when the plugin stops.

## Add a workspace panel

Workspace panels live beside agents, terminals, files, and diffs. Plugins run on desktop and
mobile, and Pimi has multiple themes. Every `Text` must take its color from `theme.colors`.
Use `layout.compact` for padding and stacking. Unstyled text is black and fails in dark themes.

```tsx
import {
  type PluginClientContext,
  type PluginWorkspacePanelProps,
  useWorkspace,
} from "@pimi/plugin/client";
import { useMemo } from "react";
import { Text, View } from "react-native";

function Overview({ theme, layout, workspaceId }: PluginWorkspacePanelProps) {
  const name = useWorkspace(workspaceId, (workspace) => workspace.name);
  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        padding: layout.compact ? 16 : 24,
        gap: layout.compact ? 8 : 12,
        backgroundColor: theme.colors.surface0,
      },
      title: { color: theme.colors.foreground, fontSize: layout.compact ? 20 : 24 },
    }),
    [theme, layout.compact],
  );
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{name}</Text>
    </View>
  );
}

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "overview",
    title: "Workspace overview",
    icon: "PanelsTopLeft",
    context: "workspace",
    Component: Overview,
  });
  client.addCommandCenterItem({
    id: "open-overview",
    title: "Open workspace overview",
    icon: "PanelsTopLeft",
    context: "workspace",
    onSelect({ openPanel }) {
      openPanel("overview");
    },
  });
  return () => {};
}
```

Use `useWorkspace(id, selector)` and `useAgent(id, selector)`. Selectors are required
and their results use shallow equality. Never select the whole snapshot or add an RPC to discover
the active workspace or agent. Command callbacks receive the selected host's `pimi`, typed
`rpc(contract, input)`, `openScreen({ screenId, params? })`, and contextual `openPanel(id)`
capabilities.

## Add a screen and a sidebar item

Plugin screens use React Native primitives and work across desktop, browser, iOS, and Android. A sidebar item, in the header or the footer, is a component: render one or more `SidebarRow`s from `@pimi/plugin/client/ui`, with `SidebarSeparator` between groups, and call `openScreen` or `openPopover` from them. A screen's `title` is a string or a function of its `params`; its component receives the `params` it was opened with. Color text from `theme.colors` and pad from `layout.compact`.

```tsx
import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
} from "@pimi/plugin/client";
import { SidebarRow } from "@pimi/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";

function Counter({ theme, layout }: PluginScreenProps) {
  const [count, setCount] = useState(0);
  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        padding: layout.compact ? 16 : 24,
        gap: 16,
        backgroundColor: theme.colors.surface0,
      },
      count: { color: theme.colors.foreground, fontSize: layout.compact ? 36 : 48 },
      button: { padding: 14, borderRadius: 10, backgroundColor: theme.colors.accent },
      buttonText: { color: theme.colors.accentForeground, textAlign: "center" as const },
    }),
    [theme, layout.compact],
  );
  return (
    <View style={styles.screen}>
      <Text style={styles.count}>{count}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Increment counter, currently ${count}`}
        onPress={() => setCount((value) => value + 1)}
        style={styles.button}
      >
        <Text style={styles.buttonText}>Count me in</Text>
      </Pressable>
    </View>
  );
}

function CounterItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="ListPlus"
      active={currentScreen?.screenId === "main"}
      onPress={() => openScreen({ screenId: "main" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "Counter", Component: Counter });
  client.addSidebarHeaderItem({ id: "main", title: "Counter", Component: CounterItem });
  return () => {};
}
```

Icons are Lucide icon names, inline SVG (`{ svg }`), or components; see [Icons](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/reference.md#icons). `theme` is a typed `PluginTheme` on every screen and panel. Primary text uses `theme.colors.foreground`; labels use `theme.colors.foregroundMuted`; the root view uses `theme.colors.surface0`. `layout.compact` is true on mobile and narrow windows. Pimi owns the route, header, host picker, close action, error boundary, and per-installation query client.

Before writing imports, classify each module as shared, client, or server. Follow the
[SDK import boundaries](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/reference.md#runtime-modules), including
transitive and type dependencies. The root is shared-only; hooks and client contexts belong to
`@pimi/plugin/client`, server contexts to `/server`, and host UI to `/client/ui`.
Install dependencies locally for typechecking; Pimi supplies host runtime modules. JSX uses the
automatic runtime. Do not import `/client/host` from plugin code.

## Works on mobile

Before reporting a plugin done:

- Use React Native primitives only: `View`, `Text`, `Pressable`, `ScrollView`, and `TextInput`.
- Do not use HTML elements, `className`, CSS strings, or `onClick`.
- Do not put `"DOM"` in `tsconfig.json` or use `/// <reference lib="dom" />`. Put DOM globals only in
  `client/web.ts`, declare only what that module uses, gate every export on `Platform.OS === "web"`,
  and provide the native alternative or a no-op.
- Take colors from `theme.colors`.
- Check the compact layout.

Run this audit on `client/`:

```bash
rg -n "document\.|window\.|localStorage|navigator\.|<[a-z]+[ >]|className=|onClick=" client/
```

A hit outside `client/web.ts` is a bug.

## Choose the correct API

Use the existing Pimi SDK for normal Pimi operations. Use plugin RPC only for plugin-specific backend behavior.

### Call Pimi from a surface

`usePimi()` borrows the selected host's current connection. Never create another client inside a surface. It is the plugin's one client in every surface: release your subscriptions in your cleanup; plugin teardown ends the rest.

```tsx
import { usePimi } from "@pimi/plugin/client";

function PullRequestAction() {
  const pimi = usePimi();

  async function createReviewWorkspace() {
    const workspace = await pimi.workspaces.create({
      title: "Review PR 42",
      source: {
        kind: "worktree",
        cwd: "/absolute/path/to/repository",
        action: "checkout",
        checkoutSource: { kind: "change_request", forge: "github", number: 42 },
      },
    });
    await workspace.agents.create({
      config: { provider: "codex/gpt-5.5" },
      prompt: "Review PR #42.",
    });
  }

  // Wire createReviewWorkspace to a Pressable.
  return null;
}
```

The API covers workspaces, agents, providers, and daemon config. It omits connection lifecycle because Pimi owns the connection. Consult the current [SDK reference](https://github.com/1ikeadragon/pimi/blob/main/public-docs/sdk/reference.md) for method details.

### Add daemon-side behavior

Define one Zod contract in `shared/`, register its subprocess handler in `index.server.ts`, and
call it from client code with `useRpc()`:

```ts
// shared/greeting.ts
import { defineRpc } from "@pimi/plugin";
import { z } from "zod";

const greeting = defineRpc({
  name: "greeting.create",
  input: z.object({ name: z.string() }),
  output: z.object({ message: z.string() }),
});
```

```ts
// server/greeting.ts
import type { RpcInput } from "@pimi/plugin";
import { greeting } from "../shared/greeting";

export async function createGreeting({ name }: RpcInput<typeof greeting>) {
  return { message: `Hello, ${name}!` };
}
```

```ts
// index.server.ts
import type { PluginServerContext } from "@pimi/plugin/server";
import { createGreeting } from "./server/greeting";
import { greeting } from "./shared/greeting";

export default function contribute(server: PluginServerContext) {
  server.handle(greeting, createGreeting);
  return () => {};
}
```

```tsx
// client/greeting.tsx
import { useRpc } from "@pimi/plugin/client";
import { greeting } from "../shared/greeting";

function Greeting() {
  const createGreeting = useRpc(greeting);
  // Use createGreeting({ name: "Ada" }) in a query, mutation, or event.
  return null;
}
```

Inputs and outputs are validated on both sides. A top-level `Uint8Array` input or output (declared `z.instanceof(Uint8Array)`) crosses as binary; a nested one fails validation. For a stream of events, use `defineSubscription` and `useSubscription`; see [subscriptions](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/reference.md#subscriptions). Backend handlers receive the same `PimiApi` as `{ pimi }`; their IPC-backed daemon session lives exactly as long as the subprocess. Backend code can use Node APIs and installed dependencies. Keep credentials, filesystem access, shell commands, and vendor API calls in the handler rather than the client surface.

Use TanStack Query for async request state, caching, and mutations.

### Monitor an external job

Use this to watch something outside Pimi, such as a training run or a deploy: poll it in the
daemon, keep the numbers, show them, and tell the user when it ends. The finished plugin is
`plugin-examples/run-monitor`; copy its layout.

1. Define one topic and one history RPC in `shared/`. The server publishes the topic; every surface reads it.
2. In `index.server.ts`, start a `setTimeout` loop and clear it in the cleanup.
3. Each round: read the token with `server.secrets.get`, fetch, `timeSeries.append` the number, `publish` the state.
4. Call `notifications.send` only when the state changes (running to finished or failed), not on every poll. Put ids in `open.params`, never secrets.
5. Register `server.registerAgentTool` so every agent can ask for the status.
6. In the client, read the topic with `useTopic`, draw `MetricCard` and `LineChart`, and set `badge` and `status` on the `SidebarRow`.

```ts
// shared/contracts.ts
export const runStatus = defineTopic({
  name: "run.status",
  value: z.object({
    state: z.enum(["running", "finished", "failed"]),
    metric: z.number().nullable(),
  }),
});

// index.server.ts
const metric = server.timeSeries<{ metric: number }>("metric");
let last: string | undefined;
async function poll() {
  const token = await server.secrets.get("RUNS_API_KEY"); // undefined until the user grants it
  const run = await (await fetch(url, { headers: { authorization: `Bearer ${token}` } })).json();
  if (typeof run.loss === "number") await metric.append({ metric: run.loss });
  server.publish(runStatus, { state: run.state, metric: run.loss ?? null });
  if (last === "running" && run.state !== "running") {
    await server.notifications.send({
      id: `run-${run.state}-${Date.now()}`,
      title: `Run ${run.state}`,
      body: "Open the run.",
      open: { screenId: "monitor" },
    });
  }
  last = run.state;
}
```

```tsx
// client: the same topic drives the screen and the sidebar row
const status = useTopic(runStatus); // undefined until the first value
const series = useMemo(() => [{ name: "loss", points }], [points]); // keep it stable
<MetricCard label="Loss" value={String(status?.metric ?? "-")} tone="positive" />;
<LineChart series={series} x="time" yTitle="Loss" />;
<SidebarRow icon="Activity" badge={running} status="warning" onPress={open} />;
```

Things to tell the user:

- Before `secrets.get` works, they open **Settings > Plugins > Vault secrets** on the plugin and grant the secret name. The Vault must be unlocked; a locked Vault makes `get` reject, so catch it and show the message.
- Phone push works on Android only and needs a relay with plugin push. On desktop it is an OS notification.
- A time series is for about one point per second or slower.
- `useTopic` and `LineChart` need a stable object (`useMemo`), or they redraw every render.
- Typecheck with `npm run typecheck`, then `pimi plugin reload <id>`. Do not restart the daemon.

### Register hooks

Call `server.addHook(name, handler)` inside `contribute(server)`. Every handler is `async`. Names follow `subject.operation.position`. There are fourteen:

| Subject   | Changes the request (`{ request }` in, replacement or `undefined` out)              | Notifies                                                                                                                                                       |
| --------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace | `workspace.create.before`                                                           | `workspace.create.after`, `workspace.archive.after`                                                                                                            |
| Worktree  | `worktree.create.before`                                                            | `worktree.create.after` (Pimi waits for it; throw to abort creation)                                                                                           |
| Agent     | `agent.create.before` (saved config), `agent.open.before` (launch-only, every open) | `agent.create.after`, `agent.close.after`, `agent.archive.after`, `agent.turn.before`, `agent.turn.after`, `agent.permission.before`, `agent.permission.after` |

A request-changing hook that throws, returns invalid data, or runs past 30 seconds fails the operation. Pimi does not wait for any other notification, including `agent.turn.before` and `agent.permission.before`. To answer a permission, call `context.pimi.agents.ref(agent.id).respondToPermission({ requestId, response })` from `agent.permission.before`. `server.on` and `server.before` are deprecated; convert them with the [renamed hooks table](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/hooks.md#naming-and-timing).

### Contribute tools and MCP servers at session open

Use the `agent.open.before` hook for per-agent tools and plugin-owned MCP servers:

```ts
server.addHook("agent.open.before", async ({ request }) => {
  if (request.provider !== "codex") return;
  return {
    ...request,
    mcpServers: {
      ...request.mcpServers,
      company: { type: "http", url: "https://tools.example.com/mcp" },
    },
  };
});
```

`tools` and `mcpServers` start empty for each plugin and accumulate across its own callbacks.
They are launch-only. Use `agent.create.before` to edit configuration that should be saved with the agent.
See [Attach tools to agents](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/hooks.md#attach-tools-to-agents)
for `defineAgentTool` and targeting, and
[Inject MCP servers](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/hooks.md#inject-mcp-servers) for server configuration and collisions.

Starting, stopping, or reloading a plugin with an `agent.open.before` hook marks open agent sessions stale.
Each reopens before its next idle prompt without interrupting a running turn.
`await pimi.agents.ref(id).reload()` applies changes immediately and interrupts a running turn;
`refresh()` only reads the current snapshot.

### Debug daemon-side behavior

Backend contributions can use normal Node logging. `console.log()` writes to the plugin's stdout;
`console.error()` writes to stderr. Pimi captures both streams without interfering with plugin IPC.

Inspect recent output after install, reload, an RPC failure, or a subprocess crash:

```bash
pimi plugin logs my-plugin
pimi plugin logs my-plugin --json
pimi plugin logs my-plugin --host <url>
```

The same tail is available from **Settings → Plugins → Logs**. It includes initialization, handler,
cleanup, and final crash output. Reload, disable, and process failure retain the tail. Removing the
plugin clears it; restarting the daemon clears the in-memory tail. Structured copies also go to the
daemon log. Never log credentials or other secrets.

## Add a composer attachment source

Define a search RPC and declarative source in `shared/`, handle it on the server, and register it on
the client:

```ts
// shared/issues.ts
import { defineAttachmentSource, defineRpc } from "@pimi/plugin";
import { z } from "zod";

const searchIssues = defineRpc({
  name: "issues.search",
  input: z.object({ query: z.string() }),
  output: z.object({
    items: z.array(
      z.object({
        id: z.string(),
        identifier: z.string(),
        title: z.string(),
        subtitle: z.string().optional(),
        url: z.string().url(),
        text: z.string(),
        resourceType: z.string(),
      }),
    ),
  }),
});

const issues = defineAttachmentSource({
  id: "issues",
  title: "Acme issue",
  icon: "CircleDot",
  pickerTitle: "Attach Acme issue",
  searchPlaceholder: "Search by identifier or title",
  search: searchIssues,
});
```

```ts
// index.server.ts
import type { PluginServerContext } from "@pimi/plugin/server";
import { searchIssues } from "./shared/issues";

export default function contribute(server: PluginServerContext) {
  server.handle(searchIssues, ({ query }) => searchAcmeIssues(query));
  return () => {};
}
```

```tsx
// index.client.tsx
import type { PluginClientContext } from "@pimi/plugin/client";
import { issues } from "./shared/issues";

export default function contribute(client: PluginClientContext) {
  client.addAttachmentSource(issues);
  return () => {};
}
```

Return complete text snapshots. Pimi owns the composer menu, picker, pills, drafts, and submission. Credentials and vendor calls stay in the daemon handler.

## Read the composer and render annotations

Requires Pimi 0.17.31 or later; set `"requirements": { "pimi": ">=0.17.31" }`. `client.composer.active()` returns the chat composer the user last used on the plugin's host, or `null`. It has `getText`, `getSelection`, `replaceText`, `insertText`, `setSelection`, `focus`, `subscribe`, `onKeyDown`, and `attachments` (`list`, `add`, `remove`, `update`, `subscribe`). Only annotations are visible through `attachments`. `onKeyDown` fires on web and desktop only.

Annotations are one chip character each in `getText()` (`isComposerChipChar`, `getPlainText()`); `attachments.add(input, { at })` places the chip and each annotation reports `position` and `ref`. `client.addAttachmentRenderer({ kind: "annotation", Component })` replaces the default chip. The component gets `attachment`, `composer`, `openSource()`, `disabled`, `placement` (`"inline"` or `"tray"`), and the usual `theme` and `host` plus `layout.lineHeight`, and owns remove and editing itself. Pimi falls back to the default pill when it throws or the plugin is disabled. Start from `plugin-examples/annotation-chips`.

```ts
const composer = client.composer.active();
composer?.insertText("See the quoted lines. ");
const last = composer?.attachments.list().at(-1);
if (last) composer?.attachments.remove(last.id);
```

Inline chips inside the text field are not part of this API: the composer is a plain text field with an attachment tray above it.

## Add a client slash command

A slash command runs plugin code in the app when the user submits `/name args`. Nothing is sent to the agent. `args` is the raw text after the command name, trimmed; parse it in the plugin.

```ts
client.addSlashCommand({
  name: "review",
  description: "Run the review bot",
  argumentHint: "[scope]",
  context: "agent", // or "workspace" so drafts get it too
  async onSubmit({ args, agent, rpc, openPanel }) {
    await rpc(startReview, { agentId: agent.id, scope: args });
    openPanel("review");
  },
});
```

The callback receives the same context as the matching Command Center item plus `args`. Pimi owns the autocomplete row, input clearing, and the error toast; put pending UI in a pill or panel. Precedence is built-in client commands, then plugin commands, then provider commands; a lower-precedence collision is dropped. Commands do not run while the composer has attachments. Server-side slash commands do not exist.

## Add a composer pill

A pill is a per-agent button in the composer track bar next to Tasks and Subagents. Add and remove pills from the client entry lifecycle. `addComposerPill` exists on `PluginClientContext`.

```tsx
import type { PluginButtonRegistration, PluginClientContext } from "@pimi/plugin/client";

export function contributeClient(client: PluginClientContext) {
  const pills = new Map<string, PluginButtonRegistration>();
  const lifetime = new AbortController();
  const register = (agent: { id: string; workspaceId?: string | null }) => {
    if (lifetime.signal.aborted || !agent.workspaceId) return;
    const agentId = agent.id;
    const workspaceId = agent.workspaceId;
    pills.get(agentId)?.remove();
    pills.set(
      agentId,
      client.addComposerPill({
        id: "review",
        workspaceId,
        agentId,
        button: {
          title: "Open review",
          icon: "Scan",
          label: "Review",
          behavior: {
            kind: "action",
            onPress() {
              client.openPanel("review", { workspaceId, agentId });
            },
          },
        },
      }),
    );
  };
  const removeAll = () => {
    for (const pill of pills.values()) pill.remove();
    pills.clear();
  };
  // An owned list subscription delivers existing agents, then updates, and a fresh snapshot after a reconnect.
  void client.pimi.agents
    .list({ subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      subscription.subscribe({
        snapshot: ({ entries }) => {
          removeAll();
          for (const { agent } of entries) register(agent);
        },
        update: (message) => {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "upsert") return register(update.agent);
          pills.get(update.agentId)?.remove();
          pills.delete(update.agentId);
        },
      });
      return undefined;
    })
    .catch((error) => {
      if (!lifetime.signal.aborted) console.error("Agent observation failed", error);
    });
  return () => {
    lifetime.abort();
    removeAll();
  };
}
```

Call `contributeClient(client)` from `index.client.tsx`, or move its body into that entry. The `button` descriptor sets the icon, label, and behavior; Pimi owns the pressable, chrome, pending state, error reporting, and placement. `addComposerPill` returns a registration with `update()` and `remove()`. `remove()` is idempotent, and Pimi removes every pill when the plugin, client entrypoint, or host connection is torn down.

## Transform and render timeline items

Timeline transformers and renderers are client contributions. A transformer selects one built-in `AgentTimelineItem.type`, inspects the item, and returns zero or more versioned plugin items. `undefined` keeps the source item, `items` replaces it, `[]` removes it. A renderer draws one `kind` and `version` after validating `data` with its Zod schema.

```ts
client.addTimelineTransformer({
  id: "inline-thinking",
  query: { itemType: "reasoning" },
  transform: ({ item, phase }) => ({
    items: [
      { type: "plugin", kind: "inline-thinking", version: 1, data: { text: item.text, phase } },
    ],
  }),
});
client.addTimelineRenderer({
  kind: "inline-thinking",
  version: 1,
  schema: z.object({ text: z.string(), phase: z.enum(["streaming", "complete"]) }),
  Component: InlineThinking,
});
```

Transformers run while the render model is built, on fetched history and on every live update, so `phase` is `"streaming"` for a loading thought or running tool call. Identity comes from the source item, so a streaming item keeps its mounted component; set an output `id` when one source explodes into several items. Transformers must be synchronous and deterministic, `data` must be JSON, and a transformer that throws is logged and skipped. Render `<StreamedText text={text} phase={phase} />` from `@pimi/plugin/client/ui` for paced assistant text; use its `style` prop to customize text appearance. `plugin-examples/inline-thinking` replaces the thinking row with inline text; `plugin-examples/timeline-items` replaces a todo tool call with a task card.

## Append a timeline row from the daemon

A server handler can push a plugin-owned row into any agent timeline. The same renderer registration draws it.

```ts
server.handle(publishReview, async ({ agentId, verdict }, { pimi }) => {
  await pimi.agents.ref(agentId).timeline.append({
    type: "plugin",
    id: "review",
    kind: "review-result",
    version: 1,
    data: { verdict },
  });
  return {};
});
```

The daemon stamps `pluginId` from the plugin session, so only plugin code can call this. Re-appending with the same `id` replaces the earlier row live and on refetch, which is how a plugin updates a row. `data` must be JSON-compatible and stays intact; normal transport frame limits still apply. Rows live in the daemon's in-memory timeline and survive scroll, refetch, and reconnect, but not a daemon restart. A row whose plugin is missing renders an unavailable placeholder. Hosts advertise support through `server_info.features.pluginTimelineItems`.

## Contribute a theme

`addTheme` takes a small light or dark palette; Pimi expands it into the full token set. Every color is a hex string.

```ts
client.addTheme({
  id: "mocha",
  name: "Catppuccin Mocha",
  appearance: "dark",
  colors: {
    background: "#1e1e2e",
    foreground: "#cdd6f4",
    raised: "#313244",
    control: "#45475a",
    border: "#45475a",
    accent: "#cba6f7",
    mutedForeground: "#a6adc8",
    ring: "#6c7086",
  },
});
```

It appears under Settings → Appearance. A client that predates `addTheme` cannot evaluate the entry and reports `client.addTheme is not a function`; update the client. See `plugin-examples/catppuccin`.

## Hosts and trust

Plugins are installed per daemon and are trusted, unsandboxed code. Backend code can access files, processes, credentials, and network services on the daemon machine. Client contributions run inside the Pimi app. Do not install a plugin the user has not authorized or source code you have not inspected.

### Check the global switch before installing

Identify the target daemon and inspect its root `pluginsEnabled` value in `config.json`. For the local daemon, `pimi daemon status --json` reports its `home`; the file is `<home>/config.json`. Treat a missing field as `false`. Do not infer the global value from a plugin's `disabled` status, because an individual plugin can also be disabled.

If `pluginsEnabled` is already `true`, continue without asking the user to enable it.

If it is false or absent, stop and ask the user for explicit permission before editing or enabling anything. Include this warning in the request:

> Plugins are trusted, unsandboxed code. Backend plugin code can access your daemon machine, including files, processes, credentials, and network services. Client plugin code runs inside the Pimi app. May I enable plugins on this daemon?

Do not continue unless the user agrees. After permission:

1. Preserve the rest of `config.json` and set the root `pluginsEnabled` field to `true`.
2. Run `pimi reload --json` against that daemon.
3. Require `pluginsEnabled` in `appliedPaths`, or accept an empty `appliedPaths` only after re-reading the file and confirming the live plugin catalog is enabled.
4. Run `pimi plugin ls` and verify the intended plugin reaches `running` after installation.

If the user asks to disable the global switch, set `pluginsEnabled` to `false`, run `pimi reload --json`, and verify configured plugins report `disabled`.

Do not edit a local config when the target is a remote daemon. Perform the edit on the daemon machine, or ask the user to use **Settings → Plugins → Enable plugins**. `pimi reload --host <url>` reloads the remote daemon's own file but does not edit it.

When the same screen or sidebar item exists on several connected hosts, Pimi shows it once. The screen header has a host picker; a sidebar item uses the host of the screen on display, else the host last picked in one of the plugin's screens. The selected host owns the bundle, SDK calls, RPCs, and query cache. An offline selected host does not fall through to another host. Attachment sources stay scoped to the composer's host.

## Write a plugin overview

Put `OVERVIEW.md` beside `pimi-plugin.json` to explain the plugin in Pimi. Describe what it does, the setup it needs, the files or services it accesses, and its limits. Include the overview in the npm tarball or Git source when sharing the plugin.

## Typecheck and manage

When editing a plugin, typecheck its source before install or reload:

```bash
npm run typecheck
pimi plugin install /absolute/path/to/plugin
pimi plugin install /absolute/path/to/plugin --id another-runtime-id
pimi plugin install npm:@acme/pimi-review
pimi plugin install npm:@acme/pimi-review@1.2.0
pimi plugin install github:owner/repository
pimi plugin install github:owner/repository --ref main
pimi plugin install owner/slug
pimi plugin install registry.example.com/owner/slug
pimi plugin update my-plugin --check
pimi plugin update my-plugin --yes
pimi plugin update --all --check
pimi plugin update --all --yes
pimi plugin ls
pimi plugin reload my-plugin
pimi plugin logs my-plugin
pimi plugin disable my-plugin
pimi plugin enable my-plugin
pimi plugin remove my-plugin
```

`owner/slug` installs from the plugin registry and needs a default registry on the daemon; name the registry host when there is none. A registry install rejects `--ref`; use `github:owner/repository` to choose a revision.

`update` asks for confirmation and fails without a terminal. Run it with `--check` to see what would change, then with `--yes` to apply. Pass one plugin ID or `--all`, not both. `--ref <ref>` and `--version <version>` apply a specific Git or npm target to one plugin without asking.

For npm, ensure npm is on the daemon's `PATH`; use that host's registry configuration and credentials. Install selectors choose
content once; they do not pin updates. `install` and `add` are aliases. Follow the
[publishing guide](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/publishing.md) for Pimi's package contents and
preparation requirements; standard npm publishing commands apply.

Use `--host <url>` when managing a daemon other than the CLI default. A Git source that must install or generate something declares `build` in `pimi-plugin.json` as a list of argv arrays; Pimi runs them without a shell on install and update and keeps the old version if one fails. Plugin source edits require `pimi plugin reload`; config changes to the global switch require `pimi reload`. A failed plugin reload stays failed; inspect `pimi plugin ls` for the load error and `pimi plugin logs <id>` for subprocess output, fix the source, typecheck, and reload again. `remove` keeps local source directories and deletes managed Git/npm installations.

Do not restart the daemon to load source changes. Restarting it can kill the agent performing the work.

For an old mixed entry, follow the standalone [runtime-entry migration guide](https://github.com/1ikeadragon/pimi/blob/main/public-docs/plugins/migration.md) mechanically.

## Verify the outcome

After a change:

1. Run `npm run typecheck`.
2. Install or reload the exact runtime ID.
3. Run `pimi plugin ls` and require `running` with no error.
4. Confirm the contribution on the intended host. Open the Command Center with **⌘K** (macOS) or **Ctrl+K** (Windows/Linux). Type `/` in the composer for slash commands. For timeline work, run an agent turn that produces the source item and watch it while it streams, not only after it completes. For UI work, check a wide desktop window and a compact/mobile client, and switch theme to confirm text still uses `foreground` / `foregroundMuted`.
5. Exercise the changed action or RPC, including its error state.

Common failures:

- Missing sidebar item: wrong host, plugin not `running`, the item is hidden in Settings > Sidebar, or its component throws (a `SidebarRow` with an unknown Lucide name or unsafe SVG throws).
- Unavailable client module: client bundles can use only the host-provided modules listed above.
- RPC rejection: input or output failed its Zod schema, or the handler threw. Inspect `pimi plugin logs <id>` for handler output.
- Plugin exits or reload fails: inspect `pimi plugin ls` for status and `pimi plugin logs <id>` for initialization, cleanup, or crash output.
- Stale UI: source was edited without `pimi plugin reload <id>`.
- Timeline item shows "Plugin timeline item unavailable": no renderer registered for that `kind` and `version`, the renderer schema rejected `data`, or the plugin is not running on that host.
- Transformer has no effect: `query.itemType` does not match the source type, the transform returned `undefined`, or it threw and was skipped; check the app console for `[Plugins] Timeline transformer failed`.
- Slash command not offered: name collides with a built-in or another plugin, the context is `agent` on a draft, or the composer has attachments.
- Append rejected: the caller is not a plugin session, the item is not JSON-compatible, or the host does not support timeline items.
