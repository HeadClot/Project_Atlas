import { starterProfile } from '../../domain/src/combat.ts';
import type { StrikeResult } from '../../domain/src/combat.ts';

export function rollStrike(roll: (sides: number) => number, attacker = starterProfile,
  targetArmor = starterProfile.armorClass): StrikeResult {
  const face = roll(20);
  const total = face + attacker.attackBonus;
  const outcome = face === 20 ? 'critical' : face === 1 || total < targetArmor ? 'miss' : 'hit';
  const damageFaces = outcome === 'miss' ? [] :
    Array.from({ length: outcome === 'critical' ? 2 : 1 }, () => roll(attacker.damageSides));
  const damage = damageFaces.length ? Math.max(0, damageFaces.reduce((sum, die) => sum + die, attacker.damageBonus)) : 0;
  return { face, total, outcome, damageFaces, damage, damageBonus: attacker.damageBonus };
}
