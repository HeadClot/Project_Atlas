import type { StrikeResult } from '../../domain/src/combat.ts';

export function rollStrike(roll: (sides: number) => number): StrikeResult {
  const face = roll(20);
  const total = face + 3;
  const outcome = face === 20 ? 'critical' : face === 1 || total < 12 ? 'miss' : 'hit';
  const damageFaces = outcome === 'miss' ? [] : Array.from({ length: outcome === 'critical' ? 2 : 1 }, () => roll(6));
  const damage = damageFaces.length ? damageFaces.reduce((sum, die) => sum + die, 2) : 0;
  return { face, total, outcome, damageFaces, damage };
}
