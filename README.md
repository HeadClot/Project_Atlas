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
2. Open **Seat links** and copy the Guide, Scout, and table display links for
   their browsers. Save the links when creating the session so each seat can
   return later. Anyone with a link can use that seat.
3. As GM, apply 30 damage to Stone South. The table display reveals the
   Storehouse Sentry when the wall opens. As Guide, move from the cellar to
   Balcony Landing. Your floor view follows the token.

Each client can switch between 2D and 3D. The display has no play controls.
The host checks commands against the seat and its latest visible view, then
persists the scene and command receipt together. Clients refresh filtered
snapshots about once per second and reopen their seat links after a reload
or host restart. Restart persistence requires the same file-backed
`ATLAS_DB_PATH` (or the default development database).

This milestone runs on loopback with two fixed player seats and reusable links.
LAN/WAN access, expiring invites, and seat revocation are future host work.

