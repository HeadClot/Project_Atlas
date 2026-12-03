import type { Bounds, Passage, Point, Wall } from '../../domain/src/scene.ts';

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

export function intersectsWall(from: Point, to: Point, { bounds, segment }: Pick<Wall, 'bounds' | 'segment'>): boolean {
  if (!intersectsSegment(from, to, bounds)) return false;
  if (!segment) return true;
  const { start, end, thickness } = segment;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  const local = (point: Point) => {
    const x = point.x - start.x;
    const z = point.z - start.z;
    return {
      x: (x * dx + z * dz) / length,
      y: point.y,
      z: (z * dx - x * dz) / length,
    };
  };
  return intersectsSegment(local(from), local(to), {
    min: { x: 0, y: bounds.min.y, z: -thickness / 2 },
    max: { x: length, y: bounds.max.y, z: thickness / 2 },
  });
}

export function passageBlocked(passage: Passage, activeWalls: ReadonlySet<string>): boolean {
  return (passage.wallId !== undefined && activeWalls.has(passage.wallId)) ||
    (passage.wallIds?.some(id => activeWalls.has(id)) ?? false);
}
