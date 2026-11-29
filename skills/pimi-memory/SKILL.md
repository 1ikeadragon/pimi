---
name: pimi-memory
description: Find or manage notes shared by Pimi agents across providers.
---

Project notes hold facts about one repository. Global notes hold the user's preferences for every project.

- Read: `recall_project_memory` or `recall_global_memory`. Pass `key` to read one note. Leave `key` out to list all notes.
- Save: `remember_project_note` or `remember_global_note`, only when the user asks to save something. Facts about a repository go in project notes.
- Delete: `forget_project_note` or `forget_global_note`, only when the user asks. List the notes first to get the `key`.
- Never save passwords, tokens, keys, or copies of chat messages.

Example: the user says "remember we use pnpm here". Call `remember_project_note` with `{ "key": "package-manager", "text": "This project uses pnpm, not npm." }`.
