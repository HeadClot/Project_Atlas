# Project Atlas

Project Atlas is a self-hosted virtual tabletop for online, physical-table, and hybrid play.

## Development

Use the Node.js version in `.node-version`. Run `corepack pnpm install --frozen-lockfile`
and `corepack pnpm dev` to start the local host and web shell. Run `corepack pnpm check`
for lint, tests, build, and Chromium smoke checks. Install Chromium for Playwright with
`corepack pnpm exec playwright install chromium`.

## Phase A inn fixture

Open the web shell and use **Inn preview** to step through arrival, a wall breach,
and a balcony climb. Switch between Pixi 2D and Babylon Lite 3D while keeping the
selected floor. The preview falls back to 2D when WebGPU is unavailable or lost.
It uses scripted snapshots of an original map served by the local host.

Run `corepack pnpm test packages/simulation/src/inn.test.ts` to exercise the three-floor
inn. The suite checks that a wall breach opens one passage and reveals the sentry in
the same state change, an owned token can walk two flights in one route, and serialized
player and display projections omit GM-only data.

Set `ATLAS_TEST_WEBGPU=1` before running `corepack pnpm test:e2e` to include the
renderer-switch and device-loss test with Chromium's software GPU.

See [the geometry decision](docs/adr/002-inn-geometry.md) and
[the renderer boundary](docs/adr/003-inn-renderers.md) for the prototype scope.

## Run the built host

Run `corepack pnpm build` once, then `corepack pnpm start` to serve the web
client and API from one process. Open `http://127.0.0.1:3001/`. Starting the
built host needs no internet after dependencies and the build are in place.

On Windows, double-click [Start-Atlas-Server.bat](Start-Atlas-Server.bat).
It installs dependencies and builds the web client if needed. Once the server
prints its address, double-click [Open-Atlas-Browser.bat](Open-Atlas-Browser.bat)
to open Atlas in your default browser. Keep the server window open while you play.
If you set host options in a terminal, run both launchers from that same environment.
After updating the source, run `corepack pnpm build` to refresh an existing build.
The Windows launchers use port 3002 by default so they can run alongside the
development API on port 3001. To choose another port, pass it to both launchers,
for example `./Start-Atlas-Server.bat 3003` and `./Open-Atlas-Browser.bat 3003`
from separate PowerShell windows. Both honor `ATLAS_HOST_PORT` when called without
a port argument. If the built Atlas app already owns the port, the server
launcher points you to that instance.

For a trusted local network, set `ATLAS_LAN_ADDRESS` to the private IPv4
address assigned to the host PC. Set `ATLAS_TLS_CERT` and `ATLAS_TLS_KEY` to
the PEM certificate chain and private key. Use a certificate trusted by the
joining browsers with a matching IP or DNS name. If using a DNS name, set
`ATLAS_LAN_HOSTNAME` to that name and make it resolve to the private address
on each device. Open the printed URL on the host PC and share its invite
links with guests. `ATLAS_HOST_PORT` overrides the default port of 3001.

For a trusted-network HTTP test on Windows PowerShell, substitute the host's
private IPv4 address and run:

```powershell
$env:ATLAS_LAN_ADDRESS = '192.168.1.23'
$env:ATLAS_ALLOW_INSECURE_LAN = '1'
corepack pnpm start
```

HTTP carries credentials unencrypted. Browsers that require a secure context
for WebGPU use Pixi 2D. If the host firewall blocks another device, allow the
selected TCP port on the private network.

### Host remote seats through HTTPS

Run Atlas and an HTTPS reverse proxy on the same PC. Set
`ATLAS_PUBLIC_ORIGIN` to the public HTTPS origin (for example
`https://atlas.example.net`) and start Atlas with `corepack pnpm start`.
This mode binds Atlas to loopback. Use the URL printed for the host PC to
start a session or import a map. Guest invites use the public origin.

With Caddy, use the sample config and give Caddy the same
`ATLAS_PUBLIC_ORIGIN` and `ATLAS_HOST_PORT` environment settings. Point
the hostname at the proxy and direct the public HTTP/HTTPS traffic to
Caddy so it can set up HTTPS. The Atlas backend port stays on loopback.
Keep the public Host header and have the proxy set `X-Forwarded-Proto: https`.
[Caddyfile example](docs/Caddyfile.example) · [Caddy HTTPS setup](https://caddyserver.com/docs/quick-starts/reverse-proxy)

From a device outside the LAN, load the public URL and claim a fresh seat
invite. If the URL is unreachable, check public DNS, proxy reachability,
and whether your internet connection allows inbound traffic. Atlas can
also be used over a private network with the LAN setup above.

## Play the inn

1. Open the web shell and choose **Play the inn**, then **Start inn session**.
2. Open **Manage seats**, issue invitations for the Guide, Scout, and table
   display, and share the links with their browsers. Each guest selects
   **Join session** to claim their seat. Keep the GM URL private and save it
   to manage seats on a later visit.
3. As GM, apply 30 damage to Stone South. The table display reveals the
   Storehouse Sentry when the wall opens. As Guide, move from the cellar to
   Balcony Landing. Your floor view follows the token.

Each client can switch between 2D and 3D. The display has no play controls.
The host checks commands against the seat and its latest visible view, then
persists the scene and command receipt together. Clients refresh filtered
snapshots about once per second. Guests can reload the tab and continue using
the same seat after a host restart. Restart persistence requires the same file-backed
`ATLAS_DB_PATH` (or the default development database).

If an action loses its acknowledgement, the tab keeps the pending command across
a reload and checks the host for its saved outcome. If the host has no receipt,
**Retry action** resubmits the same command and checks it against the current view.

Invites expire after 15 minutes and admit one browser tab. Reissuing an invite
replaces the previous unclaimed link. When a replacement claims an invite for
an active seat, the old credential loses access. **Revoke** cancels both the
current guest credential and any pending invite for that seat.

The inn has two fixed player seats and one table display.

Each player seat remembers previously seen terrain across reloads and
restarts. The display remembers terrain seen by the party. Dimmed terrain
shows the last observed layout, including the prior state of out-of-sight
walls. Creatures and legal movement destinations use current sight.

In **Fog of war**, the GM can reveal terrain or conceal cells for a player
seat, the display, or everyone. Revealed terrain stays dim until seen and
does not grant movement or expose creatures. Conceal also clears the
selected terrain from that view’s memory. **Automatic sight** clears
overrides. **Reset explored terrain** clears the chosen audience’s memory
while keeping current sight and manual fog settings.

### Roll dice

The live table's **Dice log** accepts rolls such as `d20` and `2d6+3`. Pick
who can see each roll. **Everyone** includes the display, **GM and me** shares
with the GM and the roller, and **Only me** keeps the result in the roller's
view. The host rolls once per command and saves the raw faces, modifier, and
total. Each seat sees up to its 25 most recent visible rolls.

### Run initiative

In **Initiative**, the GM selects participants and rolls d20 plus a modifier
or enters scores from physical dice. Ties follow the participant list shown
at setup. The active player can move their own token and end their turn.
Choose a destination to preview the route and its cost, then select **Move token**
to confirm. Routes use visible cells and can cross floors through stairs.
Each combatant has a starter allowance of 30 feet that refreshes at the start of
its turn. Each five-foot grid interval counts along the largest axis of a link,
including elevation. The GM can also reposition tokens outside their turns.
The GM can advance any turn and end the encounter to resume free movement.
The host saves the active order and round. Hidden participants appear as an
unrevealed turn until visible to the viewer.

The active combatant can strike a visible participant within one grid cell
on the same floor if the line of effect is clear. The starter strike is
d20 + 3 against AC 12, with 1d6 + 2 damage on a hit and a second damage die
on a critical hit. Each combatant starts at 12 HP. The host saves damage and
allows one strike per turn. Players see their own HP and whether other
visible tokens are standing or down. Under **Combat profiles**, the GM can
set current and maximum HP, armor class, attack modifier, damage die, and
damage modifier independently for each token. The GM can also restore a
token to full HP.
[D&D attack and damage rules](https://www.dndbeyond.com/sources/dnd/br-2024/playing-the-game)

Under **NPCs**, the GM can place an NPC on an unoccupied cell, including on
an imported map. Hidden NPCs stay in the GM view until revealed. Use the
regular move, combat profile, and initiative controls for the new token.
End an encounter before removing one of its participants.

### Start from a Universal VTT map

Open **Play the inn**, expand **Import a Universal VTT map**, and choose
a `.uvtt`, `.dd2vtt`, or `.df2vtt` file. Review the geometry preview,
choose separate Scout and Guide spawns, and start the imported session.
Atlas accepts UVTT 0.2 and 0.3 maps with one grid floor up to 32 × 32 cells
and up to 256 wall, obstacle, and closed portal segments. Enter the physical
grid scale in millimeters before previewing. Atlas renders the imported
geometry in 2D and 3D, with play views filtered by sight. Walls and closed
portals use Atlas’s destructible segment rules. Embedded artwork and lights
are outside this geometry import. [UVTT format reference](https://arkenforge.com/universal-vtt-files/)

### Edit a live map

The GM can open **Edit map** to add or remove a wall, walking link, or stair
link. Wall measurements use the scene’s world X/Z coordinates in millimeters.
Walking links join neighbors on the same floor. Stair links join nearby cells
at different elevations. Select **Preview edit** to inspect the change,
then **Apply map edit** to publish it. The host updates movement and sight
together and asks for a new preview if the live scene has changed.

**Undo map edit** and **Redo map edit** work across reloads and host restarts.
Atlas keeps up to 20 recent edits eligible for undo. Movement, strikes, wall
damage, and NPC placement or removal close that edit history. A new edit
after undo clears the redo history.

## Back up and restore the inn

Run these commands on the host PC. Set `ATLAS_DB_PATH` to the same file used
by the running host if you use a custom database path.

1. Run `corepack pnpm storage:backup "<existing output directory>"` during or
   after play. Atlas creates a dated backup directory with the SQLite snapshot
   and its checksum manifest. Keep the directory together and restrict access
   to it because it contains private campaign state.
2. Run `corepack pnpm storage:restore "<backup directory>" "<new restore directory>"`.
   The parent must exist. Atlas verifies the checksum, SQLite integrity, and
   schema, then prints the session count and the restored database path. The
   original database and backup stay available.
3. Stop the host, point `ATLAS_DB_PATH` at the restored `atlas.sqlite`, and
   start the host again. Open the saved GM link to check the restored table.
   To roll back, stop the host and switch `ATLAS_DB_PATH` back to the original.

Restoring rolls play and seat access back to the snapshot. Revoke any restored
credentials that should stay disabled before returning the table to play.

