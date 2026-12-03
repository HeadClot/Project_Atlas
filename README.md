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

## Play the inn locally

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

Invites expire after 15 minutes and admit one browser tab. Reissuing an invite
replaces the previous unclaimed link. When a replacement claims an invite for
an active seat, the old credential loses access. **Revoke** cancels both the
current guest credential and any pending invite for that seat.

This milestone runs on loopback with two fixed player seats. LAN/WAN access
remains future host work.

