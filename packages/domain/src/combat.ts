import type { Scene } from './scene.ts';

export interface CombatProfile {
  readonly maxHp: number;
  readonly armorClass: number;
  readonly attackBonus: number;
  readonly damageSides: number;
  readonly damageBonus: number;
}

export const starterProfile: CombatProfile = { maxHp: 12, armorClass: 12, attackBonus: 3, damageSides: 6, damageBonus: 2 };

export interface StrikeResult {
  readonly face: number;
  readonly total: number;
  readonly outcome: 'miss' | 'hit' | 'critical';
  readonly damageFaces: readonly number[];
  readonly damage: number;
  readonly damageBonus?: number;
}

export interface StrikeRecord extends StrikeResult {
  readonly actorId: string;
  readonly targetId: string;
  readonly revision: number;
}

export function currentHp(scene: Scene, actorId: string) {
  return scene.hitPoints?.[actorId] ?? combatProfile(scene, actorId).maxHp;
}

export function combatProfile(scene: Scene, actorId: string) {
  return scene.combatProfiles?.[actorId] ?? starterProfile;
}
