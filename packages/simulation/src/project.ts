import type { Audience, Point, Scene, SceneProjection } from '../../domain/src/scene.ts';
import { eye, intersectsSegment, midpoint } from './spatial.ts';

export function projectScene(scene: Scene, audience: Audience): SceneProjection {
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
  function visible(target: Point, wallId?: string): boolean {
    return isGm || observers.some(origin =>
      !scene.slabs.some(slab => intersectsSegment(origin, target, slab)) &&
      !blockers.some(wall => wall.id !== wallId && intersectsSegment(origin, target, wall.bounds)));
  }

  const cells = scene.cells
    .filter(cell => (isGm || !cell.gmOnly) && visible(eye(cell.position)))
    .map(({ id, floorId, position }) => ({ id, floorId, position }));
  const visibleCells = new Set(cells.map(cell => cell.id));
  const walls = scene.walls
    .filter(wall => (isGm || !wall.gmOnly) && visible(midpoint(wall.bounds.min, wall.bounds.max), wall.id))
    .map(({ id, bounds, hp, maxHp }) => ({
      id, bounds, stage: hp === 0 ? 'destroyed' as const : hp <= maxHp / 2 ? 'damaged' as const : 'intact' as const,
    }));
  const passages = scene.passages
    .filter(passage => visibleCells.has(passage.from) && visibleCells.has(passage.to) &&
      (passage.wallId === undefined || !blockedWalls.has(passage.wallId)))
    .map(({ from, to, kind }) => ({ from, to, kind }));
  const tokens = scene.tokens
    .filter(token => (isGm || !token.gmOnly) && visibleCells.has(token.cellId))
    .map(({ id, label, cellId }) => ({ id, label, cellId }));
  return { cells, walls, passages, tokens };
}
