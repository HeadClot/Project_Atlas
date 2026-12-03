import type { Audience, Scene } from '../../domain/src/scene.ts';
import { currentHp } from '../../domain/src/combat.ts';
import { passageBlocked } from './spatial.ts';

type Command =
  | { type: 'move'; actorId: string; destinationId: string; expectedRevision: number }
  | { type: 'damage-wall'; wallId: string; damage: number; expectedRevision: number };

type Resolution =
  | { ok: true; scene: Scene; route?: readonly string[] }
  | { ok: false; reason: 'stale' | 'unavailable' };

export function resolveScene(scene: Scene, audience: Audience, command: Command): Resolution {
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

  const actor = scene.tokens.find(token => token.id === command.actorId);
  if (!actor || audience.role === 'display') return unavailable;
  if (audience.role === 'player' && (actor.gmOnly || actor.ownerId !== audience.userId)) return unavailable;
  if (audience.role === 'player' && currentHp(scene, actor.id) === 0) return unavailable;
  if (audience.role === 'player' && scene.encounter &&
      scene.encounter.order[scene.encounter.activeIndex]?.actorId !== actor.id) return unavailable;
  const allowedCells = new Set(scene.cells.filter(cell => audience.role === 'gm' || !cell.gmOnly).map(cell => cell.id));
  const occupied = new Set(scene.tokens.filter(token => token !== actor).map(token => token.cellId));
  const blocking = new Set(scene.walls.filter(wall => wall.hp > 0).map(wall => wall.id));
  const queue = [actor.cellId];
  const previous = new Map<string, string | undefined>([[actor.cellId, undefined]]);
  for (const cell of queue) {
    if (cell === command.destinationId) {
      const route = [];
      for (let step: string | undefined = cell; step !== undefined; step = previous.get(step)) route.push(step);
      return {
        ok: true,
        route: route.reverse(),
        scene: {
          ...scene,
          revision,
          mapHistory: cell === actor.cellId ? scene.mapHistory : undefined,
          tokens: scene.tokens.map(token => token === actor ? { ...token, cellId: cell } : token),
        },
      };
    }

    const neighbors = scene.passages.flatMap(passage => {
      if (passageBlocked(passage, blocking)) return [];
      if (passage.from === cell) return [passage.to];
      if (passage.to === cell) return [passage.from];
      return [];
    });
    for (const next of neighbors.sort()) {
      if (previous.has(next) || !allowedCells.has(next) || occupied.has(next)) continue;
      previous.set(next, cell);
      queue.push(next);
    }
  }
  return unavailable;
}
