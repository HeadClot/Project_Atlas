import { createReadStream, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, RawServerBase } from 'fastify';

const assetTypes: Readonly<Partial<Record<string, string>>> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
};
export const atlasWebHeader = 'x-atlas-web';

export function registerWebApp<Server extends RawServerBase>(app: FastifyInstance<Server>, dist: string) {
  const index = readFileSync(join(dist, 'index.html'));
  const assets = new Map<string, { path: string; type: string }>();
  const assetDirectory = join(dist, 'assets');
  for (const entry of readdirSync(assetDirectory, { withFileTypes: true })) {
    const extension = entry.name.match(/^[\w-]+\.(js|css)$/)?.[1];
    const type = extension && assetTypes[extension];
    if (entry.isFile() && type) assets.set(entry.name, { path: join(assetDirectory, entry.name), type });
  }

  for (const route of ['/', '/inn']) {
    app.get(route, async (_request, reply) => {
      return reply.header(atlasWebHeader, '1').header('Cache-Control', 'no-store')
        .type('text/html; charset=utf-8').send(index);
    });
  }
  app.get<{ Params: { file: string } }>('/assets/:file', async (request, reply) => {
    const asset = assets.get(request.params.file);
    if (!asset) return reply.code(404).send({ message: 'Unknown asset' });
    return reply.header('Cache-Control', 'public, max-age=31536000, immutable')
      .type(asset.type).send(createReadStream(asset.path));
  });
}
