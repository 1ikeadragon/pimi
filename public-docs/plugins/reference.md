---
title: Plugin reference
description: Local plugin files, client and server runtimes, platform limits, contributions, RPCs, lifecycle, hosts, and CLI commands.
nav: Reference
order: 49
category: Plugins
---

# Plugin reference

Start with the [plugin quickstart](/docs/plugins) to create your first plugin.

Migrating an existing plugin? Follow the standalone [runtime-entry migration guide](/docs/plugins/migration).

Local plugins are directory sources installed into one Pimi daemon. A plugin can contribute:

- React Native screens and sidebar header and footer items to Pimi clients;
- workspace and agent panels opened as workspace tabs;
- [file panels](#file-panels) for viewing or editing matching files;
- global, workspace, and agent actions in the Command Center;
- slash commands in the message composer;
- transformed and daemon-pushed agent timeline rows;
- light and dark themes in Settings → Appearance;
- schema-validated RPC handlers running beside the daemon;
- normal Pimi operations through the TypeScript SDK;
- searchable external resources in the message composer.

Plugin code is trusted and unsandboxed. Client surfaces run in the Pimi app. Backend contributions run in a subprocess with access to the daemon machine, including its files, processes, credentials, and network.

## Connected hosts

`usePimi().hosts` in a client surface and `context.pimi.hosts` in a server handler or lifecycle hook
use the same [SDK host API](/sdk/reference#clienthosts). They describe the selected daemon's saved
connections. Existing `useHosts()` and `getPimiClient(serverId)` keep describing app-known hosts.

```ts
const remote = await context.pimi.hosts.client("srv_build_box");
try {
  return await remote.workspaces.list();
} finally {
  await remote.dispose();
}
```

A returned API owns its observations. Teardown of the plugin API also disposes derived scopes.
Keep remote calls inside the handler or lifecycle scope that owns them. Calling B does not forward
B's plugin lifecycle hooks to A. Registrations created by a routed plugin retain a source qualified
by the authenticated link and originating plugin.

## Project files

`pimi plugin init /absolute/path/to/my-plugin` creates:

```text
my-plugin/
  pimi-plugin.json
  index.client.tsx
  index.server.ts
  client/greeting.tsx
  server/greeting.ts
  shared/greeting.ts
  package.json
  tsconfig.json
```

The required root manifest is `pimi-plugin.json`:

```json
{
  "id": "my-plugin",
  "description": "Reviews changes before merge",
  "requirements": { "pimi": ">=0.8.0" }
}
```

| Field          | Required | Behavior                                                                                                                                           |
| -------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Yes      | Default installation ID.                                                                                                                           |
| `name`         | No       | Non-empty display name for the registry, the website, your row in **Settings → Plugins**, and your settings header. Without it, Pimi shows the ID. |
| `icon`         | No       | Relative path to a PNG inside the plugin package.                                                                                                  |
| `media`        | No       | Array of image or video paths inside the package, or HTTPS URLs. An empty array is valid.                                                          |
| `description`  | No       | Non-empty summary shown below the plugin name in **Settings → Plugins**.                                                                           |
| `translations` | No       | Listing text in other languages, read by the registry and ignored by Pimi. See [other languages](/docs/plugins/publishing#other-languages).        |
| `requirements` | No       | Supported Pimi versions, described below.                                                                                                          |
| `build`        | No       | Preparation commands, described in the CLI reference.                                                                                              |

Paths are relative to `pimi-plugin.json`, use forward slashes, and cannot contain `..`
segments. Registry listings for visual plugins require an interface image even though `media` is
optional in the runtime manifest. See [icons and screenshots](/docs/plugins/publishing#icons-and-screenshots)
for accepted formats and listing requirements.
Pimi validates the references without opening local assets or fetching URLs.

Unknown top-level fields are ignored. Known fields still validate, and unknown keys inside
`requirements` are rejected so a misspelled constraint cannot silently skip a compatibility check.
Manifests using `name`, `icon`, or `media` require Pimi 0.11.0 or later; older daemons reject
these fields during installation.

### Requirements

`requirements.pimi` is required and accepts an npm semver range. A plugin without it fails to
load with an error that asks the author to add the range. Empty strings, invalid ranges, and
unknown manifest requirement keys are rejected.

| Range            | Compatible releases                                                          |
| ---------------- | ---------------------------------------------------------------------------- |
| `>=0.8.0`        | 0.8.0 and later releases, including prereleases and future breaking releases |
| `^0.8.0`         | 0.8.x releases, including prereleases                                        |
| `>=0.8.3 <0.9.0` | 0.8.3 through the last 0.8 patch, including prereleases                      |

Prerelease Pimi versions also satisfy a range their stable core (`major.minor.patch`) satisfies, so `0.8.0-beta.1` satisfies `>=0.8.0` but not `<0.8.0`.

A prerelease minimum such as `>=0.12.0-beta.4` therefore also admits `0.12.0-beta.3` through its stable core `0.12.0`. Use a different stable core when you need to exclude earlier builds of that core.

`pimi plugin init` writes `>=` followed by the current CLI version and pins the matching SDK
for typechecking. Raise the minimum when adopting a newer API. Add an upper bound when a later
release is incompatible; a minimum alone does not promise protection from future breaking changes.

The daemon checks its version before installing, running preparation commands, or loading a plugin,
and checks again on startup, enable, and reload. A rejected update keeps the installed revision.
Each connected app checks its own version before evaluating client code and shows incompatibility
in Settings → Plugins. A compatible daemon does not make an older app compatible. A plugin with no
client entry does not require the connected app to match.

For example: `Plugin "review" requires Pimi >=0.8.0. Your daemon is 0.7.2.` Use a compatible plugin
revision or update the named runtime. Releases before 0.8 do not understand this manifest field
and cannot show this new diagnostic.

### Runtime entries

| Entry              | Runtime              | Receives              | Required                                                                        |
| ------------------ | -------------------- | --------------------- | ------------------------------------------------------------------------------- |
| `index.client.tsx` | Pimi app, per client | `PluginClientContext` | When the plugin has any UI, callback, theme, or attachment source               |
| `index.server.ts`  | Daemon subprocess    | `PluginServerContext` | When the plugin contributes handlers, hooks, settings persistence, or providers |

At least one entry is required; both accept `.ts` or `.tsx`. A directory that still has only the
old `index.ts` fails to load and points at the [migration guide](/docs/plugins/migration).

Plugin, screen, sidebar-item, workspace-panel, Command Center item, attachment-source, and
slash-command IDs start with a lowercase letter and contain lowercase letters, numbers, or hyphens.

The generated `package.json` installs `@pimi/plugin` and the other host modules as development
dependencies for local typechecking and tests. Pimi supplies their runtime instances. Consumers do
not install them when adding the plugin.

Every other module lives in one of three directories. Nesting inside them is fine; a module at the
plugin root is a compile error.

| Directory | Compiled into      | Use it for                                                           |
| --------- | ------------------ | -------------------------------------------------------------------- |
| `client/` | App bundle only    | React, React Native, hooks, styles, surfaces, panels, and callbacks. |
| `server/` | Daemon bundle only | Node APIs, local resources, credentials, and RPC handlers.           |
| `shared/` | Both               | Zod RPC contracts and plain values imported by both runtimes.        |

## Runtime translations {#runtime-translations}

**Unreleased API.** Set `requirements.pimi` to the release that introduces these APIs before publishing your plugin. The [translation example](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/translations) uses `>=0.12.1` provisionally; the introducing release has not been assigned.

Ship JSON resources with your client bundle. English (`en`) is required; other keys use canonical language tags such as `zh-CN`. Resources contain nested objects with string leaves. Other languages may omit keys, which fall back to English. Unknown keys, malformed resources, noncanonical locale tags, and mismatched interpolation placeholders are rejected when defining translations.

```ts
// client/messages.ts
import { defineTranslations } from "@pimi/plugin/client";
import en from "./locales/en.json";
import zhCN from "./locales/zh-CN.json";

export const messages = defineTranslations({ resources: { en, "zh-CN": zhCN } });
```

Enable `resolveJsonModule` in your plugin's `tsconfig.json`. Pimi bundles these imports locally; no network loader runs. For example, the resource pair can contain:

`client/locales/en.json`:

```json
{
  "title": "Workspace notes",
  "add": "Add note",
  "notes_one": "{{count}} note",
  "notes_other": "{{count}} notes"
}
```

`client/locales/zh-CN.json`:

```json
{
  "title": "工作区笔记",
  "add": "添加笔记",
  "notes_other": "{{count}} 条笔记"
}
```

Call the plugin hook in React UI:

```tsx
import { useTranslation } from "@pimi/plugin/client";
import { Text } from "react-native";
import { messages } from "./messages";

function NoteCount({ count }: { count: number }) {
  const { t, locale } = useTranslation(messages);
  return <Text accessibilityLanguage={locale}>{t("notes", { count })}</Text>;
}
```

Use `messages.message(key, options?)` for persistent host-rendered labels:

```tsx
client.addScreen({
  id: "notes",
  title: messages.message("title"),
  Component: Notes,
});
```

`PluginText` is `string | PluginMessage`. Message references work in screen titles (including title functions), settings and sidebar titles, workspace and file panel titles, Command Center titles, slash-command descriptions and argument hints, button titles and labels, nested menu titles, attachment-source titles/picker titles/search placeholders, and theme names. Existing literal strings remain valid. Keep IDs, slash-command names, icons, URLs, and command search keywords stable.

Descriptor types keep their existing string defaults. When explicitly annotating translated descriptors, use the text parameter, for example `PluginScreenContribution<PluginText>`. Inline registrations infer this automatically.

For transient text in callbacks, call `client.i18n.t(messages, "add")`; it reads the app's current language at invocation. `client.i18n.locale` and the hook's `locale` report the resolved app language even when a message falls back to English. Do not store the result of `t` as a persistent registration label.

Keys come from English. Plural base keys such as `notes` require a numeric `count`; i18next selects the locale's `_zero`, `_one`, `_two`, `_few`, `_many`, or `_other` form. Use `{{name}}` for named interpolation and pass `{ name: value }`. JSON string values are widened by TypeScript, so interpolation names from imported JSON are checked at runtime; inline literal resources also infer required interpolation names. i18next formatting syntax such as `{{amount, number}}` uses the resolved language's `Intl` formatter.

An explicit app language wins over the device language; System follows the app's supported-locale resolution. Separate connected apps have independent languages. Changing language updates mounted UI and host labels without reloading the plugin, resetting component state, or replacing its RPC/query cache. Modal and popover content receives the same installation context on web and native.

Return language-neutral structured RPC data and translate its presentation in the client. Keep user drafts, agent output, raw daemon errors, logs, and terminal text unchanged. Manifest listing translations and `OVERVIEW.<locale>.md` are separate publication metadata; see [your listing page](publishing#your-listing-page).

## Runtime modules

Pimi builds each bundle from its matching entry. An import from `client/` into the daemon bundle,
from `server/` into the app bundle, or of a Node module anywhere in the app bundle is a compile
error. Server imports of React, React Native, or client SDK entries also fail. Shared code imports
only shared code: no Node, React, runtime-specific SDK entries, or runtime-specific types.

The SDK root (`@pimi/plugin`) contains shared data, schemas, and runtime-neutral helpers only.
Import client contexts and hooks from `/client`, server contexts and lifecycle contracts from
`/server`, and UI from `/client/ui`. These rules include type imports and transitive
dependencies. `/client/host` is private to the app host; plugins cannot import it.

### Client runtime

Pimi provides these modules to client code:

| Module                           | Use it for                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `@pimi/plugin`                   | Shared data, `defineRpc`, `defineTopic`, `defineSettings`, `defineAttachmentSource`, `RpcInput`, and `RpcOutput` |
| `@pimi/plugin/client/ui`         | Pimi UI components and UI hooks                                                                                  |
| `@pimi/plugin/client`            | Client contribution contexts, `usePimi`, `useRpc`, `useTopic`, `useSettings`, and data hooks                     |
| `@tanstack/react-query`          | Request state and caching                                                                                        |
| `react`                          | Components and hooks                                                                                             |
| `react/jsx-runtime`              | Compiled JSX                                                                                                     |
| `react-native`                   | Cross-platform UI                                                                                                |
| `react-native-svg`               | Drawing: `Svg`, `Rect`, `Path`, `Text`, and the rest of the package                                              |
| `react-native-reanimated`        | Animation                                                                                                        |
| `react-native-gesture-handler`   | Pan, pinch, and tap gestures                                                                                     |
| `react-native-safe-area-context` | Safe-area insets                                                                                                 |
| `zod`                            | Shared schemas                                                                                                   |

The host owns its paired React and renderer versions. The SDK's React peer range permits patch
versions for tooling and Node consumers; it does not change the app's pinned React version or
guarantee compatibility with another host's renderer.

These exact module specifiers use the host's runtime instances. A client bundle that requests another host module fails with `Module "<name>" is not available in plugin client code`.

Plugin bundles skip Pimi's Babel step, so a Reanimated worklet in a plugin does not compile. Use
`Gesture.Pan().runOnJS(true)` and the `useState`-driven style for gestures, as
`plugin-examples/repo-map` does. Do not import `lucide-react-native`, `react-native-unistyles`, or DOM libraries. Set contribution `icon` fields to a [Lucide icon name](https://lucide.dev/icons/), inline SVG, or a component; Pimi validates the icon and renders it. See [Icons](#icons).

### Cross-platform rules

Client code runs on iOS, Android, and in browsers through React Native Web. A component that works
in your browser and crashes on a phone is the most common plugin bug. The rules:

| Do                                                                         | Do not                                                                      |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `View`, `Text`, `Pressable`, `ScrollView`, `TextInput` from `react-native` | `<div>`, `<span>`, `<button>`, or any HTML element                          |
| `style` objects built from `theme.colors` and `layout.compact`             | `className`, CSS strings, or hardcoded colors                               |
| `onPress`                                                                  | `onClick`, `onMouseEnter`, or other DOM handlers                            |
| `Linking`, `Clipboard`-style React Native APIs                             | `window`, `document`, `localStorage`, `navigator`, `location` in components |

The scaffold's `tsconfig.json` omits the DOM library. Keep DOM globals out of cross-platform
components; do not add `/// <reference lib="dom" />` or `"DOM"` to `lib`.
`layout.platform` carries the same value as React Native's `Platform.OS` for rendering decisions.

### Play audio

Call `client.playAudio({ base64, mimeType }): Promise<void>` to play an audio file on the
current client (browser, Electron, iOS, or Android). Pass the base64 file returned by your
plugin RPC; no browser globals or platform checks are needed.

```ts
const audio = await client.rpc(renderSpeech, { text: "Your agent needs you" });
// renderSpeech returns { base64: string, mimeType: "audio/wav" }.
await client.playAudio(audio);
```

The promise resolves when playback finishes and rejects if the file is invalid, playback
fails, or the plugin unloads. Calls share Pimi's voice playback queue and play in order.
Unloading a plugin cancels its active and queued audio. Voice playback controls can also
interrupt that shared queue. Playback does not request microphone permission.

Use PCM WAV or MP3 for portable files. Other codecs depend on the client's decoder.
MIME parameters are accepted. Pass a complete audio file; raw PCM samples are not supported.
Browsers require user interaction before allowing sound; handle rejection and offer a
play button. The function plays on the device running the plugin client, not on the daemon,
and does not promise delivery while the app is suspended or closed.

### External links and workspace browsers

Use `ExternalLink` to open documentation outside Pimi:

```tsx
import { ExternalLink } from "@pimi/plugin/client/ui";

export function DocumentationLink() {
  return (
    <ExternalLink href="https://github.com/1ikeadragon/pimi/blob/main/README.md">
      Open documentation
    </ExternalLink>
  );
}
```

The component has accessible link semantics and uses the same opener as
`openExternalUrl(url: string): Promise<void>`:

```ts
import { openExternalUrl } from "@pimi/plugin/client";

export async function openDocumentation() {
  await openExternalUrl("https://github.com/1ikeadragon/pimi/blob/main/README.md");
}
```

Call the function directly from a user interaction so the browser permits a new tab.

| Platform      | External links                     | `navigation.openBrowser`                         |
| ------------- | ---------------------------------- | ------------------------------------------------ |
| Electron      | System browser                     | Available; creates a local workspace browser tab |
| Browser web   | New tab with `noopener,noreferrer` | `undefined`                                      |
| iOS / Android | OS URL handler                     | `undefined`                                      |

#### ExternalLink props

| Prop                            | Required | Behavior / default                                     |
| ------------------------------- | -------- | ------------------------------------------------------ |
| `href: string`                  | Yes      | Absolute HTTP(S) destination                           |
| `children: ReactNode`           | Yes      | Link text or inline React Native content               |
| `accessibilityLabel: string`    | No       | Overrides the accessible name derived from the content |
| `testID: string`                | No       | Test identifier; unset by default                      |
| `onError(error: unknown): void` | No       | Receives opening errors; defaults to logging them      |

#### Open a workspace browser

Use `navigation.openBrowser` from a surface or panel. Check availability before rendering
the action. This workspace panel chooses an external link on other platforms:

```tsx
import type { PluginWorkspacePanelProps } from "@pimi/plugin/client";
import { ExternalLink } from "@pimi/plugin/client/ui";
import { Pressable, Text } from "react-native";

export function DocumentationPanel({ navigation, workspaceId, theme }: PluginWorkspacePanelProps) {
  const openBrowser = navigation?.openBrowser;
  const url = "https://github.com/1ikeadragon/pimi/blob/main/README.md";

  if (!openBrowser) {
    return <ExternalLink href={url}>Open documentation</ExternalLink>;
  }

  return (
    <Pressable accessibilityRole="button" onPress={() => openBrowser({ url, workspaceId })}>
      <Text style={{ color: theme.colors.foreground }}>Open in workspace browser</Text>
    </Pressable>
  );
}
```

`navigation.openBrowser({ url, workspaceId, serverId? }): void` creates and focuses a new tab.
It never opens externally as an automatic fallback.

| Option                | Required | Behavior / default                                                |
| --------------------- | -------- | ----------------------------------------------------------------- |
| `url: string`         | Yes      | Absolute HTTP(S) destination                                      |
| `workspaceId: string` | Yes      | Workspace already present in the target host's app workspace list |
| `serverId: string`    | No       | Defaults to the surface or panel's selected host                  |

To target another host, pass its ID with that host's workspace ID:

```ts
openBrowser({ url, workspaceId: remoteWorkspaceId, serverId: remoteServerId });
```

`serverId` selects workspace ownership. The page runs on your local desktop, including
for remote workspaces; `localhost` URLs refer to that desktop.

#### Errors and refusal

| Condition                                                             | Result                                                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| External URL is malformed or uses a non-HTTP(S) scheme                | Ignored; `openExternalUrl` resolves without opening anything                   |
| OS opener fails                                                       | `openExternalUrl` rejects; `ExternalLink` calls `onError` or logs the error    |
| Browser blocks a new external tab                                     | Cannot be distinguished from a successful `noopener` open                      |
| In-app browser URL is malformed or uses a non-HTTP(S) scheme          | Throws `Only absolute HTTP(S) URLs are supported.` before creating a tab       |
| In-app browser workspace ID is empty                                  | Throws `workspaceId is required.` before creating a tab                        |
| Target host/workspace is unknown or its workspace list has not loaded | Throws `Workspace is unavailable on the requested host.` before creating a tab |

Use the [settings API](#settings-screens) for typed host-scoped persistence across clients.
Use `openSettings`, `openScreen`, and `openPanel` for your own registered contributions.

### Server runtime

Pimi provides `@pimi/plugin`, `@pimi/plugin/server`,
`@pimi/plugin/server/provider`, `@pimi/plugin/server/acp`, and `zod` to server code. Backend
contributions run in a daemon subprocess with Node access to the host machine. Keep filesystem,
process, credential, and other machine-local work under `server/`. A plugin without
`index.server.ts` starts no subprocess.

### Providers

Follow [Build a provider plugin](/docs/plugins/providers) for direct and ACP implementations,
session lifecycle, composer settings, timeline renderers, testing, and distribution.

Call `server.registerProvider()` with a `ProviderRegistration` from
`@pimi/plugin/server/provider`. Its connection accepts inputs with `send()` and emits complete state
snapshots through `onEvent()`. `send()` reports acceptance only; prompt disposition, turns,
configuration, persistence, permissions, and failures are events.

Use the single `session.prompt` input for messages, structured commands, steering, and command side
effects. Repeat `clientMessageId` on the live user timeline item and publish exactly one matching
`session.prompt_result`. Publish provider-created children as sessions with `parentSessionId`.

Provider settings are toggle/select descriptors that Pimi renders in the composer. Keep
provider-private options under `ProviderSessionConfig.providerOptions` on `session.open`.
This record includes configured defaults and per-agent overrides; validate and apply it in your
provider. See [Provider options](/docs/sdk/provider-options) for configuration and merge semantics.
Host tools arrive as MCP servers in the complete
session config.

Pimi refreshes an agent by closing its current provider session and opening it with current
configuration and persistence. Providers re-read external state during `session.open`.

Use `runAcpProvider()` from `@pimi/plugin/server/acp` to adapt a command-backed ACP. Add transformer
hooks only for a vendor's discovery, configuration, notification, or tool-call differences.

`ProviderRegistration.icon` is a file path relative to the plugin directory, such as `icon.svg`.
It must resolve inside that directory to a regular file that follows the
[SVG icon rules](#svg-rules). Pimi reads and validates the file when the plugin starts; the string
is never inline SVG or a URL.

### Usage sources

**Requires Pimi 0.11.** Register a source from your server entry with
`server.registerUsageSource()`. Import its contract and helpers from
`@pimi/plugin/server/usage`.

A source implements two calls:

```ts
interface UsageAccount {
  key: string;
  label?: string;
  harness?: string;
  input: JsonValue;
}

type UsageScope =
  | { kind: "global" }
  | { kind: "session"; provider: string; model?: string; env: Record<string, string> };

interface UsageSourceRegistration {
  id: string;
  label: string;
  icon?: string;
  input: ZodType;
  discover(scope: UsageScope): Promise<UsageAccount[]>;
  fetch(input: unknown): Promise<UsageReport>;
}

interface AvailableUsageReport {
  status: "available";
  planLabel?: string;
  windows: UsageWindow[];
  balances?: UsageBalance[];
  details?: UsageDetail[];
}

type UsageReport =
  | AvailableUsageReport
  | { status: "unavailable"; problem: UsageProblem; snapshot?: UsageSnapshot }
  | { status: "error"; error: string; snapshot?: UsageSnapshot };

type UsageProblem =
  | { kind: "expired"; expiresAt: string; refreshedBy?: string }
  | { kind: "rejected"; status: number; refreshedBy?: string }
  | { kind: "no_quota"; detail: string }
  | { kind: "login_unreadable"; detail: string };

interface UsageSnapshot {
  capturedAt: string; // ISO timestamp the numbers were recorded
  origin: string; // where they came from, e.g. "last Codex session"
  report: AvailableUsageReport;
}
```

Session discovery returns only the login that agent runs on. The agent popover uses only those
inputs; it never tries logins from global discovery or other agents. For any other provider,
return `[]`. Global discovery lists every account, including expired logins.

Resolve the session account from that session's launch environment. Return `[]` when no login exists.
Never scan default stores from session discovery or scan agents from global discovery. Discovery is a query, with no agent
lifecycle hooks. Closed agents have no session scope until resumed.

Inputs name credential stores; never put credentials in inputs or reports. Pimi validates each
input against your schema before calling `fetch()`. The same key in any scope is the same report;
fetches share a five-minute cache only when their ordered login inputs match. Each login fetch
has a 20-second deadline.

Built-in session routes:

| Source                 | Session                                       | Login store                                                                                    |
| ---------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Claude                 | `claude`                                      | `CLAUDE_CONFIG_DIR`, or the default; on macOS, the directory's Keychain entry takes precedence |
| Claude                 | `pi`, `omp` with `anthropic/…` model          | That harness's Anthropic login store                                                           |
| Codex                  | `codex`                                       | `CODEX_HOME/auth.json`, or the default                                                         |
| Codex                  | `pi`, `opencode`, `omp` with `openai/…` model | That harness's OpenAI login store                                                              |
| Cursor                 | `cursor`                                      | cursor-agent's `auth.json` for that session's `XDG_CONFIG_HOME`, `APPDATA`, or home directory  |
| Muse                   | `muse`                                        | That session's own Muse launch/config                                                          |
| Other built-in sources | Any                                           | No session discovery                                                                           |

Claude excludes Bedrock, Vertex, and foreign `ANTHROPIC_BASE_URL` sessions. Codex excludes sessions
with `OPENAI_BASE_URL` set. Cursor excludes sessions that authenticate with `CURSOR_API_KEY` or
`CURSOR_AUTH_TOKEN`, and macOS sessions that keep the login in the Keychain, the default unless
`AGENT_CLI_CREDENTIAL_STORE=file`.

Use a stable account key: 1–128 characters from `[A-Za-z0-9._-]`. It identifies the account or
organization whose quota is metered and survives token rotation. Never use a credential or raw
email as the key. Use `hashAccountKey()` for sensitive stable identities or a store locator when
account metadata is unavailable. Labels can name accounts without becoming their identity.

Return logins in preference order and set `harness` to the owning harness's display name, such as
Codex, OpenCode, Pi, or OMP. The daemon treats inputs as opaque and never derives labels from them.

The host-wide Usage modal groups logins with the same key into one account card and tries them
concurrently, preferring the discovery order when selecting a result. If any login returns
`available`, it shows usage with no errors. If all fail, it shows
every login's error on a separate line with its harness label and its own remedy.
Discovery failures are logged by the daemon and produce no card.

Window names must come from provider data: an explicit duration, a named API field such as
`five_hour` or `weekly`, or the provider's own period name. Response slots and reset countdowns
do not establish duration. When the provider omits it, use a neutral name such as “Rolling” or
“Primary limit” and explain the missing metadata next to the adapter.

For numeric durations, use `windowFromReportedDuration()` from
`@pimi/plugin/server/usage` (Pimi 0.11+). Pass the reported seconds or `null`, a neutral
`unknown` identity and name, and an optional stable quota `scope`. The helper derives the ID,
label, and short label together; it accepts no duration-label override. For named API periods,
use `windowFromUsedPct()` with names justified by that field.

A window ID identifies a quota scope and period, never its response position, utilization, or
reset instant. Scope model-specific quotas by the provider's stable feature ID, falling back to
the reported limit name when no ID exists. Preserve IDs across slot moves and display-name
changes. Do not alias an old ambiguous ID to a different period: saved pins match source and
window IDs across all accounts, so users must select the corrected window again.

`summary: true` selects source defaults until the user customizes pins. The app computes one
effective selection for cards, the sidebar, and toggles. The first edit snapshots those defaults;
an explicit empty selection stays empty.

Re-read the selected store in `fetch()` so the CLI's token rotations take effect. Never redeem
refresh tokens or write credential stores: refreshing elsewhere can invalidate the CLI's copy,
and rewriting parsed files can discard fields you do not model. If the store disappeared after
discovery, throw; the card shows the error until the next discovery removes it.

Use `unavailable(problem)` to explain why an existing login cannot supply quota. It requires a
problem; there is no zero-argument form. `expiresAt` is an ISO timestamp. A rejected login carries
the upstream HTTP status. `refreshedBy` is a CLI name, such as `claude`, `codex`, `opencode`, `omp`, or
`pi`. Pimi owns the remedy sentence. Do not put instructions or user-facing sentences in that
field. For `no_quota` and `login_unreadable`, `detail` is displayed verbatim. Use
`login_unreadable` for a login that exists but whose store cannot be read right now (a locked
keychain); return the account from discovery so the card stays and says why.

A failed report can carry a `snapshot`: numbers a local record took earlier, such as a CLI's own
rate-limit readings. The app shows them under the failure with `capturedAt` and `origin`, marked as
not live. Never return a snapshot as an `available` report.

```ts
import { z } from "zod";
import type { PluginServerContext } from "@pimi/plugin/server";
import { hashAccountKey, unavailable } from "@pimi/plugin/server/usage";
import { findLoginStores, readLogin, readQuota } from "./server/logins";

const input = z.object({ path: z.string() }).strict();

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "example-usage",
    label: "Example",
    icon: "icon.svg",
    input,
    discover: async () =>
      (await findLoginStores()).map((path) => ({
        key: hashAccountKey(path),
        input: { path },
      })),
    fetch: async (value) => {
      const { path } = input.parse(value);
      const login = await readLogin(path);
      if (login.expiresAt <= Date.now())
        return unavailable({
          kind: "expired",
          expiresAt: new Date(login.expiresAt).toISOString(),
          refreshedBy: "example",
        });
      return readQuota(login);
    },
  });
  return () => {};
}
```

Built-in Claude discovery prefers the macOS Keychain login and uses the Claude Code credential
file only when Keychain is empty. `CLAUDE_CONFIG_DIR` selects that file's directory. Fresh tokens
use the OAuth profile's account and organization IDs; expired or rejected profiles use a locator
hash. Codex prefers Codex CLI, OpenCode, Pi, then OMP and groups by the ChatGPT account ID from stored
metadata or JWT claims. Pi and OMP logins remain discoverable when expired. OMP requires
`node:sqlite`.

`usage.list_reports` discovers accounts when called without IDs. With IDs, it refreshes known
accounts without rediscovering identity. If a store switches accounts, the existing card shows the
new login's quota until the next discovery. Reports are cached for five minutes; `forceRefresh`
bypasses that cache. Entries carry `id`, `account.label`, and `fetchedAt`. Failed accounts also carry optional
`loginErrors` entries with `harness` and each login's failed `report`.

The source icon is a file path with the same rules as a provider icon.

## Entry point and cleanup

Each present entry default-exports one contribution function and returns cleanup. Client entries
receive `PluginClientContext`; server entries receive `PluginServerContext`. Client registration methods return idempotent removers, except header buttons and composer pills,
which return `{ update, remove }` handles. The entry cleanup runs before Pimi removes remaining registrations.

```ts
import type { PluginClientContext } from "@pimi/plugin/client";
import { Main } from "./client/main";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "My plugin", Component: Main });
  return () => {};
}
```

Cleanup can be async. Release timers, watchers, sockets, and other resources created by the plugin. Reload, disable, and removal dispose the affected installation. Stopping a server plugin also closes its daemon session and stops its subprocess. Client installations follow [Hosts and lifecycle](#hosts-and-lifecycle), including retention during a temporary disconnect.

## Lifecycle hooks

Register async handlers with `server.addHook(name, handler)`. See [Hooks](/docs/plugins/hooks) for names, payloads, ordering, errors, and complete examples.

## Change the app's UI {#extension-points}

A plugin can replace, wrap, or add to named places in Pimi's own interface. Each place is an
extension point. Pimi owns the data and state; the plugin owns how it looks. The ids and the props
each point receives are the `PluginComponentPoints`, `PluginSlots`, and `PluginMenus` types in
`@pimi/plugin/client`.

```tsx
export default function contribute(client: PluginClientContext) {
  // Replace: the user's chat messages become bubbles.
  client.overrideComponent("chat.userMessage", ({ message, Original }) =>
    message ? <Bubble text={message} /> : <Original />,
  );
  // Wrap: keep each workspace row, add something beside it.
  client.wrapComponent("sidebar.workspaceRow", ({ props, children }) => (
    <Row>
      {children}
      <Branch name={props.branch} />
    </Row>
  ));
  // Add: a row in the Settings sidebar.
  client.addToSlot("settings.sidebar", { id: "mine", Component: MySettingsRow });
  return () => {};
}
```

| Call                                           | Effect                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `overrideComponent(id, Component, options?)`   | Replaces the point. The component receives the point's props and `Original`.               |
| `wrapComponent(id, Wrapper, options?)`         | Wraps it. The wrapper receives `{ props, children, Original }` and renders `children`.     |
| `addToSlot(id, { id, order?, Component })`     | Appends UI at a slot, in `order` then plugin and item id.                                  |
| `addMenuItem({ menu, id, title, icon?, run })` | Adds an item to a core menu: `file-tree-row`, `sidebar-workspace-row`, or `workspace-tab`. |
| `unstable.overrideComponent(id, Component)`    | Reaches any extension point with Pimi's internal props. Unsupported; props change freely.  |

`Original` is the next layer in: another plugin's replacement, else Pimi's own component. Render it
to keep the original behavior. Pass a partial of the point's props to change what it receives, for
example `<Original markdown={edited} />` on `chat.assistantMessage`. A point honors the props it can
map back to Pimi's component, such as the text, status, and phase of a chat message, and ignores the
rest.

Two more places for `addToSlot` and `addMenuItem`:

- Slot `"home.top"`, context `{ serverId: string | null }`: renders at the top of the home screen
  (the new-chat screen). Use it for a status card that belongs to no workspace.
- Menu `"workspace-tab"`, context `{ serverId, workspaceId, tabId, kind }`: an item in the context
  menu of a workspace tab. It exists on desktop only; the phone has no tab menu.

Rules:

- **One replacement per point; every wrapper applies.** When several plugins replace one point, the
  highest `order` wins and ties go to the last plugin id alphabetically. Wrappers nest with the
  lowest `order` outermost. The losing plugins are listed on the Plugins page.
- **A layer that throws falls back.** Pimi puts each plugin layer in an error boundary. A throw
  renders the next layer in, ends at Pimi's own component, and shows the error on the Plugins page.
- **Overrides are app-wide.** Like themes, they apply to the whole app, not to one host's
  workspaces. If a plugin is installed on several hosts, one installation contributes: the host its
  screens last used, else the first host by id. Adding a remote host that has a UI plugin changes the
  UI everywhere, and the Plugins page marks plugins that do so.
- **Safe mode shows Pimi's own UI.** Turn it on from the Plugins page, or open the web or desktop
  renderer with `?safe=1`. Plugins keep running; every point renders Pimi's component.
- **Mind the cost.** Points on chat rows and sidebar rows render per row. Keep wrappers cheap and
  memoize what you compute.

### Host hooks

Every plugin component can call these from `@pimi/plugin/client`: screens, settings, panels,
overrides, and slots.

| Hook                                                                         | Returns                                                                                                 |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `useWorkspaces(serverId?)`                                                   | Workspace snapshots of a host (the plugin's host by default)                                            |
| `useAgents({ serverId?, workspaceId? })`                                     | Agent snapshots                                                                                         |
| `useProjects(serverId?)`                                                     | Projects that have a workspace                                                                          |
| `useActiveContext()`                                                         | `{ serverId, workspaceId, agentId, pathname }` of the route                                             |
| `useAgentTimeline(agentId, { tail? })`                                       | The newest rows of an agent's chat, read-only                                                           |
| `useCheckoutStatus(cwd)`, `useCheckoutDiff(cwd, compare)`, `useCommits(cwd)` | Git state as `{ status, data, error, refetch }`                                                         |
| `useTheme()`                                                                 | Every color, spacing, radius, font size, and family                                                     |
| `useLayout()`                                                                | `{ compact, platform, isElectron, window }`                                                             |
| `useNavigation()`                                                            | `openWorkspace`, `openAgent`, `openFile`, `openDiff`, `openScreen`, `openSettings`, `openPanel`, `back` |
| `useClientStorage()`                                                         | Per-plugin, per-device JSON storage: `get`, `set`, `delete`, `keys`                                     |

`client.navigation` and `client.storage` expose the same objects outside components.
`PluginHostProps.theme` is the same full `PluginTheme` that `useTheme()` returns.

`useActiveContext().agentId` is set on agent routes only; an agent open as a workspace tab does not
set it.

### Repository data

`PimiApi`, which every plugin holds as `pimi`, has `files`, `git`, and `search` namespaces. They take
the workspace directory (`workspace.directory`) as `cwd`.

```ts
const status = await pimi.git.status(cwd);
const entries = await pimi.files.list(cwd, "src");
const file = await pimi.files.read(cwd, "src/index.ts");
```

`plugin-examples/repo-map` builds a whole-repository treemap from these pieces.

### Server storage

`server.storage` is JSON key-value storage private to the plugin: `get`, `set`, `delete`, and
`keys(prefix?)`. `server.dataDirectory` is the plugin's own directory for files. Both live under
`$PIMI_HOME/plugin-data/<pluginId>/` on the daemon host and are deleted when the plugin is removed.

### Time series

`server.timeSeries(name, { retentionDays? })` keeps numbers over time, for a chart. It is
append-only: `append(point, at?)` takes an object of numbers, strings, booleans, or `null` and an
epoch-millisecond time (default now); `range({ from?, to?, limit? })` returns `{ t, v }` samples,
oldest first, and `limit` keeps the newest N; `clear()` deletes the series. `retentionDays`
defaults to 30; Pimi drops whole UTC days older than that on the first append of each day.

```ts
const loss = server.timeSeries<{ loss: number }>("loss");
await loss.append({ loss: 0.42 });
const samples = await loss.range({ from: Date.now() - 3_600_000, limit: 500 });
```

The points are files under `dataDirectory`, so they survive a daemon restart and go away when the
plugin is removed. It suits about one point per second or slower; it is not a database.

### Notifications

`server.notifications.send({ id, title, body, open? })` shows an OS notification on the desktop
when Pimi is not focused, and a push on a paired Android phone.

| Field   | Rule                                                                                                     |
| ------- | -------------------------------------------------------------------------------------------------------- |
| `id`    | Stable per event, `/^[\w-]{1,128}$/`. Sending the same `id` again replaces the earlier notification.     |
| `title` | At most 80 characters.                                                                                   |
| `body`  | At most 240 characters.                                                                                  |
| `open`  | `{ screenId, params? }`: the plugin screen a tap opens. The serialized object is at most 512 characters. |

`send` rejects when Pimi refuses it. The daemon allows one notification per 5 seconds per plugin
with a burst of 5, so notify on a change of state, not on every poll.

- **Phone push is Android only**, and needs a relay that supports plugin push. A self-hosted relay
  must be updated. iOS gets a local notification while the app is connected and nothing when it is
  closed.
- **The push service sees `pluginId`, `screenId`, and `params` in clear.** Put ids in `params`,
  never secrets or text.
- **A plugin push carries no plaintext title.** A device with a push key gets the sealed title
  and body; a device without one gets a generic line ("A plugin has an update.").

### Secrets

`server.secrets.get(name)` returns a Vault secret the user granted to this plugin.

```ts
const token = await server.secrets.get("RUNS_API_KEY");
if (token === undefined) throw new Error('Grant "RUNS_API_KEY" to this plugin on the Plugins page');
```

It resolves `undefined` when the name is not granted or does not exist, and rejects when the Vault
is locked or disabled. The user grants names in **Settings > Plugins > Vault secrets**, a row on
the plugin; a secret must be granted there before `get` returns it. The grant is a consent record
kept in daemon config, not a security boundary: code running as the same OS user can edit it (see
the [Vault doc](../../docs/vault.md)). Pimi redacts granted values from the plugin's logs, but do
not log, store, or publish a token yourself.

### Always-on agent tools

`server.registerAgentTool(tool)` attaches a `defineAgentTool` tool to every agent opened while the
plugin runs, with no `agent.open.before` hook. Agents see it in their tool list by name, like a
built-in tool.

```ts
server.registerAgentTool(
  defineAgentTool({
    name: "run_monitor_status",
    description: "Report the state of the watched run.",
    input: z.object({}),
    execute: () => ({ text: "finished" }),
  }),
);
```

An agent that was opened before the plugin loaded does not get the tool until it is reopened. To
attach a tool to selected agents only, return it from the hook instead (see
[hooks](hooks.md)).

## Screens and sidebar items

A screen is a full page of plugin UI. A sidebar item is a component Pimi renders in the sidebar
header or footer; it decides what a press does. Register the screen, then an item that opens it:

`client/main.tsx`:

```tsx
import type { PluginScreenProps } from "@pimi/plugin/client";
import { useMemo } from "react";
import { Text, View } from "react-native";

export function Main({ theme, host, layout }: PluginScreenProps) {
  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        padding: layout.compact ? 16 : 24,
        backgroundColor: theme.colors.surface0,
      },
      title: { color: theme.colors.foreground },
      detail: { color: theme.colors.foregroundMuted },
    }),
    [theme, layout.compact],
  );
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{host.label}</Text>
      <Text style={styles.detail}>{layout.platform}</Text>
    </View>
  );
}
```

`index.client.tsx`:

```tsx
import type { PluginClientContext, PluginSidebarItemProps } from "@pimi/plugin/client";
import { SidebarRow } from "@pimi/plugin/client/ui";
import { Main } from "./client/main";

function MainItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Blocks"
      active={currentScreen?.screenId === "main"}
      onPress={() => openScreen({ screenId: "main" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "My plugin", Component: Main });
  client.addSidebarHeaderItem({ id: "main", title: "My plugin", Component: MainItem });
  return () => {};
}
```

`PluginScreenProps` contains:

| Field        | Meaning                                                                                                                                                                                                                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme`      | Typed `PluginTheme` color tokens for the active Pimi theme.                                                                                                                                                                                                                                                                       |
| `host`       | Selected host `id` and display `label`.                                                                                                                                                                                                                                                                                           |
| `layout`     | `compact` and the `ios`, `android`, or `web` platform.                                                                                                                                                                                                                                                                            |
| `params`     | The params the screen was opened with, as string keys and values. `{}` when none.                                                                                                                                                                                                                                                 |
| `navigation` | Optional client navigation. `openAgent({ agentId, serverId? })` and `openWorkspace({ workspaceId, serverId? })` open targets on `serverId`, or on the selected host when omitted. `openBrowser({ url, workspaceId, serverId? })` is available only on Electron; see [links and browsers](#external-links-and-workspace-browsers). |

Pimi owns the route, header, close action, host picker, error boundary, and query client. The plugin owns the screen body.

`addScreen({ id, title, Component })` registers a screen. `title` is the screen header's title: a
[display text](#runtime-translations), or a function that takes the screen's params and returns
display text. The function runs again when params or language change. Invalid or empty literal
titles are rejected. A title function that throws or resolves to an empty string shows the screen
ID instead; the screen still renders.

`openScreen({ screenId, params })` opens a screen with params, such as the bot a bot screen shows.
Params live in the screen's URL query, so a reload, back and forward, and a link to the screen keep
them. Any string key works; values must be strings, and anything else throws. Opening the same
screen with other params shows the new params.

### Sidebar items

`addSidebarHeaderItem` adds a row to the list at the top of the sidebar. `addSidebarFooterItem`
adds a row to the footer, between **Add project** and the footer's icon row. The icon row is fixed;
plugins can't add to it. Both take `{ id, title, Component }`. `title` labels the item in
Settings > Appearance, where users reorder and hide items, and is the default label and accessibility
label of `SidebarRow`. Settings shows a generic plugin icon for these items.

With the plugin on several hosts, an item renders from the host of the screen the app shows. Off a
host's screens, it uses the host last picked in one of the plugin's screens or last opened from one
of its items, else the first host.

`Component` receives `PluginSidebarItemProps`:

| Field                     | Meaning                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `theme`, `host`, `layout` | As in `PluginScreenProps`.                                                                    |
| `currentScreen`           | `{ screenId, params }` of this plugin's screen open on the item's host, or `null`.            |
| `openScreen(input)`       | Opens one of this plugin's screens: `{ screenId, params? }`. Unknown screen IDs throw.        |
| `openPopover(Content)`    | Opens `Content` anchored to the pressed row on wide layouts and as a bottom sheet on compact. |

`Content` receives `theme`, `host`, `layout`, `close()`, and `openScreen(input)`. Opening a screen
closes the popover.

Render the item with the sidebar kit from `@pimi/plugin/client/ui`:

| Component          | Props and behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SidebarRow`       | Required `onPress`; optional `icon` (any [icon](#icons) form), `label`, `active`, `trailing`, `badge`, `status`, `id`. A full-width row. `trailing` renders beside the row's pressable, so a button in it presses on its own; a press elsewhere in it presses the row. `badge` is a count or short text at the right edge and is ignored when `trailing` is set. `status` is a colored dot beside the icon: `"neutral"`, `"positive"`, `"negative"`, or `"warning"`. `id` tells rows of one item apart in test IDs. |
| `SidebarSeparator` | No props. The sidebar's separator line, between groups of rows.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

```tsx
<SidebarRow
  icon="Activity"
  badge={running}
  status={failed ? "negative" : "positive"}
  onPress={open}
/>
```

Read live values with `useTopic` inside the item, so the badge updates without polling.

A popover anchors to the row that was pressed, whether the press landed on the row or on its
`trailing` content, so a per-row "More" button opens its popover next to its own row.

```tsx
import type { PluginSidebarItemProps, PluginPopoverProps } from "@pimi/plugin/client";
import { SidebarRow } from "@pimi/plugin/client/ui";
import { Pressable, Text } from "react-native";

function SyncDetails({ theme, close, openScreen }: PluginPopoverProps) {
  return (
    <Pressable onPress={() => openScreen({ screenId: "sync" })}>
      <Text style={{ color: theme.colors.foreground }}>Open sync history</Text>
    </Pressable>
  );
}

function SyncItem({ openPopover }: PluginSidebarItemProps) {
  return <SidebarRow icon="RefreshCw" onPress={() => openPopover(SyncDetails)} />;
}

client.addSidebarFooterItem({ id: "sync", title: "Sync", Component: SyncItem });
```

An item that throws renders nothing; the rest of the sidebar keeps working.

#### Several rows in one item

An item's `Component` may return a fragment, an array, or `null`, so one item can render a list
that changes at runtime. Settings lists the item once, and it moves and hides as one block. This
item shows a row per bot and opens the bot's screen with its ID as a param:

```tsx
import type {
  PluginClientContext,
  PluginScreenProps,
  PluginSidebarItemProps,
} from "@pimi/plugin/client";
import { SidebarRow, SidebarSeparator } from "@pimi/plugin/client/ui";
import { Text } from "react-native";
import { botName, useBots } from "./client/bots";

function BotScreen({ theme, params }: PluginScreenProps) {
  return <Text style={{ color: theme.colors.foreground }}>Bot {params.botId}</Text>;
}

function BotsItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const bots = useBots();
  const openBotId = currentScreen?.screenId === "bot" ? currentScreen.params.botId : null;
  return (
    <>
      <SidebarSeparator />
      {bots.map((bot) => (
        <SidebarRow
          key={bot.id}
          id={bot.id}
          icon="Bot"
          label={bot.name}
          active={bot.id === openBotId}
          onPress={() => openScreen({ screenId: "bot", params: { botId: bot.id } })}
        />
      ))}
    </>
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({
    id: "bot",
    title: (params) => botName(params.botId) ?? "Bot",
    Component: BotScreen,
  });
  client.addSidebarHeaderItem({ id: "bots", title: "Bots", Component: BotsItem });
  return () => {};
}
```

#### Add and remove items at runtime

`addSidebarHeaderItem` and `addSidebarFooterItem` work after the entry returns. Each returns a
remover; the item appears and disappears without a reload:

```tsx
let removeAlerts: (() => void) | null = null;

function showAlerts(client: PluginClientContext) {
  removeAlerts ??= client.addSidebarFooterItem({
    id: "alerts",
    title: "Alerts",
    Component: AlertsItem,
  });
}

function hideAlerts() {
  removeAlerts?.();
  removeAlerts = null;
}
```

## Host UI

Import Pimi-owned UI from `@pimi/plugin/client/ui` in client code. This example
opens a controlled modal, renders a host icon, and confirms the action with a toast:

```tsx
import type { PluginSurfaceProps } from "@pimi/plugin/client";
import { Icon, Modal, useToast } from "@pimi/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

export function IssueActions({ theme }: PluginSurfaceProps) {
  const [open, setOpen] = useState(false);
  const toast = useToast();

  function saveIssue() {
    toast.show("Issue saved", { variant: "success" });
    setOpen(false);
  }

  return (
    <View>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="Pencil" size={18} color={theme.colors.foreground} />
          <Text style={{ color: theme.colors.foreground }}>Edit issue</Text>
        </View>
      </Pressable>

      <Modal
        title="Edit issue"
        icon={<Icon name="Pencil" size={18} color={theme.colors.foreground} />}
        open={open}
        onOpenChange={setOpen}
      >
        <Modal.Content>
          <Pressable accessibilityRole="button" onPress={saveIssue}>
            <Text style={{ color: theme.colors.foreground }}>Save</Text>
          </Pressable>
        </Modal.Content>
      </Modal>
    </View>
  );
}
```

### Cards, badges, and charts

These components draw the same visuals as Pimi's own chat blocks, in the app theme. They need no
dependencies. `Tone` is `"neutral" | "positive" | "negative" | "warning"`.

| Component     | Props                                                                                                                                                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Card`        | `title?`, `subtitle?`, `children`, `testID?`. A titled surface.                                                                                                                                                                                      |
| `Badge`       | `label`, `tone?`. A small status pill.                                                                                                                                                                                                               |
| `ProgressBar` | `label`, `value`, `max?` (default 1, so `value` is a fraction), `tone?`.                                                                                                                                                                             |
| `Sparkline`   | `values` (numbers), `width?`, `height?`, `tone?`. A small trend line with no axes.                                                                                                                                                                   |
| `MetricCard`  | `label`, `value` (string), `delta?`, `hint?`, `tone?`, `trend?` (numbers drawn as a sparkline).                                                                                                                                                      |
| `LineChart`   | `series: [{ name, points: [{ x, y }] }]`, `x?` (`"time"` reads x as epoch ms, `"count"` draws whole-number ticks; default `"linear"`), `xTitle?`, `yTitle?`, `height?`. One line per series.                                                         |
| `FlowGraph`   | `nodes: [{ id, label, detail?, lane?, tone? }]`, `edges: [{ from, to, label? }]`, `direction?` (`"down"` or `"right"`, default `"down"`), `lanes?: [{ id, label }]`, `selectedId?`, `onSelect?(id)`. A node graph; pressing a node calls `onSelect`. |
| `DataTable`   | `columns: [{ label, align? }]`, `rows: [{ key, cells }]`, `selectedKey?`, `onRowPress?(key)`. Sort by pressing a heading.                                                                                                                            |
| `Chart`       | `spec` (a Vega-Lite object), `fallback?`. Draws any self-contained Vega-Lite spec.                                                                                                                                                                   |

```tsx
import { LineChart, MetricCard } from "@pimi/plugin/client/ui";

const series = useMemo(() => [{ name: "loss", points }], [points]);
return (
  <>
    <MetricCard label="Loss" value="0.42" delta="-0.03" tone="positive" trend={recent} />
    <LineChart series={series} x="time" yTitle="Loss" height={220} />
  </>
);
```

`Chart` takes Vega-Lite only, and the spec must carry its own data: no `url` or `href`. When the
spec is invalid or fails to render, Pimi draws `fallback` instead. Keep `spec` and `series`
referentially stable with `useMemo`: a chart redraws when the object changes, so a new object on
every render redraws on every render. Colors come from the theme; do not set them in a spec.

### Markdown

Import `Markdown` from `@pimi/plugin/client/ui` to render a string with Pimi's
Markdown presentation on web, iOS, and Android:

```tsx
import { Markdown } from "@pimi/plugin/client/ui";

<Markdown>{"## Review\n\nThe checks **passed**."}</Markdown>;
```

`children` is the only prop and must be a string. Updating it renders the new content
immediately; an empty string renders nothing. The host supplies theme, text selection,
code blocks, tables, diagrams, and link handling. Workspace file links and images use
workspace context when the containing surface supplies it.

The component adds no page padding or scroll container. Use a surrounding layout or
scroll view when needed. Fetching content and showing loading or error states belong
to your plugin.

### Modal

`Modal` uses a bottom sheet on compact layouts and a centered dialog otherwise. The plugin owns
the `open` state.

| Prop           | Type                      | Required | Behavior                                     |
| -------------- | ------------------------- | -------- | -------------------------------------------- |
| `title`        | `string`                  | Yes      | Labels the modal and its visible header.     |
| `icon`         | `ReactNode`               | No       | Renders before the title in the header.      |
| `open`         | `boolean`                 | Yes      | Shows the modal content when `true`.         |
| `onOpenChange` | `(open: boolean) => void` | Yes      | Receives `false` when the user dismisses it. |
| `children`     | `ReactNode`               | Yes      | Contains `Modal.Content`.                    |

`Modal.Content` owns the body below the host-rendered header:

| Prop                    | Type                   | Default            | Behavior                                                                          |
| ----------------------- | ---------------------- | ------------------ | --------------------------------------------------------------------------------- |
| `children`              | `ReactNode`            | Required           | Body content below the header.                                                    |
| `style`                 | `StyleProp<ViewStyle>` | —                  | Styles the full body viewport, including empty space. Use for backgrounds.        |
| `contentContainerStyle` | `StyleProp<ViewStyle>` | Padding 24, gap 16 | Overrides the content layout. Set `padding: 0, gap: 0` for edge-to-edge rows.     |
| `scrollable`            | `boolean`              | `true`             | The host scrolls the body. Set `false` for a bounded body with your own scroller. |

A plain `Modal.Content` is already padded and scrollable. Avoid adding a second padded wrapper
unless you want another inset. Body styles leave the host header, drag handle, and dismissal controls
intact. The host reserves bottom safe-area space on compact native layouts; setting content padding
to zero removes the decorative inset, not that space. Keyboard clearance is handled separately.

With `scrollable={false}`, the body fills the available sheet height, and the centered dialog uses
85% of the available height. Use `flex: 1, minHeight: 0` on your list. Default scrolling dialogs stay
content-sized on wide layouts. Presentation follows window size, including narrow desktop windows
and wide tablets.

The close button, backdrop, platform back action, web Escape key, and compact sheet gesture dismiss
the modal. Dismissal calls `onOpenChange(false)`; the plugin must update `open` to close it.

Modal children keep the plugin runtime context. `usePimi`, `useRpc`, `useWorkspace`, and
`useAgent` work inside them.

### Scrolling

Import `ScrollView` and `FlatList` from `@pimi/plugin/client/ui` when content can appear in a
Pimi modal. They accept React Native props and refs and integrate with the sheet's gestures. Outside
a sheet they use ordinary React Native scrolling. Do not import bottom-sheet libraries directly.

Use one vertical scroll owner: either the default modal body, or your own list with
`scrollable={false}`. A fixed-height vertical list nested inside the default scrolling body can compete
with the sheet for gestures on Android. Horizontal scrolling can coexist with the host's vertical body.

Both the default body and SDK lists share native sheet gestures: drag up to expand before scrolling;
drag down at the top of the list to collapse or dismiss. `scrollable={false}` removes the host's scroll
container without changing these gestures. Expand the sheet before using list methods such as
`scrollToEnd`; the sheet locks list offsets below its largest height.

```tsx
import { FlatList, Modal } from "@pimi/plugin/client/ui";
import { Text } from "react-native";

// Inside your controlled Modal:
<Modal.Content
  scrollable={false}
  style={{ backgroundColor: theme.colors.surface1 }}
  contentContainerStyle={{ padding: 0, gap: 0 }}
>
  <FlatList
    style={{ flex: 1, minHeight: 0 }}
    data={items}
    keyExtractor={(item) => item.id}
    renderItem={({ item }) => (
      <Text style={{ padding: 16, color: theme.colors.foreground }}>{item.title}</Text>
    )}
  />
</Modal.Content>;
```

For horizontal tabs, place `<ScrollView horizontal style={{ flexGrow: 0 }}>…</ScrollView>` inside the
default `Modal.Content`. Keep the content's vertical scrolling on the host.

### Copy and paste

`copyText(text): Promise<void>` writes to the clipboard on the device running the app. Call it from a
user action and await it before reporting success. It rejects if the platform denies copying or the
clipboard is unavailable; browser permissions and secure-context requirements still apply.

```tsx
import { copyText, useToast } from "@pimi/plugin/client/ui";

// Inside your component:
const toast = useToast();
async function copyResult() {
  try {
    await copyText(result);
    toast.show("Copied", { variant: "success" });
  } catch {
    toast.error("Could not copy. Select the text and use Copy.");
  }
}
```

Programmatic copying and native text selection are separate interactions. Use `<Text selectable>`
for long-press selection and OS Copy. Import `TextInput` from `@pimi/plugin/client/ui` for modal forms. It accepts React Native
input props and refs, supports OS Paste, and registers focus with the native sheet so the keyboard
can raise the form. Outside a sheet it uses the ordinary input. A plain React Native input supports
Paste too, but does not register focus with the sheet; the keyboard can cover it. No clipboard read
API is needed for OS Paste. Avoid DOM clipboard code in native plugins and the deprecated
`Clipboard` export from `react-native`.

The runnable [modal UI example](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/modal-ui)
contains a padded form, full-width rows, a virtualized list, horizontal tabs, and a copy/paste input.

### Toasts

`useToast()` returns two methods:

| Method                    | Behavior                                                    |
| ------------------------- | ----------------------------------------------------------- |
| `show(message, options?)` | Shows a toast for 2,200 ms unless `durationMs` is supplied. |
| `error(message)`          | Shows an error toast for 3,200 ms.                          |

`show` accepts these options:

| Option       | Type                                                       | Default     |
| ------------ | ---------------------------------------------------------- | ----------- |
| `variant`    | `"default" \| "info" \| "success" \| "warning" \| "error"` | `"default"` |
| `durationMs` | `number`                                                   | `2200`      |

Showing another toast replaces the currently visible toast. An empty message is ignored.

### Icons

Every contribution `icon` field takes one of three forms, typed `PluginIcon` in
`@pimi/plugin/client`:

| Form        | Example                     | Use it for                                          |
| ----------- | --------------------------- | --------------------------------------------------- |
| Lucide name | `icon: "Scan"`              | Any [Lucide icon](https://lucide.dev/icons/).       |
| Inline SVG  | `icon: { svg: reviewIcon }` | A brand mark or an icon Lucide does not have.       |
| Component   | `icon: ReviewBadge`         | An icon that changes with state, such as a counter. |

Attachment sources take a Lucide name or inline SVG (`PluginSerializableIcon`), because each
attached item stores its source's icon.

Pimi validates the icon when the contribution registers. An unknown Lucide name or an SVG that
breaks a rule fails the plugin with the reason:

```text
Workspace panel review has an invalid icon: script elements are not allowed
```

Pimi draws inline SVG at the surface's icon size and passes the surface's icon color as
`currentColor`. Paint with `currentColor` to follow the theme; fixed fills keep their colors.

A component receives `PluginIconProps`, `{ size, color }`, and renders within that size. Header
buttons and composer pills pass [`PluginButtonIconProps`](#custom-icons-and-popover-content).

#### SVG rules

Inline SVG, provider icons, and usage-source icons follow the same rules:

- One `<svg>` document, no larger than 64 KiB.
- No `<script>`, `<style>`, or `<foreignObject>` elements.
- No event-handler attributes such as `onclick`, and no `javascript:` URLs.
- `href` and `xlink:href` point only at fragments in the same document, such as `#mark`.

#### Ship SVG markup

Keep the markup in a client module:

```ts
// client/icons.ts
export const reviewIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <path d="M4 4h16v16H4z" />
</svg>`;
```

Or put an `.svg` file in `client/` and import it. The plugin compiler bundles the file's markup as a
string. Declare the module once so TypeScript accepts the import:

```ts
// client/svg.d.ts
declare module "*.svg" {
  const markup: string;
  export default markup;
}
```

```ts
// index.client.tsx
import reviewIcon from "./client/review.svg";

client.addWorkspacePanel({ id: "review", title: "Review", icon: { svg: reviewIcon } /* … */ });
```

#### Render an icon

`Icon` from `@pimi/plugin/client/ui` draws an icon in your own UI. Plugin bundles do
not import `lucide-react-native`; use `Icon` for Lucide icons. `react-native-svg` is importable
for your own drawing (see [Client runtime](#client-runtime)).

| Prop    | Type         | Required         | Behavior                                                     |
| ------- | ------------ | ---------------- | ------------------------------------------------------------ |
| `name`  | `string`     | `name` or `icon` | Lucide icon name.                                            |
| `icon`  | `PluginIcon` | `name` or `icon` | Any icon form above.                                         |
| `size`  | `number`     | No               | Icon width and height. Defaults to 24.                       |
| `color` | `string`     | No               | Icon color and SVG `currentColor`. Use a plugin theme token. |

An unknown name or an SVG that breaks a rule renders nothing.

## Timeline items

A plugin can replace an agent timeline entry with its own data and React Native renderer. Both
registrations are client contributions. Pimi applies the transformer while building the render
model, including every live streaming update.

```tsx
import type { PluginClientContext, PluginTimelineItemProps } from "@pimi/plugin/client";
import { Text } from "react-native";
import { z } from "zod";

const schema = z.object({ label: z.string() });

function Card({ item, theme }: PluginTimelineItemProps<z.output<typeof schema>>) {
  return <Text style={{ color: theme.colors.foreground }}>{item.data.label}</Text>;
}

export default function contribute(client: PluginClientContext) {
  client.addTimelineTransformer({
    id: "command-card",
    query: { itemType: "tool_call" },
    transform({ item, phase }) {
      return {
        items: [
          {
            type: "plugin",
            kind: "command-card",
            version: 1,
            data: { label: item.name, phase },
          },
        ],
      };
    },
  });
  client.addTimelineRenderer({
    kind: "command-card",
    version: 1,
    schema,
    Component: Card,
  });
  return () => {};
}
```

`query.itemType` is the stable, coarse selector. Inspect the selected item inside `transform` for
provider- or tool-specific recognition. Returning `undefined` keeps the original entry. Returning
`items` replaces it; an empty array removes it. Item `data` must be JSON-compatible. The `phase`
input is `"streaming"` for the live assistant message, running tool calls, and loading reasoning;
it is `"complete"` for committed or fetched messages and finished tools or reasoning.
Assistant and reasoning callbacks receive the full accumulated text on each update, including
paragraph separators. Pimi invokes transformers before splitting native Markdown or grouping
tools in Overview. A claimed assistant message remains one source item throughout streaming;
return `undefined` until recognizable if the first text is insufficient to identify it.
Each replacement may set an optional plugin-local `id`; otherwise Pimi uses its index within that
source item's output.

Renderers receive `agentId`, `item`, `timestamp`, `theme`, `host`, and `layout`. Pimi validates
`item.data` with the registered schema before rendering. Keep transformers synchronous and
deterministic. Pimi memoizes results by source-item reference and derives replacement identity from
the source row, so updates to one streaming item do not remount its renderer. Render `<StreamedText text={item.data.text} phase={item.data.phase} />` from
`@pimi/plugin/client/ui` for plain text paced like Pimi's assistant rows. It accepts React Native
`Text` props (including `style`) and supplies assistant typography and foreground color by default.
Completion displays the full text immediately; the host owns pacing while streaming. Requires Pimi 0.13 or later.

Chat find (Ctrl or Cmd+F) finds and highlights text in replacement rows when the query also
matches the original message. The host searches the original prompt text or the assistant reply
with Markdown syntax removed, then the app counts matches in the text your renderer draws.
Text added only by your renderer is not independently indexed. Matches stay within a rendered
block, and find skips buttons, icons, and anything with `aria-hidden="true"`. Find only runs on
the web and desktop apps.

### Append a timeline row from the daemon

A server handler can add a plugin-owned row to canonical history:

```ts
import type { PluginHandlerContext } from "@pimi/plugin/server";

async function publishReview(agentId: string, { pimi }: PluginHandlerContext) {
  await pimi.agents.ref(agentId).timeline.append({
    type: "plugin",
    id: "review",
    kind: "review-result",
    version: 1,
    data: { verdict: "ready" },
  });
}
```

| Field     | Type             | Required | Behavior                                                       |
| --------- | ---------------- | -------- | -------------------------------------------------------------- |
| `type`    | `"plugin"`       | Yes      | Selects the plugin timeline variant.                           |
| `id`      | `string`         | Yes      | Stable plugin-local identity. Reusing it replaces the old row. |
| `kind`    | `string`         | Yes      | Selects the registered renderer.                               |
| `version` | positive integer | Yes      | Selects the renderer contract version.                         |
| `data`    | JSON-compatible  | Yes      | Renderer payload, at most 64 KiB after JSON serialization.     |

The daemon stamps `pluginId` from the calling plugin session and rejects this RPC from non-plugin
sessions. The row appears live, survives timeline refetches, and keeps only the latest value for the
same plugin and `id`. If its renderer is missing, Pimi shows the existing unavailable row. Daemons
reject `data` over the limit rather than truncating it.

## Theme and layout

Plugin UI runs on desktop, browser, iOS, and Android, across every Pimi theme. `theme` is a typed `PluginTheme` mapped from the active host theme. Color and spacing must come from those props. Hardcoded colors and unstyled `Text` break when the host theme changes.

Recreate styles when `theme` or `layout.compact` changes.

| Key                             | Required for               | Use it for                          |
| ------------------------------- | -------------------------- | ----------------------------------- |
| `theme.colors.foreground`       | Every primary `Text`       | Titles and body copy                |
| `theme.colors.foregroundMuted`  | Secondary `Text`           | Labels and supporting copy          |
| `theme.colors.surface0`         | Root view                  | Panel background                    |
| `theme.colors.surface1`         | Raised surfaces            | Cards and panels                    |
| `theme.colors.surface2`         | Control surfaces           | Inputs and secondary controls       |
| `theme.colors.border`           | Surface boundaries         | Borders and dividers                |
| `theme.colors.accent`           | Primary action fills       | Buttons and selected states         |
| `theme.colors.accentForeground` | Text on an accent fill     | Button labels                       |
| `theme.colors.statusSuccess`    | Success feedback           | Success messages and indicators     |
| `theme.colors.statusWarning`    | Warning feedback           | Warning messages and indicators     |
| `theme.colors.statusDanger`     | Failure copy               | Error messages and destructive text |
| `layout.compact`                | Padding and stacking       | `true` on mobile and narrow windows |
| `layout.platform`               | Platform-specific behavior | `ios`, `android`, or `web`          |

Do not hardcode `#000`, `#fff`, or React Native's default text color. Primary copy uses `foreground`. Labels use `foregroundMuted`. Tighten padding when `layout.compact` is true.

Workspace and agent panels receive the same `theme`, `layout`, and optional `navigation` fields.

## Contribute a theme

`addTheme` adds a light or dark theme to Settings → Appearance, listed under the built-ins by its
`name`. A theme is data, so it needs no component file:

```ts
import type { PluginClientContext } from "@pimi/plugin/client";

export default function contribute(client: PluginClientContext) {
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
  return () => {};
}
```

Every color is a hex string; anything else fails to load. Pimi expands the palette into the full
token set the built-in dark themes use, so a contributed theme covers panels, menus, diffs, status
colors, and the terminal without listing them.

| Color             | Becomes                                                           |
| ----------------- | ----------------------------------------------------------------- |
| `background`      | App, workspace, and terminal background                           |
| `foreground`      | Primary text, terminal foreground and cursor                      |
| `raised`          | Cards, popovers, and hovered rows                                 |
| `control`         | Inputs, secondary fills, and the light-theme sidebar              |
| `border`          | Borders and the highest raised-surface tint                       |
| `accent`          | Buttons, selection, and focus. Optional; `foreground` if omitted. |
| `mutedForeground` | Secondary text                                                    |
| `ring`            | Focus rings, scrollbars, and terminal bright black                |

`appearance` is `"light"` or `"dark"`. Pimi uses it to select the matching surface, status,
diff, syntax, terminal, and shadow derivation.

For control beyond the palette, add `tokens`. It merges over the theme Pimi built from `colors`:

```ts
client.addTheme({
  id: "roomy",
  name: "Roomy",
  appearance: "dark",
  colors: {
    /* … */
  },
  tokens: {
    colors: { statusSuccess: "#a6e3a1" },
    spacing: { 2: 10, 3: 14 },
    borderRadius: { md: 10 },
  },
});
```

`tokens.colors`, `tokens.spacing`, and `tokens.borderRadius` take names from `useTheme()` and
`theme.colors`, `theme.spacing`, and `theme.borderRadius`. A name Pimi does not have rejects the
whole theme when the plugin loads. Colors are hex strings. Font sizes and families are not tokens:
the user's Appearance settings own them and apply over every theme.

### Window backdrops

Add `backdrop` to paint one picture behind the whole window, as Day, Dusk, Night, Dawn, and Tide
do. The theme's window surfaces and sidebar become clear and region dividers become a hairline, so
the titlebar, sidebar, and content share the picture. Cards, popovers, and sheets keep solid
surfaces. Backdrops draw on desktop and web; on mobile the theme keeps its flat colors.

A backdrop is an image with an optional veil, a muted looping video with a poster, or a live
shader. Import the files from your plugin's `client/` directory. The plugin compiler reads and
checks them when the plugin builds, so nothing is fetched at runtime and a bad file fails the
plugin with its name:

```ts
import sky from "./client/sky.webp";
import skyVeil from "./client/sky-veil.webp";
import waves from "./client/waves.frag";

declare module "*.webp" {
  const dataUrl: string;
  export default dataUrl;
} // in client/assets.d.ts

client.addTheme({
  /* id, name, appearance, colors */
  backdrop: { kind: "image", image: sky, veil: skyVeil },
});

client.addTheme({
  /* id, name, appearance, colors */
  backdrop: { kind: "video", video: sea, poster: seaPoster, veil: seaVeil },
});

client.addTheme({
  /* id, name, appearance, colors */
  backdrop: {
    kind: "shader",
    fragment: waves,
    scheme: "dark", // must equal `appearance`
    uniforms: { u_tint: "#1f6f78", u_speed: 0.6 },
  },
});
```

| Field      | Limit                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------- |
| `image`    | webp, png, or jpg, at most 512 KiB. Drawn to cover the window, anchored top right.       |
| `video`    | mp4 (H.264) or webm, at most 8 MiB. Played muted and looped; no audio track needed.      |
| `poster`   | Image for a `video`, same formats and cap. Shown under reduced motion and while loading. |
| `veil`     | Same formats and cap. Optional; drawn over `image` or `video` with the same sizing.      |
| `fragment` | GLSL ES 1.00 fragment source, at most 32 KiB. Not a path or URL: import it as above.     |
| `uniforms` | At most 16, named `u_*`: a float, a hex color (`vec3`), or 2-4 numbers (`vec2`-`vec4`).  |
| `limit`    | Optional number from 0 to 1, passed to the shader as `u_limit`. See below.               |

Pimi sets `u_resolution` (`vec2`, pixels), `u_time` (`float`, seconds), `u_limit`, and `u_light`
(`0` for dark, `1` for light) itself; you cannot declare them in `uniforms`. The shader draws at
most 1.25x pixel density and Pimi shrinks its buffer on a slow GPU, so keep it smooth and cheap.

**Text contrast is your job.** Text sits directly on the backdrop, so every pixel must stay readable
under `foreground` and `mutedForeground`:

- Images and video: make `veil` a wash of the theme's `background`, opaque enough to hold 4.5:1
  text under the brightest part of the art (for video, the brightest frame). No veil is fine if the
  art is already calm.
- Shaders: `limit` is the relative luminance (0 black, 1 white) every pixel must stay under for a
  dark theme, or over for a light one. It defaults to the highest value that keeps
  `mutedForeground` at 4.5:1. Pimi does not clamp your output; end the shader with a guard, as in
  `plugin-examples/aurora-backdrop/client/aurora.frag`. Under a tight cap, saturated blues read as
  bright; pale colors get scaled to grey.

Animation pauses when the window is blurred or hidden. Under reduced motion a video shows its
`poster` and a shader holds one still frame. `prefers-contrast: more` and forced colors stop the
video or shader; a video theme then shows its poster and a shader theme its flat `background`
color. One `<video>` element serves every video theme, so switching themes or screens never
restarts or flickers it. A shader that fails to compile or link rejects the plugin on load with
the driver's message, and the theme does not appear. If WebGL is unavailable later, or the context
is lost, the window shows the flat `background` color.

`plugin-examples/aurora-backdrop` has one theme of each kind (shader, image, video).

Only one contributed theme is active at a time. Selecting one persists the choice; if the plugin is
later disabled or removed, Pimi falls back to the default theme rather than leaving the app
unpainted.

Themes need a host that supports them. A client released before `addTheme` cannot evaluate that client entry and reports
`client.addTheme is not a function`. Update the client.

## Settings screens

Register a component with `client.addSettingsScreen({ id, title, icon, Component })` in
`index.client.tsx`. Your plugin's row in **Settings → Plugins** on that host then shows a settings
button (cog) that opens your first screen. When you register several screens, the settings page shows
one tab per screen, labeled with its `title` and `icon`, in registration order. With one screen there
are no tabs. The page header shows your manifest `name`, or your plugin ID when you leave `name`
out; it never includes a screen title. `id` is unique within the installation; `icon` is any [icon](#icons) form. Registration returns an
idempotent remover, and plugin teardown removes remaining screens.

Call `client.openSettings(id)` or a Command Center callback's `openSettings(id)` to open one
of your own screens. Each installation has its own values and route, even when several hosts
install the same plugin.

The component receives `PluginSurfaceProps`. Pimi owns the header, back navigation, safe areas,
scrolling, and the centered settings column. Compact windows push a full-screen detail; wide
windows keep the settings sidebar. Render content inside that frame using React Native components.
A disabled or removed plugin leaves an unavailable screen with working Back navigation.

### Named UI components

Import settings components from `@pimi/plugin/client/ui`. They work with your own state and RPCs;
no form wrapper or storage binding is required.

```tsx
import { useState } from "react";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@pimi/plugin/client/ui";

export function DisplaySettings() {
  const [visible, setVisible] = useState(true);
  return (
    <SettingsSection title="Display">
      <SettingsCard>
        <SettingsSwitch label="Show metadata" value={visible} onValueChange={setVisible} />
      </SettingsCard>
    </SettingsSection>
  );
}
```

| Component         | Props and behavior                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SettingsSection` | Required `title`, `children`; optional `info` tooltip, `trailing` content, `testID`. Own section spacing and headings.                  |
| `SettingsCard`    | `children`, optional `testID`. Owns the card surface and dividers between direct children. Give mapped rows stable React keys.          |
| `SettingsRow`     | Required `label`; optional `hint`, `error`, `children`, `testID`. Wrap any custom control or content.                                   |
| `SettingsSwitch`  | Row props plus required `value: boolean`, `onValueChange`; optional `disabled`.                                                         |
| `SettingsSelect`  | Row props plus required string `value`, `options: { label, value }[]`, `onValueChange`; optional `disabled`. Uses Pimi's adaptive menu. |
| `SettingsInput`   | Row props plus required `onChangeText`; optional `initialValue`, `placeholder`, `disabled`, `secureTextEntry`, `ref`.                   |
| `SettingsAction`  | Row props plus required `actionLabel`, `onPress`; optional `disabled`.                                                                  |

`SettingsInput` owns in-progress text. `initialValue` seeds it when mounted. Its ref exposes
`focus()`, `blur()`, `getText()`, and `replaceText(text)` for explicit programmatic changes.
Keep draft text outside persisted values until the user saves. Custom previews and controls
can sit beside or inside these components.

### Persisted values

Define a settings document in `shared/`:

```ts
import { defineSettings } from "@pimi/plugin";
import { z } from "zod";

export const preferences = defineSettings({
  id: "display",
  scope: "host",
  version: 1,
  schema: z.object({ showMetadata: z.boolean().default(true) }),
});
```

Register it in `index.server.ts` before returning cleanup. The returned handle lets server code
read the document and react to changes. A screen using its own data can remain client-only.

```ts
export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);

  settings.subscribe((next) => {
    if (next.status === "ready") {
      console.log("Settings changed", next.revision);
    }
  });

  return () => {};
}
```

| Definition field               | Contract                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                           | Lowercase identifier matching `[a-z][a-z0-9_-]*`; unique within the installation.                                                    |
| `scope`                        | Required `"host"`. All authorized clients of that host share the document. No per-user, device-local, or cross-host synchronization. |
| `version`                      | Required positive integer describing the schema, independent of the write revision.                                                  |
| `schema`                       | Zod schema for JSON values. Supply defaults so parsing `{}` produces a complete document.                                            |
| `migrate(values, fromVersion)` | Optional synchronous or asynchronous conversion from an older stored version. Its output must pass the current schema.               |

Call `useSettings(preferences)` in any contributed component. It returns a discriminated state:

| `status`  | Available data                                                           |
| --------- | ------------------------------------------------------------------------ |
| `loading` | Read is pending; do not render default values as though they were saved. |
| `ready`   | Typed `values` and an opaque `revision`.                                 |
| `invalid` | `error` and `revision`; stored data is preserved.                        |
| `error`   | `error` from the read/connection.                                        |

The server handle exposes `read()` and `subscribe()`. `read()` returns the same `ready` or
`invalid` state as the client hook, including the opaque revision. `subscribe()` returns a cleanup
function and receives a new `ready` state after a successful save, reset, or migration. Invalid
writes and revision conflicts do not notify subscribers. Listener failures are logged without
turning a committed write into a failed save.

```ts
const current = await settings.read();
if (current.status === "ready") {
  // Use current.values and current.revision.
}
```

Every state also exposes `saving`, `saveError`, and these actions:

- `save(values, revision): Promise<boolean>` validates and saves a complete document. Returns
  `false` and sets `saveError` on validation, conflict, or transport failure; it does not throw.
- `reset(): Promise<boolean>` explicitly replaces the document with schema defaults, using the
  revision loaded by the hook. It can recover invalid stored data.
- `reload(): Promise<void>` clears the save error and reads again. Your component owns its draft;
  reloading does not discard that draft automatically.

For an immediate toggle, pass `{ ...settings.values, showMetadata }` and `settings.revision`
to `save`. For a draft editor, capture both the values and revision when opening it. Keep that
revision until a save succeeds or the user discards the draft. A stale revision rejects the
save, preserving both the draft and the newer saved values.

Writes are atomic and validated on the host. Connected clients receive updates without reloading
the plugin. Values survive daemon restart, plugin reload, disable, and updates. Removing an
installation deletes its settings. Reinstalling that ID starts from defaults.

A missing document uses schema defaults. Invalid data, failed migrations, and unsupported newer
versions produce `invalid` without silently resetting the file. Successful migrations persist
the new version once. These documents are ordinary host-side JSON, not a credential vault.

See the complete [settings example](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/settings)
for immediate controls, a draft editor with validation, custom content, and Command Center navigation.

## Workspace panels

Register workspace panels with `addWorkspacePanel` and agent panels with `addAgentPanel`.
Both receive the same panel contract as [file panels](#file-panels).

`client/review.tsx`:

```tsx
import { type PluginAgentPanelProps, useAgent, useWorkspace } from "@pimi/plugin/client";
import { useMemo } from "react";
import { Text, View } from "react-native";

export function ReviewPanel({ theme, layout, workspaceId, params }: PluginAgentPanelProps) {
  const workspaceName = useWorkspace(workspaceId, (workspace) => workspace.name);
  const agent = useAgent(params.agentId, ({ id, title }) => ({ id, title }));
  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        padding: layout.compact ? 16 : 24,
        backgroundColor: theme.colors.surface0,
      },
      title: { color: theme.colors.foreground },
      detail: { color: theme.colors.foregroundMuted },
    }),
    [theme, layout.compact],
  );
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{workspaceName}</Text>
      <Text style={styles.detail}>{agent?.title ?? agent?.id}</Text>
    </View>
  );
}
```

`index.client.tsx`:

```ts
import type { PluginClientContext } from "@pimi/plugin/client";
import { ReviewPanel } from "./client/review";

export default function contribute(client: PluginClientContext) {
  client.addAgentPanel({
    id: "review",
    title: "Review",
    icon: "Scan",
    locations: ["workspace", "explorer"],
    Component: ReviewPanel,
  });
  return () => {};
}
```

`addWorkspacePanel` and `addAgentPanel` fields:

| Field       | Required | Meaning                                                       |
| ----------- | -------- | ------------------------------------------------------------- |
| `id`        | Yes      | Plugin-local panel ID.                                        |
| `title`     | Yes      | Workspace-tab title.                                          |
| `icon`      | Yes      | Lucide name, `{ svg }`, or component. See [Icons](#icons).    |
| `locations` | No       | `workspace` and/or `explorer`. Defaults to `workspace`.       |
| `Component` | Yes      | React Native component matching the selected context's props. |

Every panel receives `PluginPanelProps<Params>` with `theme`, `host`, `layout`, `navigation`,
`workspaceId`, read-only `params`, `revision`, and `tab`. Workspace panels have empty
`PluginWorkspacePanelParams`; agent panels have `PluginAgentPanelParams` containing `agentId`.
`revision` increments whenever params are re-sent to the same tab, including an identical request.

`tab.setModified(boolean)` marks unsaved work and asks before closing. `tab.state` is opaque
persisted JSON, initially `undefined`; `tab.setState(value)` replaces it. Each tab owns its state.
Pimi stores it without interpreting it. Validate it with `useTabState(tab, schema, defaultState)`:

```tsx
const schema = z.object({ view: z.enum(["preview", "source"]) });
const [state, setState] = useTabState(tab, schema, { view: "preview" });
// Missing or invalid persisted state returns the default.
// In an event handler, call setState({ view: "source" }).
```

Import `useTabState` from `@pimi/plugin/client` and `z` from `zod`. The setter replaces the
entire JSON value. State survives tab restoration and app reloads.

The unified props, `addAgentPanel`, and `useTabState` require Pimi 0.13.0 or later.

The 0.12 panel `context` and flat `agentId` props, `addWorkspacePanel({ context: "workspace" })`,
and `addWorkspacePanel({ context: "agent" })` are removed. Omit workspace `context`, register agent
panels with `addAgentPanel`, and read `params.agentId`.

Read cached state with `useWorkspace(workspaceId, selector)` and `useAgent(params.agentId, selector)`. A selector is required. Pimi compares its result shallowly, so selecting `{ name, status }` does not re-render when unrelated fields change. Select every field the component renders in one call; do not select the whole snapshot.

Both hooks return `null` when the record is unavailable. Otherwise they run synchronously against normalized client state. Snapshot DTOs and their nested values are deeply readonly and frozen at runtime. Do not call plugin RPC to discover the current workspace or agent. Fetch optional or vendor-specific enrichment after the component renders.

Workspace snapshot fields:

| Field                | Type                                                              |
| -------------------- | ----------------------------------------------------------------- |
| `id`                 | `string`                                                          |
| `projectId`          | `string`                                                          |
| `projectDisplayName` | `string`                                                          |
| `projectRootPath`    | `string`                                                          |
| `directory`          | `string`                                                          |
| `projectKind`        | `"git" \| "non_git" \| "directory"`                               |
| `kind`               | `"directory" \| "local_checkout" \| "checkout" \| "worktree"`     |
| `name`               | `string`                                                          |
| `title`              | `string \| null`                                                  |
| `status`             | `"needs_input" \| "failed" \| "running" \| "attention" \| "done"` |
| `statusEnteredAt`    | ISO timestamp or `null`                                           |
| `archivingAt`        | ISO timestamp or `null`                                           |
| `diffStat`           | `{ additions: number; deletions: number } \| null`                |

Agent snapshot fields:

| Field               | Type                                                           |
| ------------------- | -------------------------------------------------------------- |
| `id`                | `string`                                                       |
| `workspaceId`       | `string`                                                       |
| `provider`          | `string`                                                       |
| `status`            | `"initializing" \| "idle" \| "running" \| "error" \| "closed"` |
| `createdAt`         | ISO timestamp                                                  |
| `updatedAt`         | ISO timestamp                                                  |
| `lastActivityAt`    | ISO timestamp                                                  |
| `title`             | `string \| null`                                               |
| `cwd`               | `string`                                                       |
| `model`             | `string \| null`                                               |
| `currentModeId`     | `string \| null`                                               |
| `thinkingOptionId`  | `string \| null`                                               |
| `requiresAttention` | `boolean`                                                      |
| `attentionReason`   | `"finished" \| "error" \| "permission" \| null`                |
| `parentAgentId`     | `string \| null`                                               |
| `labels`            | `Record<string, string>`                                       |

Pimi owns tab focus, splitting, closing, persistence, query state, the API/RPC providers, and the render error boundary. A restored tab whose plugin, panel, context, workspace, or agent is unavailable stays open with an unavailable message instead of crashing the workspace.

## File panels

Register a component that renders a file as the body of its file tab. Your component receives a
handle to the file on the selected host, including remote hosts. It reads the file, shows its own
loading state, and writes the file when the user edits it. The tab shows a dot while your panel
reports unsaved changes.

```tsx
import type { PluginClientContext } from "@pimi/plugin/client";
import { PdfPanel } from "./client/pdf-panel";

export default function contribute(client: PluginClientContext) {
  return client.addFilePanel({
    id: "pdf",
    title: "PDF",
    icon: "FileText",
    files: { extensions: ["pdf"] },
    Component: PdfPanel,
  });
}
```

`addFilePanel` takes a `PluginFilePanelContribution` and returns an idempotent cleanup function.
Pimi also removes the registration when the client entry is unloaded.

| Field       | Required | Meaning                                                                  |
| ----------- | -------- | ------------------------------------------------------------------------ |
| `id`        | Yes      | Plugin-local ID matching `^[a-z][a-z0-9-]*$`.                            |
| `title`     | Yes      | Non-empty label in the picker, the Open with menu, and Settings > Files. |
| `icon`      | Yes      | Lucide name, `{ svg }`, or component. See [Icons](#icons).               |
| `files`     | Yes      | `{ extensions: readonly string[]; filenames?: readonly string[] }`.      |
| `Component` | Yes      | Component receiving `PluginFilePanelProps`.                              |

Extensions have no leading dot and match without case sensitivity. Filenames match the exact
basename, including case. Selectors contain no paths, globs, or wildcards. Use `extensions: []`
for a filename-only selector. At least one extension or filename is required.

### File panel props

`PluginFilePanelProps` includes the common `theme`, `host`, `layout`, and optional `navigation`
props described under [Theme and layout](#theme-and-layout), plus:

| Prop          | Type                    | Meaning                                                                                             |
| ------------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| `workspaceId` | `string`                | Workspace containing the file tab.                                                                  |
| `params`      | `PluginFilePanelParams` | Read-only `path`, `lineStart?`, and `lineEnd?` from the opener.                                     |
| `revision`    | `number`                | Increments each time params are re-sent to this tab, even for the same line.                        |
| `file`        | `PluginFile`            | File capability resolved from `params.path`, stable while the tab shows this file.                  |
| `tab`         | `PluginTab`             | `setModified`, opaque persisted `state`, and `setState`. See [Workspace panels](#workspace-panels). |

Pimi mounts your panel once it knows the file exists and its size, without reading it. The
`file` object is stable, and its stat fields hold the latest version Pimi knows. Read them while
rendering; changing them does not re-render your panel. A `watch` listener, or a re-render from
`useFileText`, `useFileBytes`, or `useFileUrl`, is how your panel learns they changed:

| Member                           | Meaning                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| `path`, `name`, `extension`      | Absolute path on the host, basename, and lowercase extension without the dot (or `""`).     |
| `size`, `modifiedAt`, `mimeType` | Size in bytes, modification timestamp, and host-reported MIME type.                         |
| `readText()`                     | Reads the file as UTF-8. A byte order mark is dropped and written back by `writeText`.      |
| `readBytes()`                    | Reads the file's bytes.                                                                     |
| `url()`                          | A local `blob:` (web) or `file:` (native) URL of the current bytes, for `DocumentFrame`.    |
| `writeText(text, options?)`      | Writes UTF-8 text if the file has not changed on disk since this handle last read or wrote. |
| `writeBytes(bytes, options?)`    | The same for bytes.                                                                         |
| `watch(listener)`                | Calls `listener(event)` with a `PluginFileEvent`; returns the unsubscribe function.         |

A `PluginFileEvent` is `{ type: "changed" }` or `{ type: "deleted" }`. Switch on `type`; later
versions may add fields. Your panel stays mounted when the file is deleted. `watch` reports
`{ type: "deleted" }` once a read confirms the file is gone, so a program that removes the file and
writes it back reports only `{ type: "changed" }`. A deleted file that comes back reports
`{ type: "changed" }`.

A write rejects with `PluginFileConflictError` when the file changed on disk after the handle's
last read or write. Pass `{ force: true }` to write anyway. A write rejects with
`PluginFileDeletedError` when the file is gone, with or without `force`. The handle's own writes do not notify
its watchers. Pimi owns the URL from `url()`: it stays valid until a URL for a newer version
resolves or the tab closes. Do not build daemon URLs from `file.path`; local URLs also work when
the daemon is remote.

### Read the file

Most panels read through a hook. Each hook reads when mounted, re-reads when the file changes on
disk, and keeps the current value during a re-read:

| Hook                 | Ready state                              |
| -------------------- | ---------------------------------------- |
| `useFileText(file)`  | `{ status: "ready", text: string }`      |
| `useFileBytes(file)` | `{ status: "ready", bytes: Uint8Array }` |
| `useFileUrl(file)`   | `{ status: "ready", url: string }`       |

Each also returns `{ status: "loading" }` before the first read and `{ status: "error", error }`
when a read fails. For a deleted file, `error` is a `PluginFileDeletedError`. Show `Loading` from `@pimi/plugin/client/ui` until
your content is on screen; it fills the panel, so render it over content that is still laying out.

```tsx
import { type PluginFilePanelProps, useFileUrl } from "@pimi/plugin/client";
import { DocumentFrame, Loading } from "@pimi/plugin/client/ui";
import { Text } from "react-native";

export function PdfPanel({ file, theme }: PluginFilePanelProps) {
  const url = useFileUrl(file);
  if (url.status === "loading") return <Loading />;
  if (url.status === "error") {
    return <Text style={{ color: theme.colors.statusDanger }}>{url.error.message}</Text>;
  }
  return <DocumentFrame url={url.url} testID="pdf-panel" />;
}
```

### Edit the file

A hook's re-read adopts the version on disk, so the next write overwrites whatever changed there.
A panel that holds unsaved edits reads with `readText()` once, then handles `watch` itself:

1. Read with `file.readText()` and show the text.
2. On each edit, call `tab.setModified(true)` and write with `file.writeText(text)`, debounced.
3. When the write resolves and no newer edit is pending, call `tab.setModified(false)`.
4. On `{ type: "changed" }` with nothing unsaved, read again. With unsaved edits, show a conflict
   and let the user reload or overwrite with `{ force: true }`.
5. On `PluginFileConflictError`, show the same conflict.
6. On `{ type: "deleted" }` or `PluginFileDeletedError`, tell the user the file is gone.

Write pending edits before the component unmounts: opening the tab with another panel or closing
the tab unmounts it. Pimi asks before closing a tab whose panel reports unsaved changes. The
[Markdown panel](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/markdown-panel)
example implements these steps.

### Selection and Open with

A plugin panel is a candidate for every file its selector matches, text or binary. The built-in
panels require the host's file kind: Markdown, HTML, and **Source** open text files; Image opens
images. The Markdown and HTML panels each have a Preview and a Source view of the file, switched
in their toolbar. **Source**, Pimi's editor, is the built-in panel for text files that no other
built-in panel claims; it is never offered beside another built-in panel. Candidates are ordered:
the built-in panel that claims the file, then plugin panels in host catalog order, then Source
when no other built-in claims the file.

A remembered association selects its panel when that panel is available on the current host.
Otherwise Pimi opens the first candidate. When a plugin panel is among several candidates and no
association applies, Pimi asks once per tab open, over the panel it already opened. A file with
one candidate never asks. With a Markdown plugin installed, the picker offers **Markdown — Pimi**
and **Rich Markdown — markdown-panel**. A plugin that claims a text extension no built-in panel
claims competes with Source, so its first open asks; a plugin that alone claims a binary file
opens without asking.

**Don't ask me again** remembers the choice on this device for the extension. When a candidate
matches an exact filename, the choice applies to that basename instead. An unavailable association
is ignored on that host and retained for hosts where its panel is installed.

Users choose a panel three ways: the picker on first open, **Open with…** in the tab menu, and
**Settings > Files**. Open with switches the current tab and wins over the remembered association
for this tab until it is retargeted; its **Always use** remembers the shown panel. Opening a file
at a line, from a link or a search result, switches the tab to its built-in panel, which shows the
line in its Source view. Files with no candidate show **Binary preview unavailable**; binary files
have no Source panel.

### DocumentFrame

Import `DocumentFrame` from `@pimi/plugin/client/ui` to display a local file URL from
`file.url()` or `useFileUrl`:

| Prop     | Required | Meaning                                                                          |
| -------- | -------- | -------------------------------------------------------------------------------- |
| `url`    | Yes      | Local file URL; `blob:` on web or `file:` on native. Other schemes are rejected. |
| `testID` | No       | Test identifier for the frame.                                                   |

Web inspects the local URL’s media type before mounting the iframe. PDF uses the browser’s PDF
viewer without a sandbox; every other type, including HTML and unknown types, keeps a full sandbox
with no scripts or same-origin access. Native uses a WebView with JavaScript, storage, and further
navigation disabled. Where the platform cannot show the document inline, such as a PDF on Android,
`DocumentFrame` shows a message naming the file type instead, so render it on every platform.

Inline PDF rendering needs a daemon from Pimi 0.13.0 or later; older daemons report PDFs as
`application/octet-stream`.

### Version requirement and examples

File panels, `DocumentFrame`, and `Loading` require Pimi 0.13.0 or later. Declare
`"requirements": { "pimi": ">=0.13.0" }` in `pimi-plugin.json`. Both daemon and app check the
[version requirement](#requirements); older apps skip the client bundle before evaluation.
Writing with `writeBytes` needs a daemon from Pimi 0.13.0 or later.

Complete directory examples:

- [PDF panel](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/pdf-panel): `useFileUrl` with `Loading` and `DocumentFrame`.
- [Markdown panel](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/markdown-panel): a bundled CodeMirror editor that reads once, saves with `writeText`, and resolves conflicts, with read-only native text.

## Command Center items

Open the Command Center with **⌘K** on macOS or **Ctrl+K** on Windows and Linux, then search for the item title.

Register an action and open a panel from the callback:

```tsx
import { defineRpc } from "@pimi/plugin";
import { z } from "zod";

const refreshReview = defineRpc({
  name: "review.refresh",
  input: z.object({ agentId: z.string(), scope: z.string().optional() }),
  output: z.object({ refreshed: z.boolean() }),
});

client.addCommandCenterItem({
  id: "open-review",
  title: "Open review",
  icon: "Scan",
  keywords: ["inspect"],
  context: "agent",
  async onSelect({ pimi, rpc, workspace, agent, openPanel }) {
    await pimi.workspaces.ref(workspace.id).setTitle(`Review ${agent.id}`);
    await rpc(refreshReview, { agentId: agent.id });
    openPanel("review");
  },
});
```

`addCommandCenterItem` fields:

| Field      | Required | Meaning                                                    |
| ---------- | -------- | ---------------------------------------------------------- |
| `id`       | Yes      | Plugin-local item ID.                                      |
| `title`    | Yes      | Search result title.                                       |
| `icon`     | Yes      | Lucide name, `{ svg }`, or component. See [Icons](#icons). |
| `keywords` | No       | Additional Command Center search terms.                    |
| `shortcut` | No       | A keyboard chord such as `mod+alt+m`. See below.           |
| `context`  | Yes      | `global`, `workspace`, or `agent`.                         |
| `onSelect` | Yes      | Client-side callback for the matching context.             |

Global items appear on the installation's selected host. Workspace items appear only when that host has an active cached workspace. Agent items appear only when the focused workspace tab is an agent or an agent-context plugin panel whose cached record belongs to that workspace. Missing context removes the item rather than calling the plugin to discover it.

Every callback receives:

| Field                     | Context             | Meaning                                                                                                         |
| ------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `context`                 | All                 | Matching discriminator.                                                                                         |
| `pimi`                    | All                 | Selected host's existing `PimiApi`.                                                                             |
| `rpc(contract, input)`    | All                 | Typed call to this installation's daemon-side plugin handler.                                                   |
| `openScreen(input)`       | All                 | Opens one of this plugin's registered screens: `{ screenId, params? }`.                                         |
| `workspace`               | Workspace and agent | Synchronous workspace snapshot.                                                                                 |
| `agent`                   | Agent               | Synchronous matching agent snapshot.                                                                            |
| `openPanel(id, options?)` | Workspace and agent | Opens a registered panel in the callback's current context. Pass `{ location: "explorer" }` to target Explorer. |

A `shortcut` binds the item to a key chord. Write chords in lowercase, joined with `+`: modifiers
`mod` (Cmd on macOS, Ctrl elsewhere), `ctrl`, `alt`, `shift`, and `cmd`, then one key. Separate
steps of a multi-step chord with a space. A chord needs `mod`, `ctrl`, `alt`, or `cmd`, so it does not
fire while the user types. The binding appears under Settings, Shortcuts, where the user can rebind
or clear it. A built-in shortcut on the same chord wins, and the row says so. Pressing the chord
runs the item only when the item's context exists, for example a workspace is open; otherwise the
key reaches the app. Shortcuts apply on the host the user is looking at.

An agent callback may open either an agent panel or a workspace panel. A workspace callback may open only a workspace panel. Unknown screen and panel IDs fail visibly. Use `pimi` for normal workspace, agent, provider, and daemon-config operations. Use `rpc` for plugin-specific filesystem, credential, vendor, or daemon-local work.

## Slash commands

Register a command that runs in the Pimi client when the user submits `/name args` from the
message composer. The text is never sent to the agent:

```ts
client.addSlashCommand({
  name: "review",
  description: "Run the review bot",
  argumentHint: "[scope]",
  context: "agent",
  async onSubmit({ args, agent, rpc, openPanel }) {
    await rpc(refreshReview, { agentId: agent.id, scope: args });
    openPanel("review");
  },
});
```

| Field          | Required | Meaning                                        |
| -------------- | -------- | ---------------------------------------------- |
| `name`         | Yes      | Command name without the leading slash.        |
| `description`  | Yes      | Composer autocomplete description.             |
| `argumentHint` | Yes      | Short usage hint shown after the command name. |
| `context`      | Yes      | `"workspace"`, `"agent"`, or `"any"`.          |
| `onSubmit`     | Yes      | Client callback for the matching context.      |

`"any"` makes the command available in every composer, including a new chat with no workspace or
agent yet. Its `onSubmit` receives `{ args, serverId, workspaceId?, agentId?, navigation }`, where
`workspaceId` and `agentId` are present only when the composer belongs to one; open a screen with
`navigation.openScreen`.

`onSubmit` receives the matching Command Center callback context plus `args`. For `/review src`,
`args` is `"src"`; Pimi trims only the remainder's leading and trailing whitespace and leaves
parsing to the plugin. Pimi owns the autocomplete row, input clearing, and the error toast. It
does not wait for `onSubmit` or show a pending state; use a composer pill or panel for that.

Precedence is built-in client commands, plugin commands, then provider commands. A lower-precedence
collision is omitted. Built-in aliases also reserve their names. The first plugin in stable catalog
order wins a collision between plugins. Commands do not run while the composer has attachments.

## Header buttons

Try the [button example](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/buttons) for
actions, menus, custom icons and content, and visibility updates in both the header and composer.
It switches one header button between modes; additional actions use a named Tools menu.

`client.addHeaderButton({ id, workspaceId, button })` adds a button before the built-in actions on
the workspace header's right side. It returns a registration with `update(patch)` and `remove()`.

```tsx
const review = client.addHeaderButton({
  id: "review",
  workspaceId,
  button: {
    title: "Open review",
    icon: "Scan",
    label: "Review",
    behavior: {
      kind: "action",
      onPress() {
        client.openPanel("review", { workspaceId });
      },
    },
  },
});

review.update({ label: "Review · 3" });
review.update({ visible: false });
review.update({ visible: true });
review.remove();
```

Omit `label` for an icon-only header button. Menus and popovers show a chevron on wide layouts.
Pimi moves excess contributions into a shared overflow menu. On phones and narrow windows the
header has no room for plugin buttons, so each one is a row of the workspace menu (`···`), with its
icon and title; its menus and popovers open as pages of that sheet. Placement and overflow are host
decisions.

## Composer pills

`client.addComposerPill({ id, workspaceId, agentId, button })` uses the same [button descriptor](#button-descriptor)
and returns the same registration. It targets one agent's composer track alongside Tasks and
Subagents. Composer pills always show the icon and `label` (or `title` when `label` is omitted).
Menus and popovers add an upward chevron on every layout, because their surface opens above the
pill; actions show none, so a pill that runs on tap reads differently from one that opens something.
The track keeps its space above the composer whether or not it has pills, so adding and removing
pills does not move the transcript.

```tsx
const pill = client.addComposerPill({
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
});
```

For pills that follow the agent directory, use an explicit [owned list subscription](/docs/sdk/events#follow-one-agents-status).
The [local plugin example](https://github.com/1ikeadragon/pimi/blob/main/plugin-examples/local-plugin/client/main.tsx)
replaces registrations on each snapshot and aborts the observation during entry cleanup, including pending bootstrap.

## Composer draft access

Requires Pimi 0.17.31 or later. `client.composer` reads and edits the draft of the chat composer the
user last used on the plugin's host: an agent's chat or a new-agent draft. Terminal composers are
not included.

```ts
const composer = client.composer.active(); // PluginComposer | null
const stop = client.composer.subscribe(() => {
  /* active() now returns a different composer */
});
```

`active()` returns `null` when no chat composer is mounted on this host. Pimi keeps returning the last
composer the user used while it stays mounted, so a plugin button elsewhere in the window still finds it.

| Member                                    | Behavior                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `kind`, `workspaceId`, `agentId`          | `"agent"` or `"draft"`. `agentId` is `null` for a new-agent draft.                        |
| `getText()`, `getSelection()`             | The live text and the `{ start, end }` UTF-16 offsets of the caret or selection.          |
| `replaceText(text, selection?)`           | Replaces the whole draft. The caret goes to the end unless `selection` is given.          |
| `insertText(text)`                        | Replaces the selection, or inserts at the caret, and leaves the caret after the new text. |
| `setSelection({ start, end })`, `focus()` | Offsets are clamped to the text.                                                          |
| `subscribe(listener)`                     | Runs after the text or selection changes. Read the new values from the handle.            |
| `onKeyDown(handler)`                      | See [Keys](#composer-keys).                                                               |
| `attachments`                             | See [Draft attachments](#draft-attachments).                                              |

Every subscription returns a function that stops it, and Pimi stops what is left when the plugin
unloads. Calls that change the draft throw once the plugin has stopped.

### Draft attachments

`composer.attachments` exposes the draft's annotations. Images, files, forge items, and workspace
context stay private to Pimi. Switch on `kind` so a future kind does not break your code.

```ts
const { attachments } = composer;
attachments.list(); // readonly PluginComposerAttachment[]
attachments.add({
  kind: "annotation",
  quote: "return a + b;",
  note: "check the sum",
  source: {
    kind: "file",
    workspaceId,
    path: "src/math.ts",
    startLine: 2,
    startColumn: 3,
    endLine: 2,
    endColumn: 16,
  },
});
attachments.update(id, { note: "check the sum" }); // false when the ID is unknown
attachments.remove(id); // false when the ID is unknown
attachments.subscribe(() => render(attachments.list()));
```

An annotation has `id`, `quote`, `note`, and a `source`: a file range (`workspaceId`, `path`, 1-based
lines and columns, `endColumn` one past the last character), a chat message (`agentId`, `messageId`,
`role`), a browser element, or lines of a Review diff (`cwd`, `path`, `side` of `"old"` or `"new"`,
1-based `startLine` and `endLine`, and the `baseRef` it was compared with, or null). Each annotation also has `position`, the offset of its chip in `composer.getText()` (null until the
composer has placed it), and `ref`, its 1-based place in text order. `list()` returns annotations in
text order, and the same array until the contents or a chip's position change, so it works as a
`useSyncExternalStore` snapshot. `add` throws when the quote or note is longer than Pimi's annotation
limit. `update` changes `quote` and `note` only. Reads reflect the last render, so an `add` and a
`remove` of the new ID in the same tick returns `false`.

`attachments.add(input, { at })` puts the chip at the caret (`"caret"`, the default), the end of the
text (`"end"`), or a UTF-16 offset. `add` also throws when the draft already holds 32 annotations.

### Chips in the text

Each annotation is exactly one character in `composer.getText()`, so offsets and selections stay on a
flat string. `isComposerChipChar(char)` (exported from `@pimi/plugin/client`) recognises it, and
`composer.getPlainText()` returns the text without chips. Replacing the text without a chip
character removes its annotation, and a chip character that matches no annotation is dropped. The
character never reaches the agent: Pimi sends `[annotation N]` in the text and the annotation bodies
after it.

### Composer keys {#composer-keys}

`composer.onKeyDown(handler)` calls `handler(event)` for each key pressed in the text field, after an open
autocomplete has claimed its own keys. `event` has `key` (the DOM `KeyboardEvent.key`), `hasModifier`,
`text`, `selection`, and `preventDefault()`. Calling `preventDefault()` consumes the key. Key events exist
on web and desktop only; on native the handler never runs.

## Attachment renderers

Requires Pimi 0.17.31 or later. `client.addAttachmentRenderer({ kind, Component })` replaces how the
composer draws a draft attachment of one kind. Only `"annotation"` is available. One plugin
draws a kind: when several plugins register it, the first in stable catalog order wins.

```tsx
import type {
  PluginAnnotationAttachment,
  PluginAttachmentRendererProps,
} from "@pimi/plugin/client";
import { Pressable, Text } from "react-native";

function Chip({
  attachment,
  composer,
  openSource,
}: PluginAttachmentRendererProps<PluginAnnotationAttachment>) {
  return (
    <Pressable onPress={openSource} onLongPress={() => composer.attachments.remove(attachment.id)}>
      <Text>{attachment.quote.slice(0, 24)}</Text>
    </Pressable>
  );
}

export default function contribute(client: PluginClientContext) {
  return client.addAttachmentRenderer({ kind: "annotation", Component: Chip });
}
```

The component replaces the default chip and its hover card, so it owns remove and any editing.
Props are `attachment`, `index`, `placement` (`"inline"` in the composer's text on web and desktop,
`"tray"` on native), `composer` (the handle for the composer holding it), `disabled` (the
composer is submitting), `openSource()` (goes to the annotated file or chat text, and does nothing on
compact layouts and native), plus `theme`, `host`, and `layout`, whose `lineHeight` is the height of a
line of the composer's text: an inline chip should be no taller. Pimi mounts it like a timeline
renderer, under the plugin's runtime providers and an error boundary. When the component throws, or
the plugin is disabled or removed, Pimi shows the default pill. The renderer applies to attachments in
the composer only; a sent message keeps its own annotation pill.

The renderer works on every platform because it is React Native UI. See
[`plugin-examples/annotation-chips`](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/annotation-chips),
which draws a placement-aware chip.

## Button descriptor

These contracts are exported from `@pimi/plugin/client`.

| Field      | Required | Meaning                                                                 |
| ---------- | -------- | ----------------------------------------------------------------------- |
| `title`    | Yes      | Non-empty accessible label, tooltip, and sheet title.                   |
| `icon`     | Yes      | Lucide name, `{ svg }`, or `ComponentType<PluginButtonIconProps>`.      |
| `label`    | No       | Non-empty display text. Omit to use the placement's default.            |
| `visible`  | No       | Defaults to `true`. False removes the trigger and its layout space.     |
| `disabled` | No       | Defaults to `false`. Keeps the button visible and prevents interaction. |
| `behavior` | Yes      | One of the three shapes below.                                          |

```tsx
type PluginButtonBehavior =
  | { kind: "action"; onPress(): void | Promise<void> }
  | { kind: "menu"; items: readonly PluginButtonMenuEntry[] }
  | { kind: "popover"; Content: React.ComponentType<PluginButtonContentProps> };
```

An action runs on the client. Pimi marks the button busy until its promise settles, blocks repeated
presses, and shows failures in a toast. A failed action can be retried. Use the client's `pimi` for
ordinary operations and `rpc` for plugin-specific backend work.

Menus and popovers open anchored surfaces on wide layouts and bottom sheets on compact layouts.
The whole trigger opens the surface; there is no split-button behavior.

### Menu entries

A menu contains items and separators. IDs use lowercase letters, digits, and hyphens, start with
a letter, and are unique within that menu.

```tsx
const behavior: PluginButtonBehavior = {
  kind: "menu",
  items: [
    {
      kind: "item",
      id: "refresh",
      title: "Refresh review",
      icon: "RefreshCw",
      behavior: { kind: "action", onPress: refreshReview },
    },
    { kind: "separator", id: "details-divider" },
    {
      kind: "item",
      id: "details",
      title: "Review details",
      behavior: { kind: "popover", Content: ReviewDetails },
    },
  ],
};
```

An item requires `kind: "item"`, `id`, `title`, and `behavior`. Its optional `icon`, `visible`, and
`disabled` follow the button rules. A separator contains only `kind: "separator"` and `id`.
Pimi removes leading, trailing, and consecutive separators after filtering hidden items.

Items can use all three behaviors. Nested menus open flyouts on wide layouts and pages with back
navigation within the same compact sheet. Custom content pages open on selection, never hover.
Choosing an action closes the menu; opening another page keeps it open.

### Custom icons and popover content

`PluginButtonIconProps` contains `theme`, `host`, `layout`, `size`, `color`, and the target context.
Render a React Native icon or indicator within the supplied size. Pimi bounds the icon slot and
owns all pointer interaction. The icon component can use plugin hooks.

`PluginButtonContentProps` contains `theme`, `host`, `layout`, the target context, and `close()`.
Render the body only; Pimi owns anchoring, scrolling, padding, and sheet presentation. Content can
use `usePimi`, `useRpc`, `useWorkspace`, `useAgent`, and the installation's React Query cache.

The target context is one of:

```ts
{ context: "workspace", workspaceId: string } // Header button
{ context: "agent", workspaceId: string, agentId: string } // Composer pill
```

### Updates and lifecycle

Each registration belongs to one plugin installation, placement, workspace, and (for pills) agent.
`id` is plugin-local within that target and uses the same format as menu IDs. The same ID may be
used in different targets or placements. Duplicate registration in the same target throws.

`update(patch: Partial<PluginButton>)` changes the descriptor in place, preserving identity and
order. When changing `behavior`, supply the complete new behavior object. Invalid updates throw
without changing the existing button. Subscribe to your own model or the client API and call
`update` to publish reactive changes; mutating the original descriptor does not update the UI.

Hiding or disabling a button closes its surface. Updating its behavior also closes the surface.
Hiding preserves the registration, so showing it again restores its position. It does not cancel
an action already in progress.

`remove()` is idempotent. Updates after removal do nothing. Pimi removes outstanding buttons when
the plugin installation is disposed (see [Hosts and lifecycle](#hosts-and-lifecycle)). Return cleanup from the client entry for
your subscriptions, timers, and other resources.

## Use the Pimi SDK

Use `usePimi()` for ordinary Pimi operations from a surface. It borrows the selected host's existing connection; do not create another client.

`usePimi()` is your plugin's one Pimi client, the same `client.pimi` your setup receives, in
every surface. Release what you subscribe to in your cleanup; when the plugin is disabled, reloaded,
or removed, or its host goes away, Pimi disposes the client and ends every subscription still open.

```tsx
import { usePimi } from "@pimi/plugin/client";
import { useEffect, useState } from "react";
import { Text } from "react-native";

function ProjectChanges() {
  const pimi = usePimi();
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const observation = pimi.observeEvents(["project.update"]);
    observation.subscribe({ snapshot() {}, update: () => setChanges((count) => count + 1) });
    return () => void observation.release();
  }, [pimi]);
  return <Text>{changes} project changes</Text>;
}
```

```tsx
import { type PluginSurfaceProps, usePimi } from "@pimi/plugin/client";
import { Pressable, Text } from "react-native";

function PullRequestAction({ theme }: PluginSurfaceProps) {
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

  return (
    <Pressable accessibilityRole="button" onPress={() => void createReviewWorkspace()}>
      <Text style={{ color: theme.colors.foreground }}>Create review workspace</Text>
    </Pressable>
  );
}
```

The returned API covers projects, workspaces, agents, terminals, providers, and daemon config. See the [SDK API reference](/docs/sdk/reference) for its methods. Connection lifecycle methods are intentionally absent because Pimi owns the connection.

To run a helper the user shouldn't see, such as a classifier or summarizer, create it as a [background agent](/docs/sdk/agents#run-a-helper-as-a-background-agent) in an existing workspace.

### Discover hosts and target another host

Use `useHosts()` to display configured hosts and `getPimiClient(serverId)` in an action callback
to run SDK operations on one of them:

```tsx
import { getPimiClient, useHosts, type PluginSurfaceProps } from "@pimi/plugin/client";
import { useMemo, useState, type ReactElement } from "react";
import { Pressable, Text, View } from "react-native";

export function HostAgents({ theme }: Pick<PluginSurfaceProps, "theme">): ReactElement {
  const hosts = useHosts();
  const textStyle = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  const [result, setResult] = useState("");

  async function listAgents(serverId: string): Promise<void> {
    try {
      const { entries } = await getPimiClient(serverId).agents.list();
      setResult(`${entries.length} agents`);
    } catch (error) {
      setResult(error instanceof Error ? error.message : String(error));
    }
  }

  const rows = hosts.map((host) => ({
    host,
    onPress() {
      void listAgents(host.serverId);
    },
  }));

  return (
    <View>
      {rows.map(({ host, onPress }) => (
        <Pressable key={host.serverId} accessibilityRole="button" onPress={onPress}>
          <Text style={textStyle}>
            {host.label}: {host.status}
          </Text>
        </Pressable>
      ))}
      <Text style={textStyle}>{result}</Text>
    </View>
  );
}
```

`useHosts(): readonly PluginHostSummary[]` includes offline hosts and updates when hosts,
labels, or statuses change.

| Summary field | Type or values                                               | Meaning                                                      |
| ------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| `serverId`    | `string`                                                     | ID to pass to `getPimiClient`.                               |
| `label`       | `string`                                                     | Host's display name.                                         |
| `status`      | `"idle"`, `"connecting"`, `"online"`, `"offline"`, `"error"` | Current app connection status. SDK calls require `"online"`. |

`getPimiClient(serverId: string): PimiApi` borrows the host's authenticated app connection.
Call it in client entry code or callbacks; it opens no socket and does not require the plugin
on the target daemon. Acquire the API when performing an action to use the current connection.

| Event or condition                                                                       | Result and caller action                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unknown host ID                                                                          | Throws `Unknown Pimi host: <id>`; never falls through to another host.                                                                                          |
| Host is not online                                                                       | Throws `Pimi host is disconnected: <id>`, including calls through a retained API. Retry when online.                                                            |
| Same connection reconnects                                                               | Retained APIs remain usable after reconnection; observations resume automatically.                                                                              |
| Connection settings change or the app switches connections, including automatic failover | The old API is released. Call `getPimiClient(serverId)` again and recreate subscriptions.                                                                       |
| Host is removed                                                                          | Its API is released; the removed ID is unknown.                                                                                                                 |
| `client.dispose()`                                                                       | Releases that API and its observations. A later getter call returns a fresh API over the app connection. Disposing the old API again leaves the new API usable. |
| Originating plugin unloads                                                               | All its borrowed APIs and observations are released, including those targeting other hosts. Retained handles cannot outlive the installation.                   |
| Surface host selection changes                                                           | `usePimi()` follows the selected host. An explicitly acquired API keeps its original target.                                                                    |

You can also release individual subscriptions through the normal SDK API.

Plugins are trusted app code; cross-host access is intentional. Summaries contain no connection
URLs or credentials, and borrowed APIs provide no connection lifecycle controls. See the
[host agents example](https://github.com/1ikeadragon/pimi/tree/main/plugin-examples/hosts).

## Add plugin-specific backend behavior

Use plugin RPC only for work that is not a normal Pimi operation: reading a vendor API, accessing daemon-local resources, or keeping credentials off the client.

Define one contract with Zod, handle it in the subprocess, and call it from the surface:

`shared/greeting.ts`:

```ts
import { defineRpc } from "@pimi/plugin";
import { z } from "zod";

export const greeting = defineRpc({
  name: "greeting.create",
  input: z.object({ name: z.string() }),
  output: z.object({ message: z.string() }),
});
```

`client/greeting.tsx`:

```tsx
import { useRpc } from "@pimi/plugin/client";
import { greeting } from "../shared/greeting";

export function GreetingButton() {
  const createGreeting = useRpc(greeting);
  // Call createGreeting({ name: "Ada" }) from an event or query.
  return null;
}
```

`server/greeting.ts`:

```ts
import type { RpcInput } from "@pimi/plugin";
import { greeting } from "../shared/greeting";

export function createGreeting({ name }: RpcInput<typeof greeting>) {
  return { message: `Hello, ${name}` };
}
```

`index.client.tsx`:

```ts
import type { PluginClientContext } from "@pimi/plugin/client";
import { GreetingButton } from "./client/greeting";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "Greeting", Component: GreetingButton });
  return () => {};
}
```

`index.server.ts`:

```ts
import type { PluginServerContext } from "@pimi/plugin/server";
import { createGreeting } from "./server/greeting";
import { greeting } from "./shared/greeting";

export default function contribute(server: PluginServerContext) {
  server.handle(greeting, createGreeting);
  return () => {};
}
```

Inputs are parsed once in the plugin process; outputs are parsed once on the client. Send schema inputs from the client and return output-schema inputs from the handler; schema transforms run at the receiving side. RPC names start with a lowercase letter and contain lowercase letters, numbers, dots, hyphens, or underscores. `useRpc()` returns a typed async function. Use TanStack Query for request state, caching, and mutations.

Backend handlers receive the same `PimiApi` as `{ pimi }`. Their connection belongs to the subprocess and closes when the plugin stops. It does not subscribe to timelines or catalog events until plugin code subscribes. Follow the [SDK event contract](/docs/sdk/events) for cleanup and timeline replacements. Backend code can use Node APIs and dependencies installed in the plugin directory.

## Stream events from the daemon {#subscriptions}

A subscription runs a daemon handler for as long as one client listens and sends that client typed
events. Use it for watchers, tails, and live media; use plugin RPC for a single answer.

Define the contract in `shared/`:

```ts
// shared/diff.ts
import { defineSubscription } from "@pimi/plugin";
import { z } from "zod";

export const diffWatch = defineSubscription({
  name: "diff.watch",
  input: z.object({ cwd: z.string(), from: z.string() }),
  event: z.object({ type: z.literal("changes"), files: z.array(z.string()) }),
});
```

Handle it in `index.server.ts`. The handler receives `push` and an abort `signal` next to `pimi`:

```ts
server.handle(diffWatch, ({ cwd, from }, { push, signal }) => {
  const watcher = watchChanges(cwd, from, (files) => void push({ type: "changes", files }));
  signal.addEventListener("abort", () => watcher.close(), { once: true });
});
```

Subscribe from a surface with `useSubscription(contract, input, onEvent)`:

```tsx
const [files, setFiles] = useState<string[]>([]);
const subscription = useSubscription(diffWatch, { cwd, from: "HEAD" }, (event) => {
  setFiles(event.files);
});
if (subscription.status === "error") return <Text>{subscription.error.message}</Text>;
```

Outside React, `client.subscribe` takes the same arguments plus options and returns a remover:

```ts
const stop = client.subscribe(diffWatch, { cwd, from: "HEAD" }, onChanges, { signal });
await stop.ready; // the daemon accepted the subscription
stop(); // or await stop.release()
```

RPCs and subscriptions share one name space; registering the same name for both fails the plugin
load.

### Topics

A topic is one named value the daemon keeps current for every client. Use it for state a screen,
a panel, and a sidebar row all show, such as "the run is at step 40". Use a subscription for events
and plugin RPC for an answer to a question.

Define it once in `shared/` and use the same object on both sides:

```ts
// shared/status.ts
import { defineTopic } from "@pimi/plugin";
import { z } from "zod";

export const runStatus = defineTopic({
  name: "run.status",
  value: z.object({ state: z.enum(["running", "finished"]), step: z.number() }),
});
```

```ts
// index.server.ts
server.publish(runStatus, { state: "running", step: 40 });
```

```tsx
// any surface
const status = useTopic(runStatus); // undefined until the first value arrives
```

- `publish` validates the value with the topic schema and sends the schema's input form; the
  client parses it with the same schema, so transforms and defaults run on the client.
- Pimi keeps the last value. A client that opens later gets it at once, and a client that
  reconnects or follows a plugin restart gets the latest value again.
- Every mounted `useTopic` for one topic shares one daemon subscription.
- Topic names match `/^[\w.-]{1,128}$/`. Plugin RPC and subscription names cannot start with `pimi.`.
- A value is plugin wire data (JSON and `Uint8Array`), like an RPC result.

### Handler lifetime

| The handler...                                | Result                                                       |
| --------------------------------------------- | ------------------------------------------------------------ |
| Throws synchronously, or the input is invalid | The subscribe call fails with the error. No events are sent. |
| Returns nothing                               | The subscription stays open until the client releases it.    |
| Returns a promise that resolves               | The subscription closes.                                     |
| Returns a promise that rejects                | The subscription closes with the error.                      |

`signal` aborts when the client releases the subscription, unmounts the hook, changes its input,
disconnects, or the plugin stops. Pushes after the abort are dropped. `push` validates the event
against the contract and resolves once the event has left the plugin process; await it in a loop
to pace a producer.

Each subscriber runs its own handler. Pimi does not share one handler between clients and does
not replay missed events: after a reconnect or a plugin reload, mounted surfaces subscribe again and
the handler starts from the beginning. Share an
expensive watcher inside your plugin when several subscribers need it.

`useSubscription` returns a union on `status`:

| Status       | Meaning                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------- |
| `connecting` | Sent; the daemon has not accepted it yet.                                                      |
| `live`       | The handler is running. Events arrive through `onEvent`.                                       |
| `closed`     | The handler finished.                                                                          |
| `error`      | The subscribe failed, the handler failed, an event failed the contract, or the plugin stopped. |

The hook subscribes again when `input` changes by shallow equality. `onEvent` is always the latest
render's callback, so an inline function does not resubscribe. `client.subscribe` takes
`{ signal, onClosed }`; `onClosed` receives `{ error? }`.

### Bytes

A top-level `Uint8Array` crosses the wire as binary, without JSON or base64. Everything else is
JSON. The rule applies to subscription events, RPC outputs, and RPC inputs. A Node `Buffer` is a
`Uint8Array`.

```ts
export const thumbnail = defineRpc({
  name: "thumbnail.render",
  input: z.object({ path: z.string(), width: z.number() }),
  output: z.instanceof(Uint8Array),
});

// index.server.ts
server.handle(thumbnail, ({ path, width }) => renderPng(path, width));

// client
const renderThumbnail = useRpc(thumbnail);
const png = await renderThumbnail({ path, width }); // Uint8Array
```

Declare bytes with `z.instanceof(Uint8Array)`. An event can be bytes or JSON per push: declare a
union and branch with `event instanceof Uint8Array`. A `Uint8Array` nested in an object fails
validation on the sending side with an error that names the rule; send the bytes as their own
event or RPC value and the metadata as a separate JSON event.

One event or RPC value carries at most 100 MiB less 65 KiB of framing. Push large payloads in
chunks of a few hundred KiB; each `push` waits for the previous one to leave the plugin process.
Uploads from a phone have a lower limit: Android closes the connection when one send exceeds
16 MiB, so split a larger upload into several RPCs.

### Several streams on one subscription

Put a header byte in front of each payload to multiplex streams. Keep the layout in `shared/`, so
the handler and the surface call named functions:

```ts
// shared/media-frames.ts
export const MediaOpcode = { Video: 0x01, Audio: 0x02 } as const;

export function encodeMediaFrame(opcode: number, payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(1 + payload.byteLength);
  bytes[0] = opcode;
  bytes.set(payload, 1);
  return bytes;
}

export function decodeMediaFrame(bytes: Uint8Array) {
  return { opcode: bytes[0], payload: bytes.subarray(1) }; // a view, not a copy
}

export const mediaStream = defineSubscription({
  name: "media.stream",
  input: z.object({ source: z.string() }),
  event: z.instanceof(Uint8Array),
});
```

```ts
useSubscription(mediaStream, { source }, (bytes) => {
  const frame = decodeMediaFrame(bytes);
  if (frame.opcode === MediaOpcode.Audio) audio.enqueue(frame.payload);
  else video.draw(frame.payload);
});
```

Events from one subscription arrive in push order, JSON and binary alike.
`plugin-examples/media-stream` streams video and audio this way and uploads a frame back through
an RPC with a `Uint8Array` input; `plugin-examples/diff-watch` watches a working tree.

## Debug backend output

Backend contributions can write to stdout and stderr with normal Node logging:

```ts
console.log("Refreshing issues");
console.error("Issue refresh failed", error);
```

Pimi adds `[pimi]` entries when the plugin starts loading, becomes ready, starts stopping, and has
stopped. It records compilation and load failures as stderr entries, including failures that happen
before the plugin subprocess starts. Pimi also captures output emitted during initialization, RPC
handlers, cleanup, and process failure. Protocol traffic uses a separate channel, so `console.log()`
cannot corrupt plugin RPCs.

Open **Settings → Plugins → Logs** for the plugin, or inspect the same recent tail from the daemon
CLI:

```bash
pimi plugin logs my-plugin
pimi plugin logs my-plugin --json
pimi --host <url> plugin logs my-plugin
```

The command returns a snapshot rather than following live output. Refresh the settings view or run
the command again for newer entries. Each entry includes its timestamp, stdout or stderr stream,
sequence, and message.

Pimi retains up to 500 entries and 256 KiB per plugin in memory. Individual lines are capped at
16 KiB. Reload, disable, compilation failure, initialization failure, and process failure retain the
tail. Removing the plugin clears it, and a daemon restart starts a new tail. Structured copies are
also written to the daemon log at `$PIMI_HOME/daemon.log`.

Only daemon-side output is captured. Logs from client surfaces remain in the app runtime. Do not log
credentials, access tokens, or other secrets: connected users can read the retained tail, and the
daemon log persists it.

## Add a composer attachment source

An attachment source searches external resources and returns a stable text snapshot for an agent prompt. Keep credentials and vendor calls in the backend handler.

`shared/issues.ts`:

```ts
import { defineAttachmentSource, defineRpc } from "@pimi/plugin";
import { z } from "zod";

export const searchIssues = defineRpc({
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

export const issues = defineAttachmentSource({
  id: "issues",
  title: "Acme issue",
  icon: "CircleDot",
  pickerTitle: "Attach Acme issue",
  searchPlaceholder: "Search by identifier or title",
  search: searchIssues,
});
```

`server/issues.ts`:

```ts
import type { RpcInput } from "@pimi/plugin";
import { searchIssues } from "../shared/issues";

export function search({ query }: RpcInput<typeof searchIssues>) {
  return searchAcmeIssues(query);
}
```

`index.client.tsx`:

```ts
import type { PluginClientContext } from "@pimi/plugin/client";
import { issues } from "./shared/issues";

export default function contribute(client: PluginClientContext) {
  client.addAttachmentSource(issues);
  return () => {};
}
```

`index.server.ts`:

```ts
import type { PluginServerContext } from "@pimi/plugin/server";
import { search } from "./server/issues";
import { searchIssues } from "./shared/issues";

export default function contribute(server: PluginServerContext) {
  server.handle(searchIssues, search);
  return () => {};
}
```

Pimi owns the composer menu, search picker, selected pill, draft state, and submission. The `text` value is the complete snapshot sent to the agent. `icon` is a Lucide name or `{ svg }`; see [Icons](#icons).

## Hosts and lifecycle

Plugins are installed per daemon. When the same contribution exists on several connected hosts, Pimi shows one sidebar item and adds a host picker. The selected host supplies the bundle, Pimi API, RPC transport, and query cache. Calls never fall through to another host when the selected host is offline.

Attachment sources remain scoped to each composer's host.

A dropped connection keeps client plugin registrations, mounted surfaces, local state, and query caches. Reconnecting through the existing `DaemonClient` object keeps unchanged installations and refreshes their settings. Consume SDK observation snapshots to refresh other daemon state; setup does not run again for an unchanged installation. Daemon calls still depend on connectivity.

Switching connections (for example, from direct to relay) currently replaces the `DaemonClient` object and reinstalls client plugins. Reload, changed bundles or requirements, disable, plugin removal, and host removal also dispose affected installations and clear their query state. A replacement that fails evaluation leaves its contributions unavailable.

Workspace panels and Command Center items stay scoped to the active host and exact cached context. An already-restored panel tab
remains as unavailable until its matching contribution returns or the user closes it. Panel render
failures stay inside the plugin error boundary.

Reload queues behind the daemon's other plugin work, such as a running installation or preparation
command, and the daemon answers when the plugin is running again or has failed. Nothing reads the
plugin's status as the reload's outcome: while the reload is queued, `plugin ls`, Settings, and the
logs show the plugin's previous state, and while the daemon stops and starts it, a status read
reports `failed` because the plugin is absent from the runtime catalog until its start completes.

## Plugin sources

Paste one of these source identifiers into **Settings → Plugins**, or pass it to
`pimi plugin install`. `pimi plugin add <source>` and `pimi plugin install <source>` are aliases.
The CLI resolves relative directory paths from your current working directory and expands `~`
to your local home directory, preserving any `:plugin/path` suffix. With `--host`, use an absolute
path that exists on the daemon host; plugin files are read there and are never uploaded by the CLI.
Paths entered in Settings resolve relative to the daemon's working directory, and `~` expands to
the daemon's home directory.

| Source                     | Accepted form                                                              | Example                                       |
| -------------------------- | -------------------------------------------------------------------------- | --------------------------------------------- |
| Plugin registry            | `owner/slug` or `host/owner/slug`                                          | `acme/review`                                 |
| Host directory             | Absolute or relative path on the daemon host                               | `/srv/pimi/plugins/review`                    |
| GitHub repository          | `git:owner/repository` or `github:owner/repository`                        | `github:acme/pimi-review`                     |
| Git repository             | `git:<URL or SCP source>`; the prefix is optional for URLs and SCP sources | `git:https://git.example.com/acme/review.git` |
| npm package                | `npm:<name>[@<version, tag, or range>]`; `npm:` is optional                | `npm:@acme/pimi-review@^1.2.0`                |
| Plugin below a source root | Append `:relative/plugin/path` to a directory, Git, or npm source          | `github:acme/monorepo:plugins/review`         |

Git URLs use `https://`, `http://`, `ssh://`, `git://`, or `file://`. SCP sources use
`user@host:path`. `file://` selects Git acquisition, not directory installation.

npm names are lowercase unscoped `name` or scoped `@scope/name`. Each component starts with a
letter or digit and then contains letters, digits, `.`, `_`, or `-`. After the package name, an
optional `@` introduces an exact version, distribution tag, or npm semver range. Omitting it means
`latest`. Quote shell arguments containing spaces or comparison operators. npm aliases, tarball
URLs, and npm's `file:` specifications are not plugin source identifiers; use a directory or Git
source for those locations. Use the `npm:` prefix for an unscoped package with both a selector
and subdirectory (`npm:review@1.2.0:nested`); without it, `user@host:path` is an SCP Git source.
The package registry validates the selected version, tag, or range.

Pimi resolves an identifier in this order:

1. A bare `owner/slug` is a registry id; local directory sources are `.` or `..`, or start with `./`, `../`, `.\`, `..\`, `/`, `~`, a Windows drive (`C:\` or `C:/`), or a UNC (`\\server\share`) prefix.
2. Otherwise, recognize `npm:`, `github:`, or `git:` before interpreting a subdirectory suffix.
   `git://` is a Git URL scheme. An explicit prefix selects acquisition of that kind.
3. Recognize a final `:relative/plugin/path` only when its suffix contains no empty, `.` or `..`
   segments. A lone `.` selects the source root. Both `/` and `\` separate suffix segments; use `/`
   across hosts. URL ports and the separator in an SCP source stay part of the source. A suffix
   that does not satisfy these rules stays part of the identifier.
4. Resolve bare `owner/slug` through the default plugin registry and `host/owner/slug` through
   that registry host. Resolve Git URLs and SCP sources as Git. `github:` requires
   `owner/repository` shorthand; `git:` accepts it as well as URLs and SCP sources.
5. Resolve a remaining npm package name with its optional selector through the host's registry.
   Reject anything else.

Use `pimi plugin add registry.example.com/owner/slug` to install from a registry. Its records own
the revision and plugin path. Set `PIMI_PLUGIN_REGISTRY` to enable the short `owner/slug` form.
Use `github:owner/repository` or a full Git URL for an explicit Git source.
Private registry credentials use `pluginRegistries: { "host": { "authorization": "Bearer token" } }`
in daemon config. Restart the daemon after changing these startup settings. Credentials go only
to that registry, never to artifact hosts or redirects. Installed plugins retain their recorded
source and registry URL when defaults change.

Directory lookup happens on the daemon host. The app uses the `pimi-plugin.json` ID; the CLI
accepts `--id <runtime-id>` to override it. An existing installation ID is rejected without changing
its enabled state or files.

```bash
pimi plugin install /srv/pimi/plugins/review
pimi plugin install github:acme/pimi-review
pimi plugin install git:https://git.example.com:8443/acme/monorepo.git:plugins/review --ref main
pimi plugin install git@git.example.com:acme/review.git
pimi plugin install file:///srv/repos/monorepo:plugins/review
pimi plugin install npm:pimi-review@1.2.0
pimi plugin install npm:@acme/pimi-review@next
pimi plugin install 'npm:@acme/pimi-review@>=1.2.0 <2.0.0' --id review-staging
pimi plugin install npm:@acme/plugins@^1.2.0:plugins/review
```

`--ref` applies only to Git and accepts a branch, tag, or commit for this installation. Without it,
Pimi installs the remote's default HEAD. Installation selectors do not constrain later updates.

### npm installation and publishing

Install Node.js with npm on the **daemon host** and make `npm` available on the daemon's `PATH`.
The daemon uses that host's npm user/global configuration and environment for registry selection
and authentication, including scope-specific registries. The client does not download packages or
run npm. Loading, enabling, and reloading an installed plugin do not need npm.

The daemon installs each candidate and its production dependencies in an isolated directory. It
keeps the complete dependency tree and `package-lock.json` when activating it. The installed
package and lockfile provide its current version and artifact integrity. A version, tag, or range
chooses content for this installation only.

The installed lockfile records what this installation resolved. Authors submitting npm plugins
with runtime dependencies must also ship the [publication lock](/docs/plugins/publishing#2-lock-installed-dependencies).
For package contents, preparation and submission, see [Publish a plugin](/docs/plugins/publishing).

A failed download, dependency installation, manifest check, preparation command, compilation, or
activation discards the candidate. Other installed plugins keep running. Removing an npm plugin
deletes its managed files; removing a directory plugin keeps your source directory.

## CLI reference

```bash
pimi plugin init /absolute/path/to/plugin
pimi plugin install /absolute/path/to/plugin
pimi plugin install /absolute/path/to/plugin --id another-runtime-id
pimi plugin add owner/slug
pimi plugin add git:owner/repository
pimi plugin add https://git.example.com/owner/repository.git --ref main
pimi plugin add git:owner/monorepo:plugins/review
pimi plugin ls [id]
pimi plugin update <id>
pimi plugin update --all --check
pimi plugin update --all --yes
pimi plugin update my-plugin --version 1.2.0
pimi plugin update my-plugin --ref v2
pimi plugin reload my-plugin
pimi plugin logs my-plugin
pimi plugin disable my-plugin
pimi plugin enable my-plugin
pimi plugin remove my-plugin
```

`ls` and Settings show source identity and the current installed revision without contacting the
remote. Identity includes the selected subdirectory and excludes installation selectors.

`update <id>` checks for an update, shows the current and proposed revision with available review
links, and asks for approval. Declining leaves the installed content unchanged.

- npm checks the package's `latest` version. It offers only a newer version; an installed version
  newer than latest stays installed. Host npm registry/auth configuration governs resolution.
- Git checks the remote's current default HEAD, regardless of the branch, tag, or commit selected
  during installation.
- Directory plugins are skipped; edit the directory and use `reload`.

`--check` only previews, including with an explicit target or `--yes`. `--yes` skips the question.
`--all` checks each configured plugin and reports independent results; one failure does not stop
others. Neither flag permits ordinary npm downgrades.

`--version <version|tag|range>` or `--ref <branch|tag|commit>` selects one matching plugin's update
content and applies it without another question. An explicit npm version can be older. The next
ordinary update checks latest again. Explicit targets cannot be combined with `--all`.
JSON and noninteractive ordinary updates require `--yes`.

Approval acquires exactly the reviewed commit or npm artifact. If it is unavailable or the installed
plugin changed while reviewing, the update fails and asks you to check again. Failed preparation or
activation retains the previous installation. Manual app update review is not available yet.

Put `--host <url>` before a management command when the target is not the CLI's default daemon. `remove`
never deletes a directory source; it deletes managed files for Git and npm sources. The install-time
`--id` is the runtime ID and allows the same directory or repository to be installed more than once.

> **Trust every plugin you add.** `pimi plugin add` and `pimi plugin install` mean “I trust this codebase.” Server code and preparation commands run unsandboxed with the daemon user's access on the daemon host; client contributions run inside Pimi. Dependencies and future updates are part of that decision. With the global `--host` option, commands run on the remote daemon host.

Most plugins should omit `build`. Use it only when the staged checkout must install a dependency
that Pimi does not provide, generate source or assets, or perform another required preparation
step:

```json
{
  "id": "review",
  "requirements": { "pimi": ">=0.8.0" },
  "build": [["npm", "ci", "--omit=dev"]]
}
```

`build` is a list of non-empty argv arrays. Pimi runs each executable directly, without a shell,
from the staged plugin directory after resolving the exact commit and manifest. It never infers a
package manager or commands from lockfiles. Install and update both run `build` before validation,
compilation, activation, or replacement. A failing command reports its output, discards the
candidate, and leaves the installed/running version intact. The daemon log records each command and
output; with the global `--host` option, execution is on that daemon host.

Run `npm run typecheck` before install or reload. Manage plugin source entries with the CLI or
Settings; see [Plugin sources](#plugin-sources) for install syntax.

The daemon-wide **Enable plugins** switch lives under **Settings → Plugins**. A configured plugin remains `disabled` until that switch and the plugin's own enabled state are both on.

The switch is the root `pluginsEnabled` field in `config.json`. After changing it, run `pimi reload --json`. Enabling starts every configured plugin whose own `enabled` value is not `false`; disabling tears down all plugins. No daemon restart is required. Manual edits to plugin source entries are not reloaded; use the plugin lifecycle commands for those.

## Load failures

Use `pimi plugin ls` to read the current status and error.

| Symptom                                                               | Check                                                                                                                                                 |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `This plugin was made for an older version of Pimi`                   | The directory has only an `index.ts` entry. Follow the [migration guide](/docs/plugins/migration).                                                    |
| `Plugin entry points are missing`                                     | Neither `index.client.tsx` nor `index.server.ts` exists with that exact name.                                                                         |
| `server-only module cannot be imported into the plugin client bundle` | Client code imports `server/`. Move the work behind an RPC and import its contract from `shared/`.                                                    |
| `client-only module cannot be imported into the plugin server bundle` | Server code imports `client/`. Register that contribution from `index.client.tsx` instead.                                                            |
| `Node module cannot be imported into the plugin client bundle`        | Client code imports `node:*`. Move the operation to `server/` and call it through an RPC.                                                             |
| Sidebar item is missing                                               | The plugin is `running`, the item is not hidden in Settings > Appearance, its component does not throw, and the client is on the installation's host. |
| Client module is unavailable                                          | Import only the host-provided client modules listed above.                                                                                            |
| RPC rejects                                                           | Check both Zod schemas and the daemon-side handler error.                                                                                             |
| Edited code does not appear                                           | Run `npm run typecheck`, then `pimi plugin reload <id>`.                                                                                              |
| Reload fails                                                          | Read `pimi plugin ls` and `pimi plugin logs <id>`, fix the source error, then reload; Pimi does not restore the previous bundle.                      |
| Plugin exits unexpectedly                                             | Read `pimi plugin logs <id>` for retained initialization, cleanup, stderr, and final crash output.                                                    |
