# Administration console

Open `/admin` on the running server after building and serving the web client. Access depends on the server's administration settings and your authenticated identity. The console shows only the categories and actions available to that identity; each category's **?** button lists the permissions required by its tabs.

## Dashboard

Use the dashboard to inspect server status, player counts, metrics, alerts, and recent administration actions. Live data requires a connection to the server. Check connection status before interpreting an unchanged value as the current state.

## Live world

Browse worlds, layers, instances, and their live entities. Select an entity to inspect the available details and actions. World actions depend on your permissions and on the entity still being present when the request reaches the server.

## Players

Find online players, characters, and accounts. Character details expose the inventory, equipment, progression, and moderation tools available to your account. Review the selected character and the requested change before submitting it. Actions may be refused when the character is offline, changes state, or is protected by rank rules.

## Items and economy

Use the item catalog and builder to inspect item properties and construct grants. The grant system validates requests and queues delivery; a successful submission means the grant was queued, not necessarily delivered immediately. Delivery can depend on the character logging in and having enough inventory space.

The command-line alternative is `flyff grant`. Run `flyff grant --help` for supported arguments. An online command uses the running server's administration API; an offline command acquires the instance lock and writes the pending grant.

## Guilds

Browse guilds and their members, inspect details, and use the available creation and management actions. Guild creation includes a logo picker. The server validates membership, ownership, permissions, and current guild state.

## World and content

This category contains rates, event flags, weather, spawn information, shared locations, and the content panels:

- Events and their scheduler.
- Lord and elections.
- Taxes and Secret Room.
- Guild siege and GC 1:1.
- Rainbow Race and quizzes.
- Instances, housing, and guild houses.

Panels display the live system state. Available actions depend on configuration, permissions, and the current phase of the event. Refresh a panel after a stale-state refusal before trying again. Quiz import accepts the content supported by the import dialog. Disabled features and deliberately unsupported actions remain unavailable.

## Communication

Send broadcasts, manage scheduled or recurring notices, and use system mail where permitted. Review recipients and message content before sending. Scheduling and delivery status are shown by the relevant tools.

## Server

Inspect sessions, staff access, configuration, scheduler jobs, backups, logs, and the console. Use the generic `flyff.toml.example` as the configuration reference; deployment values belong in the instance's own `flyff.toml`.

Maintenance mode is controlled from this category or with `/maintenance on|off`. Changes share the same live flag and are audited. A runtime toggle is not written back to the configuration file: after a restart, the file setting applies. Restart availability depends on the server's process supervisor.

Keep backups outside the source checkout. Restore operations require the appropriate server state and instance lock; consult `flyff db --help` and the selected subcommand's help before operating on a database.

## Audit

Inspect recorded administration requests and their outcomes. A requested action can still fail validation or execution; check its final status. Undo is available only for actions that support it and whose current state allows it.

## Remote access

Configure remote administration explicitly using the server's administration settings. Staff permissions determine which actions are available. Follow any password-change or two-factor authentication prompts shown during login.

Native TLS is not implemented in the current server. For HTTPS, terminate TLS in a reverse proxy and configure trusted proxies to match the deployment. Keep administration tokens, account data, certificates, and operational logs outside the public repository.
