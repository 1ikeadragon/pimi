# Goal Mode

Goal Mode is a **native, chat-first Pimi feature** for running long-horizon, autonomous, verified coding and research tasks across **any agent provider** (Antigravity ACP, Claude Code, Codex, OpenCode, Copilot, Pi, OMP, etc.) — with zero manual form boilerplate.

## User Experience

- **In-chat `/goal` command:** Typing `/goal` in any chat or draft shows a dedicated **Target icon** in the slash menu and opens a compact **in-chat pop-up** (`GoalQuickModal`) asking only for:
  1. **Goal** (plain English objective)
  2. **Extra notes (optional)** (plain English constraints or preferences)
- **Automatic agent setup:** Users never have to pick directories, verification commands, or verifier settings manually. Goal Mode automatically inherits the chat's repo & active agent, and on iteration 1 the worker inspects the repo and calls `goal_configure` to populate concrete `acceptanceCriteria` and real `verifyCommands` (tests, typechecks, builds, benchmarks) automatically.
- **No separate sidebar clutter:** Goal Mode does not add a separate sidebar destination. Instead, any chat/workspace with an active Goal Mode run automatically displays a **Target icon** right beside its title in the sidebar, plus a compact live **Goal bar** right above the chat composer (`Iter X/Y`, verified criteria count, plain-English **Steer** pop-up, **Pause/Resume**, and **Details**).
- **Plain-English steering & control:** Users can steer from the inline **Steer** pop-up or simply tell their chat agent in plain English — the agent calls `goal_steer`, `goal_control`, or `goal_configure` to adapt checks, criteria, and limits on the fly.

## Architecture

- **Protocol (`packages/protocol/src/goal/`):** Pure wire schemas (`types.ts`, `rpc-schemas.ts`) for `goal.list`, `goal.get`, `goal.create`, `goal.pause`, `goal.resume`, `goal.stop`, `goal.steer`, `goal.finalize`, `goal.delete`, and real-time `goal.changed` broadcasts.
- **Server (`packages/server/src/server/goal/`):**
  - `service.ts` (`GoalService`): Lifecycle, persistence under `$PIMI_HOME/goals/<id>/goal.json`, restart recovery, worktree isolation, branch finalization, and WebSocket `goal.changed` broadcasts.
  - `runner.ts` (`GoalRunner`): Fresh-context worker iteration loop, `--no-verify` snapshot commits, deterministic `verifyCommands` gate, independent adversarial verifier, stall/permission guards, and budgets.
  - `prompts.ts`: Auto-setup prompt (calling `goal_configure` when criteria/commands are omitted), fresh-context worker handoff prompt, and skeptical independent verifier prompt.
  - `boards.ts` (`GoalBoard`): Scoped slots keying `goal_configure`, `goal_checkpoint`, and `goal_submit_verification` strictly to active worker/verifier agent IDs.
  - `tools.ts`: Native MCP tools (`goal_start`, `goal_status`, `goal_steer`, `goal_control`, plus role-scoped `goal_configure`, `goal_checkpoint`, `goal_submit_verification`).
- **App UI (`packages/app/src/goals/`):**
  - `goal-quick-modal.tsx`: Compact in-chat `/goal` pop-up.
  - `chat-goal-bar.tsx`: Compact live Goal status strip above the chat composer with inline plain-English Steer pop-up.
  - `sidebar-workspace-row-content.tsx`: Automatic Target icon badge beside any chat/workspace in Goal Mode.
  - `goal-detail-view.tsx`: Deep inspection cockpit reached via **Details** when needed.
