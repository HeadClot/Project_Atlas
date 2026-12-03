import type { Audience, Bounds, Point, Scene, SceneProjection, TerrainProjection } from '../../domain/src/scene.ts';
import type { FogCells } from '../../domain/src/fog.ts';
import { eye, intersectsSegment, intersectsWall, midpoint, passageBlocked } from './spatial.ts';

export function projectScene(scene: Scene, audience: Audience, memory?: TerrainProjection, fog?: FogCells): SceneProjection {
  const isGm = audience.role === 'gm';
  const cellsById = new Map(scene.cells.map(cell => [cell.id, cell]));
  const observers = scene.tokens.flatMap(token => {
    if (token.gmOnly || token.ownerId === undefined) return [];
    if (audience.role === 'player' && token.ownerId !== audience.userId) return [];
    const cell = cellsById.get(token.cellId);
    return cell && !cell.gmOnly ? [eye(cell.position)] : [];
  });
  const blockers = scene.walls.filter(wall => wall.hp > 0);
  const blockedWalls = new Set(blockers.map(wall => wall.id));
  const hidden = isGm ? [] : scene.cells.filter(cell => fog?.[cell.id] === 'conceal');
  const hiddenIds = new Set(hidden.map(cell => cell.id));
  const half = (scene.gridSize ?? 1500) / 2;
  function wallConcealed(bounds: Bounds) {
    return hidden.some(({ position }) => bounds.min.y <= position.y && bounds.max.y > position.y &&
      bounds.min.x < position.x + half && bounds.max.x > position.x - half &&
      bounds.min.z < position.z + half && bounds.max.z > position.z - half);
  }
  function visible(target: Point, wallId?: string): boolean {
    return isGm || observers.some(origin =>
      !scene.slabs.some(slab => intersectsSegment(origin, target, slab)) &&
      !blockers.some(wall => wall.id !== wallId && intersectsWall(origin, target, wall)));
  }

  const cells = scene.cells
    .filter(cell => (isGm || !cell.gmOnly) && !hiddenIds.has(cell.id) && visible(eye(cell.position)))
    .map(({ id, floorId, position }) => ({ id, floorId, position }));
  const visibleCells = new Set(cells.map(cell => cell.id));
  const walls = scene.walls
    .filter(wall => (isGm || !wall.gmOnly) && !wallConcealed(wall.bounds) &&
      visible(midpoint(wall.bounds.min, wall.bounds.max), wall.id))
    .map(({ id, bounds, segment, hp, maxHp }) => ({
      id, bounds, ...(segment && { segment }),
      stage: hp === 0 ? 'destroyed' as const : hp <= maxHp / 2 ? 'damaged' as const : 'intact' as const,
    }));
  const passages = scene.passages
    .filter(passage => visibleCells.has(passage.from) && visibleCells.has(passage.to) &&
      !passageBlocked(passage, blockedWalls))
    .map(({ from, to, kind }) => ({ from, to, kind }));
  const tokens = scene.tokens
    .filter(token => (isGm || !token.gmOnly) && visibleCells.has(token.cellId))
    .map(({ id, label, cellId }) => ({ id, label, cellId }));
  const view = { cells, walls, passages, tokens, ...(scene.gridSize && { gridSize: scene.gridSize }) };
  if (isGm || !memory) return view;
  const visibleWalls = new Set(walls.map(wall => wall.id));
  const privateWalls = new Set(scene.walls.filter(wall => wall.gmOnly).map(wall => wall.id));
  const explored = {
    cells: memory.cells.filter(cell => !visibleCells.has(cell.id) && !hiddenIds.has(cell.id) && !cellsById.get(cell.id)?.gmOnly &&
      (cellsById.has(cell.id) || !visible(eye(cell.position)))),
    walls: memory.walls.filter(wall => !visibleWalls.has(wall.id) && !privateWalls.has(wall.id) && !wallConcealed(wall.bounds) &&
      !visible(midpoint(wall.bounds.min, wall.bounds.max), wall.id)),
  };
  return explored.cells.length || explored.walls.length ? { ...view, explored } : view;
}
