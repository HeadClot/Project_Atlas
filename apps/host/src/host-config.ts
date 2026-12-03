import { readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';

function validDnsName(name: string) {
  return name.length <= 253 && name.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function readPublicOrigin(value: string) {
  const url = URL.parse(value);
  if (!url || !/^https:\/\/[^/?#\\]+\/?$/i.test(value) || url.username || url.password ||
      !url.hostname.includes('.') || isIPv4(url.hostname) || !validDnsName(url.hostname)) {
    throw new Error('ATLAS_PUBLIC_ORIGIN must be an HTTPS origin with a DNS hostname');
  }
  return url;
}

function isPrivateAddress(address: string) {
  if (!isIPv4(address)) return false;
  const [first, second = 0] = address.split('.').map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

export function hostConfig(env: NodeJS.ProcessEnv, serveWeb: boolean) {
  const port = Number(env.ATLAS_HOST_PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ATLAS_HOST_PORT must be between 1 and 65535');
  const lanAddress = env.ATLAS_LAN_ADDRESS;
  const key = env.ATLAS_TLS_KEY;
  const cert = env.ATLAS_TLS_CERT;
  const hostname = env.ATLAS_LAN_HOSTNAME?.toLowerCase();
  const publicUrl = env.ATLAS_PUBLIC_ORIGIN === undefined ? undefined : readPublicOrigin(env.ATLAS_PUBLIC_ORIGIN);
  if ((key === undefined) !== (cert === undefined) || key === '' || cert === '') {
    throw new Error('Set ATLAS_TLS_KEY and ATLAS_TLS_CERT together to PEM files');
  }
  if (!serveWeb && [lanAddress, hostname, key, cert, publicUrl, env.ATLAS_ALLOW_INSECURE_LAN]
    .some(value => value !== undefined)) {
    throw new Error('Network settings require the built web host. Run corepack pnpm start');
  }
  if (publicUrl && [lanAddress, hostname, key, cert, env.ATLAS_ALLOW_INSECURE_LAN].some(value => value !== undefined)) {
    throw new Error('ATLAS_PUBLIC_ORIGIN requires a same-PC proxy and a loopback-only Atlas backend');
  }
  if (lanAddress !== undefined && !isPrivateAddress(lanAddress)) {
    throw new Error('ATLAS_LAN_ADDRESS must be a private IPv4 address assigned to this PC');
  }
  if (hostname !== undefined && (!lanAddress || !validDnsName(hostname))) {
    throw new Error('ATLAS_LAN_HOSTNAME requires a LAN address and a valid local DNS name');
  }
  if (lanAddress && !key && env.ATLAS_ALLOW_INSECURE_LAN !== '1') {
    throw new Error('LAN hosting requires TLS or ATLAS_ALLOW_INSECURE_LAN=1 for a trusted network');
  }

  const tls = key && cert ? { key: readFileSync(key), cert: readFileSync(cert) } : undefined;
  const scheme = tls ? 'https' : 'http';
  const address = lanAddress ?? '127.0.0.1';
  const names = lanAddress ? [lanAddress, ...(hostname ? [hostname] : [])] : [address, 'localhost'];
  const defaultPort = tls ? 443 : 80;
  const hosts = new Set(names.flatMap(name => port === defaultPort ? [name, `${name}:${port}`] : [`${name}:${port}`]));
  const playerUrl = `${scheme}://${hostname ?? address}:${port}/`;
  return { address, port, tls, scheme, hosts, playerUrl, publicUrl };
}
