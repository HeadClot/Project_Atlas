import type { Cell, Scene, Wall } from '../../domain/src/scene.ts';

function cell(id: string, floorId: string, x: number, y: number, z: number): Cell {
  return { id, floorId, position: { x, y, z } };
}

function stoneSegment(id: string, z: number): Wall {
  return {
    id,
    bounds: {
      min: { x: 650, y: 0, z: z - 750 },
      max: { x: 850, y: 2800, z: z + 750 },
    },
    maxHp: 30,
    hp: 30,
    threshold: 5,
  };
}

/** A deterministic, original Phase A map. All coordinates are integer millimeters. */
export function createInn(): Scene {
  return {
    revision: 0,
    topologyRevision: 0,
    cells: [
      cell('cellar', 'lower', -1500, -3000, 0),
      cell('stairs', 'ground', -1500, 0, 0),
      cell('hall', 'ground', 0, 0, 0),
      cell('hall-north', 'ground', 0, 0, 1500),
      cell('store', 'ground', 1500, 0, 0),
      cell('store-north', 'ground', 1500, 0, 1500),
      cell('store-back', 'ground', 3000, 0, 0),
      cell('balcony-landing', 'upper', -1500, 3000, 1500),
      cell('balcony', 'upper', 0, 3000, 1500),
      { ...cell('concealed-loft', 'upper', 1500, 3000, 1500), gmOnly: true },
    ],
    passages: [
      { from: 'cellar', to: 'stairs', kind: 'stairs' },
      { from: 'stairs', to: 'balcony-landing', kind: 'stairs' },
      { from: 'balcony-landing', to: 'balcony', kind: 'walk' },
      { from: 'balcony', to: 'concealed-loft', kind: 'walk' },
      { from: 'stairs', to: 'hall', kind: 'walk' },
      { from: 'hall', to: 'hall-north', kind: 'walk' },
      { from: 'hall', to: 'store', kind: 'walk', wallId: 'stone-south' },
      { from: 'hall-north', to: 'store-north', kind: 'walk', wallId: 'stone-north' },
      { from: 'store', to: 'store-back', kind: 'walk' },
    ],
    walls: [stoneSegment('stone-south', 0), stoneSegment('stone-north', 1500)],
    slabs: [
      { min: { x: -750, y: -200, z: -750 }, max: { x: 3750, y: 0, z: 2250 } },
      { min: { x: -750, y: 2800, z: 750 }, max: { x: 2250, y: 3000, z: 2250 } },
    ],
    tokens: [
      { id: 'scout', label: 'Scout', cellId: 'hall', ownerId: 'player-one' },
      { id: 'guide', label: 'Guide', cellId: 'cellar', ownerId: 'player-two' },
      { id: 'sentry', label: 'Storehouse Sentry', cellId: 'store-back' },
      { id: 'loft-keeper', label: 'Concealed Loft Keeper', cellId: 'concealed-loft', gmOnly: true },
    ],
  };
}
