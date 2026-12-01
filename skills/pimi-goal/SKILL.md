---
name: pimi-goal
description: Start, monitor, steer, and finalize Pimi Goal Mode autonomous loops with acceptance criteria, verification commands, and independent verification. Use for multi-step or overnight engineering objectives that must keep iterating until verified done.
---

- Use Goal Mode when the user wants an agent to work autonomously across multiple fresh-context iterations until concrete acceptance criteria and verification commands are satisfied. Use Autoresearch instead when optimizing a scalar metric across competing branches, and Flows for repeatable saved multi-step workflows.
- Load the `goals` group via `pimi_tools` (or call via `call_pimi_tool`) to access `goal_start`, `goal_status`, `goal_steer`, and `goal_control`.
- Call `goal_start` with a clear `objective`, optional `title`, explicit `acceptanceCriteria` (concrete, independently verifiable outcomes — not vague adjectives), and `verifyCommands` (shell commands that must exit 0, such as build, typecheck, or test suites). Omit `cwd` and `workerAgent` to default to your own working directory and provider; pass `verifierAgent` (e.g. `claude` or `codex/gpt-5.4`) to use a stronger model for independent verification.
- Prefer `workspaceMode: "worktree"` (default) for risky or overnight refactors so the user's checkout stays untouched and can be exported to a clean git branch via `goal_control` (`action: "finalize"`). Use `workspaceMode: "local"` when the user explicitly wants edits in their active checkout.
- Each worker iteration runs in fresh context and calls `goal_checkpoint`. Workers cannot mark criteria verified themselves; once `status: "ready_for_verification"` is signaled, deterministic `verifyCommands` run first, followed by a fresh adversarial verifier calling `goal_submit_verification`.
- Use `goal_status` to inspect criteria progress and latest verification gaps, `goal_steer` to inject high-priority guidance, add/remove criteria, or raise `maxIterations` / `maxWallClockMin` live without restarting, and `goal_control` to pause, resume, stop, finalize, or delete.
- Users can also type `/goal` to open Goals or `/goal <objective>` to launch directly from any chat or draft.
