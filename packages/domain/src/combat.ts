import type { Scene } from './scene.ts';

export const starterHitPoints = 12;

export interface StrikeResult {
  readonly face: number;
  readonly total: number;
  readonly outcome: 'miss' | 'hit' | 'critical';
  readonly damageFaces: readonly number[];
  readonly damage: number;
}

export interface StrikeRecord extends StrikeResult {
  readonly actorId: string;
  readonly targetId: string;
  readonly revision: number;
}

export function currentHp(scene: Scene, actorId: string) {
  return scene.hitPoints?.[actorId] ?? starterHitPoints;
}
