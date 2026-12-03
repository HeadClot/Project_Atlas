import { expect, test } from 'vitest';
import { createInn } from '../../test-fixtures/src/inn.ts';
import { npcTools, resolveNpc } from './npc.ts';
import { projectScene } from './project.ts';

const scout = { role: 'player', userId: 'player-one' } as const;

test('NPC placement rejects occupied cells and keeping an NPC hidden excludes it from the player projection', () => {
  const scene = createInn();
  const action = { type: 'add-npc', label: 'Patrol', cellId: 'stairs', hidden: true } as const;
  const id = () => 'patrol';
  expect(resolveNpc(scene, { ...action, cellId: 'hall' }, id)).toBeUndefined();
  const added = resolveNpc(scene, action, id)!;
  expect(npcTools(added).spawnCells).not.toContain('stairs');
  expect(projectScene(added, scout).tokens.map(token => token.id)).not.toContain('patrol');
  const visible = resolveNpc(added, { type: 'set-npc-hidden', actorId: 'patrol', hidden: false }, id)!;
  expect(projectScene(visible, scout).tokens.map(token => token.id)).toContain('patrol');
  const encounter = { order: [{ actorId: 'patrol', score: 1 }], activeIndex: 0, round: 1 };
  const remove = { type: 'remove-npc', actorId: 'patrol' } as const;
  expect(resolveNpc({ ...visible, encounter }, remove, id)).toBeUndefined();
  expect(resolveNpc(visible, { ...remove, actorId: 'scout' }, id)).toBeUndefined();
  expect(resolveNpc(visible, remove, id)?.tokens.map(token => token.id)).not.toContain('patrol');
});
