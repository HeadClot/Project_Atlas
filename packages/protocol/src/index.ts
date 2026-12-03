import { z } from 'zod';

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
export const innSessionLinks = z.strictObject({
  gm: innSessionToken,
  scout: innSessionToken,
  guide: innSessionToken,
  display: innSessionToken,
});

const viewVersion = z.string().regex(/^[a-f0-9]{64}$/);
const commandFields = { commandId: z.uuid(), viewVersion };
const commandTarget = z.string().min(1).max(128);
export const innCommand = z.discriminatedUnion('type', [
  z.strictObject({ ...commandFields, type: z.literal('move'), actorId: commandTarget, destinationId: commandTarget }),
  z.strictObject({ ...commandFields, type: z.literal('damage-wall'), wallId: commandTarget, damage: z.int().min(1) }),
]);

export const innSessionView = z.object({
  role: innSessionRole,
  viewVersion,
  movableTokenIds: z.array(id),
  scene: innSnapshot,
});

export const innCommandResponse = z.object({
  result: z.enum(['applied', 'stale', 'unavailable', 'conflict']),
});
