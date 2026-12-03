import { z } from 'zod';
import { fogModes, fogTargets } from '../../domain/src/fog.ts';
import { initiativeLimit, initiativeModifierLimit } from '../../domain/src/encounter.ts';
import { rollAudiences } from '../../domain/src/roll.ts';
import { maxDiceCount, maxDiceModifier, maxDiceNotationLength, maxDieSides } from '../../rules-sdk/src/dice.ts';

export const healthResponse = z.object({
  status: z.literal('ok'),
  storage: z.literal('sqlite'),
});
export const hostInfo = z.object({ canStartSession: z.boolean() });

const id = z.string().min(1);
const point = z.object({ x: z.int(), y: z.int(), z: z.int() });
const gridSize = z.int().min(500).max(3000);

export const innStep = z.enum(['arrival', 'breach', 'balcony']);
const terrainSnapshot = z.object({
  cells: z.array(z.object({ id, floorId: id, position: point })),
  walls: z.array(z.object({
    id,
    bounds: z.object({ min: point, max: point }),
    segment: z.object({ start: point, end: point, thickness: z.int().positive() }).optional(),
    stage: z.enum(['intact', 'damaged', 'destroyed']),
  })),
});
export const innSnapshot = terrainSnapshot.extend({
  passages: z.array(z.object({ from: id, to: id, kind: z.enum(['walk', 'stairs']) })),
  tokens: z.array(z.object({ id, label: z.string(), cellId: id })),
  gridSize: gridSize.optional(),
  explored: terrainSnapshot.optional(),
});

const uvttPoint = z.object({ x: z.number().min(-10000).max(10000), y: z.number().min(-10000).max(10000) });
const uvttPolyline = z.array(uvttPoint).min(2).max(257);
export const uvttGeometry = z.object({
  format: z.union([z.literal(0.2), z.literal(0.3)]),
  resolution: z.object({
    map_origin: uvttPoint,
    map_size: z.object({ x: z.int().min(1).max(32), y: z.int().min(1).max(32) }),
    pixels_per_grid: z.number().positive().max(4096),
  }),
  line_of_sight: z.array(uvttPolyline).max(256).default([]),
  objects_line_of_sight: z.array(uvttPolyline).max(256).default([]),
  portals: z.array(z.object({ bounds: z.tuple([uvttPoint, uvttPoint]), closed: z.boolean() })).max(256).default([]),
});
export const uvttMapRequest = z.strictObject({ geometry: uvttGeometry, gridSize });
const spawnId = z.string().regex(/^tile-\d+-\d+$/);
export const importedSessionRequest = uvttMapRequest.extend({
  spawns: z.strictObject({ scout: spawnId, guide: spawnId }),
});
export const uvttPreviewResponse = z.object({ scene: innSnapshot, spawnCells: z.array(spawnId).min(2) });

export const innSessionToken = z.string().regex(/^[a-f0-9]{64}$/);
export const innSessionRole = z.enum(['gm', 'player', 'display']);
export const innGuestSeat = z.enum(['scout', 'guide', 'display']);
export const innSessionStart = z.strictObject({ gm: innSessionToken });
export const innInvite = z.strictObject({
  invite: innSessionToken,
  expiresAt: z.int().positive(),
  origin: z.url({ protocol: /^https$/ }).optional(),
});
export const innInviteRedemption = z.strictObject({
  invite: innSessionToken,
  proof: innSessionToken,
});
export const innGuestAccess = z.strictObject({ accessToken: innSessionToken });
const innSeatStatus = z.object({
  active: z.boolean(),
  inviteExpiresAt: z.int().positive().nullable(),
});
export const innSeatStatuses = z.strictObject({
  scout: innSeatStatus,
  guide: innSeatStatus,
  display: innSeatStatus,
});

const viewVersion = z.string().regex(/^[a-f0-9]{64}$/);
export const innCommandId = z.uuid();
const commandFields = { commandId: innCommandId, viewVersion };
const commandTarget = z.string().min(1).max(128);
const moveTarget = { actorId: commandTarget, destinationId: commandTarget };
export const innMovePreviewRequest = z.strictObject({ ...moveTarget, viewVersion });
export const innMovePreview = z.object({
  route: z.array(commandTarget).min(1),
  cost: z.int().nonnegative(),
  remaining: z.int().nonnegative().nullable(),
  routeProof: viewVersion,
});
const addNpc = { type: z.literal('add-npc'), label: z.string().trim().min(1).max(60), cellId: commandTarget, hidden: z.boolean() };
const hideNpc = { type: z.literal('set-npc-hidden'), actorId: commandTarget, hidden: z.boolean() };
const removeNpc = { type: z.literal('remove-npc'), actorId: commandTarget };
export const innNpcAction = z.discriminatedUnion('type', [z.strictObject(addNpc), z.strictObject(hideNpc), z.strictObject(removeNpc)]);
const hpValue = z.int().min(0).max(10000);
export const innCombatProfile = z.strictObject({
  maxHp: z.int().min(1).max(10000),
  armorClass: z.int().min(1).max(40),
  attackBonus: z.int().min(-20).max(20),
  damageSides: z.int().min(2).max(20),
  damageBonus: z.int().min(-20).max(20),
});
export const innFogTarget = z.enum(fogTargets);
export const innFogMode = z.enum(fogModes);
const fogFields = {
  type: z.literal('set-fog'), audience: innFogTarget, mode: innFogMode,
  cellIds: z.array(commandTarget).min(1).max(32),
};
const resetFogFields = { type: z.literal('reset-exploration'), audience: innFogTarget };
export const innFogAction = z.discriminatedUnion('type', [z.strictObject(fogFields), z.strictObject(resetFogFields)]);
const wallPoint = z.object({ x: z.int().min(-1000000).max(1000000), z: z.int().min(-1000000).max(1000000) });
const wallFields = {
  type: z.literal('add-map-wall'), floorId: commandTarget, start: wallPoint, end: wallPoint,
  thickness: z.int().min(20).max(1500), height: z.int().min(100).max(6000),
};
const removeWallFields = { type: z.literal('remove-map-wall'), wallId: commandTarget };
const linkEnds = { from: commandTarget, to: commandTarget };
const addLinkFields = { type: z.literal('add-map-link'), ...linkEnds, kind: z.enum(['walk', 'stairs']) };
const removeLinkFields = { type: z.literal('remove-map-link'), ...linkEnds };
export const innMapEdit = z.discriminatedUnion('type', [
  z.strictObject(wallFields), z.strictObject(removeWallFields),
  z.strictObject(addLinkFields), z.strictObject(removeLinkFields),
]);
export const innMapEditPreview = z.strictObject({ viewVersion, edit: innMapEdit });
const initiativeScore = z.int().min(-initiativeLimit).max(initiativeLimit);
const initiativeModifier = z.int().min(-initiativeModifierLimit).max(initiativeModifierLimit);
const initiativeInput = z.discriminatedUnion('mode', [
  z.strictObject({ actorId: commandTarget, mode: z.literal('manual'), score: initiativeScore }),
  z.strictObject({ actorId: commandTarget, mode: z.literal('rolled'), modifier: initiativeModifier }),
]);
export const innRollAudience = z.enum(rollAudiences);
export const innCommand = z.discriminatedUnion('type', [
  z.strictObject({ ...commandFields, type: z.literal('move'), ...moveTarget, routeProof: viewVersion.optional() }),
  z.strictObject({ ...commandFields, type: z.literal('damage-wall'), wallId: commandTarget, damage: z.int().min(1) }),
  z.strictObject({
    ...commandFields, type: z.literal('roll-dice'),
    notation: z.string().min(1).max(maxDiceNotationLength), audience: innRollAudience,
  }),
  z.strictObject({
    ...commandFields, type: z.literal('start-encounter'), entries: z.array(initiativeInput).min(1).max(32),
  }),
  z.strictObject({ ...commandFields, type: z.literal('advance-turn') }),
  z.strictObject({ ...commandFields, type: z.literal('end-encounter') }),
  z.strictObject({ ...commandFields, ...wallFields }),
  z.strictObject({ ...commandFields, ...removeWallFields }),
  z.strictObject({ ...commandFields, ...addLinkFields }),
  z.strictObject({ ...commandFields, ...removeLinkFields }),
  z.strictObject({ ...commandFields, type: z.literal('undo-map-edit') }),
  z.strictObject({ ...commandFields, type: z.literal('redo-map-edit') }),
  z.strictObject({ ...commandFields, ...fogFields }),
  z.strictObject({ ...commandFields, ...resetFogFields }),
  z.strictObject({ ...commandFields, type: z.literal('strike'), targetId: commandTarget }),
  z.strictObject({ ...commandFields, ...addNpc }),
  z.strictObject({ ...commandFields, ...hideNpc }),
  z.strictObject({ ...commandFields, ...removeNpc }),
  z.strictObject({ ...commandFields, type: z.literal('restore-actor-hp'), actorId: commandTarget }),
  z.strictObject({
    ...commandFields, type: z.literal('edit-combat-profile'), actorId: commandTarget, profile: innCombatProfile, hp: hpValue,
  }),
]);

const innRoll = z.object({
  id: z.uuid(),
  roller: z.enum(['GM', 'Scout', 'Guide']),
  audience: innRollAudience,
  notation: z.string().min(1).max(maxDiceNotationLength),
  faces: z.array(z.int().min(1).max(maxDieSides)).min(1).max(maxDiceCount),
  modifier: z.int().min(-maxDiceModifier).max(maxDiceModifier),
  total: z.int().min(1 - maxDiceModifier).max(maxDiceCount * maxDieSides + maxDiceModifier),
  rolledAt: z.int().nonnegative(),
});

export const innSessionView = z.object({
  role: innSessionRole,
  viewVersion,
  movableTokenIds: z.array(id),
  scene: innSnapshot,
  rolls: z.array(innRoll),
  editLinks: z.array(z.object({ ...linkEnds, kind: z.enum(['walk', 'stairs']) })).optional(),
  mapHistory: z.object({ canUndo: z.boolean(), canRedo: z.boolean() }).optional(),
  fog: z.partialRecord(innGuestSeat, z.record(commandTarget, z.enum(['reveal', 'conceal']))).optional(),
  fogCellIds: z.array(commandTarget).optional(),
  npcTools: z.object({
    spawnCells: z.array(commandTarget),
    actors: z.array(z.object({ id: commandTarget, label: z.string(), hidden: z.boolean(), canRemove: z.boolean() })),
  }).optional(),
  combat: z.object({
    combatants: z.array(innCombatProfile.partial().extend({
      id: commandTarget, label: z.string(), down: z.boolean(), hp: hpValue.optional(),
    })),
    attack: z.object({ actorId: commandTarget, targets: z.array(commandTarget) }).nullable(),
    lastStrike: z.object({
      actor: z.string(), target: z.string(), face: z.int().min(1).max(20), total: z.int(),
      outcome: z.enum(['miss', 'hit', 'critical']), damageFaces: z.array(z.int().min(1).max(20)).max(2),
      damage: z.int().min(0).max(60), damageBonus: z.int().min(-20).max(20),
    }).nullable(),
  }),
  encounter: z.object({
    round: z.int().positive(),
    activeActorId: commandTarget.nullable(),
    entries: z.array(z.object({
      actorId: commandTarget, label: z.string(), score: initiativeScore,
      roll: z.object({ face: z.int().min(1).max(20), modifier: initiativeModifier }).optional(),
    })),
  }).nullable(),
});

const innCommandResult = z.enum(['applied', 'stale', 'unavailable', 'conflict']);
export const innCommandResponse = z.object({ result: innCommandResult });
export const innCommandStatusResponse = z.discriminatedUnion('status', [
  z.object({ status: z.literal('recorded'), result: innCommandResult }),
  z.object({ status: z.literal('missing') }),
]);
