// Copies pdf.js's standard font data into public/ so PDFs that use common fonts without embedding
// them (Helvetica, Times, Arial…) are read accurately. Runs before every build; served locally.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('pdfjs-dist/package.json'));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'pdfjs', 'standard_fonts');
const src = join(pkgDir, 'standard_fonts');
if (!existsSync(src)) { console.warn('pdfjs-dist standard_fonts not found; skipping'); process.exit(0); }
mkdirSync(out, { recursive: true });
cpSync(src, out, { recursive: true });
