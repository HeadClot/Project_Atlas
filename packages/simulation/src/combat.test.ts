import { expect, test } from 'vitest';
import { rollStrike } from '../../rules-5e/src/strike.ts';
import { createInn } from '../../test-fixtures/src/inn.ts';
import { projectCombat, resolveStrike } from './combat.ts';
import { resolveEncounter } from './encounter.ts';
import { projectScene } from './project.ts';

const gm = { role: 'gm' } as const;
const scout = { role: 'player', userId: 'player-one' } as const;

test('strike uses an explicit miss and doubles damage dice on a critical hit', () => {
  expect(rollStrike(() => 1)).toEqual({ face: 1, total: 4, outcome: 'miss', damageFaces: [], damage: 0, damageBonus: 2 });
  expect(rollStrike(sides => sides === 20 ? 9 : 5)).toMatchObject({ outcome: 'hit', damage: 7 });
  expect(rollStrike(sides => sides)).toEqual({
    face: 20, total: 23, outcome: 'critical', damageFaces: [6, 6], damage: 14, damageBonus: 2,
  });
  const attacker = { maxHp: 9, armorClass: 10, attackBonus: 7, damageSides: 8, damageBonus: -3 };
  expect(rollStrike(() => 8, attacker, 16)).toMatchObject({ outcome: 'miss' });
  expect(rollStrike(sides => sides === 20 ? 9 : 1, attacker, 16)).toMatchObject({
    outcome: 'hit', total: 16, damageFaces: [1], damage: 0, damageBonus: -3,
  });
});

test('walls still block targets in the GM view and a strike spends the active turn attack', () => {
  const base = createInn();
  const scene = resolveEncounter({
    ...base,
    tokens: base.tokens.map(token => token.id === 'sentry' ? { ...token, cellId: 'store' } : token),
  }, gm, {
    type: 'start-encounter', entries: [
      { actorId: 'scout', mode: 'manual', score: 20 }, { actorId: 'sentry', mode: 'manual', score: 10 },
    ],
  }, () => ({ score: 0 }))!;
  const roll = () => rollStrike(sides => sides);
  expect(resolveStrike(scene, gm, projectScene(scene, gm), 'sentry', roll)).toBeUndefined();
  const open = { ...scene, walls: scene.walls.map(wall => wall.id === 'stone-south' ? { ...wall, hp: 0 } : wall) };
  const damaged = resolveStrike(open, scout, projectScene(open, scout), 'sentry', roll)!;
  expect(damaged.hitPoints?.sentry).toBe(0);
  expect(resolveStrike(damaged, scout, projectScene(damaged, scout), 'sentry', roll)).toBeUndefined();
  const view = projectCombat(damaged, scout, projectScene(damaged, scout), ['scout']);
  expect(view.combatants.find(actor => actor.id === 'sentry')).toEqual({ id: 'sentry', label: 'Storehouse Sentry', down: true });
  expect(view.lastStrike).toMatchObject({ outcome: 'critical', damage: 14 });
});
