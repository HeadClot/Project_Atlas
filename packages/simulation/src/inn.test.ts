import { describe, expect, it } from 'vitest';
import type { Scene } from '../../domain/src/scene.ts';
import { createInn } from '../../test-fixtures/src/inn.ts';
import { projectScene } from './project.ts';
import { resolveScene } from './resolve.ts';

const gm = { role: 'gm' } as const;
const player = { role: 'player', userId: 'player-one' } as const;
const display = { role: 'display' } as const;

function hitWall(scene: Scene, damage: number): Scene {
  const result = resolveScene(scene, gm, {
    type: 'damage-wall', wallId: 'stone-south', expectedRevision: scene.revision, damage,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.scene;
}

describe('Phase A inn', () => {
  it('opens only the breached segment for movement and visibility in one state change', () => {
    const initial = createInn();
    const chipped = hitWall(initial, 12);
    const belowThreshold = hitWall(chipped, 3);
    expect([chipped.walls[0]?.hp, belowThreshold.walls[0]?.hp]).toEqual([18, 18]);
    const move = { type: 'move', actorId: 'scout', destinationId: 'store' } as const;
    expect(resolveScene(belowThreshold, player, { ...move, expectedRevision: 2 }))
      .toEqual({ ok: false, reason: 'unavailable' });
    expect(projectScene(belowThreshold, player).tokens.map(token => token.id)).not.toContain('sentry');

    const breached = hitWall(belowThreshold, 20);
    expect([initial, belowThreshold, breached].map(scene => scene.topologyRevision)).toEqual([0, 0, 1]);
    expect(breached.walls.map(wall => wall.hp)).toEqual([0, 30]);
    expect(belowThreshold.walls.map(wall => wall.hp)).toEqual([18, 30]);
    expect(resolveScene(breached, player, { ...move, expectedRevision: 2 })).toEqual({ ok: false, reason: 'stale' });
    expect(resolveScene(breached, player, { ...move, expectedRevision: 3 }))
      .toMatchObject({ ok: true, route: ['hall', 'store'] });
    expect(resolveScene(breached, player, { ...move, destinationId: 'store-north', expectedRevision: 3 }))
      .toEqual({ ok: false, reason: 'unavailable' });
    const projection = projectScene(breached, player);
    expect(projection.tokens.map(token => token.id)).toContain('sentry');
    expect(projection.walls).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'stone-south', stage: 'destroyed' })]));
  });

  it('routes one owned token across three floors with the other token remaining on the ground', () => {
    const scene = createInn();
    const guide = { role: 'player', userId: 'player-two' } as const;
    const before = projectScene(scene, guide);
    expect(before.cells.map(cell => cell.id)).not.toContain('balcony');
    const move = resolveScene(scene, guide, {
      type: 'move', actorId: 'guide', destinationId: 'balcony', expectedRevision: 0,
    });
    expect(move).toMatchObject({ ok: true, route: ['cellar', 'stairs', 'balcony-landing', 'balcony'] });
    if (!move.ok) throw new Error(move.reason);
    expect(projectScene(move.scene, guide).cells).toContainEqual({
      id: 'balcony', floorId: 'upper', position: { x: 0, y: 3000, z: 1500 },
    });
    expect(move.scene.tokens.find(token => token.id === 'scout')?.cellId).toBe('hall');
  });

  it('omits secret records and private fields from serialized player and display views', () => {
    const scene = createInn();
    expect(JSON.stringify(projectScene(scene, gm))).toContain('loft-keeper');
    for (const audience of [player, display]) {
      const payload = JSON.stringify(projectScene(scene, audience));
      for (const key of ['concealed-loft', 'loft-keeper', 'store-back', 'Sentry', 'player-one', 'maxHp', 'threshold', 'gmOnly']) {
        expect(payload).not.toContain(key);
      }
    }
    expect(projectScene(scene, display).tokens.map(token => token.id)).toEqual(['scout', 'guide']);
  });

  it('uses the same rejection for missing and unauthorized targets', () => {
    const scene = createInn();
    for (const actorId of ['unknown', 'loft-keeper', 'guide']) {
      expect(resolveScene(scene, player, { type: 'move', actorId, destinationId: 'hall', expectedRevision: 0 }))
        .toEqual({ ok: false, reason: 'unavailable' });
    }
    expect(resolveScene(scene, display, { type: 'move', actorId: 'scout', destinationId: 'stairs', expectedRevision: 0 }))
      .toEqual({ ok: false, reason: 'unavailable' });
    expect(resolveScene(scene, player, { type: 'damage-wall', wallId: 'stone-south', damage: 30, expectedRevision: 0 }))
      .toEqual({ ok: false, reason: 'unavailable' });
  });
});
