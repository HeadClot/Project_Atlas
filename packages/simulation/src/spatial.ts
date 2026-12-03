import type { Bounds, Point } from '../../domain/src/scene.ts';

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

export function eye(position: Point): Point {
  return { ...position, y: position.y + 1500 };
}

export function intersectsSegment(from: Point, to: Point, bounds: Bounds): boolean {
  let entry = 0;
  let exit = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const direction = to[axis] - from[axis];
    if (direction === 0) {
      if (from[axis] < bounds.min[axis] || from[axis] > bounds.max[axis]) return false;
      continue;
    }
    const near = (bounds.min[axis] - from[axis]) / direction;
    const far = (bounds.max[axis] - from[axis]) / direction;
    entry = Math.max(entry, Math.min(near, far));
    exit = Math.min(exit, Math.max(near, far));
    if (entry > exit) return false;
  }
  return true;
}
