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

