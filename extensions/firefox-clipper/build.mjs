// Bundles the clipper into dist/ and packs dist/ into an unsigned .xpi.
// Run from the repo root after `pnpm build:packages`:
//   node extensions/firefox-clipper/build.mjs [--no-pack]
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: { background: join(root, 'src/background.js'), options: join(root, 'src/options.js') },
  outdir: dist,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'firefox128',
  minify: false,
  legalComments: 'inline',
  logLevel: 'info',
});

cpSync(join(root, 'static'), dist, { recursive: true });

if (process.argv.includes('--no-pack')) process.exit(0);

const xpi = join(root, 'unkeep-clipper.xpi');
rmSync(xpi, { force: true });
execFileSync('zip', ['-qr', xpi, '.'], { cwd: dist });
console.log(`Packed ${xpi}`);
