import { Container, Graphics, autoDetectRenderer } from 'pixi.js';
import type { SceneProjection } from '../../domain/src/scene.ts';

export async function drawInn(canvas: HTMLCanvasElement, projection: SceneProjection, floorId: string) {
  const renderer = await autoDetectRenderer({
    canvas, width: 640, height: 420, preference: 'webgl', antialias: true, background: 0x141e25,
  });
  const stage = new Container();
  try {
    const map = new Graphics();
    stage.addChild(map);
    const cells = new Map(projection.cells.filter(cell => cell.floorId === floorId).map(cell => [cell.id, cell.position]));
    const floor = [...projection.cells, ...projection.explored?.cells ?? []].filter(cell => cell.floorId === floorId);
    const heights = new Set(floor.map(cell => cell.position.y));
    let scale = 0.083;
    let centerX = 230;
    let centerZ = 270;
    let tileSize = 120;
    if (projection.gridSize && floor.length) {
      const xs = floor.map(cell => cell.position.x);
      const zs = floor.map(cell => cell.position.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      scale = Math.min(scale, 600 / (maxX - minX + projection.gridSize), 380 / (maxZ - minZ + projection.gridSize));
      centerX = 320 - (minX + maxX) * scale / 2;
      centerZ = 210 + (minZ + maxZ) * scale / 2;
      tileSize = projection.gridSize * scale * 0.96;
    }
    const x = (coordinate: number) => centerX + coordinate * scale;
    const z = (coordinate: number) => centerZ - coordinate * scale;
    for (const { id, position } of floor) {
      map.roundRect(x(position.x) - tileSize / 2, z(position.z) - tileSize / 2, tileSize, tileSize,
        Math.min(4, tileSize / 4)).fill(cells.has(id) ? 0x44544f : 0x293635);
    }
    for (const { from, to, kind } of projection.passages) {
      const a = cells.get(from);
      const b = cells.get(to);
      if (a && b) map.moveTo(x(a.x), z(a.z)).lineTo(x(b.x), z(b.z)).stroke({ width: 3, color: 0xabb99f });
      const landing = a ?? b;
      if (kind === 'stairs' && landing) {
        map.rect(x(landing.x) - 15, z(landing.z) - 15, 30, 30).stroke({ width: 3, color: 0xf2dab4 });
      }
    }
    const visibleWalls = new Set(projection.walls.map(wall => wall.id));
    for (const { id, bounds: { min, max }, segment, stage } of [...projection.walls, ...projection.explored?.walls ?? []]) {
      if (stage === 'destroyed' || !heights.has(min.y)) continue;
      const color = visibleWalls.has(id) ? 0xe4bb8d : 0x716456;
      if (segment) {
        const { start, end, thickness } = segment;
        map.moveTo(x(start.x), z(start.z)).lineTo(x(end.x), z(end.z))
          .stroke({ width: Math.max(2, thickness * scale), color });
      } else {
        map.rect(x(min.x), z(max.z), (max.x - min.x) * scale, (max.z - min.z) * scale).fill(color);
      }
    }
    for (const token of projection.tokens) {
      const point = cells.get(token.cellId);
      if (point) map.circle(x(point.x), z(point.z), Math.min(17, tileSize * 0.23)).fill(0xc1edce)
        .stroke({ width: Math.min(4, tileSize * 0.08), color: 0x263f38 });
    }
    renderer.render(stage);
  } catch (error) {
    stage.destroy({ children: true });
    renderer.destroy();
    throw error;
  }
  return () => {
    stage.destroy({ children: true });
    renderer.destroy();
  };
}
