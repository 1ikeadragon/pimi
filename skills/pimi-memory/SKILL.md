---
name: pimi-memory
description: Find or manage notes shared by Pimi agents across providers.
---

Project notes hold facts about one repository. Global notes hold the user's preferences for every project. Keys must be lowercase slugs matching `^[a-z0-9][a-z0-9_-]*$` (e.g. `package-manager`).

- Read: `recall_project_memory` or `recall_global_memory` (directly listed). Pass `key` to read one note. Leave `key` out to list all notes.
- Save: load the `memory` group with `pimi_tools({ group: "memory" })`, then invoke `remember_project_note` or `remember_global_note` via `call_pimi_tool` only when the user asks to save something. Facts about a repository go in project notes.
- Delete: invoke `forget_project_note` or `forget_global_note` via `call_pimi_tool` only when the user asks. List the notes first to get the `key`.
- Never save passwords, tokens, keys, or copies of chat messages.

Example: the user says "remember we use pnpm here". Call `call_pimi_tool` with `{ "name": "remember_project_note", "arguments": { "key": "package-manager", "text": "This project uses pnpm, not npm." } }`.
