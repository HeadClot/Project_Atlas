# Project Atlas

Project Atlas is a self-hosted virtual tabletop for online, physical-table, and hybrid play.

## Development

Use the Node.js version in `.node-version`. Run `corepack pnpm install --frozen-lockfile`
and `corepack pnpm dev` to start the local host and web shell. Run `corepack pnpm check`
for lint, tests, build, and Chromium smoke checks. Install Chromium for Playwright with
`corepack pnpm exec playwright install chromium`.

## Phase A inn fixture

Run `corepack pnpm test packages/simulation/src/inn.test.ts` to exercise the three-floor
inn. The suite checks that a wall breach opens one passage and reveals the sentry in
the same state change, an owned token can walk two flights in one route, and serialized
player and display projections omit GM-only data.

The fixture and resolver run in process. See [the prototype geometry decision](docs/adr/002-inn-geometry.md)
for the model, its limits, and what Phase A still needs to verify.

