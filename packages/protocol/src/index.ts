import { z } from 'zod';
import { initiativeLimit, initiativeModifierLimit } from '../../domain/src/encounter.ts';
import { rollAudiences } from '../../domain/src/roll.ts';
import { maxDiceCount, maxDiceModifier, maxDiceNotationLength, maxDieSides } from '../../rules-sdk/src/dice.ts';

export const healthResponse = z.object({
  status: z.literal('ok'),
  storage: z.literal('sqlite'),
});

const id = z.string().min(1);
const point = z.object({ x: z.int(), y: z.int(), z: z.int() });

export const innStep = z.enum(['arrival', 'breach', 'balcony']);
export const innSnapshot = z.object({
  cells: z.array(z.object({ id, floorId: id, position: point })),
  passages: z.array(z.object({ from: id, to: id, kind: z.enum(['walk', 'stairs']) })),
  walls: z.array(z.object({
    id,
    bounds: z.object({ min: point, max: point }),
    stage: z.enum(['intact', 'damaged', 'destroyed']),
  })),
  tokens: z.array(z.object({ id, label: z.string(), cellId: id })),
});

export const innSessionToken = z.string().regex(/^[a-f0-9]{64}$/);
export const innSessionRole = z.enum(['gm', 'player', 'display']);
export const innGuestSeat = z.enum(['scout', 'guide', 'display']);
export const innSessionStart = z.strictObject({ gm: innSessionToken });
export const innInvite = z.strictObject({
  invite: innSessionToken,
  expiresAt: z.int().positive(),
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
const initiativeScore = z.int().min(-initiativeLimit).max(initiativeLimit);
const initiativeModifier = z.int().min(-initiativeModifierLimit).max(initiativeModifierLimit);
const initiativeInput = z.discriminatedUnion('mode', [
  z.strictObject({ actorId: commandTarget, mode: z.literal('manual'), score: initiativeScore }),
  z.strictObject({ actorId: commandTarget, mode: z.literal('rolled'), modifier: initiativeModifier }),
]);
export const innRollAudience = z.enum(rollAudiences);
export const innCommand = z.discriminatedUnion('type', [
  z.strictObject({ ...commandFields, type: z.literal('move'), actorId: commandTarget, destinationId: commandTarget }),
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
