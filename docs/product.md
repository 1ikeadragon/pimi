# Product

Pimi is a desktop workspace for running coding agents, tracking their work, and reviewing changes across repositories.

## The core workflow

Each project holds chats; a chat is one unit of work with its agents, terminals, files, and browser tabs, running in the project folder or its own worktree. Start a chat with a supported harness. Tasks is a to-do list: add one yourself, or ask an agent in a chat to, and the chat is linked to it. Labels from one shared catalog tag chats, subagents and tasks, and the sidebar filters by them. Agent Grid shows those chats together. Review brings file browsing, pull requests, and worktree diffs into one place.

Memory gives providers shared project notes. Spaces is an infinite canvas of links, images, sticky notes and drawings you can refer to by card ID. A drawing reaches an agent as a PNG plus a text outline of its shapes, labels and arrows, so diagrams explain architecture without the agent guessing at pixels. Automations run prompts on a schedule. Usage shows provider limits and a history of tokens and estimated cost across Claude Code and Codex sessions, including ones run outside Pimi. Recap profiles how you worked with your agents over a week or month: question cards computed from the host's stored chat timelines (prompts, parallel agents, longest run, lines changed, planning, habits), the chats and projects the time went to, completed tasks, and an on-demand written profile (archetype, story, what you built, decision patterns, strengths, growth areas) from the Recap Pimi model.

## Local setup and remote access

The desktop app manages its local daemon. Agents run on the machine that hosts the daemon using that machine’s files and harness credentials. You can also connect to a daemon on another host. See the [architecture guide](architecture.md) for the client, daemon, and relay boundaries.

The daemon, CLI, relay, and plugin APIs build on Pimi. See [Credits](../README.md#credits) and [the license](../LICENSE). [The plugin guide](plugins.md) covers extensions.
