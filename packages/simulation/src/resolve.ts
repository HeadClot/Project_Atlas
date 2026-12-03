import type { Audience, Scene } from '../../domain/src/scene.ts';
import { currentHp } from '../../domain/src/combat.ts';
import { gridMovementFeet } from '../../rules-5e/src/movement.ts';
import { movementLeft } from './encounter.ts';
import { passageBlocked } from './spatial.ts';

type Command =
  | { type: 'move'; actorId: string; destinationId: string; expectedRevision: number }
  | { type: 'damage-wall'; wallId: string; damage: number; expectedRevision: number };

type Resolution =
  | { ok: true; scene: Scene; route?: readonly string[]; cost?: number }
  | { ok: false; reason: 'stale' | 'unavailable' };

export function resolveScene(
  scene: Scene, audience: Audience, command: Command, visibleCells?: ReadonlySet<string>,
): Resolution {
  if (command.expectedRevision !== scene.revision) return { ok: false, reason: 'stale' };
  const unavailable = { ok: false, reason: 'unavailable' } as const;
  const revision = scene.revision + 1;
  if (command.type === 'damage-wall') {
    if (audience.role !== 'gm' || !Number.isSafeInteger(command.damage) || command.damage < 1) return unavailable;
    const wall = scene.walls.find(item => item.id === command.wallId);
    if (!wall || wall.hp === 0) return unavailable;
    const hp = command.damage < wall.threshold ? wall.hp : Math.max(0, wall.hp - command.damage);
    return {
      ok: true,
      scene: {
        ...scene,
        revision,
        mapHistory: hp === wall.hp ? scene.mapHistory : undefined,
        topologyRevision: scene.topologyRevision + (hp === 0 ? 1 : 0),
        walls: scene.walls.map(item => item === wall ? { ...item, hp } : item),
      },
    };
  }

  const move = planMove(scene, audience, command, visibleCells);
  if (!move || (move.remaining !== null && move.cost > move.remaining)) return unavailable;
  const encounter = scene.encounter && move.remaining !== null && move.cost > 0
    ? { ...scene.encounter, movementSpent: (scene.encounter.movementSpent ?? 0) + move.cost }
    : scene.encounter;
  return {
    ok: true, route: move.route, cost: move.cost,
    scene: {
      ...scene, revision, encounter,
      mapHistory: move.cost === 0 ? scene.mapHistory : undefined,
      tokens: scene.tokens.map(token => token.id === command.actorId ? { ...token, cellId: command.destinationId } : token),
    },
  };
}

export function planMove(
  scene: Scene, audience: Audience, move: { actorId: string; destinationId: string }, visibleCells?: ReadonlySet<string>,
) {
  const actor = scene.tokens.find(token => token.id === move.actorId);
  if (!actor || audience.role === 'display') return undefined;
  const remaining = movementLeft(scene, actor.id);
  if (audience.role === 'player' && (actor.gmOnly || actor.ownerId !== audience.userId ||
      currentHp(scene, actor.id) === 0 || (scene.encounter && remaining === null))) return undefined;
  const allowedCells = new Map(scene.cells.filter(cell =>
    (audience.role === 'gm' || !cell.gmOnly) && (!visibleCells || visibleCells.has(cell.id)),
  ).map(cell => [cell.id, cell]));
  if (!allowedCells.has(actor.cellId) || !allowedCells.has(move.destinationId)) return undefined;
  const occupied = new Set(scene.tokens.filter(token => token !== actor).map(token => token.cellId));
  const blocking = new Set(scene.walls.filter(wall => wall.hp > 0).map(wall => wall.id));
  const neighbors = new Map<string, { cell: string; cost: number }[]>();
  for (const passage of scene.passages) {
    const from = allowedCells.get(passage.from);
    const to = allowedCells.get(passage.to);
    if (!from || !to || occupied.has(from.id) || occupied.has(to.id) || passageBlocked(passage, blocking)) continue;
    const cost = gridMovementFeet(from.position, to.position, scene.gridSize ?? 1500);
    const fromEdges = neighbors.get(from.id) ?? [];
    const toEdges = neighbors.get(to.id) ?? [];
    fromEdges.push({ cell: to.id, cost });
    toEdges.push({ cell: from.id, cost });
    neighbors.set(from.id, fromEdges);
    neighbors.set(to.id, toEdges);
  }
  const queue = [{ cell: actor.cellId, cost: 0 }];
  const costs = new Map([[actor.cellId, 0]]);
  const previous = new Map<string, string | undefined>([[actor.cellId, undefined]]);
  while (queue.length) {
    queue.sort((a, b) => b.cost - a.cost || (a.cell < b.cell ? 1 : a.cell > b.cell ? -1 : 0));
    const { cell, cost } = queue.pop()!;
    if (cost !== costs.get(cell)) continue;
    if (cell === move.destinationId) {
      const route: string[] = [];
      for (let step: string | undefined = cell; step !== undefined; step = previous.get(step)) route.push(step);
      return { route: route.reverse(), cost, remaining };
    }
    for (const next of neighbors.get(cell) ?? []) {
      const total = cost + next.cost;
      if (total >= (costs.get(next.cell) ?? Infinity)) continue;
      costs.set(next.cell, total);
      previous.set(next.cell, cell);
      queue.push({ cell: next.cell, cost: total });
    }
  }
  return undefined;
}
