import type { EncounterCommand, InitiativeEntry } from '../../domain/src/encounter.ts';
import type { Audience, Scene, SceneProjection } from '../../domain/src/scene.ts';
import { starterSpeedFeet } from '../../rules-5e/src/movement.ts';

export function movementLeft(scene: Scene, actorId: string): number | null {
  const encounter = scene.encounter;
  return encounter && encounter.order[encounter.activeIndex]?.actorId === actorId
    ? Math.max(0, starterSpeedFeet - (encounter.movementSpent ?? 0))
    : null;
}

export function resolveEncounter(
  scene: Scene, audience: Audience, command: EncounterCommand,
  rollInitiative: (modifier: number) => Omit<InitiativeEntry, 'actorId'>,
): Scene | undefined {
  const encounter = scene.encounter;
  const revision = scene.revision + 1;
  if (command.type === 'start-encounter') {
    if (audience.role !== 'gm' || encounter || command.entries.length === 0) return undefined;
    const unique = new Set(command.entries.map(entry => entry.actorId));
    if (unique.size !== command.entries.length || [...unique].some(id => !scene.tokens.some(token => token.id === id))) {
      return undefined;
    }
    const order = command.entries.map(({ actorId, ...initiative }) => ({
      actorId, ...(initiative.mode === 'manual' ? { score: initiative.score } : rollInitiative(initiative.modifier)),
    })).sort((left, right) => right.score - left.score);
    return { ...scene, revision, encounter: { order, round: 1, activeIndex: 0 } };
  }

  if (!encounter || audience.role === 'display') return undefined;
  if (command.type === 'end-encounter') {
    return audience.role === 'gm' ? { ...scene, revision, encounter: undefined } : undefined;
  }

  if (audience.role === 'player' && !scene.tokens.some(token =>
    token.id === encounter.order[encounter.activeIndex]?.actorId && !token.gmOnly && token.ownerId === audience.userId)) {
    return undefined;
  }
  const activeIndex = (encounter.activeIndex + 1) % encounter.order.length;
  const round = encounter.round + (activeIndex === 0 ? 1 : 0);
  return { ...scene, revision, encounter: { ...encounter, round, activeIndex, attackUsed: false, movementSpent: 0 } };
}

export function projectEncounter(scene: Scene, projection: SceneProjection, audience: Audience) {
  const encounter = scene.encounter;
  if (!encounter) return null;
  const visible = new Map(projection.tokens.map(token => [token.id, token.label]));
  const entries = encounter.order.flatMap(({ actorId, score, roll }) => {
    const label = visible.get(actorId);
    if (label === undefined) return [];
    return [{ actorId, label, score, ...(audience.role === 'gm' && roll ? { roll } : {}) }];
  });
  const activeActorId = encounter.order[encounter.activeIndex]?.actorId;
  return {
    round: encounter.round,
    activeActorId: activeActorId && visible.has(activeActorId) ? activeActorId : null,
    entries,
  };
}
