---
name: pimi-handoff
description: Pass the current work to another agent or provider. Use when the user asks to hand off, transfer, or have another agent take over this task.
user-invocable: true
---

# Hand off work

Create a subagent that takes over the task, then report its result in this chat. Create a Task only when the user asks to track the work.

## 1. Pick who gets the work

Read the **pimi** skill. Load the `profiles` group with `pimi_tools({ group: "profiles" })` and call `list_profiles` via `call_pimi_tool`, reading each profile's `notes`.

- The user named a profile, provider, or model: use it.
- Otherwise use the profile whose `notes` match the task, and pass it as `profile` to `create_agent`.
- No profile matches: pick a provider and model with `list_providers` and `list_models` (via `call_pimi_tool`).

The subagent runs in this chat unless the user asks for another place. If the user asks for a worktree, or several agents will edit the same repository at once, first call `create_chat` with `isolation: "worktree"` and pass the returned `chatId` to `create_agent`.

## 2. Create the agent

Call `create_agent` with:

- `title`: the task in a few words.
- `profile` or `provider`: who you picked.
- `initialPrompt`: the full assignment. Write, in this order:
  1. What to do next.
  2. What is already done.
  3. The paths of the files involved.
  4. Open problems and what was tried.
  5. How to tell the work is finished, for example the command that must pass.
  6. The user's limits, copied in their words: investigate only, no edits, do not start servers, do not commit, do not push.
- `inheritContext: true`: attaches this chat when the agent runs on this host. The attached chat may be shortened, so every instruction the agent needs must also be in `initialPrompt`.
- `notifyOnFinish: true`: you get a message when it finishes, fails, or asks for permission.

Example `initialPrompt`:

```
Fix the retry bug in src/cart.js: fetchPrice passes `attempt` unchanged, so it retries forever.

Done so far: found the bug on line 4. Nothing is edited yet.
Files: src/cart.js.
Finished when: a failing price request stops after 3 retries. Show the command you ran and its output.
Limits from the user: use a loop, not recursion. No new dependencies. Do not commit.
```

For an agent on another host: leave out `inheritContext`, put the decisions made so far and the failed attempts in `initialPrompt`, and pass both `serverId` and `chatId` as the **pimi** skill describes.

## 3. Report the result

Tell the user which agent has the work. Keep working on anything that does not depend on it, or end your turn. Do not poll.

When the notification arrives, report what the agent did and what is still open. If it failed or is waiting for permission, say that. Do not say the work is done.

The agent stays your subagent until the user detaches it in the app. Do not detach it with the CLI.
