# Notifications

Use `notification-open` for OS notification taps. It owns delivery, parsing,
process-local deduplication, startup readiness, and native acknowledgement.
Keep agent and workspace navigation in their existing navigation modules.
Import the pure API from `@/notification-open` and the app-shell component from
`@/notification-open/react`; senders must not load the React routing runtime.

Agent payloads name a host and agent. Ignore their workspace hint when opening:
the agent can move after a notification is sent. Use `navigateToAgent`, which
uses the current store record or the agent route to resolve the workspace from
the host. Terminal payloads name their workspace and use `navigateToWorkspace`.

See [agent targets and deferred opens](expo-router.md#agent-targets) for route
ownership and workspace recovery. Notification generation, presence, and push
eligibility remain daemon concerns: `computeNotificationPlan` pushes when no client is present, or when the chosen recipient holds a push handle and is not visible.

## Native delivery

Keep the router instance at module scope. Android's `singleTask` Activity can
finish on Back while its JS context remains alive. A React ref is lost when the
root remounts; process-local handled IDs must survive that remount.

Clear `lastNotificationResponse` after dispatch. Reading a launch response does
not acknowledge it. Without clearing it, a later Activity launch can reopen the
old agent.

With expo-notifications 57, Android also replays its pending response list to
new native listeners. Clearing the last response does not drain that list.
Deduplication covers listener registration within one JS context. A development
JS reload creates another context and can replay a cold-launch response; do not
add persisted handled IDs to compensate. Recheck this limitation when upgrading
expo-notifications.

iOS drains pending responses when its delegate first handles them. Push data
read by Expo arrives under `userInfo.body`; simulator payloads must match:

```json
{
  "aps": { "alert": { "title": "Agent finished", "body": "Open the agent" }, "sound": "default" },
  "body": {
    "serverId": "host",
    "workspaceId": "workspace",
    "agentId": "agent",
    "reason": "finished"
  }
}
```

An Android FCM launch intent needs `google.message_id` and a JSON `body` extra.
An arbitrary Activity launch with data extras does not exercise Expo's FCM path.

Android pushes for phones with previews on are data-only: `data.enc` holds the sealed preview, and the app's own FCM service (`modules/pimi-push-preview`, intent priority above Expo's) decrypts it before Expo presents the notification. The tap payload is unchanged. Terminal pushes and phones with previews off use the legacy notification message: the chat or terminal name with fixed body text. Both carry the same `body` JSON (`serverId`, `agentId` or `terminalId`, `reason`). Terminal pushes carry their workspace ID, so a tap opens the terminal. See [Push](android.md#push).

### Plugin notifications

A plugin calls `ctx.notifications.send({ id, title, body, open? })`. The daemon (`sendPluginNotification` in `websocket-server.ts`) runs `computeNotificationPlan` with no focus target, so a visible client never suppresses it, and emits a `plugin.notification` session event (subscription name `plugin.notification`; payload `pluginId`, `id`, `title`, `body`, `open`, `shouldNotify`) to every subscribed client. The one client with `shouldNotify` posts an OS notification with identifier `plugin:<pluginId>:<id>`, so a repeat of the same `id` replaces it. Each plugin gets a burst of 5 and one more every 5 seconds; beyond that `send` rejects.

The push, when nobody is present, uses kind `plugin`. Only ids travel in the clear to the push service: `id`, `pluginId`, `screenId` and `params` (a JSON string of at most 512 characters). Put ids in `open.params`, never content. `title` and `body` are sealed per phone with the preview key (AAD subject is the notification `id`, reason `plugin`). A phone without a preview key gets the title "Pimi" and the fixed body "A plugin has an update." The push service refuses a plugin push that carries a title. Android only: iOS gets the local OS notification while the app is connected, nothing when it is closed. The push service must be redeployed before plugin pushes are accepted; an older one answers `invalid_kind`.

A tap (push or local) carries `serverId`, `pluginId`, `screenId` and `params`, and `parseNotificationOpenTarget` opens the plugin screen route. A notification without `open` carries no `screenId` and opens the host root.

Foreground pushes remain in Notification Center without a banner or sound.
This preserves notifications sent with stale presence information.

## Startup and verification

Wait for the root navigator, host registry, remembered selection, and startup
redirects before handing off a tap. A compact agent route must demand the host's
directory itself; its sidebar can be closed for the entire cold launch.

Verify warm and cold taps, stale and missing workspace hints, two distinct taps,
and Android Back followed by launcher reopen or a different notification tap. Check the focused tab and every
workspace's saved layout, since a foreign pinned tab survives navigation.
Use the daemon's payload shape on both iOS and Android; a browser event alone
does not test native replay or acknowledgement.

Existing foreign pins belong to the reconciliation fix in
[#6900](https://github.com/1ikeadragon/pimi/issues/6900). Desktop main-process window
selection is tracked separately in
[#6875](https://github.com/1ikeadragon/pimi/issues/6875).
