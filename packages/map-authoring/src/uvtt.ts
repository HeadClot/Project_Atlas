import type { Cell, Passage, Point, Scene, Wall } from '../../domain/src/scene.ts';
import type { uvttMapRequest } from '../../protocol/src/index.ts';
import { eye, intersectsWall } from '../../simulation/src/spatial.ts';

type MapRequest = ReturnType<typeof uvttMapRequest.parse>;
type Spawns = { scout: string; guide: string };

export class MapImportError extends Error {}

export function compileUvtt({ geometry, gridSize }: MapRequest, spawns?: Spawns): {
  scene: Scene; spawnCells: string[];
} {
  const { map_origin: origin, map_size: size } = geometry.resolution;
  const lines = [
    ...geometry.line_of_sight.map(points => ({ kind: 'wall', points })),
    ...geometry.objects_line_of_sight.map(points => ({ kind: 'obstacle', points })),
    ...geometry.portals.filter(portal => portal.closed).map(portal => ({ kind: 'portal', points: portal.bounds })),
  ];
  if (lines.reduce((total, line) => total + line.points.length - 1, 0) > 256) {
    throw new MapImportError('Use at most 256 wall, obstacle, and closed portal segments.');
  }

  function position(point: { x: number; y: number }): Point {
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    if (x < -0.01 || y < -0.01 || x > size.x + 0.01 || y > size.y + 0.01) {
      throw new MapImportError('A wall or closed portal endpoint is outside the map.');
    }
    return { x: Math.round(x * gridSize), y: 0, z: Math.round(-y * gridSize) || 0 };
  }

  const walls: Wall[] = [];
  const thickness = 120;
  const halfThickness = thickness / 2;
  for (const { kind, points } of lines) {
    const world = points.map(position);
    for (let index = 1; index < world.length; index++) {
      const start = world[index - 1]!;
      const end = world[index]!;
      if (start.x === end.x && start.z === end.z) continue;
      walls.push({
        id: `${kind}-${walls.length + 1}`, segment: { start, end, thickness },
        hp: 30, maxHp: 30, threshold: 5,
        bounds: {
          min: { x: Math.min(start.x, end.x) - halfThickness, y: 0, z: Math.min(start.z, end.z) - halfThickness },
          max: { x: Math.max(start.x, end.x) + halfThickness, y: 2800, z: Math.max(start.z, end.z) + halfThickness },
        },
      });
    }
  }

  const cells = new Map<string, Cell>();
  const spawnCells: string[] = [];
  const tile = (col: number, row: number) => `tile-${col + 1}-${row + 1}`;
  for (let row = 0; row < size.y; row++) {
    for (let col = 0; col < size.x; col++) {
      const position = { x: Math.round((col + 0.5) * gridSize), y: 0, z: -Math.round((row + 0.5) * gridSize) };
      const id = tile(col, row);
      cells.set(id, { id, floorId: 'ground', position });
      if (!walls.some(wall => intersectsWall(position, position, wall))) spawnCells.push(id);
    }
  }
  const [first, second] = spawnCells;
  if (!first || !second) throw new MapImportError('The map needs at least two unblocked grid cells for player spawns.');
  const { scout, guide } = spawns ?? { scout: first, guide: second };
  if (scout === guide || !spawnCells.includes(scout) || !spawnCells.includes(guide)) {
    throw new MapImportError('Choose two different unblocked grid cells for player spawns.');
  }

  const passages: Passage[] = [];
  for (let row = 0; row < size.y; row++) {
    for (let col = 0; col < size.x; col++) {
      const from = cells.get(tile(col, row));
      if (!from) continue;
      for (const id of [tile(col + 1, row), tile(col, row + 1)]) {
        const to = cells.get(id);
        if (!to) continue;
        const wallIds = walls.filter(wall => intersectsWall(eye(from.position), eye(to.position), wall)).map(wall => wall.id);
        passages.push({ from: from.id, to: to.id, kind: 'walk', ...(wallIds.length && { wallIds }) });
      }
    }
  }
  const scene: Scene = {
    gridSize, revision: 0, topologyRevision: 0, cells: [...cells.values()], passages, walls, slabs: [],
    tokens: [
      { id: 'scout', label: 'Scout', cellId: scout, ownerId: 'player-one' },
      { id: 'guide', label: 'Guide', cellId: guide, ownerId: 'player-two' },
    ],
  };
  return { scene, spawnCells };
}
