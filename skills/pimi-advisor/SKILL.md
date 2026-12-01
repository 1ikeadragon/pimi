---
name: pimi-advisor
description: Ask one other agent for a second opinion on the current task. Use when the user says "advisor", "second opinion", "what does X think", or wants another agent's view without handing over the work.
user-invocable: true
argument-hint: "[--profile <name>] <question or topic>"
---

# Pimi Advisor

Create one agent, ask it one question, and report its answer to the user. The advisor does not edit files and does not take over the task. You keep doing the work.

Input: the user's request, this conversation, and any arguments. Optional syntax: `[--profile <name>] <question or topic>`.

## 1. Pick the advisor

Read the **pimi** skill. Load the `profiles` group with `pimi_tools({ group: "profiles" })` and call `list_profiles` via `call_pimi_tool`, reading each profile's `notes` before you create the advisor.

- The user named a profile (`--profile UI Work`): use that profile.
- The user named a provider or model: pass it as `provider`.
- Otherwise use the profile whose `notes` match the question: design, review, or finding a root cause. When two profiles match, use the one on a different provider than yours.
- No profile matches: pick a provider and model with `list_providers` and `list_models` (via `call_pimi_tool`), and tell the user no profile matched.

Pass the profile's id or name as `profile` to `create_agent`.

## 2. Write the briefing

The advisor may see only part of this chat, so the briefing must be complete without it. Write:

- The question, in one or two sentences.
- What you already tried or ruled out, and why.
- The paths of the files to read. Do not paste file contents.
- What to send back: "Give me a recommendation and your reasons."

End the briefing with this exact text:

```
This is analysis only. Do NOT edit, create, or delete any files. Do NOT write code.
```

Example briefing:

```
Should fetchPrice in src/cart.js retry with a loop or with recursion?

Read src/cart.js lines 2-6. The recursive call passes `attempt` unchanged, so the retry never stops.
I ruled out adding a retry library: the user wants no new dependencies.

Give me a recommendation and your reasons.

This is analysis only. Do NOT edit, create, or delete any files. Do NOT write code.
```

## 3. Forwarded skills

If the request names another skill (`/<name>`, `/skill:<name>`, or `$<name>`), the user wants the advisor to run that skill on the current task. Do not run it yourself.

- `/pimi-advisor /unslop`: the advisor runs `unslop` on the current diff.
- `/pimi-advisor $diagnose this build failure`: the advisor runs `diagnose` with the input "this build failure".
- `/skill:pimi-advisor /skill:unslop` (Pi) and `$pimi-advisor $unslop` (Codex): the advisor runs `unslop` on the current diff.

Take the skill name from the request, skipping this skill's own name. Put this line in the briefing:

```
Invoke the `<name>` skill against this task. Load it the way your provider loads skills before doing anything else.
```

Add any text after the skill name to the briefing as that skill's input.

## 4. Create the advisor and report

Call `create_agent` once with:

- `title`: `[Advisor] <topic>`
- `initialPrompt`: the briefing
- `inheritContext: true` when the advisor runs on this host
- `profile`, or `provider` when no profile matched

End your turn and wait for the finish notification. Then tell the user two things: what the advisor recommended, and what you recommend. Say where you disagree with it.

## Keeping the advisor

If the user asks to keep the advisor for later questions, do not archive it. Ask follow-ups with `send_agent_prompt`. Archive it when the user says they are done, or when the next question is about a different topic.
