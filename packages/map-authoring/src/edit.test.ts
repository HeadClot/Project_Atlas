import { expect, test } from 'vitest';
import { projectScene } from '../../simulation/src/project.ts';
import { resolveScene } from '../../simulation/src/resolve.ts';
import { createInn } from '../../test-fixtures/src/inn.ts';
import { editMap } from './edit.ts';
import { recordMapEdit, replayMapEdit } from './history.ts';
import type { MapEvent } from './history.ts';

const gm = { role: 'gm' } as const;
const scout = { role: 'player', userId: 'player-one' } as const;
const newId = () => 'authored-wall';

test('a wall edit updates visibility and path blockers together without changing its input', () => {
  const scene = createInn();
  const wall = { type: 'add-map-wall', floorId: 'ground', start: { x: -750, z: -600 },
    end: { x: -750, z: 600 }, thickness: 120, height: 2800 } as const;
  const result = editMap(scene, wall, newId);
  if (!result.ok) throw new Error(result.message);
  const destinationId = 'stairs';
  const move = { type: 'move', actorId: 'scout', destinationId } as const;
  expect(projectScene(scene, scout).cells.some(cell => cell.id === destinationId)).toBe(true);
  expect(resolveScene(scene, scout, { ...move, expectedRevision: scene.revision }).ok).toBe(true);
  expect(projectScene(result.scene, scout).cells.some(cell => cell.id === destinationId)).toBe(false);
  expect(resolveScene(result.scene, scout, { ...move, expectedRevision: result.scene.revision }).ok).toBe(false);
  expect(result.scene.topologyRevision).toBe(scene.topologyRevision + 1);

  const removal = editMap(result.scene, { type: 'remove-map-wall', wallId: newId() }, newId);
  if (!removal.ok) throw new Error(removal.message);
  expect(resolveScene(removal.scene, scout, { ...move, expectedRevision: removal.scene.revision }).ok).toBe(true);
  expect(resolveScene(removal.scene, gm, {
    ...move, destinationId: 'store', expectedRevision: removal.scene.revision,
  }).ok).toBe(false);
});

test('the editor rejects invalid links and walls that intersect an occupied cell', () => {
  const scene = createInn();
  const invalidStairs = editMap(scene,
    { type: 'add-map-link', from: 'hall', to: 'hall-north', kind: 'stairs' }, newId);
  expect(invalidStairs.ok).toBe(false);
  expect(editMap(scene, { type: 'add-map-link', from: 'hall', to: 'missing', kind: 'walk' }, newId).ok).toBe(false);
  expect(editMap(scene, { type: 'add-map-link', from: 'stairs', to: 'cellar', kind: 'stairs' }, newId).ok).toBe(false);
  const wall = { type: 'add-map-wall', floorId: 'ground', start: { x: 0, z: -600 },
    end: { x: 0, z: 600 }, thickness: 120, height: 100 } as const;
  expect(editMap(scene, wall, newId)).toEqual({
    ok: false, message: 'The wall overlaps a token. Move the token or adjust the wall.',
  });
});

test('undo and redo restore wall order and linked passages, and new edits clear redo', () => {
  const scene = createInn();
  const edit = { type: 'remove-map-wall', wallId: 'stone-south' } as const;
  const removed = editMap(scene, edit, newId);
  if (!removed.ok) throw new Error(removed.message);
  const stored = recordMapEdit(scene, removed.scene, edit, 'remove-south');
  const event = JSON.parse(JSON.stringify(stored.mapEvent)) as MapEvent;
  const read = (id: string) => id === 'remove-south' ? event : undefined;
  const undo = replayMapEdit(stored.scene, 'undo', read);
  expect(undo?.scene.walls).toEqual(scene.walls);
  expect(undo?.scene.passages).toEqual(scene.passages);
  expect(undo?.scene.topologyRevision).toBe(2);
  const redo = replayMapEdit(undo!.scene, 'redo', read);
  expect(redo?.scene.walls).toEqual(removed.scene.walls);
  expect(redo?.scene.passages).toEqual(removed.scene.passages);
  const branch = recordMapEdit(undo!.scene, removed.scene, edit, 'remove-south-again');
  expect(branch.scene.mapHistory.redo).toEqual([]);
});
