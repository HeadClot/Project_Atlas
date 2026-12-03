# ADR 002 — Phase A inn geometry

The inn uses authored cell centers in integer millimeters, with X and Z horizontal
and Y up. Each center belongs to a named floor. Movement follows explicit walk and
stair passages, so overlapping X/Z locations cannot create an implicit transition.
The prototype uses a unit-cost breadth-first search with stable ID ordering. This
choice keeps the fixture's expected routes reproducible while the production spatial
representation is evaluated.

Walls and floor slabs use axis-aligned bounds. A wall-controlled passage and the
sight ray routine both read wall HP from the same immutable scene snapshot. HP
reaching zero increments the topology revision. Both queries can consume the
returned snapshot immediately, with no intermediate collider or fog state. The
30 HP and 5 damage threshold are fixture values.

Projections are built from explicit fields for GM, player, and display. A player
uses sight from their own tokens, and the display uses the union of player-owned
observers. GM-only cells and tokens are omitted even when a sight ray reaches
them. The audience is supplied by trusted in-process code.

This prototype uses cell occupancy, point-sampled sight, and fully lit terrain.
It has no durable exploration, footprint sweep, network authentication, or asset
grants. The routing and projection tests cover portions of T03, T05, and T07.
Phase A still needs to benchmark spatial queries. The
[renderer preview](003-inn-renderers.md) checks the display projection at the
local HTTP boundary.
