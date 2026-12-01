---
name: pimi-committee
description: Ask two agents on different providers to find the root cause and write a plan. Use when stuck, looping, tunnel-visioning, or facing a hard planning problem.
user-invocable: true
---

# Pimi Committee

Create two agents that have not seen this chat, give both the same problem, and report the plan they agree on.

Input: the user's request, this conversation, and any arguments.

## 1. Pick two members

Read the **pimi** skill. Load the `profiles` group with `pimi_tools({ group: "profiles" })` and call `list_profiles` via `call_pimi_tool`, reading each profile's `notes` before you create any agent.

- The user named profiles or providers: use those.
- Otherwise pick one profile whose `notes` match planning, research, or finding a root cause, and a second profile on a different provider. Prefer profiles that run a provider's strongest model.
- Fewer than two profiles match: pick the missing member with `list_providers` and `list_models` (via `call_pimi_tool`), and tell the user.

Pass each profile's id or name as `profile` to `create_agent`.

## 2. Write one prompt for both

Describe the problem, not your answer:

- The goal.
- What goes wrong: the error text, the failing command, or the wrong output.
- Constraints the user gave.
- The paths of the files to read.
- What was already tried and what happened.

Leave out your current theory of the cause. End the prompt with this exact text:

```
This is analysis only. Do NOT edit, create, or delete any files. Do NOT write code.
```

## 3. Create both agents

Call `create_agent` twice in the same turn, with the same prompt and the title `[Committee] <task>`.

- Do not pass `inheritContext`. A member that reads this chat repeats the reasoning you are stuck in. This is the one exception to the `inheritContext` rule in **pimi**.
- End your turn and wait for both finish notifications. Do not poll, send reminders, or interrupt. A member can take 15 to 30 minutes.

## 4. Settle disagreements

Compare the two answers. Where they disagree, send each member the other's argument with `send_agent_prompt` and ask whether it changes their answer. End every follow-up with the same no-edits text. Repeat until both give the same root cause and plan, or until a round changes nothing.

## 5. Report

Tell the user:

- The root cause and plan both members agree on.
- Each point where they disagreed and which side won, with the reason.
- Anything they still disagree on.
