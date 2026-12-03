import { expect, test } from 'vitest';
import { uvttMapRequest } from '../../protocol/src/index.ts';
import { projectScene } from '../../simulation/src/project.ts';
import { resolveScene } from '../../simulation/src/resolve.ts';
import { intersectsWall } from '../../simulation/src/spatial.ts';
import { compileUvtt } from './uvtt.ts';

const gm = { role: 'gm' } as const;
const scout = { role: 'player', userId: 'player-one' } as const;
const bounds: [{ x: number; y: number }, { x: number; y: number }] = [{ x: 12, y: 21 }, { x: 12, y: 22 }];
const request = uvttMapRequest.parse({
  gridSize: 1500,
  geometry: {
    format: 0.3,
    resolution: { map_origin: { x: 10, y: 20 }, map_size: { x: 4, y: 2 }, pixels_per_grid: 100 },
    line_of_sight: [[{ x: 12, y: 20 }, { x: 12, y: 21 }]],
    portals: [{ bounds, closed: true }, { bounds, closed: true }],
    image: 'discarded',
  },
});

test('imported walls and overlapping closed portals block sight and movement until the final obstruction is removed', () => {
  const { scene } = compileUvtt(request, { scout: 'tile-1-2', guide: 'tile-2-1' });
  expect(scene.cells[0]?.position).toEqual({ x: 750, y: 0, z: -750 });
  expect(scene.walls).toHaveLength(3);
  expect(scene.passages.find(edge => edge.from === 'tile-2-2' && edge.to === 'tile-3-2')?.wallIds)
    .toEqual(['portal-2', 'portal-3']);
  const move = { type: 'move', actorId: 'scout', destinationId: 'tile-3-2' } as const;
  const breach = (state: typeof scene, wallId: string) => {
    const result = resolveScene(state, gm, { type: 'damage-wall', expectedRevision: state.revision, wallId, damage: 30 });
    if (!result.ok) throw new Error(result.reason);
    return result.scene;
  };
  const partial = breach(scene, 'portal-2');
  expect(resolveScene(partial, scout, { ...move, expectedRevision: partial.revision }).ok).toBe(false);
  expect(projectScene(partial, scout).cells.some(cell => cell.id === move.destinationId)).toBe(false);
  const open = breach(partial, 'portal-3');
  expect(resolveScene(open, scout, { ...move, expectedRevision: open.revision }))
    .toMatchObject({ ok: true, route: ['tile-1-2', 'tile-2-2', 'tile-3-2'] });
  expect(projectScene(open, scout).cells.some(cell => cell.id === move.destinationId)).toBe(true);
  expect(JSON.stringify(projectScene(open, scout))).not.toMatch(/discarded|player-one|wallIds|maxHp/);
});

test('diagonal geometry uses the segment instead of its bounding rectangle and rejects invalid spawns', () => {
  const diagonal = {
    ...request,
    geometry: {
      ...request.geometry,
      line_of_sight: [[{ x: 10, y: 20 }, { x: 12, y: 22 }]],
      portals: [{ bounds, closed: false }],
    },
  };
  const { scene, spawnCells } = compileUvtt(diagonal);
  expect(scene.walls).toHaveLength(1);
  expect(spawnCells).not.toContain('tile-1-1');
  const clearStart = { x: 250, y: 1000, z: -2700 };
  const clearEnd = { x: 750, y: 1000, z: -2700 };
  expect(intersectsWall(clearStart, clearEnd, scene.walls[0]!)).toBe(false);
  expect(intersectsWall(clearEnd, { x: 2900, y: 1000, z: -2700 }, scene.walls[0]!)).toBe(true);
  expect(() => compileUvtt(diagonal, { scout: 'tile-1-1', guide: 'tile-2-1' })).toThrow('unblocked grid cells');
});
