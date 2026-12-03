import { combatProfile, currentHp, starterProfile } from '../../domain/src/combat.ts';
import type { CombatProfile, StrikeResult } from '../../domain/src/combat.ts';
import type { Audience, Scene, SceneProjection } from '../../domain/src/scene.ts';
import { eye, intersectsSegment, intersectsWall } from './spatial.ts';

function attackOptions(scene: Scene, audience: Audience, view: SceneProjection) {
  if (audience.role === 'display' || !scene.encounter || scene.encounter.attackUsed) return null;
  const { order, activeIndex } = scene.encounter;
  const actor = scene.tokens.find(token => token.id === order[activeIndex]?.actorId);
  if (!actor || currentHp(scene, actor.id) === 0 || !view.tokens.some(token => token.id === actor.id) ||
      (audience.role === 'player' && actor.ownerId !== audience.userId)) return null;
  const cells = new Map(scene.cells.map(cell => [cell.id, cell]));
  const start = cells.get(actor.cellId);
  if (!start) return null;
  const participants = new Set(order.map(entry => entry.actorId));
  const targets = view.tokens.filter(target => {
    if (target.id === actor.id || !participants.has(target.id) || currentHp(scene, target.id) === 0) return false;
    const end = cells.get(target.cellId);
    if (!end || end.floorId !== start.floorId ||
        Math.hypot(end.position.x - start.position.x, end.position.y - start.position.y,
          end.position.z - start.position.z) > (scene.gridSize ?? 1500)) return false;
    const a = eye(start.position), b = eye(end.position);
    return !scene.slabs.some(slab => intersectsSegment(a, b, slab)) &&
      !scene.walls.some(wall => wall.hp > 0 && intersectsWall(a, b, wall));
  }).map(target => target.id);
  return { actorId: actor.id, targets };
}

export function resolveStrike(
  scene: Scene, audience: Audience, view: SceneProjection, targetId: string,
  roll: (attacker: CombatProfile, targetArmor: number) => StrikeResult,
): Scene | undefined {
  const options = attackOptions(scene, audience, view);
  if (!scene.encounter || !options?.targets.includes(targetId)) return undefined;
  const revision = scene.revision + 1;
  const { actorId } = options;
  const result = roll(combatProfile(scene, actorId), combatProfile(scene, targetId).armorClass);
  return {
    ...scene, revision, mapHistory: undefined, encounter: { ...scene.encounter, attackUsed: true },
    hitPoints: { ...scene.hitPoints, [targetId]: Math.max(0, currentHp(scene, targetId) - result.damage) },
    strikes: { ...scene.strikes, [actorId]: { ...result, actorId, targetId, revision } },
  };
}

export function projectCombat(scene: Scene, audience: Audience, view: SceneProjection, owned: readonly string[]) {
  const combatants = view.tokens.map(({ id, label }) => {
    const hp = currentHp(scene, id);
    return {
      id, label, down: hp === 0,
      ...(audience.role === 'gm' || owned.includes(id) ? { hp, ...combatProfile(scene, id) } : {}),
    };
  });
  const visible = new Map(view.tokens.map(token => [token.id, token.label]));
  const strike = Object.values(scene.strikes ?? {})
    .filter(record => (audience.role === 'gm' || owned.includes(record.actorId)) &&
      visible.has(record.actorId) && visible.has(record.targetId))
    .sort((a, b) => b.revision - a.revision)[0];
  return {
    combatants, attack: attackOptions(scene, audience, view),
    lastStrike: strike ? {
      actor: visible.get(strike.actorId), target: visible.get(strike.targetId),
      face: strike.face, total: strike.total, outcome: strike.outcome, damageFaces: strike.damageFaces, damage: strike.damage,
      damageBonus: strike.damageBonus ?? starterProfile.damageBonus,
    } : null,
  };
}
