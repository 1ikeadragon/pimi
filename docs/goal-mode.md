# Goal Mode

Goal Mode is a **native Pimi feature** for running long-horizon, autonomous, verified coding and research tasks across **any agent provider** (Claude Code, Codex, OpenCode, Copilot, Antigravity, Muse, Pi, etc.) — without context rot, rubber-stamped completions, or blind infinite loops.

## Architecture

- **Protocol (`packages/protocol/src/goal/`):** Pure wire schemas (`types.ts`, `rpc-schemas.ts`) defining `goal.list`, `goal.get`, `goal.create`, `goal.pause`, `goal.resume`, `goal.stop`, `goal.steer`, `goal.finalize`, `goal.delete`, and real-time `goal.changed` broadcasts.
- **Client (`packages/client/src/daemon-client.ts`):** First-class `DaemonClient` RPC methods (`goalList`, `goalGet`, `goalCreate`, `goalPause`, `goalResume`, `goalStop`, `goalSteer`, `goalFinalize`, `goalDelete`).
- **Server (`packages/server/src/server/goal/`):**
  - `service.ts` (`GoalService`): Lifecycle, persistence under `$PIMI_HOME/goals/<id>/goal.json`, restart recovery (`running`/`verifying` -> `paused`), worktree isolation, branch finalization, and WebSocket event broadcasts.
  - `runner.ts` (`GoalRunner`): Fresh-context iteration loop, snapshot commits (`--no-verify`), deterministic `verifyCommands` execution, independent adversarial verifier spawning, stall & permission guards, and budget enforcement.
  - `prompts.ts`: Anti-rot worker handoff prompt and skeptical independent verifier prompt.
  - `boards.ts` (`GoalBoard`): Scoped slots keying `goal_checkpoint` and `goal_submit_verification` strictly to the active worker/verifier agent IDs.
  - `tools.ts`: Native MCP tools (`goal_start`, `goal_status`, `goal_steer`, `goal_control`, `goal_checkpoint`, `goal_submit_verification`).
  - `session/goal/goal-session.ts`: WebSocket session dispatcher wired into `Session`.
- **App UI (`packages/app/src/goals/`, `packages/app/src/screens/pimi-goals-screen.tsx`, `packages/app/src/app/pimi-goals.tsx`):**
  - Native **Goals** destination in the desktop sidebar, workspace navigation rail, Appearance sidebar settings, and mobile navigation.
  - Native `/goal [objective]` slash command available in every chat and draft on desktop, web, iOS, and Android.
  - Real-time reactive updates via `goal.changed` subscriptions, criteria board, verification command output tails, clickable worker/verifier chat deep-links, live steering modal, and branch finalization modal.

## How a Goal Run Works

1. **Workspace setup:** Defaults to an isolated git worktree on `goal/<slug>-<id>` (or edits in place when `workspaceMode: "local"` or in a non-git directory).
2. **Fresh-context worker iteration:** Every iteration spawns a fresh unattended worker agent with only the durable brief (objective, criteria statuses, pending user steering, previous iteration's checkpoint, failing command outputs, and verifier blocking issues).
3. **Checkpoint & snapshot:** The worker reports progress via `goal_checkpoint` (`continue`, `ready_for_verification`, or `blocked`). In `worktree` mode, Pimi creates a `--no-verify` snapshot commit after each iteration.
4. **Honest stall & blocker protection:** If a worker reports `blocked`, hits a permission prompt, or stalls for `maxStallIterations` consecutive iterations with zero git diff and zero criteria progress, the goal transitions cleanly to `needs_attention` instead of burning tokens.
5. **Two-stage verification gate:**
   - **Stage 1 (Deterministic commands):** Every command in `verifyCommands` runs via shell with timeout enforcement. Any non-zero exit immediately fails verification — an LLM cannot override failing tests/builds.
   - **Stage 2 (Independent adversarial verifier):** When `independentVerifier` is enabled (default), a fresh verifier agent with zero shared worker history inspects the actual git diff and files and calls `goal_submit_verification`. Missing verdicts count as rejection.
6. **Live steering & finalization:** Users or agents can inject high-priority steering notes, edit acceptance criteria, adjust budgets, pause/resume/stop, and finalize the verified commit onto a clean git branch.
