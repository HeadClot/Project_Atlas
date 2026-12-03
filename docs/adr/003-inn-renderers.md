# ADR 003 — Phase A renderer boundary

The loopback host resolves each inn scenario from a fresh fixture and serves a
validated display projection through `/api/demo/inn/:step`. The preview loads
the selected snapshot and gives the same data to Pixi and Babylon Lite. The
renderer owns its canvas and resources while React owns scenario and floor
selection. A missing WebGPU interface, failed 3D setup, or lost device returns
the viewport to Pixi using the existing projection.

Pixi draws projected cells on the focused floor. Babylon Lite draws primitive
meshes through the focused elevation and omits higher floors from the view.
Both display only host-projected geometry. The HTTP demo serves scripted map
states with a fixed display audience. Live command transport, identity, and
per-player sessions belong to later iterations.

Browser checks cover public payload filtering, floor selection, 2D and 3D
switching, and fallback with a missing or deliberately destroyed WebGPU device.
The WebGPU test uses Chromium software rendering. GLB loading, instanced
geometry, artist-authored roof cutaways, fog compositing, and performance on
physical devices still need separate Phase A verification.
