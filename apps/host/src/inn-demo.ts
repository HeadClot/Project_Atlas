import { innSnapshot, innStep } from '@atlas/protocol';
import type { FastifyInstance, RawServerBase } from 'fastify';
import { projectScene } from '../../../packages/simulation/src/project.ts';
import { resolveScene } from '../../../packages/simulation/src/resolve.ts';
import { createInn } from '../../../packages/test-fixtures/src/inn.ts';

export function registerInnDemo<Server extends RawServerBase>(app: FastifyInstance<Server>) {
  app.get('/api/demo/inn/:step', async (request, reply) => {
    const { step } = request.params as { step: string };
    const selected = innStep.safeParse(step);
    if (!selected.success) return reply.code(404).send({ message: 'Unknown inn demo step' });

    let scene = createInn();
    if (selected.data !== 'arrival') {
      const result = resolveScene(scene, { role: 'gm' }, {
        type: 'damage-wall', wallId: 'stone-south', damage: 30, expectedRevision: scene.revision,
      });
      if (!result.ok) throw new Error('Inn demo breach failed');
      scene = result.scene;
    }
    if (selected.data === 'balcony') {
      const result = resolveScene(scene, { role: 'player', userId: 'player-two' }, {
        type: 'move', actorId: 'guide', destinationId: 'balcony', expectedRevision: scene.revision,
      });
      if (!result.ok) throw new Error('Inn demo climb failed');
      scene = result.scene;
    }
    return reply.header('Cache-Control', 'no-store').send(innSnapshot.parse(projectScene(scene, { role: 'display' })));
  });
}
