// Copies the files that belong on GitHub into ./github-package
// Leaves out: dependencies, build output, your backups and data, private notes.
// Usage: node scripts/package-github.mjs   (or double-click package-github.bat)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'github-package');

// Folder or file names skipped anywhere in the tree
const SKIP_NAMES = new Set([
  'node_modules', 'dist', 'coverage', 'data', 'backups', 'github-package',
  '.git', '.env', '.DS_Store', 'Thumbs.db', 'desktop.ini',
]);
// Paths (relative to the project, forward slashes) that are skipped
const SKIP_PATHS = new Set([
  'apps/web/public/pdfjs',      // copied in at build time
  'desktop/app',                // generated bundle
  'desktop/release',            // installers: upload these to GitHub Releases instead
  'documentation/PLAN.md',      // private notes
  'documentation/SAAS.md',      // dropped hosted plan
  'documentation/rls.sql',      // dropped hosted plan
]);
const SKIP_EXT = ['.log', '.exe', '.blockmap', '.zip', '.7z'];
const MAX_BYTES = 50 * 1024 * 1024;

const copied = [];
const skipped = [];

function walk(rel) {
  const abs = path.join(root, rel);
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (SKIP_NAMES.has(entry.name) || SKIP_PATHS.has(childRel)) { skipped.push(childRel); continue; }
    if (entry.isDirectory()) { walk(childRel); continue; }
    if (!entry.isFile()) continue;
    // Stray files with odd names (like "1.0.1)") left behind by a bad command
    if (!rel && /^[\d.]+\)?$/.test(entry.name)) { skipped.push(childRel); continue; }
    if (SKIP_EXT.some((e) => entry.name.toLowerCase().endsWith(e))) { skipped.push(childRel); continue; }
    const size = fs.statSync(path.join(root, childRel)).size;
    if (size > MAX_BYTES) { skipped.push(`${childRel} (too big: ${(size / 1048576).toFixed(0)} MB)`); continue; }
    // github-templates/ becomes .github/ (issue templates) in the package
    const destRel = childRel.startsWith('github-templates/') ? '.github/' + childRel.slice('github-templates/'.length) : childRel;
    const dest = path.join(out, destRel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, childRel), dest);
    copied.push(destRel);
  }
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
walk('');

// Safety check: nothing that looks like a backup or a database made it in
const risky = copied.filter((f) => /(^|\/)backups?\/|\.(db|sqlite|sqlite3|pglite|tar\.gz)$|backup[^/]*\.json$/i.test(f));
if (risky.length) {
  console.error('\nSTOPPED: these look like personal data and were not expected:\n  ' + risky.join('\n  '));
  fs.rmSync(out, { recursive: true, force: true });
  process.exit(1);
}

for (const must of ['LICENSE', 'README.md', 'CHANGELOG.md', '.gitignore', 'package.json']) {
  if (!copied.includes(must)) console.warn(`Warning: ${must} is missing.`);
}

const version = JSON.parse(fs.readFileSync(path.join(root, 'desktop', 'package.json'), 'utf8')).version;
const totalMb = copied.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0) / 1048576;
console.log(`\nCopied ${copied.length} files (${totalMb.toFixed(1)} MB) into github-package\\`);
console.log(`Left out: ${skipped.length} items (dependencies, builds, backups, private notes).`);
console.log(`\nApp version: ${version}`);
const setup = path.join(root, 'desktop', 'release', `Personal Finance Setup ${version}.exe`);
console.log(fs.existsSync(setup)
  ? `Installer for the GitHub release: desktop\\release\\Personal Finance Setup ${version}.exe`
  : `No installer for ${version} yet. Run build-app.bat to make one for the GitHub release.`);
