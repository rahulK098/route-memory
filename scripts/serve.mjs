// Small static server for development.
//   npm start        http://localhost:8080, this computer only
//   npm run https    also https://<this computer's network address>:8443, for phones
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize, sep } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const www = join(root, 'www');
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

// Serves files from www and nothing else.
async function handle(req, res) {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = normalize(join(www, path.endsWith('/') ? `${path}index.html` : path));
    if (!file.startsWith(www + sep)) throw new Error('outside www');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const listen = (server, port, host) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, host, () => resolve(server));
});

export const serve = (port = 8080) => listen(createServer(handle), port, 'localhost');

// IPv4 addresses on real networks, skipping VPN and virtual adapters.
function networkAddresses() {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/vpn|nord|virtual|vethernet|loopback|wsl|docker/i.test(name))
    .flatMap(([, list]) => list)
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

// A self-signed certificate for this computer, made again when its address changes.
// Phones warn about it once; it is only for testing on your own network.
function certificate(addresses) {
  const dir = join(root, '.cert');
  const names = ['localhost', '127.0.0.1', ...addresses];
  const stamp = join(dir, 'names.txt');
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== names.join(',')) {
    mkdirSync(dir, { recursive: true });
    const san = names.map((n) => (/^[\d.]+$/.test(n) ? `IP:${n}` : `DNS:${n}`)).join(',');
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
      '-subj', '/CN=Route Memory development', '-addext', `subjectAltName=${san}`,
    ], { stdio: 'ignore' });
    writeFileSync(stamp, names.join(','));
  }
  return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  await serve(port);
  console.log(`On this computer:  http://localhost:${port}`);
  if (process.argv.includes('--https')) {
    const securePort = Number(process.env.HTTPS_PORT) || 8443;
    const addresses = networkAddresses();
    await listen(createSecureServer(certificate(addresses), handle), securePort, '0.0.0.0');
    for (const address of addresses) console.log(`On your phone:     https://${address}:${securePort}`);
    console.log('The phone must be on the same Wi-Fi. Accept the certificate warning once.');
  }
}
