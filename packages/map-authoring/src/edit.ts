import type { Passage, Point, Scene, Wall } from '../../domain/src/scene.ts';
import type { innMapEdit } from '../../protocol/src/index.ts';
import { intersectsWall } from '../../simulation/src/spatial.ts';

type Edit = ReturnType<typeof innMapEdit.parse>;
type Result = { ok: true; scene: Scene } | { ok: false; message: string };

export function makeWall(id: string, start: Point, end: Point, thickness: number, height: number): Wall {
  const half = Math.ceil(thickness / 2);
  return {
    id, segment: { start, end, thickness }, hp: 30, maxHp: 30, threshold: 5,
    bounds: {
      min: { x: Math.min(start.x, end.x) - half, y: start.y, z: Math.min(start.z, end.z) - half },
      max: { x: Math.max(start.x, end.x) + half, y: start.y + height, z: Math.max(start.z, end.z) + half },
    },
  };
}

export function wallsCrossingPassage(from: Point, to: Point, walls: readonly Wall[]) {
  return walls.filter(wall => intersectsWall(from, to, wall)).map(wall => wall.id);
}

export function editMap(scene: Scene, edit: Edit, newWallId: () => string): Result {
  const commit = (updates: Partial<Pick<Scene, 'walls' | 'passages'>>): Result => ({
    ok: true,
    scene: { ...scene, ...updates, revision: scene.revision + 1, topologyRevision: scene.topologyRevision + 1 },
  });
  const cells = new Map(scene.cells.map(cell => [cell.id, cell]));
  const gridSize = scene.gridSize ?? 1500;

  if (edit.type === 'add-map-wall') {
    const floor = scene.cells.filter(cell => cell.floorId === edit.floorId);
    const elevation = floor[0]?.position.y;
    if (elevation === undefined || floor.some(cell => cell.position.y !== elevation)) {
      return { ok: false, message: 'Choose an existing floor with a single elevation.' };
    }
    const xs = floor.map(cell => cell.position.x), zs = floor.map(cell => cell.position.z);
    const withinFloor = ({ x, z }: { x: number; z: number }) =>
      x >= Math.min(...xs) - gridSize / 2 && x <= Math.max(...xs) + gridSize / 2 &&
      z >= Math.min(...zs) - gridSize / 2 && z <= Math.max(...zs) + gridSize / 2;
    if (!withinFloor(edit.start) || !withinFloor(edit.end)) {
      return { ok: false, message: 'Place both wall ends within the selected floor.' };
    }
    if (edit.start.x === edit.end.x && edit.start.z === edit.end.z) {
      return { ok: false, message: 'Choose two different wall endpoints.' };
    }
    if (scene.walls.length >= 256) return { ok: false, message: 'The map already has 256 wall segments.' };
    const wall = makeWall(newWallId(), { ...edit.start, y: elevation }, { ...edit.end, y: elevation },
      edit.thickness, edit.height);
    if (scene.tokens.some(token => {
      const position = cells.get(token.cellId)?.position;
      return position && intersectsWall(position, position, wall);
    })) {
      return { ok: false, message: 'The wall overlaps a token. Move the token or adjust the wall.' };
    }
    const passages = scene.passages.map(passage => {
      const from = cells.get(passage.from), to = cells.get(passage.to);
      if (!from || !to || !intersectsWall(from.position, to.position, wall)) return passage;
      return { ...passage, wallIds: [...passage.wallIds ?? [], wall.id] };
    });
    return commit({ walls: [...scene.walls, wall], passages });
  }

  if (edit.type === 'remove-map-wall') {
    if (!scene.walls.some(wall => wall.id === edit.wallId)) return { ok: false, message: 'Choose an existing wall.' };
    const passages = scene.passages.map(passage => {
      if (passage.wallId !== edit.wallId && !passage.wallIds?.includes(edit.wallId)) return passage;
      return {
        ...passage,
        wallId: passage.wallId === edit.wallId ? undefined : passage.wallId,
        wallIds: passage.wallIds?.filter(id => id !== edit.wallId),
      };
    });
    return commit({ walls: scene.walls.filter(wall => wall.id !== edit.wallId), passages });
  }

  const from = cells.get(edit.from), to = cells.get(edit.to);
  if (!from || !to || from === to) return { ok: false, message: 'Choose two different existing cells.' };
  const connects = (passage: Passage) => (passage.from === from.id && passage.to === to.id) ||
    (passage.from === to.id && passage.to === from.id);
  const existing = scene.passages.some(connects);
  if (edit.type === 'remove-map-link') {
    if (!existing) return { ok: false, message: 'Choose an existing link.' };
    return commit({ passages: scene.passages.filter(passage => !connects(passage)) });
  }
  if (existing) return { ok: false, message: 'These cells are already linked.' };
  const sameFloor = from.floorId === to.floorId;
  const sameElevation = from.position.y === to.position.y;
  const dx = Math.abs(from.position.x - to.position.x), dz = Math.abs(from.position.z - to.position.z);
  if (edit.kind === 'walk' && (!sameFloor || !sameElevation || (dx > 0 && dz > 0) || dx + dz > gridSize)) {
    return { ok: false, message: 'Walk links connect neighboring cells on the same floor.' };
  }
  if (edit.kind === 'stairs' && (sameFloor || sameElevation || Math.hypot(dx, dz) > 2 * gridSize)) {
    return { ok: false, message: 'Stairs connect different elevations within two grid cells horizontally.' };
  }
  const wallIds = wallsCrossingPassage(from.position, to.position, scene.walls);
  return commit({ passages: [...scene.passages, { from: from.id, to: to.id, kind: edit.kind, wallIds }] });
}
