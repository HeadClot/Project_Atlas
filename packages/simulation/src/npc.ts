import type { Scene } from '../../domain/src/scene.ts';
import type { innNpcAction } from '../../protocol/src/index.ts';
import { intersectsWall } from './spatial.ts';

type Action = ReturnType<typeof innNpcAction.parse>;
const tokenLimit = 32;

export function npcTools(scene: Scene) {
  const occupied = new Set(scene.tokens.map(token => token.cellId));
  const walls = scene.walls.filter(wall => wall.hp > 0);
  const spawnCells = scene.tokens.length >= tokenLimit ? [] : scene.cells.filter(cell => !occupied.has(cell.id) &&
    !walls.some(wall => intersectsWall(cell.position, cell.position, wall))).map(cell => cell.id);
  const actors = scene.tokens.filter(token => !token.ownerId).map(token => ({
    id: token.id, label: token.label, hidden: Boolean(token.gmOnly),
    canRemove: !scene.encounter?.order.some(entry => entry.actorId === token.id),
  }));
  return { spawnCells, actors };
}

export function resolveNpc(scene: Scene, action: Action, newId: () => string): Scene | undefined {
  const tools = npcTools(scene);
  const revision = scene.revision + 1;
  if (action.type === 'add-npc') {
    if (!tools.spawnCells.includes(action.cellId)) return undefined;
    return {
      ...scene, revision, mapHistory: undefined,
      tokens: [...scene.tokens, { id: newId(), cellId: action.cellId, label: action.label, gmOnly: action.hidden }],
    };
  }
  const npc = tools.actors.find(actor => actor.id === action.actorId);
  if (!npc) return undefined;
  if (action.type === 'set-npc-hidden') {
    if (npc.hidden === action.hidden) return undefined;
    return { ...scene, revision, tokens: scene.tokens.map(token =>
      token.id === npc.id ? { ...token, gmOnly: action.hidden } : token) };
  }
  if (!npc.canRemove) return undefined;
  const hitPoints = { ...scene.hitPoints };
  const combatProfiles = { ...scene.combatProfiles };
  delete hitPoints[npc.id];
  delete combatProfiles[npc.id];
  const strikes = Object.fromEntries(Object.entries(scene.strikes ?? {}).filter(([id, strike]) =>
    id !== npc.id && strike.targetId !== npc.id));
  return {
    ...scene, revision, mapHistory: undefined, hitPoints, combatProfiles, strikes,
    tokens: scene.tokens.filter(token => token.id !== npc.id),
  };
}
