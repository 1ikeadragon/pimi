# Run monitor

Watch one long job, such as a training run, from Pimi. The daemon polls a JSON URL and keeps the metric history. Pimi shows the state and a chart, puts a running count and a status dot on the sidebar row, and notifies you when the run finishes or fails.

Setup: open **Settings > Run monitor** and enter the URL. The URL must return a JSON object with a state field (`running`, `finished`, or `failed`) and optionally a number field for the metric. For a private URL, store the token in the Vault, then grant its name to this plugin under **Settings > Plugins > Vault secrets** and enter the same name in the plugin settings. The plugin sends it as `Authorization: Bearer <token>`.

Agents can call `run_monitor_status`. `/runs` opens the screen from any composer.

Limits: one URL; one check every 5 seconds at most; 14 days of history. Phone push works on Android only and needs a relay with plugin push support. The notification carries ids only.
