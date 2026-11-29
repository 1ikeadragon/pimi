---
name: pimi-review
description: Open Pimi Review for changes in a worktree.
---

Call `suggest_pimi_review` when the user asks to see a diff, or when you finished edits the user should check. It posts a button in the chat. The button opens Review, where the user reads the diff, leaves comments, and sends selected lines back to a chat.

- `summary`: one or two sentences saying what changed, for example "Rewrote fetchPrice in src/cart.js as a loop that stops after 3 retries."
- `path`: leave out when the changes are in your own checkout. Pass the checkout's path when you changed a different Git checkout, such as a repository inside a plain folder chat.
- For changes a subagent made in its own checkout, have that subagent make the call from its chat.
