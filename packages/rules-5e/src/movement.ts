import type { Point } from '../../domain/src/scene.ts';

export const starterSpeedFeet = 30;

export function gridMovementFeet(from: Point, to: Point, gridSize: number): number {
  const distance = Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y), Math.abs(from.z - to.z));
  return 5 * Math.max(1, Math.ceil(distance / gridSize));
}
