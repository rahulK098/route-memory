// Copies the browser builds of our two libraries into www/vendor, so the app is
// plain static files: no bundler, and nothing loaded from a CDN.
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const target = join(root, 'www', 'vendor');
mkdirSync(target, { recursive: true });

for (const file of [
  'maplibre-gl/dist/maplibre-gl.mjs',
  'maplibre-gl/dist/maplibre-gl-worker.mjs',
  'maplibre-gl/dist/maplibre-gl.css',
  'pmtiles/dist/pmtiles.js',
]) {
  copyFileSync(join(root, 'node_modules', file), join(target, basename(file)));
}
console.log('Copied map libraries to www/vendor');
