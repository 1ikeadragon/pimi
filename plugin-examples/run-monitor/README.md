# Run monitor plugin example

Polls a JSON URL, keeps the metric history, and shows a screen, a workspace panel, a sidebar row
with a badge and status dot, a notification on finish or failure, an always-on agent tool, and a
`/runs` slash command.

```bash
pimi plugin add /absolute/path/to/pimi/plugin-examples/run-monitor
```

The URL returns, for example, `{ "state": "running", "loss": 0.42 }`. Set the URL, the secret name
(optional), and the two field names in **Settings > Run monitor**. Grant the secret to the plugin
on the Plugins page first; `secrets.get` returns nothing until you do.

- `shared/contracts.ts` defines the settings, the `run.status` topic, and the `run.history` RPC.
- `server/poll.ts` makes one request and checks the answer.
- `index.server.ts` runs the poll loop: `secrets.get`, `timeSeries.append`, `publish`,
  `notifications.send` on a running-to-finished/failed change, and `registerAgentTool`.
- `client/monitor-view.tsx` reads the topic with `useTopic` and draws `MetricCard` and `LineChart`.
  The screen and the workspace panel share it.
- `client/sidebar-item.tsx` sets `badge` and `status` on a `SidebarRow`.
- `index.client.tsx` registers everything, including `/runs` with `context: "any"`.
