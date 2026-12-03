import { fogSeats } from '../../domain/src/fog.ts';
import type { FogCells } from '../../domain/src/fog.ts';
import type { Scene, SceneProjection } from '../../domain/src/scene.ts';
import type { innFogAction } from '../../protocol/src/index.ts';

type Action = ReturnType<typeof innFogAction.parse>;

export function changeFog(scene: Scene, action: Action): Scene | undefined {
  const seats = action.audience === 'all' ? fogSeats : [action.audience];
  const revision = scene.revision + 1;
  if (action.type === 'reset-exploration') {
    const exploration = { ...scene.exploration };
    for (const seat of seats) exploration[seat] = { cells: [], walls: [] };
    return { ...scene, revision, exploration };
  }
  const permitted = new Set(scene.cells.filter(cell => !cell.gmOnly).map(cell => cell.id));
  if (!action.cellIds.every(id => permitted.has(id))) return undefined;
  const fog = { ...scene.fog };
  for (const seat of seats) {
    const cells = new Map(Object.entries(fog[seat] ?? {}));
    for (const id of action.cellIds) {
      if (action.mode === 'automatic') cells.delete(id);
      else cells.set(id, action.mode);
    }
    fog[seat] = Object.fromEntries(cells);
  }
  return { ...scene, revision, fog };
}

export function showRevealedTerrain(scene: Scene, view: SceneProjection, fog?: FogCells): SceneProjection {
  if (!fog || !Object.values(fog).includes('reveal')) return view;
  const known = new Set([...view.cells, ...view.explored?.cells ?? []].map(cell => cell.id));
  const revealed = scene.cells.filter(cell => !cell.gmOnly && fog[cell.id] === 'reveal' && !known.has(cell.id))
    .map(({ id, floorId, position }) => ({ id, floorId, position }));
  if (!revealed.length) return view;
  return { ...view, explored: { cells: [...view.explored?.cells ?? [], ...revealed], walls: view.explored?.walls ?? [] } };
}
