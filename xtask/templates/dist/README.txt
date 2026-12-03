Flyff V15 server {{VERSION}}
================================

One static Linux executable ("flyff") that contains the game server, the web server and the browser client. No
installation, no database server, no other runtime is needed. You play in a desktop browser with WebGL2 (Chrome,
Edge or Firefox); there is no other client.

Quick start
-----------
  1. Open a terminal in this folder (the one with "flyff" in it).
  2. Put your own copy of the original "Resource" folder (the one that contains Masquerade.prj) next to "flyff":
     copy it or symlink it, or start with ./flyff --resource /path/to/Resource. It is NOT part of this package.
  3. ./flyff check          (optional) validates the data and prints the counts
     ./flyff                starts the server (the same as ./flyff serve); Ctrl-C stops it
  4. Open the address the server prints ("Open http://192.168.1.20:8080/"; on the server machine itself
     http://127.0.0.1:8080/ works too) in the browser and log in as "admin" with the one-time password printed in
     the console (a copy is in logs/first-start.txt), or create an account on the login screen.

Without step 2 the server prints "the Flyff V15 Resource folder was not found ..." with the instruction to copy the
folder, and exits with code 66; it has then only written flyff.toml, logs/flyff.log and the empty folders data/,
cache/ and backups/ (no database). Everything else is in this file: first start, commands, network and firewall,
the admin console, backups and upgrading, "if it does not start", systemd.

What is in this folder
----------------------
  flyff                 the server (static x86-64 Linux executable)
  README.txt            this file
  Resource/             the ORIGINAL Flyff V15 data files (only if this folder was packaged with them)
  flyff.toml.example    all settings with their defaults (the server writes its own flyff.toml on first start)
  flyff.service.example systemd unit
  scripts/npc/          NPC dialog scripts (editable Lua; MANIFEST.txt lists the shipped checksums)
  docs/                 admin-console.md: the operator guide of the admin console (with screenshots)
  VERSION               build id, protocol hash, target
  LICENSES/             third-party licences of the components inside the executable

The original game data (Resource/) is proprietary and is NOT part of the executable. The server never writes
into Resource/. Files you put into overrides/ shadow files of Resource/.

First start
-----------
The server creates, next to the executable: flyff.toml (every setting, commented), data/ (the database), cache/
(derived assets, deletable), logs/ and backups/. It loads the game data, builds the server-side tables and prints
"Open http://...": on a 16-thread desktop with the original data in the disk cache the first start was ready after
about 4.5 seconds and a later start after about 1 second. Everything else that the browser needs (converted images,
compressed copies) is built in the background at low priority and never delays the first player; if a browser asks
for something that is still being built, the client shows "Preparing assets...".

It also creates the administrator account "admin" with a random password. The password is printed ONCE on the
console and kept in logs/first-start.txt (readable by the owner only); change it with "./flyff account passwd
admin". Other players create their accounts on the login screen while auth.allow_registration is true (the default).

Useful commands
---------------
  ./flyff check                    validate config, Resource, data, caches, scripts/npc and the database
  ./flyff check --expect-reference compare the data counts with the original repack (exit 1 on a difference)
  ./flyff prepare                  build all derived assets now instead of in the background; may run while the
                                   server runs
  ./flyff prepare --kind png --world wdmadrigal --threads 4     only some kinds / worlds
  ./flyff version                  build id and protocol hash
  ./flyff config default           print the commented default configuration
  ./flyff config show --changed    show non-default settings and where they come from
  ./flyff account list             accounts (also: create, passwd, set-auth, ban)
  ./flyff grant <character> (--item <id> [--count <n>] | --gold <n>)   queue an item or gold for a character
  ./flyff db migrate --dry-run     list pending schema migrations
  ./flyff db backup                write backups/flyff-<date>-manual.db now (works while the server runs)
  ./flyff db check [--full]        check the database (also --serials for duplicated items, --items); safe while running
  ./flyff db restore <FILE>        put a backup back (server stopped; the current database is saved first)
  ./flyff db vacuum                shrink the database file (server stopped; a backup is written first)
  ./flyff character undelete NAME  bring back a deleted character (server stopped; before it is purged)
  ./flyff quiz import <FILE>       load quiz questions
  ./flyff --home /srv/flyff        use another runtime folder (also FLYFF_HOME)
  ./flyff --bind 127.0.0.1:9000    listen on another address (also FLYFF__NET__BIND)
Every command answers "--help". Any setting can also be given as an environment variable: FLYFF__SECTION__KEY.

If it does not start (exit codes): 0 ok, 1 error (for example the port is taken, or "check" found a problem),
2 data error (a required file of Resource/ such as propItem.txt is missing or broken: the message names it),
64 usage, 66 Resource folder missing (step 2 of the quick start), 69 a restart asked for in the admin console (only
under a supervisor such as systemd), 70 internal error, 74 database error (for example "file is not a database":
./flyff db check, then ./flyff db restore), 75 another flyff already runs on this folder (the message names its
process id), 78 invalid flyff.toml (the message names the key and the line; "./flyff check" says the same).
flyff.service.example does not restart the server after 2, 64, 66, 75 and 78, because a restart cannot fix them.

Network
-------
The server listens on TCP port 8080 (setting net.bind). Plain HTTP on a private network (LAN) is the supported
way to play. Anyone who can reach the port can download the game assets (web.public_assets), so keep the server
on a LAN or a private host, or put it behind TLS (a reverse proxy; set web.trusted_proxies) before exposing it to
the internet. On start the server warns when it is reachable on a public address.
Set web.public_assets = false to require a login for the assets: the login screen and its few files stay public,
and the cookie "flyff_assets" (HttpOnly; Secure behind https) lives web.asset_cookie_ttl_s idle seconds (sliding).
This only stops people without an account (the owner on the server machine itself, admin.owner_loopback, passes
without a cookie), so with auth.allow_registration = true anyone can get one: an operator who gates the assets
should disable registration. The assets stay downloadable by every player; this is not copy protection. The
cookies live in memory: a server restart ends every cookie (the players log in again), and a banned account
loses its cookie at once.
Open TCP 8080 in your firewall for other machines. /metrics (Prometheus) is reachable from the server machine
itself; remote access needs admin.allow_remote = true and the token in data/admin.token (Authorization: Bearer).

Admin console
-------------
Open http://127.0.0.1:8080/admin in a browser ON THE SERVER MACHINE: the machine itself is the owner and gets the whole
console without a login (live status, players, items, moderation, the server settings). Nothing is reachable from other
computers until you decide so.
  - Staff sign in with their game account (authority L or higher) from the account menu or the sign-in page and act with
    their own letter (L observe, M moderate, N game master, P administrator); every action is recorded under the account's
    name. Make staff with "./flyff account set-auth NAME M". The first sign-in of the administrator account "admin" asks for a
    new password (the one-time password of the first start is in logs/first-start.txt); the game login keeps working.
  - Other computers: set admin.allow_remote = true in flyff.toml and put a TLS reverse proxy in front (set
    web.trusted_proxies), or leave it off and use an SSH tunnel: "ssh -L 8080:127.0.0.1:8080 you@server", then open
    http://127.0.0.1:8080/admin on your own computer. Plain HTTP from another computer works but the console shows a red
    warning: its session cookie travels in the clear.
  - data/admin.token is the owner's secret (Authorization: Bearer for tools; "Use the owner token" on the sign-in page).
    Keep it private. Set admin.owner_loopback = false to make even the server machine sign in with a staff account.
  - If the console does not load, open http://127.0.0.1:8080/admin/lite: a small rescue page with status, the online list,
    kick, a notice, a shutdown countdown, rates, events, accounts and the console.
The guide docs/admin-console.md walks through every part; each category of the console has a "?" button that explains it.

Maintenance mode
----------------
"/maintenance on" and "/maintenance off" (authority P; without an argument it tells the state) on the console or
in the admin console, the switch on the admin page Server > Backups & maintenance, or auth.maintenance = true in
flyff.toml followed by "reload" (also SIGHUP): while it is on, only accounts of authority L or higher (a [gm]
grant counts) and the addresses of auth.maintenance_allow_ips (IP addresses or CIDR networks) can log in or
register; everybody else gets the maintenance notice and the login screen shows it. Players who are online are
NOT kicked (clear the server with "/kickall" or a shutdown). A switch made on the console or the page is not
written to flyff.toml: after a restart auth.maintenance of the file applies.

Backups
-------
data/flyff.db holds every account and character. The server backs it up by itself into backups/ every hour (the
last 24 hours, 7 days and 4 weeks are kept; see the [backup] section of flyff.toml, which can also run a hook to
copy the files to another machine). "./flyff db backup" makes one more at any time, even while the server runs; the
files are named backups/flyff-<date>-<kind>.db, and a "manual" one is never deleted by the server. Do not copy
data/flyff.db itself while the server runs. To put a backup back, stop the server and run
"./flyff db restore backups/<file>.db --yes"; the database that is replaced is saved first as a "prerestore" backup.

Stopping: Ctrl-C, SIGTERM or "shutdown [seconds] [message]" on the console. The players see a countdown (60, 30,
10, 5, 4, 3, 2, 1 s), then everybody is logged out with a save, the database is checkpointed and the process exits
0. A second Ctrl-C during the countdown stops at once. "shutdown cancel" cancels it. The browser goes back to the
login screen.

Upgrading
---------
Rehearsed with a database of real bot players (tools/upgrade-drill.sh in the source tree). Keep flyff.toml, data/,
backups/, logs/, Resource/ and overrides/ untouched; the new package replaces the rest.
  1. ./flyff db backup           with the OLD executable; the server may still run. This is your way back.
  2. Stop the server (Ctrl-C, "shutdown" on the console, or "systemctl stop flyff").
  3. Replace the executable "flyff" by the new one.
  4. Run the NEW "./flyff check". It compares scripts/npc/ with the MANIFEST.txt of the OLD release and lists the
     scripts you edited ("modified: ..."); because a modified script is a finding of "check", it then exits 1 - that
     is not a failed upgrade. If it lists none, replace scripts/npc/ by the new folder; otherwise merge the listed
     files by hand first. Also replace docs/, flyff.service.example, LICENSES/ and README.txt by the new ones.
  5. Compare your flyff.toml with the new flyff.toml.example: a new setting takes its default until you add it, but a
     setting that the new version does not know stops the start with exit 78 and a message that names the setting
     and the line ("... unknown key (flyff.toml line 28)"; "./flyff check" says the same): delete or rename it.
     "./flyff config show --changed" lists what you changed.
  6. Start the server. If the new version changes the database layout, the database is saved first as
     backups/flyff-<date>-premigrate.db and migrated; no such file means no change was pending (step 1 is then
     the only way back). Derived files in cache/ that are out of date are rebuilt in the background. Players whose
     browser still holds the old client are asked to reload the page when they reconnect.
  7. Going back is not done in place: stop the server and run "./flyff db restore backups/<file>.db --yes" with the
     OLD executable (the backup of step 1, or the premigrate file); a database that is newer than the executable is
     refused and left untouched.

A portable prepared cache: by default (assets.fingerprint_mode = "stat") the fingerprints of the derived assets
include the modification time of every Resource/ file, so a cache/ that was prepared on one copy of Resource/ is
rebuilt after the folder is copied (the copy has other mtimes). With assets.fingerprint_mode = "content" the
fingerprints hash the file bytes instead: the first start on a tree hashes Resource/ once (about 1.9 GB on the real
data; the result is kept in cache/index/content-hashes.bin and the next starts hash nothing), and a cache/ folder
prepared with "FLYFF__ASSETS__FINGERPRINT_MODE=content ./flyff prepare" (or "cargo xtask dist --prepare" with the
same variable) is reused with no rebuild on any copy of the same files. The target must run with
fingerprint_mode = "content" too: a stat cache and a content cache have different names, and a mismatch rebuilds
everything. "./flyff check" and the other commands that load the game data hash an unseen tree once in this mode.

systemd
-------
See flyff.service.example (copy it to /etc/systemd/system/flyff.service and adjust the paths and the user).
"systemctl reload flyff" (SIGHUP) re-reads flyff.toml without a restart, like the console word "reload": the keys
that flyff.toml.example marks "Applied by reload without a restart" and the [rates] and [events] values take effect
at once, every other changed key is listed as "restart required" in the summary and waits for the next start.
