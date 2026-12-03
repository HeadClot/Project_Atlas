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
    const floor = projection.cells.filter(cell => cell.floorId === floorId);
    const cells = new Map(floor.map(cell => [cell.id, cell.position]));
    const x = (coordinate: number) => 230 + coordinate * 0.083;
    const z = (coordinate: number) => 270 - coordinate * 0.083;
    for (const { position } of floor) {
      map.roundRect(x(position.x) - 60, z(position.z) - 60, 120, 120, 4).fill(0x44544f);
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
    for (const { bounds: { min, max }, stage } of projection.walls) {
      if (stage === 'destroyed' || !floor.some(cell => cell.position.y === min.y)) continue;
      map.rect(x(min.x), z(max.z), (max.x - min.x) * 0.083, (max.z - min.z) * 0.083).fill(0xe4bb8d);
    }
    for (const token of projection.tokens) {
      const point = cells.get(token.cellId);
      if (point) map.circle(x(point.x), z(point.z), 17).fill(0xc1edce).stroke({ width: 4, color: 0x263f38 });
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
