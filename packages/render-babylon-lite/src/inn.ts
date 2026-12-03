import {
  addToScene, createArcRotateCamera, createBox, createEngine, createHemisphericLight,
  createSceneContext, createStandardMaterial, disposeEngine, disposeScene,
  onEngineDeviceLost, registerScene, startEngine, vec3,
} from '@babylonjs/lite';
import type { Point, SceneProjection } from '../../domain/src/scene.ts';

export async function drawInn(
  canvas: HTMLCanvasElement, projection: SceneProjection, floorId: string, onLost: () => void,
) {
  const engine = await createEngine(canvas);
  const scene = createSceneContext(engine);
  const unsubscribe = onEngineDeviceLost(engine, onLost);
  const dispose = () => {
    unsubscribe();
    disposeScene(scene);
    disposeEngine(engine);
  };
  try {
    const terrain = [...projection.cells, ...projection.explored?.cells ?? []];
    const focus = terrain.find(cell => cell.floorId === floorId)?.position.y ?? 0;
    const tiles = terrain.filter(cell => cell.position.y <= focus);
    const cells = new Map(projection.cells.filter(cell => cell.position.y <= focus).map(cell => [cell.id, cell.position]));
    scene.clearColor = { r: 0.08, g: 0.12, b: 0.15, a: 1 };
    let radius = 10;
    let target = vec3(0.7, focus / 1000 - 0.8, 0.6);
    if (projection.gridSize && tiles.length) {
      const xs = tiles.map(cell => cell.position.x);
      const zs = tiles.map(cell => cell.position.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      radius = Math.max(8, Math.hypot(maxX - minX + projection.gridSize, maxZ - minZ + projection.gridSize) * 0.0014);
      target = vec3((minX + maxX) / 2000, focus / 1000, (minZ + maxZ) / 2000);
    }
    scene.camera = createArcRotateCamera(-1, 0.85, radius, target);
    addToScene(scene, createHemisphericLight([0, 1, 0], 1.15));

    const floor = createStandardMaterial();
    floor.diffuseColor = [0.27, 0.34, 0.31];
    const stone = createStandardMaterial();
    stone.diffuseColor = [0.89, 0.73, 0.55];
    const exploredFloor = createStandardMaterial();
    exploredFloor.diffuseColor = [0.12, 0.17, 0.16];
    const exploredStone = createStandardMaterial();
    exploredStone.diffuseColor = [0.34, 0.29, 0.23];
    const figure = createStandardMaterial();
    figure.diffuseColor = [0.76, 0.93, 0.81];

    function addBox(position: Point, width: number, height: number, depth: number, material: typeof floor, yaw = 0) {
      const mesh = createBox(engine, { width: width / 1000, height: height / 1000, depth: depth / 1000 });
      mesh.position.set(position.x / 1000, position.y / 1000, position.z / 1000);
      if (yaw) mesh.rotation.y = yaw;
      mesh.material = material;
      addToScene(scene, mesh);
    }
    const tile = (projection.gridSize ?? 1500) * 0.96;
    for (const { id, position } of tiles) {
      addBox({ ...position, y: position.y - 80 }, tile, 160, tile, cells.has(id) ? floor : exploredFloor);
    }
    const visibleWalls = new Set(projection.walls.map(wall => wall.id));
    for (const { id, bounds: { min, max }, segment, stage } of [...projection.walls, ...projection.explored?.walls ?? []]) {
      if (min.y > focus || stage === 'destroyed') continue;
      const material = visibleWalls.has(id) ? stone : exploredStone;
      const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
      if (segment) {
        const dx = segment.end.x - segment.start.x;
        const dz = segment.end.z - segment.start.z;
        addBox(center, Math.hypot(dx, dz), max.y - min.y, segment.thickness, material, -Math.atan2(dz, dx));
      } else {
        addBox(center, max.x - min.x, max.y - min.y, max.z - min.z, material);
      }
    }
    for (const token of projection.tokens) {
      const position = cells.get(token.cellId);
      if (position) addBox({ ...position, y: position.y + 420 }, 380, 840, 380, figure);
    }
    await registerScene(scene);
    await startEngine(engine);
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
