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
