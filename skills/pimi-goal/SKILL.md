---
name: pimi-goal
description: Start, monitor, steer, and finalize Pimi Goal Mode autonomous loops with automatic setup, verification commands, and independent verification. Use for multi-step or overnight engineering objectives that must keep iterating until verified done.
---

- Use Goal Mode when the user wants an agent to work autonomously across multiple fresh-context iterations until their objective is achieved and verified. Use Autoresearch instead when optimizing a scalar metric across competing branches, and Flows for repeatable saved multi-step workflows.
- Load the `goals` group via `pimi_tools` (or call via `call_pimi_tool`) to access `goal_start`, `goal_status`, `goal_steer`, and `goal_control`.
- Keep it effortless for the user: call `goal_start` with just `objective` (and optional `contextNotes` for plain-English rules). Omit `cwd` and `workerAgent` to inherit your own directory and provider; you may also pass `acceptanceCriteria` and `verifyCommands` directly when you already know the repo's checks, or leave them empty and let Iteration 1 inspect the repo and call `goal_configure` automatically.
- Prefer `workspaceMode: "worktree"` (default) so the user's checkout stays untouched and can be exported to a clean git branch via `goal_control` (`action: "finalize"`).
- Each worker iteration runs in fresh context and calls `goal_checkpoint` (and `goal_configure` if auto-setting or adjusting criteria/checks). Workers cannot mark criteria verified themselves; once `status: "ready_for_verification"` is signaled, deterministic `verifyCommands` run first, followed by a fresh adversarial verifier calling `goal_submit_verification`.
- When the user gives plain-English adjustments in chat (e.g. "also check latency", "switch to pytest -k auth", "give it 20 iterations", "pause it"), translate that directly into `goal_steer` or `goal_control`.
- Users can type `/goal` (or `/goal <objective>`) in any chat to open the compact in-chat Goal Mode pop-up; active Goal Mode chats automatically show a Target icon in the sidebar and a live Goal bar above the composer.
