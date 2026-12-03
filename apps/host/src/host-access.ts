import { hostInfo } from '@atlas/protocol';
import type { FastifyInstance, RawServerBase } from 'fastify';
import type { hostConfig } from './host-config.ts';

type HostConfig = ReturnType<typeof hostConfig>;
const localRoutes = new Set(['/api/inn-sessions', '/api/inn-sessions/preview-map']);

export function registerHostAccess<Server extends RawServerBase>(
  app: FastifyInstance<Server>, config: HostConfig, serveWeb: boolean,
) {
  const publicUrl = config.publicUrl;
  function isPublic(host: string | undefined) {
    return Boolean(publicUrl && (host === publicUrl.host || (!publicUrl.port && host === `${publicUrl.host}:443`)));
  }

  if (serveWeb) {
    app.addHook('onRequest', async (request, reply) => {
      const host = request.headers.host?.toLowerCase();
      const remote = isPublic(host);
      let origin: string;
      if (remote && publicUrl) {
        const forwardedHost = request.headers['x-forwarded-host'];
        if (request.raw.socket.remoteAddress !== '127.0.0.1' || request.headers['x-forwarded-proto'] !== 'https' ||
            (forwardedHost !== undefined && (typeof forwardedHost !== 'string' || forwardedHost.toLowerCase() !== host))) {
          return reply.code(403).send({ message: 'Use the configured HTTPS proxy' });
        }
        origin = publicUrl.origin;
      } else {
        if (!host || !config.hosts.has(host) || (publicUrl &&
            Object.keys(request.headers).some(name => name === 'forwarded' || name.startsWith('x-forwarded-')))) {
          return reply.code(403).send({ message: 'Use the configured Atlas host address' });
        }
        origin = new URL(`${config.scheme}://${host}`).origin;
      }
      if (request.headers.origin && request.headers.origin !== origin) {
        return reply.code(403).send({ message: 'Use the same origin as the Atlas web client' });
      }
      if (remote && request.routeOptions.url && localRoutes.has(request.routeOptions.url)) {
        return reply.code(403).send({ message: 'Start or import a session from the host PC' });
      }
      reply.header('Referrer-Policy', 'no-referrer').header('X-Content-Type-Options', 'nosniff');
    });
  }

  app.get('/api/host-info', async (request, reply) => reply.header('Cache-Control', 'no-store').send(
    hostInfo.parse({ canStartSession: !isPublic(request.headers.host?.toLowerCase()) })));
}
