import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

async function build() {
  const shared = {
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron'],
    sourcemap: false,
    logLevel: 'info',
  };

  await esbuild.build({
    ...shared,
    entryPoints: [path.join(root, 'electron', 'main.ts')],
    outfile: path.join(root, 'dist-electron', 'main.cjs'),
  });

  await esbuild.build({
    ...shared,
    entryPoints: [path.join(root, 'electron', 'preload.ts')],
    outfile: path.join(root, 'dist-electron', 'preload.cjs'),
  });
}

build().catch((err) => {
  console.error('Failed to bundle Electron main/preload:', err);
  process.exit(1);
});
