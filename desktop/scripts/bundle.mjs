// Bundles the server into one file and copies the web app and database updates next to it.
// Run from desktop/ (npm run bundle). The web app must be built first (npm run build at the repo root).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desk = path.resolve(here, '..');
const root = path.resolve(desk, '..');
const out = path.join(desk, 'app');

const web = path.join(root, 'apps', 'web', 'dist');
if (!fs.existsSync(path.join(web, 'index.html'))) {
  console.error('\n  The web app is not built yet. Run "npm run build" in the Banking_App folder first.\n');
  process.exit(1);
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(root, 'apps', 'server', 'src', 'desktop.ts')],
  outfile: path.join(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // PGlite ships WebAssembly files it loads from its own folder, so it stays a normal dependency.
  // Everything else is bundled in, including pg (hosted-database driver; pure JavaScript). pg-native is an
  // optional add-on pg only tries inside a try/catch, so it stays out.
  external: ['@electric-sql/pglite', '@electric-sql/pglite/*', 'pg-native'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});

fs.cpSync(web, path.join(out, 'web'), { recursive: true });
fs.cpSync(path.join(root, 'apps', 'server', 'drizzle'), path.join(out, 'drizzle'), { recursive: true });
console.log('  Bundled server, web app and database updates into desktop/app');
