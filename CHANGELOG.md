# Changelog

[Upstream release history and contributor credits](https://github.com/1ikeadragon/pimi/blob/9eb9f9e9fe879845e4c398b066ef03a60ecc74d9/CHANGELOG.md#0153---2026-11-06)

## 0.18.10 - 2026-12-17

- **Centered subagent & background tasks track bar**: fixed the attached composer track strip drifting to the left edge on wide viewports so it stays centered cleanly above the composer.
- **Show tab-created workspace agents in the sidebar**: additional agent chats started via `+ → New Agent` inside a workspace now appear directly under their workspace row in the sidebar with active selection highlight and one-click switching back and forth with the primary chat (no more orphaned agents).
- **Local file deep links & full link menu**:
  - Fixed single-click handling on local file deep links (`file://` with `:line` suffixes, non-line `#anchor` fragments, spaces in paths, bare `file://` URLs, and links opened from non-workspace views) so single-clicking opens the file directly in a Pimi tab at its target line instead of failing silently or forcing IDE Mode.
  - Added Cmd/Ctrl-click to open local file links in the side pane and expanded the local file right-click menu beyond `Open in IDE` to include **Open**, **Open in side pane**, **Open in IDE**, **Open in default app**, **Reveal in Finder/Explorer**, and **Copy path**.

## 0.18.9 - 2026-12-14

- **Topbar workbench labels**: restored visible `Agent`, `IDE`, and `Attack` text labels on the top titlebar mode switcher.
- **Paper Reader Notes & Highlights sidebar**: replaced thick colored accent stripe bars on highlight cards, inline note cards, and Ask quote blocks with clean uniform hairline cards, subtle color dots, and hover-revealed actions.
- **Wider Skills dialogs**: widened the `SKILL.md` editor modal (`820px` with taller monospace editing area) and the bundled skill picker modal (`640px`) on desktop.

## 0.18.8 - 2026-12-14

- **Source Control (`SCM`) settings & multi-account GitHub overhaul**:
  - Moved GitHub out of a top-level host nav item into **Settings → Source Control** (`scm`) alongside Git clone defaults, updating all in-app deep links and error guidance.
  - Fixed local credential import to discover **every** logged-in GitHub account from the OS keyring across multi-account `~/.config/gh/hosts.yml` entries (preserving the active account as default instead of only importing one account).
  - Replaced noisy per-account button rows and technical jargon with a clean **Active account** dropdown switcher (switch accounts, import from device, or add another account in one click) and compact per-account `···` overflow menus.
- **Minimalist UI polish sweep across every view**:
  - **Icon-first chrome**: made the chat top-right **Action items** trigger an icon-only circular button matching `/btw` and `Review`, switched the topbar mode switcher (`Agent | IDE | Attack`) to compact icon-only segments with hover tooltips, and softened Git/Scripts header button borders and chevrons.
  - **Global surfaces**: scoped global `:focus-visible` outlines off text inputs/textareas with a softer `1.5px` theme ring and slimmed web scrollbars to `6px` low-contrast ghost thumbs.
  - **Chat, Composer & Stream**: calmed the composer rest/focus frame (removing the permanent 3px outer focus halo), dropped redundant toolbar carets, unified model picker typography to `13px`, inset the attached track bar to avoid corner overhang, fixed `"Show all"` right-rail alignment and duplicate live timers on `WorkingStatusLine`, right-sized desktop scroll-to-bottom to `32×32`, and de-boxed `NewTabPanel` rows.
  - **IDE Mode, Changes & Source Control**: removed the 1px seam under active IDE tabs, calmed IDE sidebar headers to sentence-case, hid `+0 -0` on clean repos, added `tabular-nums` in `DiffStat`, right-aligned Source Control refresh (moving `"checked Ns ago"` out of the visible summary to stop 1-second text jitter), and replaced boxy `WT` badges with quiet borderless metadata.
  - **Left Dock, Review, Tasks, Skills, Settings, Spaces & Memory**: separated active vs. inactive dock navigation hierarchy with a divider above `Projects`; hoisted **Review** into the Pimi titlebar (`inPimiTitlebar`), simplified PR branch metadata (`author · head → base`), and calmed inbox filters; fixed the 3px Tasks checkbox misalignment and row padding; hid disabled single-host selectors in Skills/Hooks; upgraded Settings search to `SearchField`, calmed sidebar group labels, tightened page titles, and hid the disabled idle `Update` button; merged the double Spaces Library header with calm neutral cards and removed decorative timeline spines/bullets in Memory.

## 0.18.7 - 2026-12-14

- **Left sidebar, project hierarchy, lineage & status icon polish**:
  - Upgraded generated sidebar project icons from `8×8` color dots to full-slot `16×16` rounded squircle identity tiles with crisp monogram initials and subtle borders, fixing theme-aware project chevrons and matching custom uploaded icons.
  - Indented project child sessions cleanly beneath strengthened project headers (with quiet tabular counts when collapsed), unified Status mode, Show more, and New workspace rows onto the same `26px`/`30px` density scale, and balanced header icon sizing.
  - Upgraded the sidebar **Lineage** tree with a `GitFork` lineage glyph, collapsed worker count + live aggregate status dot, a `1px` vertical tree connector rail, fixed spacer alignment, and cleaner worker rows.
  - Unified sidebar status icons across workspace rows, status group headers, and lineage subagents: animated `StatusRing` (`working`), amber `CircleAlert` (`needs_input`), red `CircleX` (`failed`, removing the orphaned folder fallback), soft-ringed emerald dot (`attention`), and a delicate muted `Check` (`done`).
- **Fix newly added skills not appearing in `/` slash-command autocomplete**:
  - Removed permanent `Infinity` draft command caching, tightened command query staleness to `15s` with window-focus refetching and a quiet refresh when opening `/`, and invalidated command queries + `SlashCommandsCache` immediately on skill create/edit/reconcile/uninstall.
  - Deepened server `SlashCommandsCache` fingerprinting to track child skill folders and `SKILL.md` mtimes (including git repo roots), added live skill reloading for Claude (`reloadSkills()`), Codex (`forceReload: true` + `.agents/skills` discovery), and OMP (`getCommands()`).
- **Redesign GitHub Settings with browser sign-in & fix Review Inbox loading**:
  - Added native **GitHub OAuth Device Flow** (`scm.github.oauth_device.*`) for zero-paste browser login when an OAuth App Client ID is configured, plus an out-of-the-box browser sign-in flow with pre-selected scopes and 1-click **Paste & connect**.
  - Fixed **Import existing login** to also import tokens stored in the OS keyring, redesigned GitHub account rows (avatars, display names, source badges, persistent health/quota verification, missing-scope warnings), collapsed advanced Enterprise/OAuth/routing fields, and removed duplicate import buttons.
  - Fixed Review Inbox `"Some sources did not load"` handling so total failures render a full warning alert with a **Connect GitHub** action (without showing `"No pull requests"` or persisting failed snapshots), fixed React Query invalidation keys across Review/Changes/PR panels, cleared server `changeRequestReader` caches on credential changes, and surfaced clearer SAML SSO / HTTP 422 scope messages.

## 0.18.6 - 2026-12-14

- **Redesigned `/btw` Side Thread & Paper Ask UI polish**:
  - Overhauled the `/btw` side-thread drawer (`BtwDrawer`) and chat floater trigger with a calm, low-noise header (`Side thread · /btw`), removed the redundant context banner and instructional wall of text, centered the empty state, added animated pulsing thinking dots, borderless soft user pills, and sleek inline copy/insert actions.
  - Replaced the raw bordered `/btw` input and flat send arrow with a native Pimi elevated composer surface: suppressed browser focus-ring flashes on click (`outline: none` + quiet neutral focus border/halo) and upgraded Send/Stop to a crisp `28×28` circular disc control.
  - Applied the same cohesive polish to the Spaces Paper Reader **Ask Pimi** sidebar (`AskDrawer`), replacing verbose empty-state copy with clean prompt cards, fixing dark-mode send-button contrast (`var(--accent-text)`), unifying quiet focus states across all Paper Reader inputs, and making `Escape` inside popovers/drawers close only the active popover without dismissing the reader.
- **Fix Spaces Paper Reader button hit-testing & Paper Ask availability**:
  - Eliminated macOS Electron `-webkit-app-region: drag` bleed from the hidden underlying workspace tab bar (`#pimi-console-content[inert]`) through the Spaces `WebContentsView` by disabling `TitlebarDragRegion` via context while covered, adding a CSS backstop in `index.html`, and marking `.pr-topbar` controls `no-drag` so `Notes`, `To Read`, `Original`, `Split`, `Reader`, `Ask`, and `Appearance` are 100% clickable across their entire hitboxes.
  - Fixed `"Paper Ask is unavailable."` by adding a dedicated `2 MB` JSON body parser for `POST /api/pimi/spaces/ask` before Express's default `100 KB` limit, compacting client fallback excerpts to ~36 KB, switching premature `req.on("close")` disconnect handlers to `res.on("close")` (guarding `!res.writableEnded`), and deduplicating cumulative vs. delta `assistant_message` stream events in `BtwService`.
- **Seamless in-chat provider handoff hardening & cleanup**:
  - Audited and tightened the in-chat seamless provider handoff flow end-to-end across protocol, client, server, and app (`provider-switch-store`, handoff controller/summarizer/history/transcript-file, limit-fallback, SQLite timeline store, and model/mode selectors) for reliable mid-session provider switching, clean state reconciliation, and zero lint/typecheck drift.

## 0.18.5 - 2026-12-13

- **First-class native GitHub SCM (zero `gh` CLI dependency)**:
  - Replaced all `gh` CLI binary dependencies with a native Node `fetch` REST + GraphQL client (`github.com` and GitHub Enterprise hosts), private `0600` multi-account credential store (`$PIMI_HOME/scm-credentials.json`) with per-org/owner auto-routing, cross-origin redirect token stripping for Actions job logs, and GraphQL partial-error salvage.
  - Added **Settings -> GitHub** for connecting multiple Personal Access Tokens, 1-click local credential import, live token & rate-limit testing, per-host default switching, per-owner routing rules, and HTTPS/SSH clone protocol configuration, plus direct **Connect GitHub** actions across Onboarding, Changes, and Review Inbox.
- **Add `/btw` (By-the-Way) side-question mode & PDF Reader `Ask Pimi` agent sidebar**:
  - Added `/btw [question]` (alias `/aside`) and a top-right `/btw` toggle in chat panels that opens a docked right sidebar running fast, ephemeral, tool-free side questions grounded in live chat context — works even while the main agent is actively mid-turn without queuing or polluting the main thread.
  - Upgraded the PDF Reader Ask action (topbar, text selection, and highlight cards) to open a mirrored right-hand **Ask Pimi** sidebar right beside the PDF with live streaming answers grounded in the paper, active page, and quoted passage, plus one-click **Save to notes** and **Open in Agent Console** handoff.
- **PDF Reader & IDE UI/UX polish**:
  - Fixed top-right controls when viewing a PDF: made Electron titlebar `Agent` / `IDE` / `Attack` / `Agents` / `Back` buttons properly dismiss Spaces, fixed Open original source links in Electron, made the reader topbar responsive so Copy / Open Source / Remove never clip off-screen, and surfaced error banners properly.
  - Fixed Table of Contents (`Contents`) reliability across main-sidebar toggles with viewport-reactive layout, explicit CSS rail widths, a close button, and heading-first outline matching; prevented `spacesView.resume()` from polling while a PDF is open.
  - Added a unified **Appearance (`T`)** popover in the PDF topbar working across `Original`, `Split`, and `Reader` modes with 5 page tones (including **Night** dark-reading mode for PDFs), font-size controls, and reading aids; fixed `FontSizeRow` input sync in Settings -> Appearance.
  - Fixed typing clobber & caret jumps in Notes/Highlight Notes during debounced saves, eliminated `PdfPageCanvas` double-renders, fixed zoomed PDF left-edge scroll clipping, moved margin sticky pins cleanly outside the page text, and fixed selection popover scroll detachment and cross-page selections.
  - Refined the IDE diff view line-comment `+` button to a compact `15x15px` on-brand surface control that fits cleanly inside the line height without overlapping code text.

## 0.18.4 - 2026-12-12

- Overhaul **IDE Mode** for native speed, visual density, and multi-worktree reliability:
  - **Multi-worktree folder discovery & Source Control fixes**: discover linked worktrees directly via `.git/worktrees/*/gitdir` and bare repositories (`*.git`, `.bare`) with breadth-first scanning, macOS symlink normalization, cache/build directory skipping, graceful `EACCES`/`EPERM` skips, and instant branch parsing from `HEAD`; retain `NestedChangesService` folder state for `30s` across Files ↔ Source Control switches, cancel discovery cleanly on disconnect, skip unignored 250k-entry recursive scans on non-git parent folders, settle `observeCheckoutDiff` failures into an error state instead of an infinite spinner, and render progressive Source Control rows immediately with `WT` worktree badges, clickable clean repos, and a built-in filter bar.
  - **Editor, file tree & resize smoothness**: stop reconfiguring CodeMirror's theme compartment on every keystroke/cursor move, skip redundant local-edit `toText`/`doc.eq` round-trips, memoize `lineCount` and `SourceEditor`, debounce Myers gutter line-diffing off the typing transaction, memoize file tree rows with lazy-mounted context menus and lower `windowSize`, decouple tab close-hover from `WorkspaceScreen`, optimize `useAddFileToChat`, and rAF-coalesce explorer drag previews and chat `ResizeObserver` updates (removing per-frame `flushSync` storms).
  - **Slim, crisp IDE chrome**: tighten IDE titlebar (`34px`), replace floating pill tabs with flat edge-to-edge `34px` IDE tabs (hairline borders + `2px` focused top accent), restore crisp `1px` split dividers, narrow `IdeActivityBar` (`38px`), align the Explorer header flush to `34px` with `PanelLeft`, slim the Explorer root bar (`26px`), shrink the editor status footer (`24px`) and breadcrumbs (`20px`), and disable `< 500px` mobile header fallbacks in IDE panes.
  - **Redesigned right-hand IDE Chat**: add a direct `+` New Chat button opening a ready-to-type `draft` tab (and seed `draft` instead of `NewTabPanel` when empty), give IDE Chat a stepped `surfaceChrome` sidebar surface with matching dark-mode composer fade, constrain `ChatSidePanelFloater` so it never clips, switch user prompts to full-width subtle cards, tighten transcript/composer padding and `32×32` scroll button, and keep **Mode** and **Model** directly clickable on the narrow IDE composer toolbar.

## 0.18.3 - 2026-12-12

- Upgrade **PDF Highlighting & Note-Taking** in Pimi Spaces to a rich native reading experience:
  - Fix PDF.js v6 `TextLayer` sub-pixel alignment (`setLayerDimensions` + `--total-scale-factor` + exact canvas metrics) and normalize multi-span selection rectangles into smooth continuous highlighter ribbons.
  - Add 5 highlight colors (**Yellow**, **Green**, **Blue**, **Pink**, **Purple**) plus **Underline (`U`)** and quick keyboard shortcuts (`1`–`5`, `U`, `N`), synced across both `Original` PDF and `Reader` modes.
  - Add an anchored frosted-glass **Inline Note Card** directly on any highlighted passage (open by clicking an existing highlight or color-matched **Margin Sticky-Note Pin** in the PDF right margin, with `⌘+Enter` save, `Esc` dismiss, and exact-coordinate jump + pulse ring).
  - Upgrade the **Notes** drawer into a filterable **Notebook** (`All`, `Notes`, 5 color filter dots, full-text search, inline click-to-edit notes on every card, one-click `Export MD`, plus Paper Scratchpad) and include attached notes in **Ask Agent** prompts.
- Fix **macOS chat thread scroll-up jump bug** where a small upward trackpad swipe jumped far up the thread:
  - Switch `createReadingAnchor()` to store viewport-relative `viewportOffset` (`row.top - scrollTop`) and project `Math.max(0, row.top - viewportOffset)` directly so Chromium clamping `scrollTop` on content shrink never triggers double-subtraction upward jumps; sync `viewportOffset` after clamped programmatic writes.
  - Pass `initialOffset` to TanStack `useVirtualizer` so crossing the 100-item virtualization threshold never resets `scrollTop` to `0`.
  - Gate `useResidentWindowFollow` oldest-end trims and `collapseToRecent()` on strict `followOutput` (`onFollowingEndChange`) rather than the 64px `nearBottom` UI threshold so a small upward scroll never tears down rows above a detached reader.
  - Synchronously disable native CSS `overflow-anchor` on user detach, refresh live DOM row geometry when detaching from live streaming output, and align `measuredRowHeights` to integer `offsetHeight` on Retina displays.

## 0.18.2 - 2026-12-11

- Add **PR Review Walkthrough Mode** alongside the default GitHub view (`GitHub | Walkthrough` switcher for both Pull Requests and local Worktrees):
  - Grounded in real static analysis with zero regex heuristics: uses the full **TypeScript Compiler API** AST (`typescript`) for TS/TSX/JS/JSX (including field-by-field Zod schema extraction, interfaces, type aliases, enums, functions, methods, classes, and React components) and real **Lezer LR CST** parsers (`@pimi/highlight`) for multi-language support (Python, Go, Rust, Java, C/C++, C#, PHP, Elixir), falling back honestly to file-level diffs when no LR parser exists.
  - Builds a formal **Typed Semantic Change Dependence Graph (SCDG)** with Chianti-style hunk-to-AST attribution, before/after **Schema Field** and **Function `IN` / `OUT` contract diffing**, formal breaking-change detection, **Tarjan SCC** cycle detection, **Kahn's topological layering**, and exact downstream **blast radius** computation.
  - Renders a deterministic **Sugiyama layered DAG** interactive canvas (with pan, zoom, fit, node reveal, and smooth cubic Bézier semantic dataflow curves) featuring `Symbols & Schemas | Files` granularity, `Current Step | Full PR` scoping, `All / Schemas / Signatures / Breaking` filters, a collapsible topologically ordered **Walkthrough Steps** rail, and a right-hand **Inspector** showing **What Goes In**, **What Comes Out**, schema field diffs, and one-click **Open diff** jumping straight to the file and line in GitHub Mode.
- Refine **Spaces Canvas** architecture icons, curved connectors, and drawing focus:
  - Stamp, drag-drop, and swap architecture vector icons as compact `76×76` label-less tiles (keeping the legend/picker for names, with double-click still available for optional captions).
  - Render directional port-dragged and shape-bound arrows as smooth cubic Bézier curves with `startPort`/`endPort` tangents and arrival-tangent arrowheads across both live DOM/SVG and server PNG renders.
  - Keep `.spaces-frame` borderless while selecting cards or drawing continuously with the Pen tool so borders never interrupt sketching.
- Add a searchable **Show Ask Pimi icon** toggle (`settings.pimiVoiceButton`) across **Settings > General**, **Settings > Voice** (above Ask Pimi history), and **Settings > Chat**, and clarify the floating icon tooltip (`Ask Pimi · Start/Stop listening`).

## 0.18.1 - 2026-12-10

- Add a built-in **Developer Architecture Vector Icon Library** to Pimi Spaces for both human canvas design and chat agent diagramming:
  - Ship 66 vector architecture icons in `@pimi/protocol/spaces-icons` across 8 categories: **AWS** (Lambda, EC2, S3, DynamoDB, RDS, API Gateway, SQS, SNS, CloudFront, ECS, EKS, Bedrock), **GCP** (Cloud Run, Compute Engine, Cloud Functions, GCS, BigQuery, Spanner, Cloud SQL, Pub/Sub, GKE, Vertex AI), **Kubernetes** (Cluster, Pod, Deployment, Service, Ingress, Volume, Helm), **Databases & Storage** (SQL, NoSQL, Cache/Redis, Vector DB, Graph DB, Time-Series, Search, Object Store), **Queues & Streaming** (Queue, Kafka, Event Bus, DLQ, Webhook, Cron), **Network & Edge** (Load Balancer, API Gateway, CDN, DNS, Firewall/WAF, VPC, Reverse Proxy), **AI / ML** (LLM, AI Agent, Embeddings, RAG, GPU, MCP Tools, Eval), and **Core Infra** (User, Web App, Mobile, Server, Microservice, Container, Auth, Monitoring), with fuzzy alias resolution and closest-match suggestions.
  - Add an **Icons (`K`)** tool and left-docked, searchable, categorized `#spaces-icon-picker` drawer on the Spaces Canvas supporting click-to-stamp, drag-and-drop placement, 4-corner resize, magnetic N/E/S/W arrow coupling, inline label editing, contextual icon swapping, and full persistence.
  - Add the `list_pimi_space_icons` Spaces MCP tool, extend `create_pimi_space_diagram` and `edit_pimi_space_diagram` with first-class `icon` nodes, and rasterize crisp vector icon tiles in server PNG renders (`renderDrawingPng`) for visual agent inspection.
- Fix **steering and queuing with text annotations** mid-turn and transient OpenCode tool bridge errors:
  - Guard `OpenCodeV2Session.steerActiveTurn()` when closed/exited and automatically retry `connection.bindSession()` after reconnecting in `startTurn()` so transient Pimi tool bridge reloads or stale bindings recover transparently.
  - Roll back `"pending"` rows in `MessageReceipts` when `send()` fails prior to provider dispatch so retries succeed cleanly instead of locking with `agent_request_outcome_unknown`, while keeping post-dispatch duplicate protection intact.
  - Return `{ status: "inactive" }` from `AgentManager.steerOrReplaceActiveTurn()` when an active turn finishes cleanly during steering admission so `startAgentRun()` starts the next turn seamlessly.
  - Include full annotation/attachment signatures and `activeTurnBehavior` in composer `retryKey` to prevent `agent_request_key_conflict` when editing annotations, and restore attachments before text on failed submit/edit rollback so inline annotation chips stay intact.

## 0.18.0 - 2026-12-07

- Fix queued annotations and text attachments breaking `fetch_agents_response` and triggering a desktop reconnect loop (#7):
  - Normalize `QueuedAgentMessageSchema.attachments` via `normalizeAgentAttachments` (matching `user_message`) so `zod-aot` no longer silently drops `"text"` attachments (annotations, workspace files, browser elements, plugin resources) and corrupt persisted attachments are dropped safely instead of poisoning agent list fetches.
  - Add a build-time invariant check in `packages/protocol/scripts/generate-validation-aot.mjs` that fails codegen if any outbound `z.discriminatedUnion` contains an option `zod-aot` would silently drop.
  - Serialize metadata objects and `Error` fields (`name`, `message`, `code`, `stack`) in `DaemonClient`'s console logger so Electron `main.log` records actionable error details instead of `[object Object]`, stop `DaemonProtocolError` from tearing down healthy WebSockets, and apply exponential backoff across repeated subscription bootstrap failures.
- Fix `"Cannot replace agent … because its active run cancellation was not acknowledged"` and OpenCode provider reliability across v1 and v2:
  - Overhaul OpenCode v2 `SessionTurns.interrupt()` to abort pre-dispatch `submit()` immediately via a per-turn `AbortController`, clear pending permissions best-effort, cap `session.interrupt()` at `1.5s` (treating 404/already-idle as acknowledged), fast-poll background recovery (`150ms`), clear `this.stopping` in `finally` so failed stops never poison `startTurn()` or `steerActiveTurn()`, and settle idle interrupted/shutdown turns without deadlocking.
  - Fix OpenCode v2 `SessionPermissions.reconcile()` to prune resolved permissions and forms, forward child permission resolution events before root-session filtering, add a 30s timeout for non-SSE requests in `createGuardedFetch`, guard `steerActiveTurn()` on slash commands / pre-dispatch / inactive rejections, stop hardcoding `agent: "build"` on session creation, normalize `"default"` thinking variants, and guard shared `V2Runtime.acquire()` startup against single-caller aborts.
  - Fix OpenCode v1 `interrupt()` 2s timer collision (lowered internal abort cap to `1.5s`), wire pre-dispatch abort checks in `startTurn()`, reset poisoned `abortSettlement`/`turnState` in `reconnect()`, guard against trailing `session.idle`/`session.status(idle)` pairs prematurely completing the next queued turn, guard `reconcileAfterGap()` before dispatch acceptance, fix `steerActiveTurn()` error leaks, and check SDK errors in `respondToPermission()`.
  - Fix `AgentManager.cancelAgentRunNow()` synthesizing a phantom autonomous run when `lifecycle === "running"` is held only by `pendingReplacement`, and restore `idle`/`error` lifecycle when a replacement fails so agents never wedge in `"running"`.
- Fix server and client message queueing & steering edge cases:
  - Prevent auto-drain and idle-queue fallback from interrupting a newly started turn (`replaceRunning: false` / `AgentBusyError`), skip draining archived agents (`unarchive: false`), prevent double-send in `handleSendQueuedAgentMessageNowRequest` when a socket aborts or start-wait times out after dispatch, and drain stranded queues after concurrent turn completion, permission resolution, and out-of-band slash commands.
  - Harden `SqlQueuedMessageStore` (`claimNext` skips malformed head rows, `enqueue` replaces corrupt duplicate IDs cleanly, `reorder` updates stored JSON `updatedAt`).
  - Serialize per-agent client queue RPCs (`enqueue`, `remove`, `edit`, `reorder`, `sendNow`) with canceled-optimistic-ID tracking so image encoding never reorders items, deleted optimistic items never resurrect, and "Send now" never double-sends; preserve inline annotation chips across sync and cross-device Edit (`restoreSentChips`), and display attachment titles in the queue tray.

## 0.17.100 - 2026-12-07

- Add **Paper Highlights & Ask Agent** inside the Spaces Paper Reader:
  - Render a selectable PDF.js `TextLayer` over every Original PDF page and match saved highlights in `Reader` mode (`<mark class="pr-hl-mark">`).
  - Show a floating selection bar above any highlighted passage with **4 highlight colors** (yellow, rose, mint, sky), **Ask Agent**, **Note**, and **Copy**.
  - Persist highlights in Spaces item metadata (`highlights`), index highlighted quotes in Spaces search, and list all highlights inside the **Notes** drawer with one-click jump-to-page, `Ask`, and delete controls.
  - Wire **Ask Agent** (from a text selection, a saved highlight card, or the topbar `Ask` button) over Electron desktop IPC (`pimi:workspace:ask-agent`) to dismiss the Spaces overlay, bring Pimi chat into focus, and pre-fill the active chat composer with the paper title, `space:<id>`, page number, and quoted passage.
- Fix **Paper Reader buttons** becoming unresponsive after clicking `Focus`, `Reader`, or `Status` inside the full-viewport reader:
  - Move the Focus spotlight cursor tracking in `PdfCanvasViewer` to a direct DOM CSS variable ref (`--focus-y`) instead of React state so pointer movement no longer triggers 120Hz re-renders that starve clicks.
  - Replace Radix `Tabs`, `Select`, and `Tooltip` primitives inside the modal `<dialog>` with direct click controls and local responsive state in `PaperReaderApp`.
- Fix **Spaces Canvas `Space` + drag panning** and double-click cursor flicker:
  - Handle `Space` `keydown`/`keyup` in the capture phase (blurring previously focused toolbar/card buttons) and route capture-phase `pointerdown` panning so holding `Space` + left-click drags smoothly from anywhere on the canvas.
  - Raise the card drag threshold (`6px`), skip drag/marquee gestures on `event.detail >= 2`, and clear drag cursor classes on `dblclick`.

## 0.17.99 - 2026-12-07

- Add native **LaTeX & KaTeX math rendering** across chat messages, Markdown file previews (`FileMarkdownPreview`), plans, review threads, and all Markdown surfaces:
  - Enable MD4C `latexMath` parsing with KaTeX on Desktop/Web (`katex`) and native RaTeX rendering on iOS & Android (`enableMath: true` + `vendor-ratex.mjs` asset restoration in `scripts/prepare-native-markdown.mjs`).
  - Support `$...$`, `$$...$$`, `\(...\)`, `\[...\]`, and fenced ` ```math ` / ` ```katex ` blocks while preserving code fences, inline code spans, currency amounts (`$10`), and math angle brackets (`<x>`), and keeping multi-line display equations intact across streaming boundaries.
  - Add theme-adaptive `math` and `inlineMath` typography styles so equations render cleanly across all light, dark, and backdrop themes.
- Fix blank Paper Reader **Table of Contents** in the macOS/Desktop Electron app:
  - Scope topbar navigation rules (`nav`, `[data-workspace-chrome] nav :is(button, a)`, `[data-workspace-chrome] nav span { display: none }`) in `pimi/public/style.css` strictly to `.topbar nav` so desktop chrome CSS no longer hides TOC labels or crushes `.pr-toc-item` buttons to 33×30px.
- Fix **Spaces theme switching** getting stuck across built-in, backdrop, system, and plugin themes:
  - Add complete CSS palettes for all 48 built-in Pimi appearances in `pimi/public/style.css` and `pimi/server.mjs` (including `sky-cirrus`..`sky-storm`, `pixel-8bit`, `game-boy`, `terminal-green`, `terminal-amber`, and all 20 `ascii-*` themes), clear default `blush`/`paper` textures and enable transparent canvas backdrops across all 30 window-backdrop appearances, sync OS `nativeTheme` updates in `system` mode, and sync custom plugin theme palettes live over desktop IPC.

## 0.17.98 - 2026-12-06

- Upgrade the Spaces Paper Reader to a first-class full-viewport (`100vw × 100dvh`) view:
  - Opening a paper fills the entire screen in `Original` view by default with a single calm top bar (`← Spaces`, `Original | Split | Reader`, status, collapsed-by-default `Notes` drawer) and a translucent floating bottom HUD pill — removing modal chrome, stacked sub-toolbars, and the bottom footer bar for maximum reading real estate.
  - Rename `Indent` mode to **`Reader`** (`Original | Split | Reader`), render smart-cropped inline PDF.js figures/charts above `Figure N` / `Table N` captions (clickable to jump to the original page, with zero card-header clutter), prune chart-axis label noise between prose and figures, and keep spatial clause indentation toggleable via `Clauses`.
  - Add a feathery cursor-tracking **Focus reading lamp** spotlight to **`Original`** PDF view (works across both `Original` and `Reader` modes).
  - Fix the PDF **Maximize** (`⤢`/`⤡`) toggle to collapse sidebars & split panes into true full-width Zen reading and restore the previous layout cleanly; clicking the `100%` readout resets zoom.
  - Fix PDF Contents/TOC in packaged Electron desktop installs: allow dedicated Web Worker requests (`/pdf.worker.min.mjs` and `/api/spaces/pdf`) in `pimi-workspace-session.ts`, resolve Homebrew/local `pdftotext`/`pdfinfo`/`python3` paths in GUI-launched macOS apps, self-heal previously empty PDF text caches, add a zero-dependency client-side PDF.js text extraction fallback, strip printed Page-2 TOC duplicates from fallback outlines, and allow `View PDF` popups on arXiv embeds.
- Add synced **reordering of queued messages** while waiting to be sent:
  - Add `reorder_queued_agent_messages_request`/`response` protocol RPCs, atomic SQLite `SqlQueuedMessageStore.reorder` + `AgentManager.reorderQueuedMessages` broadcasting live updates to all connected devices, and cross-platform drag-and-drop handles + Move Up/Down buttons + queue order indices in `QueuedMessagesTray` (Desktop, Web, Android, and iOS).

## 0.17.97 - 2026-12-06

- Overhaul Spaces canvas navigation, selection, and intelligent shape attaching:
  - Restore intuitive single-click-and-drag marquee box selection on empty canvas AND empty transparent areas inside drawing frames (no more grabbing hand cursor hijacking Select mode; two-finger trackpad scroll/pinch continues to pan & zoom smoothly in every tool, with Hand `H`, `Space`+drag, and middle-click drag for explicit drag-panning). Fix cursor scoping across Hand, draw, and marquee modes, clear stuck `Space` cursor on window blur, support additive `Shift`+marquee, and use exact segment-rectangle intersection for diagonal arrows/lines/pen strokes.
  - Make shape attaching intelligent: add N/E/S/W quick-connect port handles around any selected shape/text to drag-attach arrows directly from Select mode, pre-click hover snap feedback in Arrow/Line tools, one-click `Connect` (`C`) for 2+ selected shapes (same-frame or across separate drawing cards) and `Group` (`⌘G`) to merge selected frames, `text` elements as connectable targets, smallest-enclosing-shape & closest-edge snapping (so nested shapes inside container boxes always select/attach accurately), clean cross-frame border previews + snap dots, parallel/bidirectional connector separation, deferred endpoint detach (clicking a bound handle no longer unlinks it), and magnetic snap-on-drop when dragging free connector bodies.
  - Fix multi-frame atomic undo/redo across merge/detach/connect/group, prevent click-through on overlapping cards, eliminate 3-second poll snap-back during position saves, fix `cloneElements` & bound connector normalization, preserve card selection across updates, support multi-card removal, and add arrow-key nudging, `[`/`]` z-ordering, `⌘C`/`⌘V` element copy/paste, and cross-frame alignment guides.
- Fix message queueing and steering synchronization across Android, Desktop, and Daemon:
  - Move queued human messages to daemon-authoritative SQLite persistence (`agent_queued_messages` + `agent_images` blob persistence) synced live across all connected devices via `AgentSnapshotPayload.queuedMessages` and atomic `queue_agent_message` / `remove_queued_agent_message` / `send_queued_agent_message_now` RPCs, with daemon-owned natural turn-completion auto-draining (never auto-draining on Stop/Cancel, never racing across devices, and surviving mobile backgrounding/restarts).
  - Bring full queue/steer composer parity to Android (remove desktop-only `showPimiQueueControls` gate so Android gets Steer instead of accidental Interrupt, Remove buttons, non-empty draft guard on Edit, queue icon, and visible Queue/Steer controls).
  - Fix live steering sync bugs: preserve `attachments` & `images` (and keep textless image/attachment-only messages) in `applyCanonicalUserMessageEvent`, stop optimistic steers from splitting streaming assistant bubbles in `head`, reconcile canonical `turnId` in `mergeUserMessages`, add fallback `pendingSteerClientMessageIds` echo correlation to Codex `steerActiveTurn`, and reuse `clientMessageId` across unchanged send retries for daemon deduplication.
- Fix OpenCode v2 bridge reconnection after Pimi restarts and location activation timeouts (#6): detect Bun top-level `TypeError: ECONNREFUSED`, `TimeoutError`/`AbortError`, and HTTP 401/403/404 stale bindings in `shared-bridge-plugin.mjs` so dead bindings are replaced cleanly on rebind, add exponential backoff and diagnostic status tracking in `readiness.ts`, and add a direct `pimi.bridge.bind` fallback in `shared-service.ts` with accurate error messaging.
- Harden provider reliability parity across Claude, Codex, and Antigravity (AGY)/ACP: add bounded JSON-RPC/turn/shutdown timeouts, explicit stdin write error handling, stale child-handle teardown guards, and serialized idle-disconnect respawn locking in `acp-agent.ts`, `antigravity-acp-agent.ts`, `claude/agent.ts`, `codex-app-server-agent.ts`, and `codex/app-server-transport.ts`.
- Fix Local Wi-Fi pairing & remote reconnection stability across phone Wi-Fi switches and app foregrounding: persist LAN pairing port and access code atomically across daemon restarts, enable TCP keep-alive (`socket.setKeepAlive`), claim session leases on `hello`, perform make-before-break WebSocket replacement on reconnect, isolate probe client IDs, accelerate foreground/network-restore reconnection, and fix offline fast-fallback resets in `host-runtime.ts`.
- Add **Settings → General → Workspace Mode (`Development` vs `Research`)**: non-destructively transform Pimi between a full software engineering workspace and a calm, focused research/chat UI (hiding git branch/diff/script/IDE/terminal chrome in Research mode while preserving existing workbench state and settings navigation).
- Add **Spaces Library, First-Class PDF Support & Pimi-Native Research Paper Reader**:
  - Add a theme-adaptive Spaces **Library** gallery (`Canvas | Library` switcher) with book-cover cards, reading queue (`To Read`, `Reading`, `Done`), smart automatic tagging (`Auto-tag` per item or entire library, toggleable auto-tag on import), persistent per-item notes, and hybrid full-text search across PDF text, tags, and notes.
  - Add first-class PDF upload/drop support (up to 24 MB) with Poppler (`pdftotext -q`) extraction (Python `fitz`/`pypdf` and pure-Node stream fallbacks) and full agent MCP support.
  - Build a dedicated Research Paper Reader using **Radix UI** (`@radix-ui/react-select`, `@radix-ui/react-tabs`, `@radix-ui/react-tooltip`), **Framer Motion** (`motion`), **Lucide** icons, and **Mozilla PDF.js** (`pdfjs-dist`): collapsible **Left Table of Contents** (embedded PDF.js hierarchical outlines + structural heading detection with live scroll-spy and synced jumping), HiDPI virtualized PDF.js `<canvas>` rendering for crisp figures and diagrams, draggable **Split** pane, calm 100%-verbatim editorial **`Indent`** reading sheet (spatial clause indentation, subtle page tints, Focus mode, font scaling), and an animated Pimi-native **Notes & Tags** drawer.

## 0.17.96 - 2026-12-05

- Make the floating `Annotate` selection button solid opaque (`theme.colors.popover` surface behind the button) so underlying text never bleeds through on dark themes such as Dark Peachy.
- Add a Mic button with real-time live voice dictation inside both the desktop/web `AnnotationNoteEditor` popover and the compact/mobile `AnnotationSheet`, streaming words live at the cursor with inline volume meter, timer, cancel/restore, done-editing, and Enter-to-save controls.

## 0.17.95 - 2026-12-05

- Stream real-time live voice transcription directly into the chat composer as you speak: keep the editor visible while dictating with a compact inline dictation toolbar (`DictationInlineBar`), splice live partials at the cursor without losing existing draft text or chips (rendering committed phrases solid and trailing provisional words subtly muted, with clean `Esc` draft restore and single-step undo), drop client audio chunking from 1000ms to 250ms, add pause-aware phrase auto-commits (`dictation-stream-manager.ts`), and fix silence gating, commit buffer-rotation race, and adaptive decode throttling in `SherpaParakeetRealtimeTranscriptionSession`.
- Fix P0/P1 Autoresearch reliability bugs: include `candidateId` in `$PIMI_OUTPUT` to eliminate parallel-eval score collisions (`evalParallelism > 1`), fix `unattendedMode()` crashing OpenCode and Pi providers, estimate Codex USD spend via `prices.ts` so `budget.maxCostUsd` works across all providers, fix `commit()` promoting noisy unpromotable outliers over valid winners, fix `resume()` on failed and budget-extended runs, make `RunStateSchema` backward-compatible with older runs, prevent worktree leaks on spawn failure, cancel timed-out/aborted turns before retrying, clean up `"running"` node phases on pause/stop, prepare researcher worktrees (`inputs`/`sharedPaths`), refresh `inputs` before every repeat, preserve `$PIMI_OUTPUT` on non-zero exit, handle symlinks in `fingerprintDirectory()`, scope tools cleanly so researcher/executor/judge subagents never inherit `autoresearch_start`/`autoresearch_control`, allow finalizing while running, and sync `SteerModal` refs with a live USD budget field.
- Unlock open-ended Autoresearch runs from chat: add `evaluator.kind: "command" | "agent" | "hybrid"` with built-in read-only Pimi LLM-as-Judge scoring (`autoresearch_score`, zero external API keys needed), inline `evaluator.script` and uncommitted `evaluator.files` support plus `baseRef: "WORKTREE"` (no forced git branch pollution), budget-first defaults (auto-defaulting to 100 generations when a budget is set), evaluator `costUsd` accounting and `$PIMI_BUDGET_REMAINING_USD` env propagation, live budget telemetry in researcher/executor prompts, domain-agnostic prompts, live steering of providers and versioned evaluators (with automatic incumbent re-scoring), new `autoresearch_notes` and `autoresearch_enqueue` tools, full Zod `.describe()` schema documentation, and an updated `pimi-autoresearch` skill.

## 0.17.94 - 2026-12-05

- Fix Antigravity ACP (`agy acp --stdio`) turns failing during toolbox construction: replace the PCRE negative-lookahead regex on Autoresearch's `RepoPathSchema` with an equivalent Zod `.refine()` validator so `mcp_pimi_autoresearch_start` and `mcp_pimi_autoresearch_steer` emit Draft-07 / Go RE2-compatible JSON Schemas, and add a defensive RE2 sanitizer in plugin and Pimi tool schema serialization so non-RE2 regex patterns (lookarounds, backreferences) are never advertised to Go-based ACP/MCP clients while Zod continues enforcing full runtime validation.

## 0.17.93 - 2026-12-04

- Fix Autoresearch runs failing before the first researcher turn (#5): allow a plugin's `agent.open.before` hook tools to specialize/shadow its own global `staticTools` for scoped agents without colliding (while keeping cross-plugin collision checks intact), omit `runId` from run-scoped `autoresearch_steer`, validate and resolve `provider/model` (including bare provider IDs, OpenCode `<provider>/<model>` sub-ids, and caller model fallbacks in `autoresearch_start` and the New Run screen) before persisting a run or scoring the baseline.

## 0.17.92 - 2026-12-02

- Make Spaces canvas navigation fluid on macOS trackpads without switching to the Hand tool: plain empty-canvas drag (including three-finger trackpad drag) pans directly in Select mode while `Shift`/`Cmd`/`Ctrl`+drag starts marquee multi-selection, two-finger scroll/pinch pans and zooms across the entire Spaces view (including over floating overlays), and `overscroll-behavior: none` prevents macOS horizontal swipe-back hijacking.
- Fix the Import Session sheet's `Load more` button to check only the selected provider when a provider filter is active instead of showing a no-op button driven by other providers.

## 0.17.91 - 2026-12-02

- Fix OpenCode v2 `/compact`: report post-compaction context tokens from the compaction summary instead of wiping the context ring to empty / `No context data`, surface failed compactions as errors instead of falsely showing `"Context compacted"`, clear dangling `"Compacting..."` markers on turn end, preserve `trigger` and `preTokens`, and initialize the durable sequence cursor on reopened sessions so `/compact` waits for compaction completion.
- Render plugin sidebar items (including Autoresearch) as rail icons with tooltips, active highlights, status dots, and popover anchors when the sidebar is unpinned.
- Persist global Back and Forward navigation history in a root-tracked Zustand store across Chat, Review, Spaces, Autoresearch, Tasks, Library, and IDE transitions.

## 0.17.90 - 2026-12-02

- Upgrade Spaces canvas coupling, decoupling, and interaction smoothness: add draggable connector endpoint handles (filled = coupled, hollow = free) with live magnetic shape snapping and seamless cross-frame coupling, one-click Unlink (`U`) and Detach (`⇧⌘G`) controls, 4-corner shape resize handles, Shift-constrained drawing/resizing, alignment snap guides, marquee box + Shift multi-select, `⌘D` / `Alt+drag` duplication, GPU `translate3d` pan/zoom/drag with `requestAnimationFrame` batching, and live background sync.
- Give agents full MCP tools in the new `spaces` lazy tool group to draw and edit Spaces diagrams (`create_pimi_space_diagram`, `edit_pimi_space_diagram` with layered `LR`/`TB` auto-layout, surgical add/update/couple/decouple patching, and pure-Node PNG rendering), manage sticky notes/links/images (`create_pimi_space_note`, `edit_pimi_space_note`, `add_pimi_space_image`), arrange the canvas (`arrange_pimi_spaces`), list, search, read, and delete cards.
- Fix Markdown preview annotations (selecting rendered Markdown text now maps back to source spans so annotations work in preview mode as well as read-only source views), and fix Action Items floater and Goal Mode modals to dismiss cleanly on click-outside and `Escape`.
- Speed up app rendering and daemon I/O: replace per-sidebar-row Goal Mode WebSocket subscriptions with a single shared host sync controller and O(1) directory index, add in-memory caching for `GoalService.list()` and `PimiSpaces` (with `sinceRevision` short-circuiting on polls and cached font/text-wrap in `spaces-drawing.js`), cache SQLite prepared statements in `SqlRecordStore`, eliminate idle `AttackStore` re-render/persist storms and redundant `useFaviconStatus`/`useFileAnnotationTarget` stream-tick allocations, fix quadratic shell buffer slicing in Goal verification, parallelize Autoresearch `series()`/`samples()` reads, and remove dead legacy code across Goal Mode, Autoresearch, Spaces, and provider helpers.

## 0.17.89 - 2026-12-02

- Harden Pimi MCP tool reliability and agent prompts to eliminate common tool-call failures: make `pimi_tools` accept already-listed tools and singular/plural group names with clear unavailable-group errors, and make `call_pimi_tool` strip provider prefixes (`mcp__pimi__`, `pimi:`), parse stringified JSON `arguments`, and accept `args` or top-level forwarded parameters.
- Fix `create_agent` and `create_chat` schema/description traps: remove the phantom `cwd` claim from `create_agent`, fold top-level `model` into `provider/model`, accept `inheritContext: false`, clamp long titles cleanly, and auto-derive `title` from `initialPrompt` on `create_chat`.
- Wire `pullRequestUrl` on both `create_pimi_task` and `update_pimi_task`, stop global memory tools from requiring an active project, add explicit format descriptions to memory key and browser ref/wait schemas, format Zod validation errors into concise one-line fix hints, scope `suggest_pimi_review` prompting to Git repositories, and align system instructions and Pimi skills (`pimi`, `pimi-advisor`, `pimi-committee`, `pimi-handoff`, `pimi-memory`, `pimi-tasks`, `pimi-flow`) with lazy tool loading.

## 0.17.88 - 2026-12-01

- Promote Antigravity to a first-class native ACP provider (`agy acp --stdio`) with clean base models, dynamic per-model `thought_level` options, all 5 modes (`plan`, `default`, `accept-edits`, `auto`, and unattended `full-access`), live slash commands, native session listing/resuming, MCP server injection, and `agy update` harness diagnostics; retire the legacy `plugins/antigravity-provider/` print-mode wrapper.
- Redesign Goal Mode into a chat-first, zero-friction experience: dedicated Target icon beside `/goal` in slash autocomplete, compact in-chat pop-up (`Goal` + optional `Extra notes`), live in-chat Goal bar above the composer with plain-English steering, automatic Target icon badge beside Goal Mode chats in the sidebar (removing the separate sidebar tab), and `goal_configure` so agents auto-discover criteria and verification commands on iteration 1.
- Bring the same plain-English, agent-configured philosophy to Autoresearch: let chat and researcher agents live-update `goal`, `constraints`, `checks`, `sharedPaths`, `protectedPaths`, and `repeats` via `autoresearch_steer`, auto-derive run names from goals, and collapse advanced New Run settings behind a single toggle.

## 0.17.87 - 2026-12-01

- Add native Goal Mode across protocol, daemon, MCP tools, and desktop/mobile UI: fresh-context worker iterations, worktree or local workspace isolation, deterministic `verifyCommands` gating, an independent adversarial verifier (`goal_submit_verification`), stall and permission guards, live steering, branch finalization, a built-in `pimi-goal` skill, and a universal `/goal [objective]` slash command.
- Polish Autoresearch single-repeat verdict copy and prefill researcher/executor agents from the active chat or workspace provider in the New Run form.

## 0.17.86 - 2026-12-01

- Fix the built-in Autoresearch plugin failing to load in packaged desktop and Linux daemon builds due to a type-only `@pimi/client` import outside the plugin SDK boundary.

## 0.17.85 - 2026-12-01

- Autoresearch researcher and executor agents can inspect any candidate's metric trajectories, output samples, full metrics and params, checkpoints, git diff, and evaluator logs via `autoresearch_inspect_candidate`.
- Autoresearch adds `autoresearch_steer` and a Steer dialog (plus Set as best on candidates) to send pinned user guidance to the researcher, override the current best, or adjust generations, concurrency, timeouts, and budgets without restarting a run.
- Autoresearch separates evaluation concurrency (`evalParallelism`, default `1`) from coding parallelism and exports `PIMI_SLOT`, `PIMI_REPO`, `PIMI_PARENT_ARTIFACTS`, `PIMI_RUN_ID`, `PIMI_CANDIDATE_ID`, `PIMI_PARENT_ID`, `PIMI_GENERATION`, and `PIMI_ATTEMPT` to evaluators.
- Autoresearch adds zero-copy `sharedPaths` symlinks (for datasets, model weights, and virtual environments), hard metric `constraints`, `retryScored` (default off so clean negative results do not burn extra attempts), `--no-verify` candidate commits, `abandon` on `autoresearch_report`, finalizing any evaluated candidate, and a built-in `pimi-autoresearch` skill.
- Autoresearch fixes the noise rule to `max(current best stdev, candidate stdev)`, preserves diagnostics on failed or `valid: false` evaluations (allowing omitted `objective`), streams `stderr` and `\r` progress lines (`tqdm`) into live status, raises sample/progress caps for long reasoning traces, and defaults `repeats` to `1`, `timeoutSec` to `3600`, and `autoresearch_start` agents to the caller's provider.

## 0.17.84 - 2026-12-01

- Autoresearch ships built in. Give it a repository, a goal and an evaluator command; researcher and executor agents propose and try changes, and only candidates that beat the incumbent beyond noise are kept.
- Evaluators can stream progress while they run: steps, metrics, samples and checkpoints. The run screen shows a live step bar with time left and metric sparklines, step curves against the parent and the incumbent, samples side by side across candidates, checkpoints, a params diff, a decision tree with verdicts and a sortable candidates table.
- Plugins can use `FlowGraph` and `DataTable` from the UI kit.

## 0.17.83 - 2026-11-30

- The thinking preview under a running step no longer garbles: letters are no longer half covered, and the newest words stay in view on desktop.

## 0.17.82 - 2026-11-30

- Plugins can add native dashboards: `MetricCard`, `LineChart`, `Chart`, `Sparkline`, `Card`, `Badge` and `ProgressBar` in the UI kit, live data from a server topic with `useTopic`, and history kept with `server.timeSeries`.
- Plugins can send notifications that arrive in the app and as phone push, and open a plugin screen when tapped.
- Plugins can read their own secrets from the vault, register an agent tool every agent can call by name, add a `/command` that works in a new chat, and put items on the home screen, the sidebar header, the chat tab menu and workspace panels.
- The `run-monitor` example plugin watches a training run: a status dot in the sidebar, a loss chart, a notification when the run ends, and a tool agents can ask for status.

## 0.17.81 - 2026-11-30

- Spaces is an infinite canvas. Draw with a pen, boxes, ellipses, diamonds, arrows, lines and text, pick from six colors, and double-click empty space for a sticky note. Arrows stick to the shapes they connect, and shapes drawn near each other become one drawing.
- Agents read a drawing as an image plus an outline of its labelled shapes and arrows.
- The New note button and note dialog are gone; paste, draw or double-click instead.
- Resize any card in Spaces from its bottom-right corner. Drawings and images keep their shape; notes and links reflow. On touch screens, pinch to zoom and drag with two fingers to pan.
- Hovering the context ring shows how much of the chat's input was read from the prompt cache.
- The context ring clears after `/compact` in OpenCode instead of showing the old percentage.
- Codex usage counts the whole chat and no longer counts cached input twice, so Attack token budgets are accurate.
- The agent grid opens from a button in the title bar, next to the Agent, IDE and Attack switch.
- The Library group is gone from the sidebar; Skills and Spaces are top-level items, and Skills and Review have new icons.
- Skills: write a new skill, edit a SKILL.md, or delete one from the Skills screen, and choose which agents get it: Claude Code, Codex and Copilot, with OpenCode reading both.

## 0.17.80 - 2026-11-30

- Recap cards no longer overlap on desktop, and short sessions show `<1m` instead of `0m`.
- Recap drops summaries written from Pimi chats alone, so the text matches the numbers from the usage ledger.

## 0.17.79 - 2026-11-30

- IDE Mode: terminals open in a panel under the editor, with only maximize and close. The terminal and Chat toggles sit in the editor's header. The activity bar keeps Usage, hosts and Settings at the bottom.
- IDE Mode's chat pane drops the Review button, and Action items is a single icon.
- The empty composer's caret is the same height as the text.
- Recap covers every Claude Code, Codex and OpenCode session on the host, in Pimi or not, with prompts charted by hour and day. Changes and plans still come from Pimi chats only.
- Library: Skills lists every skill on the host from the Claude Code, Codex and shared agent folders. The Flows and Prompts pages are gone, and Profiles and shared Memory are pages in Settings.
- Usage reads prompt text for Claude Code, Codex and OpenCode, and labels prompts that an agent sent.

## 0.17.78 - 2026-11-30

- macOS updates open without the "Pimi couldn't be verified" prompt. The updater checks the release checksum, signature and version, then clears the download flag. Updating from 0.17.77 or older still asks once.
- Settings → Links chooses what a click on a pull request, issue, local or web link does: open it in Review, in Pimi's browser, or in your system browser. Add your own patterns, such as `github.com/acme/*` or `localhost:3000`.
- Clicking a pull request link opens it in Review by default.
- The shortcuts sheet has a search field.
- Option+Cmd+Left and Option+Cmd+Right cycle through themes.
- The action items card pushes the chat down instead of covering it, plus other small layout fixes.
- The composer's provider icon follows the theme.
- Turn ids stay unique after the daemon restarts.

## 0.17.77 - 2026-11-29

- New look: the Workbench theme is the default in light and dark, near-black with a pink accent, with one header bar, a denser sidebar, and new buttons, composer and settings. The old looks stay as Blush and Plum. The app icon is now near-black.
- Themes: one theme list with retro and ASCII-background themes, plus skins that change shape, type, controls and motion. Switching applies live, and a reload keeps your theme.
- Agent work: live steps above the status line with output, thought and diff previews; a work log with step counts, durations and failures; permission waits are marked clearly. Shell output streams live for Claude Code, Codex and OpenCode.
- Prompt suggestions: the composer suggests your next prompt from habits it learns per project; press Tab to accept. On by default, with a small extra model call; turn it off in Settings.
- Diagrams: Pimi draws flows natively, with routed edges. A flow picks left-to-right or top-down from its shape, and long chains shrink slightly to stay left-to-right. Dense graphs no longer freeze the chat and very deep trees no longer crash it. Mermaid fits the column and follows the theme.
- IDE Mode overhaul: an activity bar for Explorer, Search and Source Control, preview tabs, breadcrumbs, the language and branch in the footer, and inline blame that never shows another line's author. File menu: Open File, Open Recent, Open Folder and project switching.
- Action items come before Review. The header button opens the card even when there are no items, done items can be reopened, and Cmd+I opens the card.
- Shortcuts: Cmd+/ opens the shortcuts sheet, go-to chords, list keys for the chat list, chat scroll keys, Cmd+Shift+C copies the last reply, and g n jumps to the next chat that needs you. Focus mode is now Cmd+Shift+. and Actual Size is Cmd+Option+0. F6 goes to a focused terminal.
- Providers: an out-of-date provider CLI gets an Update button that uses the provider's own installer, and the button is disabled while that provider's agents are running. Providers that are missing or signed out, including Copilot, stay quiet on first run.
- Deleted files go to the system Trash and are never overwritten by a same-named item.
- The desktop app checks for updates once per launch, then every 30 minutes, and no longer rebuilds its menu while a reply streams.
- Settings lists Vault once.
- Agent prompts and built-in skills are rewritten as plain steps with examples.

## 0.17.76 - 2026-11-26

- Settings is reorganized: This device, then the host's Agents, Security, Workspace and This host groups. Vault sits first under Security and its row shows Off, Locked, Unlocked or how many requests wait; the chat menu always has a Vault item. Search now covers every page, and opening a result no longer stacks screens, so Back leaves Settings. Desktop is now Notifications, Usage left Settings (it keeps its own screen), and a new Trust & access page gathers browser tools, package updates and agent access.
- Vault: turning it on is one card. An agent's command waits instead of failing when the vault is locked, the command needs approval, or Bitwarden values aren't loaded; one card above the composer unlocks, approves or loads them, and you get a notification. The vault locks itself after 15 idle minutes (configurable).
- Vault: unlock with Touch ID on the Mac, or Face ID or fingerprint on the phone (both opt-in). Bitwarden asks for the master password once, syncs, and lets you search items to bind. Import secrets by pasting .env lines or from a Passwords app CSV export; Apple Passwords can't be read live.

## 0.17.75 - 2026-11-25

- Background shells show their output. Open a job in the Background work panel, or its launching row in the chat, to watch it live; when it ends the chat gets a row with its final output. Works for Claude Code and OpenCode.

## 0.17.74 - 2026-11-25

- Vault is off by default; turn it on in Settings > Vault.
- Android push notifications show the agent's last message, or the question it is waiting on, instead of fixed text. Previews are end-to-end encrypted: the relay and Google see only ciphertext and no longer see the chat name. Turn them off, or hide them while the phone is locked, in Settings > General. Update the phone together with, or before, the Mac: an older phone can't register for push with this daemon. A pairing reset also stops pushes to the phones it revoked.
- Vault: a client could unlock an already unlocked vault with any passphrase and become operator; the passphrase is now always checked. URL-encoded secrets that keep `/` are redacted. Approval cards quote arguments and name the chat, forms explain what's wrong and keep what you typed, and the approval toast stays quiet on the Vault page.
- Review offers appear for repositories with no remote, without a meaningless "main → main" or "vs base". Range notes show their gutter bar, and notes whose lines were deleted are listed as outdated instead of drawn on other lines. The "Send to chat" button fits long titles.
- Source Control shows a clean error for a missing folder, and the daemon rejects relative folder paths.
- Rewinding a Claude chat keeps the real time of the last kept turn, and its usage stays with the chat.
- OpenCode: a stalled helper shows a notice in the chat, a killed helper names the signal, and retry messages read cleanly.
- The action items note no longer covers messages and their controls; narrow panes show it as a pill.
- Mobile: diagrams stay readable and scroll sideways, the chat header is solid, Open Usage closes the drawer, and the activity heatmap fits.
- The phone no longer forgets every paired host when one saved host can't be read.
- Usage chart axis labels are no longer clipped.
- IDE Mode: one workbench mode for the whole window, closing a tab no longer adds a stray launcher, closing a deep-linked file returns to the previous tab, and launcher chats open in the side pane without stealing focus.

## 0.17.73 - 2026-11-25

- Vault: keep secrets in a passphrase-sealed store on the Mac, optionally bound to Bitwarden items. Agents see secret names only and run commands with them through `vault_run`; each new command needs your approval (exact command, folder and secrets shown), and output is redacted. A Vault settings page manages secrets, approved commands and the audit log, and a toast tells you when an agent is waiting for approval.
- Saved prompts run as slash commands, and Pimi suggests saving prompts you repeat.
- Review offers itself when a turn changes the checkout: one card per chat with file count, diff stat and branch, and a button to open the changes beside the chat. Review notes can cover a line range, follow their lines when the diff changes, and go to the chat that offered the review.
- Source Control panel for folders that hold repositories. The editor shows Git changes in the gutter and file tree, can show what changed since HEAD inline with a Revert per change, and shows blame for the current line.
- See the instruction layers an agent gets from the chat menu and from project settings.
- Action items close from tool results, show why they closed, and a composer pill lists closed and looks-done items to review.
- New chats remember the project's isolation mode and base branch.
- OpenCode chats show provider retries and model wait, show tool permissions when auto-approval fails, and recover turns whose session goes silent or whose text OpenCode rewrites.
- Long chats load faster: Claude chats continue on reload without replaying the transcript, history reads are bounded, and scrolling back through long chats keeps its place.
- Usage scans extra Claude and Codex logins, no longer double counts forked Codex history, falls back to the last Codex session for limits, and reports what it couldn't read.
- Diagrams keep the flow direction the agent chose and scale to fit the chat column.

## 0.17.72 - 2026-11-23

- The Review inbox lists the Git repositories and worktrees inside a plain folder chat, most recently used first, so it is no longer empty when every chat lives in a folder holding many repositories.

## 0.17.71 - 2026-11-23

- Review works when a chat's folder is a plain folder holding Git repositories: an agent's review suggestion can point at the nested repository or linked worktree it changed, and plain folders no longer get a Review button or inbox row that only showed "not a Git repository".

## 0.17.70 - 2026-11-21

- Review redesigned: a full-width inbox (Needs my review, Mine, All, search, paste a PR link) and a full-width PR page with Conversation, Commits, Checks and Files changed tabs.
- Review is faster: the PR header shows instantly from the inbox row, PRs prefetch on hover and press, the last inbox stays on screen while it refreshes, and large PRs scroll as one diff up to 300 files.
- Comment, reply, resolve, and submit reviews (Comment, Approve, Request changes) on GitHub from Review, using your existing `gh` sign-in. A retry never posts twice, and a review is refused if new commits were pushed since you loaded the PR.
- Forge comment threads show as markers under their lines and open in a side panel.
- Local worktree changes open in the same Files view, with Uncommitted, vs base and All, and a link to the branch's PR.
- Recap rebuilt: a builder profile, question cards (ship volume, agents at once, top model, plan-first, go-to prompt and more) and a written story of the period, counting chats from every provider.

## 0.17.69 - 2026-11-21

- Live shell output streams for OpenCode, Codex and ACP agents through one shared path, and stops when the command finishes. Claude Code rows show elapsed time.
- The chat's sidebar row shows a PR the agent opened once its turn ends, whichever provider opened it.
- Copy agent id from a chat's ⋯ menu in the sidebar.
- OpenCode: crew leads can delegate, subagents can't delegate as the lead, Pimi's skills load, and Attack and desktop tools are available.
- Pimi features use the small model each provider declares, Claude Haiku first. OpenCode chats without one use the chat's own model, as OpenCode does for titles.
- Usage includes OpenCode, with the cost OpenCode records.
- Live command output no longer moves a chat to the top of the sidebar.

## 0.17.68 - 2026-11-21

- Closing a chat tab no longer archives the chat, and closed tabs stay closed after a restart. A chat whose agent is archived keeps its title and labels and offers Unarchive instead of opening blank.
- `pimi import` creates a new chat, or uses the one named with `--chat <id>`. The `create_chat` tool always makes a top-level chat.
- Action items: a per-chat checklist a small model keeps as the chat goes. It floats as a note on the right; pin it to dock it as the first Explorer tab. It uses the chat provider's own small model, never another provider, and can be turned off in Settings.
- Shell commands show as compact rows with duration and exit code; click one for a read-only terminal with colors. OpenCode commands stream their output live.
- Chat path links open IDE Mode in the right worktree's chat: folders are revealed, `file:line` opens at that line. IDE Mode can open any folder.
- Visuals: guidance cut to the block formats, so agents pick freely. HTML visuals on Android draw at the right size and reload after the system reclaims memory.
- Scrolling up through a long chat no longer jumps when visuals load above.
- Clicking anywhere in the composer focuses it; the stray green outline is gone. The path tooltip no longer sticks after opening a file.
- Opening a Codex chat no longer moves it to the top. History loads when opened directly.
- Crew leads list delegated tasks and models in a table. Smoother menus, tooltips, toasts and dialogs, with reduced-motion support.

## 0.17.67 - 2026-11-17

- Fix Ask Pimi failing to start after a protocol change.

## 0.17.66 - 2026-11-16

- OpenCode: Ask Pimi can use its tools while other chats share a server. Startup, sign-in and usage-limit errors are clearer.
- OpenCode: chat budgets follow the active provider and model, including after a switch.
- New agent tabs, imports and restored chats stay independent unless explicitly linked as subagents.
- Chat replies, visuals, annotations and attachments keep their full content. Completed Markdown blocks stay stable while replies stream.
- Ask Pimi keeps full requests and replies, handles chat-opening intent through the agent, and confirms task saves only after they succeed.
- Settings > Providers: expand the Supply chain package inventory to see configured commands, applied rules and observed cache versions. Cache evidence is labelled separately from installation or verification.
- Plugins can append to saved chats after a restart without opening the chat first.

## 0.17.65 - 2026-11-16

- Crew: choose a thinking level for each member when its model supports it.
- Reset pairing now closes relay sockets waiting for a handshake, as well as connected devices. Old links stay revoked after a restart.
- Fresh pairing links replace stored keys and retry state. Opening a link while Pimi is running uses the new link and asks for the host password when needed.
- Relay: unauthenticated retries no longer use up the new-host registration limit.

## 0.17.64 - 2026-11-15

- Relay security: the old NaCl box mode is gone; every relay session uses Noise NK with replay protection. Older apps must update to connect over the relay.
- Settings > Pair device has Reset pairing: it rotates the host's relay key, so every pairing link and QR code stops working and connected relay devices are disconnected.
- The relay only lets the daemon that first registered a host take that host's connection, so nobody else can knock it offline. Update the daemon before the relay updates.
- Wrong relay or LAN passwords slow down with each failure.
- Turning the relay off now disconnects devices already connected through it.

## 0.17.63 - 2026-11-15

- Crew opens a popover: turn Crew on or off and pick the model for the thinker, worker and chore. "Same as lead" runs that member on the chat's own model, so Crew works without Claude.
- Five new themes: Cirrus, Mist, Golden hour, Aurora and Storm. Step through themes with Cmd+Alt+Left/Right.

## 0.17.62 - 2026-11-15

- Crew is now a switch in the chat composer, next to the mode. Turn it on in any chat and that chat's own model leads the crew; the Crew lead profile is gone.
- The model picker no longer lists profiles. Profiles stay in Library > Profiles.

## 0.17.61 - 2026-11-15

- Sidebar: the Lineage fold shows no count.
- Every chat is its own sidebar row with its own subagents. Chats that used to share one row are separated when Pimi starts; nothing is removed, and Pimi keeps a copy of its data from before the change.
- An agent added to a chat that already has one (a new agent tab, `pimi run --chat`) joins as that chat's subagent. Detaching a subagent makes it a chat of its own. Archiving a chat archives all of its subagents.

## 0.17.60 - 2026-11-15

- Sidebar: each chat has its own Lineage line that folds only its subagents; other chats always stay visible. The section is called Projects.

## 0.17.59 - 2026-11-15

- Sidebar: a chat's subagents stay listed under it after they finish, marked Done. Hide nested folds them.

## 0.17.58 - 2026-11-15

- Agents start lighter: Pimi adds about half as many tokens to each Claude session. Only core Pimi tools are listed up front; the rest load when the agent asks for them.
- Attack and desktop tools are only offered to agents in an Attack run.
- OpenCode: Pimi tools work again. A leftover bridge from before the rename was hiding them.

## 0.17.57 - 2026-11-15

- Flows: build reusable agent graphs in Library > Flows, now also in every sidebar. Type /name in a chat to drop a flow card there; press Start to run it, and the result shows in the chat.
- Flows: ask the chat agent to turn what you just did into a flow, or to build one from a description; it saves the steps and gates, and /name then Start runs it.
- Flows: a gate can send work back to Start, which reruns every step before it, parallel branches included.
- Automations: the editor has layout direction and inspector toggles, and Describe takes voice input.
- Tasks: the list shows all three statuses.
- Settings > Providers has a Supply chain section: keep package versions pinned, require a minimum age in days, or follow latest, for ACP providers and MCP servers. Each package expands to show the policy that applies, the requested spec, the version last installed and what uses it.
- Flows: the run card's graph can be collapsed, or opened in its own tab (full screen on phone) that keeps updating while the run goes.
- Crew: a lead model delegates design and review to a thinker, implementation to a worker and chores to a small model; edit the four Crew profiles in Library > Profiles.

## 0.17.56 - 2026-11-15

- Notifications: alerts shown while the app is connected also use the chat name as the title.
- Android: tapping a terminal notification opens that terminal's workspace.
- Android: dropped the unused expo-system-ui module.

## 0.17.55 - 2026-11-15

- Android: notifications show the Pimi paw icon in Pimi pink.
- Sidebar: fold a workspace's nested subagents and chats into one line with the "Hide nested" toggle; it stays folded per workspace.
- Android: push notifications are titled with the chat or terminal name. The name passes through Google; messages never do.

## 0.17.54 - 2026-11-15

- Android: notifications arrive when the app is closed, when an agent finishes or needs your permission. They carry no chat content.
- A second Claude or Codex login, and other custom providers, show their base provider's icon.

## 0.17.53 - 2026-11-15

- Android: the app no longer crashes at launch.

## 0.17.52 - 2026-11-15

- You can annotate chat messages on iOS and Android: select assistant text and pick Annotate, or tap the Annotate button on your own message.
- Phones show notifications while the app is open or recently backgrounded when an agent finishes or needs permission, and tapping one opens that agent.
- Settings > Desktop > Power has Always keep awake, which stops the Mac and display sleeping, even on battery.
- A reply with a large HTML or chart block is no longer cut off on desktop.

## 0.17.51 - 2026-11-15

- iOS: an unsigned IPA ships with each release. Install it with SideStore.
- Removed the one-time migration from Paseo homes and settings.

## 0.17.50 - 2026-11-15

- The daemon recovers when its worker crashes twice in a row. Before, it stayed down.
- A turn cut by Stop, a provider switch or a daemon restart ends with an "Interrupted" row.
- Claude chats free their process after 15 minutes idle instead of 60, and an opened chat that never ran a turn is freed too. A chat waiting on a scheduled wakeup is kept.
- Rewinding a Claude chat to its first message no longer breaks it after a restart. Rewinding a message with images puts the images back in the composer.
- Chat titles you or an agent set stay put; other tabs in the chat still get their own title.
- Sending into an archived chat is refused instead of reviving its agent.
- CLI: `chat create --project` starts in the project folder, `--new-branch` errors when the branch exists, `permit ls` shows full ids and the request, and `attach` and `logs --follow` say when the connection drops.
- Agent text can't flip itself with right-to-left override characters, and agent links to unknown hosts do nothing.
- The agent tool endpoint rejects requests from other web origins.

## 0.17.49 - 2026-11-14

- Tide plays in the installed app. Before, the packaged app could not load the video and showed the still image.
- Settings: Usage opens inside Settings instead of leaving it.
- The desktop window enforces a content security policy: no inline or remote scripts. Diagrams and agent HTML visuals run in sealed frames with their own policy.
- Every speech model download is checked against a pinned SHA-256, including the Whisper and Dolphin models that had none.
- ACP agents started through npx or uvx resolve only package versions published before a fixed date, and npm install scripts don't run.

## 0.17.48 - 2026-11-14

- Ask Pimi: "open a new chat under <project>" now starts its own chat in that project, with your words as its prompt. Before, the voice chat joined the chat on screen and could open a second chat nested under it.
- Sidebar: every chat in a shared folder is its own row. The row of the chat on screen highlights, and the header title, labels, tasks and rename follow it. Archiving a row archives only that chat when others share its folder.
- Agent tools and the CLI speak in projects and chats: `create_chat` (with an optional first prompt), `list_chats`, `list_projects`, `archive_chat`, `rename_chat`, `list_scripts`, `pimi chat`, `--chat`, `--new-chat`, and `PIMI_CHAT_ID`.
- Themes switch instantly without reloading the app. Cmd+Alt+Left/Right steps through them, and Tide is a deeper blue.
- Plugin themes can set an image, video or shader as the window backdrop.
- Streamer mode hides the provider account emails Pimi shows.
- New chats start in the provider's default mode (Auto for Claude).
- The web build no longer contains a barcode-scanner fallback that could fetch WebAssembly from a CDN, so the app loads no code from the network.

## 0.17.47 - 2026-11-14

- Five new themes: Day, Dusk, Night and Dawn painted skies, and Tide with live moving waves. On these themes one backdrop runs behind the whole window, with no bars or dividers. Tide pauses when the window is in the background and shows a still frame with reduced motion.
- Big chats use far less memory: the app keeps only the part of a chat you are looking at and loads older or newer messages as you scroll.
- Switching provider mid-chat hands the new agent a summary of the conversation plus a link to the full transcript. Long chats prepare that summary in the background, so the switch is instant.
- Settings: Resources replaces Network. It shows CPU, memory and network connections for every Pimi process, flags new destinations, and can resolve IPs to host names.
- Memory and Spaces open and close without flicker.
- Fixed a "two children with the same key" error when reopening a chat mid-reply.
- Settings: the Usage row opens the main Usage screen.
- Pimi is now licensed under PolyForm Noncommercial 1.0.0.

## 0.17.46 - 2026-11-14

- Usage: Codex totals are now complete (Pimi skipped compressed Codex logs and counted forked or compacted sessions twice). Costs use official list prices including cache writes, tiers and fast mode, and the screen drops the "~" signs and estimate notes.
- Usage: Over time is a smooth line chart, and the details sit in a steady 2x2 grid. Line charts in chats are smooth too.
- Importing a big Claude chat is about 7x faster: Pimi loads the newest messages first and pages back on demand.
- Imported Codex chats keep their Codex name instead of a title from the latest message.
- Pairing a phone now offers Pimi Relay by name, and the README explains using Pimi from your phone.

## 0.17.45 - 2026-11-14

- Far fewer tokens: chat titles, branch names, task descriptions and commit/PR text now use a bare, low-effort model call instead of a full agent session (about 30k tokens down to under 1k per new chat on Claude).
- OpenCode and OMP get Pimi's core tools plus a loader instead of every tool, and providers without skills fetch the full visualization guide only when they draw something.
- Shorter Pimi instructions and tool descriptions.
- Fixed Pimi removing one of its own skills after each update, and removed the leftover pimi-work skill.
- OpenCode: a Pimi update with changed tools no longer drops Pimi's tools until OpenCode restarts.

## 0.17.44 - 2026-11-14

- Work is gone. Tasks is now a simple to-do list with a board view (To do, In progress, Done). Tasks link to the chats, agents and subagents working on them, and a PR icon shows any pull request those chats opened. Add a chat to a task, or start a task from a chat, from the chat menu.
- Labels: label chats, subagents and tasks, and create labels inline.
- Subagents: message a running subagent from its own composer (Claude, OpenCode; Codex experimental).
- Providers: Pimi picks up your Claude defaults (model, effort, mode), shows the signed-in account in the model picker, and finds extra Claude/Codex installs and accounts on its own, including the Codex CLI bundled with ChatGPT. Missing CLIs show "Unavailable".
- Auto-switch on limit (off by default): when a chat hits a usage limit, Pimi continues it on the next of up to 5 fallback providers you choose in Settings. Turn it off per chat from the composer.
- Settings: rebuilt into 17 pages with one layout on every platform. Removed leftover Paseo pages and the release channel switch. The agent catalog opens in a sheet.
- Chats replace projects in the sidebar, with a redesigned timeline and tool, plan, permission and question cards.
- Usage: top chats and projects count tokens by the project they were run in, the heatmap fills the width, and the screen no longer dims while refreshing. Provider colours are consistent.
- Fixed Spaces previews and dialogs, Wi-Fi pairing errors, and the board columns on narrow windows.
- Pimi is now English only.

## 0.17.43 - 2026-11-14

- Pull request links in chat open in Review, from any page of the PR (`/files`, `/commits`, `/checks`, `www.github.com`, `http://`), as do the sidebar PR badge, the workspace PR button and Recap. Right-click > Open Link in Browser or Cmd/Ctrl-click still opens your browser.
- Subagents pill: it appears only once a chat has subagents, and each working subagent in its list shows the same status dot as the sidebar.

## 0.17.41 - 2026-11-14

- Model picker: providers are listed first, with your profiles below them.

## 0.17.40 - 2026-11-14

- Usage: a new Usage screen and popover (chart icon in the sidebar) show your Claude and Codex tokens, an estimated API-equivalent cost, a daily heatmap, usage over time, breakdowns by provider, model, project and origin, top chats with their subagents, tools and a recap. It reads local Claude and Codex transcripts read-only, including sessions run outside Pimi and archived Codex threads, and stores only totals in the local database. Costs are estimates; models without a known price show tokens only.
- Working status: while an agent runs, the mascot line shows the current step, step count and failures. Tap it for a live list of steps.
- Plugins can now change most of the app: override screens, the sidebar, settings, chat messages, tool calls, the composer, diffs, the file tree and viewer, search, and the workspace screen, header, tabs and panels, or add content to slots. Plugins also get files, git and search APIs, client and server storage, theme tokens, rebindable shortcuts and menu items. A failing override falls back to Pimi's own UI, and safe mode (Plugins page) turns all overrides off. See the repo-map and ui-overrides examples.
- Faster: chats open from the stored timeline about 3× faster, slash commands are cached, cold start shows the window about 2.5× sooner, long code blocks stream without stalls, and switching workspaces and opening Settings do much less style work.
- Panes: a narrow pane, such as a browser opened beside chat, has an X to close it, and the browser toolbar folds its extra buttons into a "…" menu when narrow.
- Removed leftover code from the Paseo rename.

## 0.17.39 - 2026-11-14

- Android: fixed a crash on startup ("main" has not been registered). The app now registers its root component before copying old storage.
- Remote SSH: faster connects through one shared SSH connection per host, with keepalive. Direct links are tried before routed ones.
- Remote SSH: remove the Pimi daemon from a host from its page (Danger zone), keeping or deleting its data, or remove the host from Pimi only.
- Remote SSH: Claude works on hosts where you sign in as root. A blank folder search lists your home folders, and absolute paths outside home work. New chats open on the last host you used.
- Modes: Haiku 4.5 no longer offers Auto. Changing mode after changing effort no longer restarts Claude. Preferences are saved only after the daemon accepts them, and a failure shows a toast.
- Quieter remote link: daemon config is only resent when it changes, identical reads share one request, and automation drafts are pushed instead of polled.

## 0.17.38 - 2026-11-13

- Cross-host subagents: from one chat an agent can start subagents on this machine and on any host saved in the app (SSH, paired or relay), e.g. "start one here and one on my-vps". Remote children show as cards with a host badge and in the Subagents track, and report back when they finish. SSH hosts go through the app's own SSH link, so password and passphrase sign-in work; the link lives while the desktop app runs.
- Saved hosts are available to local agents by default; each host has an "Agent access" switch on its page.
- Agent tools: `list_providers`, `list_models`, `cancel_agent` and `archive_agent` take a host; remote `create_agent` errors name the missing or unsupported fields; `list_hosts`, `list_workspaces` and `create_workspace` are always loaded.
- Browser tools are on by default. If you turned them off, they stay off.
- Attack setup step: the Enable / Not now buttons are replaced by one "Enable Attack mode" switch. Turning it on plays a short sword-clash animation (skipped with reduce motion) and asks macOS for Accessibility and Screen Recording together.

## 0.17.37 - 2026-11-13

- Remote SSH: sign in with a password, key passphrase or one-time code inside the app. Answers stay in memory for the app session only and are cleared on quit or disconnect.
- Links in chat open in a browser tab beside the chat; Cmd/Ctrl-click opens your system browser. URLs in your own messages are clickable. Agents can open a page beside the chat with `browser_show` (http/https only).
- `/browser [url]` and `/annotate [url]`, plus "Annotate web page" in the Command Center. Annotations made in a browser tab go to the chat that opened it, with the element HTML, note and screenshot.
- Annotations are now chips inside the composer text. Add one from a file or chat selection and it lands at your caret; Backspace removes it, undo brings it back with its note, and copy, cut and paste move chips. The agent receives `[annotation N]` in your message and the annotation bodies after it, and sent messages show the chips inline. Up-arrow recall and rewind restore them. On native the text shows a circled numeral and the chip sits in the tray.
- Attachments and annotations are drawn as compact chips instead of 48px pills. Annotations get a hover card with the source, quote and note.
- Plugins: `composer.getText()` holds one chip character per annotation (`isComposerChipChar`, `getPlainText()`); annotations report `position` and `ref`, `attachments.add` takes `{ at }`, and attachment renderers receive `placement` and `layout.lineHeight`.
- Attack: a new setup step asks whether to enable Attack mode. Enable asks macOS for Accessibility and Screen Recording together, shows live status, and offers to reopen Pimi so Screen Recording takes effect. Settings > Permissions has the same button.
- Attack desktop target on macOS: the menu bar can be listed and expanded, Quit and Close stay refused, and Pimi's own key presses no longer count as user activity. Clicks pass through the Dock's full-screen layer except over its icons.

## 0.17.36 - 2026-11-13

- Fixed: removing the local host left the app unable to start the daemon, with no way to recover. The daemon management setting is now auto-restored when no hosts are configured.

## 0.17.35 - 2026-11-13

- Attack desktop target: removed hardcoded deny lists on macOS too (terminals, system tools, password managers, Finder). Only the Pimi self-check remains on both platforms.
- Added a disclaimer to the README: Attack mode and desktop testing tools are for use on your own applications with authorization only.
- CI: the release workflow no longer fails when no Android APK prerelease exists; it adds a note to the release instead.

## 0.17.34 - 2026-11-13

- Attack desktop target: removed hardcoded deny lists (terminal apps, system tools, password managers, anti-cheat games) from the window picker and helper. The owner picks the target; only Windows secure-desktop processes (logonui, winlogon, consent) and Pimi itself are still refused. Elevated targets are no longer refused for input.
- Guardrail model fallback: when an Attack agent's response matches a safety-classifier refusal pattern, the agent is automatically switched to `claude-opus-4-6` for that turn, then restored to its original model on the next turn. Audited as `guardrail_fallback` / `guardrail_restored`.

## 0.17.33 - 2026-11-13

- Attack desktop target on Windows:
  - Pick any visible window. The picker shows each app's framework (Electron, UWP, Qt, Avalonia, Unity, .NET, Win32), and warns or disables rows for elevated processes, anti-cheat games and denied targets like Windows Terminal.
  - Agents screenshot, click, type and scroll in the window using a C# helper that speaks UIA and Windows Graphics Capture, with PrintWindow and screen-grab fallbacks. Scancode-based typing handles any keyboard layout.
  - New desktop-security role: inspects the target's process, binary signature, exploit mitigations (ASLR/DEP/CFG), loaded modules and their directory writability (DLL hijack), listening ports, registered protocol handlers, Electron fuses, .NET assemblies, IPC pipes (DACL check and DNS-rebinding probe), secrets at rest (with redaction), and plaintext network traffic. Read-mostly; the only active probes are one benign deep-link and one localhost GET.
  - Six new tools gated behind the owner's inspection toggle: `desktop_inspect`, `desktop_secrets_scan`, `desktop_files`, `desktop_network`, `desktop_ipc` and `desktop_deeplink`.
  - Five finding categories: `insecure-storage`, `ipc`, `dll-hijack`, `update-channel`, `mitigations`.
  - Launch arguments and data-directory editors in the launch form. A "Stop input" button cuts keyboard and mouse mid-run without ending the run.
  - Desktop annotation sheet for marking regions on the target window screenshot before a run.
- macOS desktop-target code moved to `mac/` alongside the new `win/` directory; the shared guard, index and types stay at the package root.
- Agent prompt templates extracted to `.md` files in `packages/server/src/server/prompts/` with a `renderTemplate()` renderer, replacing inline string concatenation.
- i18n keys for all new desktop UI in nine locales.
- Windows: installing an update when you quit stops the daemon cleanly first, instead of the installer killing it.
- "Keep running after quit" is respected after a restart: when it is off, quitting stops a daemon that Pimi started in an earlier session. Daemons started from the CLI are never stopped.

## 0.17.31 - 2026-11-13

- Plugins can work with the message box: read and edit the draft text and selection, react to changes and key presses, list, add, update and remove annotations, and replace the annotation pill and hover card with their own renderer (`client.addAttachmentRenderer`). See `plugin-examples/annotation-chips`.
- Remote dev machines over SSH:
  - Node.js is pinned to a version whose checksums ship inside Pimi.
  - The daemon bundle is only taken from an immutable GitHub release and checked against GitHub's digest for each file.
  - Agent CLIs installed through your shell profile (for example opencode) are found on the remote.
- Review shows its error message once instead of repeating it.

## 0.17.30 - 2026-11-13

- Remote dev machines over SSH: enter `user@host` and Pimi installs a daemon matching your desktop version on the Linux machine (x64 or arm64), starts it bound to that machine only, and connects through an SSH tunnel. Uploads and the Node download are checksum-verified. It reinstalls or restarts the daemon when needed, upgrades it when the desktop updates, and asks first if agents or terminals are running. Find it in onboarding, Settings, settings search and the command palette. See `docs/remote-ssh.md`.
- Chat history is kept in its own database (`~/.pimi/pimi-timeline.db`), so chats reopen from Pimi instead of replaying the provider. Search what was said across every chat from the Command Center (`#`) or the Messages section of History; "Index older chats" adds chats not opened since the upgrade.
- Network tab: every program Pimi launches, TCP connections, DNS lookups, plugin traffic and every Electron session are logged. Repeated identical launches share one row with a count.
- Attack mode: the chat pane on the left has a Hide button that keeps its chats.
- Editor: files load in a window that is visible but not focused.

## 0.17.29 - 2026-11-13

- Pimi keeps its data in one SQLite database (`~/.pimi/pimi.db`): agents, automations, heartbeats, Attack runs and findings, audit logs, receipts, sent attachments, projects and workspaces. On first start the old JSON files are imported once and renamed with a `.migrated` suffix; nothing is deleted. Writes are crash-safe and a daily backup is kept.
- Attack mode:
  - History of past runs, and compare two runs to see new, fixed and repeated findings.
  - Fix several findings at once: each gets its own agent in its own worktree, three at a time.
  - A phone view with run status, Pause, Stop and findings.
  - Scheduled runs and runs on new pull requests. Pimi can start your app first and waits for it to be healthy; skipped runs are logged.
- Relay: turn it off from the pairing screen without restarting. Fewer noisy log lines after a relay socket closes.

## 0.17.28 - 2026-11-12

- Windows x64 build is back alongside macOS and Android.
- Attack mode has seven roles: recon, UI QA, API, auth, input, secrets audit and a light performance check. Auth testing needs test credentials, which stay out of run records. Performance checks and writes are allowed only on a target you mark as disposable by typing its host to confirm; every other run stays read-only.

## 0.17.27 - 2026-11-12

- Workspace-wide search: Cmd/Ctrl+Shift+F opens the Search view with case, whole-word and regex toggles, include and exclude globs, and replace with a preview. Replace all skips files with unsaved edits and says so.
- Find works in every pane: editor (with replace, Cmd+G, Cmd+D, Cmd+Shift+L, Ctrl+G go to line), terminal, chat, git diffs and the in-app browser.
- New Review screen, opened from the sidebar, chat cards and PR links:
  - A pull request inbox with search and an All / To review filter. Paste a PR URL to open it.
  - Overview: description, a separate Checks card (failed first, with logs), threads and commits.
  - Changes: file tree with thread counts and viewed marks, and the diff with threads inline.
  - Fix this, on a check or thread, prefills a chat in a matching workspace. Nothing is sent or pushed.
  - The old Review page is gone.
- Attack mode:
  - New views: Terminal (each agent's commands, plus live terminals), Browser (live stage and stills), Desktop, Visualize (agent graph and route coverage), and an Audit tab with spend per agent.
  - Desktop target (macOS): pick one app window. Agents see it, and click or type in it only if you allow input. Needs Screen Recording, and Accessibility for input.
  - Findings link to your pre-flight annotations, and agents see the annotation screenshots.
  - Merge duplicate findings yourself, and add budget to resume a spent run.
  - Finding screenshots are more reliable, and an agent waiting for permission no longer counts as stalled.

## 0.17.26 - 2026-11-12

Update every device together: desktop, Android and any other computer running Pimi. A 0.17.25 app cannot talk to a 0.17.26 computer, because the relay handshake was renamed. You do not need to pair again.

- Pimi is no longer called Paseo anywhere. On first start the app stops the old Paseo daemon and moves `~/.paseo` to `~/.pimi`. If the move is interrupted, the next start finishes it. Saved hosts, settings, chats and agents carry over. `PASEO_*` environment variables are now `PIMI_*`, and a repository's `paseo.json` is ignored; rename it to `pimi.json`.
  - Sign-ins inside the in-app browser do not carry over; sign in again.
- Tasks, Spaces, Memory and Review open again. Since 0.17.24 their server failed to start because of a missing image.
- Command palette: Cmd/Ctrl+K searches commands, settings and slash commands. Cmd/Ctrl+Shift+P opens commands directly; type `>` for commands or `%` for settings. A settings result opens the page with the field highlighted, and Settings has its own search field.
- Standard IDE keybindings for find, the palette and the editor. Focus mode moved to Cmd/Ctrl+Shift+M, and Pin chat to Cmd+Alt+P (Ctrl+Alt+P). The workspace search view is not in this release yet, so Cmd/Ctrl+Shift+F does nothing.
- Review drops File tour and Explain changes.
- Saved data is cached in memory and flushed safely to disk, and old receipts and finished Attack runs are pruned.
- Attack: a run that stalls is flagged, and findings stay readable in narrow windows.

## 0.17.25 - 2026-11-12

- Inline Git blame no longer flickers when you move between lines. Hover it for the commit card (author, date, message, SHA). Click it to open that commit's change to the file at the blamed line. Uncommitted lines open the working-tree diff.
- Tool results that mix local and remote images show all of them. A remote image that fails to load shows as unavailable instead of breaking the row.
- Spaces and Memory open without the New note button and empty cards popping in late, and their buttons, search box and empty states match the rest of the app.
- `pimi import` sends the provider fields the daemon expects.
- Relay: the relay server code drops the unused Cloudflare Worker version. The self-hosted relay guide covers running behind the Cloudflare proxy, pairing and sharing one relay, and links in the app and CLI point to it.

## 0.17.24 - 2026-11-12

- New Attack mode, next to Agent and IDE. Point a lead agent and its helpers at an app you built, and they test it for bugs and security issues without asking for approval and without changing anything.
  - Every agent in the run appears as a tile with a live preview. Click a tile to read it at full width.
  - A run bar shows the target, time and token budgets, Pause and Stop.
  - Findings arrive live, sorted by severity, with repro steps and evidence. Triage them, or send one to a Fix it agent.
  - Agents check new findings against existing ones and merge duplicates.
  - Browser tabs are limited to localhost and one host you name. The agents' shell is not sandboxed, and the launch form says so.
- Images from subagents (opencode, Codex, Pi) show in the subagent panel again.
- The working indicator uses the Ask Pimi mascot.
- Self-hosted relay: Pimi's relay can run on your own server (docs/self-hosted-relay.md). The default relay endpoint is relay.stateless.computer:443, and relay stays off until you turn it on.
- Opening a `pimi://pair` link goes straight to the Connect sheet.
- Reconnecting the app no longer reruns every git command for each workspace: about 650 git launches in 5 minutes of reloads drop to about 70. Repeated launches in the network log collapse into one line with a count, and the log size cap is enforced as it is written.

## 0.17.23 - 2026-11-12

- Images from agents appear right in the chat: screenshots they read, images from MCP tools, and generated images. Several images from one tool call form a grid. Clicking one opens a lightbox with previous and next. Images stay after a restart and a reload, and a missing file shows as unavailable.
- Sent messages keep their attachment pills after a reload, a reconnect, and on your other devices.
- The Network tab logs inbound HTTP and WebSocket connections and process launches. Logs are saved to rotating files in the logs folder, kept for 3 days by default. Passwords in URLs and flag values are masked. An Open logs folder action opens them.
- Leaner agent setup: providers that receive every tool schema each turn now get only the core Pimi tools, and the rest load on demand. Shorter delegation and visualization instructions. The visual formats live in the pimi-visualize skill.
- The daemon no longer serves the browser web app and PWA. Use the desktop or Android app.
- The daemon starts even if your config still has the old `features.webUi` key.

## 0.17.22 - 2026-11-12

- Browser Annotate: each pill in the composer shows your note, and clicking it previews the screenshot, the note and the exact text the agent receives. Attaching right after picking an element keeps the screenshot, and the captured parent chain no longer includes Pimi's own selection class.
- Toasts have a close button.
- Go to Definition and Find References see edits to every open file, not only the one you query. Rename checks every file before writing any of them.
- Git blame on very large files stops retrying after a timeout, so moving the cursor no longer restarts it.
- Switching a chat's voice works even when its older history can't be loaded. Very large Claude chats keep loading from the newest turns instead of replaying the whole history.

## 0.17.21 - 2026-11-12

- Large chats open much faster. Claude and Codex chats load from the newest turns and fetch older history as you scroll. A 291 MB Claude chat now opens in about a quarter of a second. Older history no longer drops rows while paging.
- Long tool output shows a short preview and loads in full when you expand it, hover it, or it is part of the newest turn. If loading fails, the row offers Retry.
- The Git panel shows status without waiting for GitHub, and Spaces show a still preview of embeds until you click to play.
- The editor has a right-click menu with Go to Definition, Find References, Rename and Search Codebase. TypeScript and JavaScript use the built-in TypeScript service. Rust, Python, PHP and Go use rust-analyzer, basedpyright or pyright or pylsp, Intelephense or phpactor, and gopls when they are installed. Pimi never downloads a language server. Without one, navigation matches by name and Rename is off.
- A new Settings → Editor page shows which language server Pimi found for each language and lets you point it at your own. The first time you open a file whose language has no server, Pimi says so once and links to the setting.
- Git blame for the current line appears almost instantly and no longer blanks while you move the cursor.
- A new Pimi models settings page, after Providers, picks the provider, model and thinking level Pimi uses for its own work: chat titles, workspace and branch names, commit messages, pull request text, Describe it and Ask Pimi. Each feature can use the default or its own model. If a chosen model can't run, Pimi shows an error instead of quietly using another one.
- While an agent works, the chat shows Pimi and a status line saying what is happening: the tool it is running, Thinking, Writing, or Waiting for your approval. Elapsed time appears after a few seconds.
- The automation editor no longer asks to discard changes. Unsaved edits stay with each automation while you move around the app, with an Unsaved changes bar to save or discard them. Adding a step or check no longer resets the canvas view. On phones the create buttons wrap.
- Review comments use a compact inline box (⌘↵ to submit), and the floating Send feedback button is gone. Sent annotation pills jump back to their source.

## 0.17.20 - 2026-11-12

- Automations open in a full-screen editor built around the step graph, replacing the old dialog. Drag the canvas to pan, scroll or pinch to zoom, and use Fit to recenter. The graph opens centered at a readable size.
- Checks read as a sentence: "Go to Yes when [reply from a step] [starts with] [text]". Pick a preset from Start from, try a sample reply in Try it, and use the new "starts with" and "ends with" tests. A check that compares with empty text can't be saved.
- Describe it drafts in the background. Keep working, and a notification says when the draft is ready to open. A failed draft offers Retry, and a draft still in progress can be dismissed.
- Unsaved edits in the automation editor survive a dropped connection, and leaving with unsaved edits asks first.
- While agents run and the Mac is on AC power, Pimi keeps the display awake.

## 0.17.19 - 2026-11-11

- Automations can run several steps. Connect agent steps and checks into a graph on the automation's canvas. Steps that don't depend on each other run at the same time, and a later step can use an earlier step's output. A failed run shows which step failed, and Retry reruns from that step, keeping the earlier results.
- Describe an automation in plain words and Pimi drafts the steps and schedule for you to review and edit before saving. A drafted automation waits for your approval, as one an agent creates does.
- Automations can start on pull requests: when a PR opens, gets new commits, or has a review requested. Pimi checks with the `gh` CLI, and each new PR commit starts one run.
- Agents and the CLI can edit an automation's steps and retry a failed run.
- Flow diagrams have a new look. Each box has a coloured icon tile for its kind, edges are dashed and move on desktop, and edge labels are small rounded pills. Hover or tap a box to highlight it and its connections.
- Tapping a chart or diagram on a touch screen now selects it.
- The Android app no longer crashes when you open a chat with a flow diagram.

## 0.17.18 - 2026-11-11

- Automations replace schedules. Run an agent on a cron schedule or at an interval, in the provider's unattended mode. A run that hits a permission prompt fails at once instead of hanging. Automations an agent creates wait until you approve them. **Upgrading deletes the old `schedules` folder in your Pimi home, so recreate any schedules you still need as automations.**
- Heartbeats are separate from automations. You can change or delete them from the CLI.
- Agent profiles: save instructions, a provider, a model and a thinking level as a profile, manage profiles on the new Profiles page, and run automations as a profile. The four built-in profiles are rewritten. ACP agents now receive profile instructions.
- Stop a chat and its working subagents stop with it. The chat shows "Stopped with N subagents · Resume", and Resume restarts them where they left off.
- When one agent answers another agent's permission prompt, the chat shows which agent allowed or denied it.
- Open any chat visual in its own tab: charts, flows, sequence diagrams, tables and Mermaid diagrams, as well as HTML visuals. Pan and zoom charts, flows and tables with a drag, the scroll wheel, a pinch, or the −, + and Fit buttons.
- Sequence and state diagrams are drawn natively and wrap long messages on a phone. Sequence diagrams and flow box borders are readable in light and dark themes, and flow arrowheads land on their boxes.
- Charts with log-scale bars, and heatmaps whose transform is written inside their data, now draw. Mermaid gantt charts are wide enough to read and scroll sideways on a phone. Tables, charts and flows fit a phone screen.
- Subagents use one set of status words everywhere, and the sidebar shows only live subagents under their chat.
- Hub is removed.
- Supply chain: release builds check npm signatures and lockfile sources, refuse packages younger than 10 days, and check packages against a malware feed. npm install scripts are off. Several small dependencies are replaced with built-in Node APIs or local helpers.
- Pimi now ships for macOS on Apple silicon and Windows x64 only, plus Android. Linux and Windows arm64 builds are dropped.

## 0.17.17 - 2026-11-11

- Pimi tools are on unless you turn them off, so agents can start Claude, Codex, and other providers as worker cards, use shared memory, and track tasks. When the tools are off, agents say so instead of running other agent CLIs in a shell.
- Ask an agent to use several providers, such as "use codex and claude for this", and it starts one worker per provider. Name a provider alone and the worker uses that provider's default model and mode.
- Workers appear in the sidebar under the chat that started them, with their provider and status.
- HTML visuals opened in a tab use the app theme, as they do in chat.
- A chart or dashboard with a field Pimi does not know still draws, and a dashboard drops only the tile it cannot read. A block that cannot be drawn shows a short note with its data behind Show data.
- Click an annotation in the composer to jump to the quoted text, which pulses so you can find it. Use the pencil to edit the note.
- Ask Pimi and agents can read the text of links saved in Spaces, including the full text of arXiv papers. For a request that needs more than a short answer, Ask Pimi offers to start a chat.

## 0.17.16 - 2026-11-10

- Select text in chat or code in the editor and click once to annotate it. The note opens under your selection: press Enter to save it, or Escape to drop it.
- Hover an annotation chip in the composer to read the quote and note. Click it to edit.
- Agents choose between a sentence, a chart, a dashboard, a diagram, and an HTML visual with a new visualization skill, and put the finding in the chart title.
- Agents in chats check their results against the code or data before they report them, and say what they did not verify.

## 0.17.15 - 2026-11-10

- Switch a chat to another provider from the model picker and stay in the same chat. The new provider continues with the conversation, and the thread marks where the model changed.
- Charts in chat show a crosshair and the values for the point under the pointer. Click a legend entry to hide a series.
- Agents can show dashboards in chat with metrics, sparklines, sortable tables, and progress, and can draw scatter plots and stacked bars.
- HTML visuals run in the chat when you scroll to them, follow the app theme, and fit their content.
- Delegated agents show as one row with a status dot. Click the row to open the agent.

## 0.17.14 - 2026-11-10

- Press Up and Down in the composer to walk through every message you sent in a chat, including multi-line ones.
- Copilot, Cursor, Kimi, Kiro, Trae, and custom ACP agents now learn Pimi's chart format and chat actions.
- Ask Pimi hears quiet speech, keeps what you said when you press Stop early, and shows your words and its reply as message bubbles with a short sound.
- Preview custom HTML visuals inside a chat or open them in a tab.
- After an app update, an idle background daemon moves to the new version by itself. If agents are working, Pimi offers a restart instead of interrupting them.
- Review suggestions and task proposals are labeled in the chat timeline.

## 0.17.13 - 2026-11-10

- Delegate from a chat and open each worker from its provider card. Start a subagent from the chat’s Subagents menu to keep it under that chat.
- Create and edit provider profiles with their own binaries, arguments, environment variables, and harness settings.
- See reported token and cost breakdowns and inspect recent usage over time.
- Inspect values in bar, line, area, pie, and donut charts with a pointer, keyboard, or touch.
- Search text from supported Spaces link previews. Annotation notes open beside the text or code you selected.

## 0.17.12 - 2026-11-10

- Select text in chat or code in the editor and add a note to your next message.
- Restore in-app updates on Apple silicon.

## 0.17.11 - 2026-11-10

- Restore in-app updates on Apple silicon.

## 0.17.10 - 2026-11-10

- Switch providers from chat and pick up where you left off. Unsent handoffs keep their history after a restart.
- Send work to several providers from one chat. Worker cards show each provider and its status. Tasks can use a different model for each worker.
- Bar and line charts follow your theme and animate as data changes. Reduced motion skips the animation.
- Ask Pimi can search Spaces, check unfinished work, and open the view you ask for. Voice history keeps the transcript and result together.
- Add a custom provider and see provider icons more clearly in Usage.

## 0.17.9 - 2026-11-10

- Open the selected project in IDE mode before starting a chat.

## 0.17.8 - 2026-11-09

- Switch projects or add a local folder from the IDE title bar. Explorer, editor tabs, and chat line up in a single row with softer dividers.
- Search worktree code from Command Center and jump straight to the matching line. Agents can search the same local index.
- Review history restores the pull request, selected file, and diff position. Back from Review returns to your IDE without a stop on an unrelated view.

## 0.17.7 - 2026-11-09

- Switch between Agent Mode and IDE Mode from the desktop title bar. Edit files with Explorer and chat beside your code.
- Open a file’s split or unified diff in the editor and see Git blame for the current line.
- Switching modes keeps your tabs, chat drafts, and recent editor undo history. Save pending edits before switching.
- Added two default skills for narrowing a request and verifying the real app flow before shipping.

## 0.17.6 - 2026-11-09

- Review opens to a pull request inbox. Filter by review requests or your own open PRs, then switch between the PR overview and its diff. Worktree review has its own tab.
- Ask Pimi can inspect work and track tasks in the background. Say you want a new chat when you want one to open.
- Pair a phone with Pimi from Settings on the same Wi-Fi.
- Find orchestration skills and terminal hooks in host settings.

## 0.17.5 - 2026-11-09

- Drag workspaces within a sidebar project to set their order.
- Keep task cards clickable while the board updates.
- Show the Work unread dot when a checkout appears, disappears, or moves to another lane.

## 0.17.4 - 2026-11-09

- Added Ayu Light, One Dark Pro, Nord, Gruvbox Dark, and Catppuccin Mocha to Appearance.

## 0.17.3 - 2026-11-09

- Updated Electron, the HTTP request parser, and other dependencies with security fixes.
- Removed an obsolete web deploy command and updated standalone example dependencies.

## 0.17.2 - 2026-11-09

- Desktop views share the same title bar. Use Back and Forward to return to a view you just visited.
- Hover over Usage to see provider limits. Open it to see limits first, then active sessions and Recap.
- Chats and workspaces get automatic names by default. You can turn this off in Settings, and Pimi keeps names you edit.
- Added Sakura Glass and Cel Night appearances.

## 0.17.1 - 2026-11-08

- An explicit daemon home takes precedence over environment defaults when starting the daemon.

[Download Pimi for Android](https://1ikeadragon.github.io/pimi/)

## 0.17.0 - 2026-11-08

- Pimi ships its own daemon, `pimi` command, plugin SDK, and agent skills in the desktop installers.
- Remote QR pairing requires an explicitly configured relay. Pimi Relay is available to self-host.
- Task and review cards put their Open action on the right.

[Download Pimi for Android](https://1ikeadragon.github.io/pimi/)

## 0.16.10 - 2026-11-08

- Remote pairing is opt-in, uses a native pairing link, and requires replay-protected encryption by default.
- Android scans QR codes offline and ships without the Google scanner, Firebase, or Expo development modules.
- Remote Markdown images appear as links. Spaces previews, voice model downloads, and provider quota checks start on request.
- Isolated file previews from external navigation, disabled optional telemetry for managed providers, and verified native syntax grammar archives before compiling them.

## 0.16.9 - 2026-11-08

- Tasks, Work, and Review show unread activity in the sidebar. Opening a view clears its own dot.

## 0.16.8 - 2026-11-08

- Ask Pimi can run available Command Center actions, start a chat with a saved Spaces card, and open named worktree diffs, tasks, pull requests, or session usage.
- Spaces resolves saved arXiv papers by title. Voice requests to remove a card open the existing confirmation.
- Review has a Mine filter for your open GitHub pull requests.

## 0.16.7 - 2026-11-08

- Ask Pimi opens common views directly and uses your configured provider to handle other commands, including saving Spaces cards and creating or moving tasks.
- Agents can create and apply shared labels. The sidebar marks new task activity, and task cards recognize OMP tool results.
- Fixed Agent Grid on Android and restored workspace names in Android Work.

## 0.16.6 - 2026-11-08

### Added

- Pair Pimi for Android with your host to chat, browse work and diffs, tile agents, and check usage.
- Open, create, and move desktop tasks from Android over a password-protected encrypted relay connection.

## 0.16.5 - 2026-11-08

### Added

- Search Spaces by meaning or keyword on your host. Say “search Spaces for…” to draft a chat that can find and reuse cards.
- Open arXiv papers inside Spaces, preview GitHub repository links, and see a confirmation when you copy a card ID.
- Usage shows recorded compactions and Claude Code's token categories after you run `/context`.
- Wide desktop windows fit six live chats in Agent Grid.

### Improved

- Pimi's desktop support links point to Pimi. Removed unused upstream website and publishing tooling from the source tree.

## 0.16.4 - 2026-11-08

### Added

- Usage Recap shows completed tasks and linked pull requests merged this week or last week. Open any entry in Tasks or Review.
- Spaces loads public X posts and YouTube previews when their cards enter view. Press Play to start the video.

## 0.16.3 - 2026-11-08

### Added

- Open linked tasks and pull requests from Work, Tasks, and Review.
- Automatically move a task to Done after all linked worktrees have verified merges while Pimi is connected. Click the completion notification to open the task. Manual stages take precedence.

## 0.16.2 - 2026-11-08

### Added

- Pimi checks its own GitHub releases and verifies installer digests before an update. On macOS, choose Install and restart. On Windows, Pimi can apply a downloaded update when it quits.
- Install and update bundled skills from Library. Hooks shows the installed status of Claude Code, Codex, and OpenCode terminal hooks and lets you install, repair, or remove them.
- Show or hide the Pimi voice command button from Chat settings.

### Improved

- Reorganized Settings around Pimi, the selected host, and system preferences. About links to Pimi’s releases and repository.

## 0.16.1 - 2026-11-08

### Improved

- Grouped the sidebar around Tasks, Work, Review, Activity, Library, and Projects. Memory and Spaces stay visible.
- Moved New workspace and Add project beside Projects. New workspace opens the project chooser even when a project is active.
- Simplified the sidebar footer and put Hosts beside Settings.

## 0.16.0 - 2026-11-08

### Added

- Track tasks straight from chat or delegate them to agents in separate worktrees. The board follows their progress, and linked tasks, worktrees, and chats share labels.
- Watch parallel chats in Agent Grid and fork a conversation to a different provider.
- Review GitHub pull requests, browse files, compare worktree diffs side by side, and step through a file tour.
- Share notes across providers with Memory. Save links, images, and scratch notes in Spaces and give agents the card ID.
- Schedule PR reviews and project digests in Automations. Check harness updates and see session context usage.
- Added DeepSeek Harness support and a voice command bubble with in-app feedback.

### Improved

- Streamlined workspace creation, refreshed the desktop sidebar, and blended the macOS title bar into the workspace.
- Added automatic desktop releases for Apple silicon and Windows x64 with SHA-256 checksums.
