import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Keep a ready-to-serve game at the repository root for existing branch-based
// GitHub Pages. Editable HTML lives in src/index.html; dist is used by Sites.
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const manifestPath = path.join(root, '.static-files.json');
const current = ['index.html', ...readdirSync(path.join(dist, 'assets')).map(name => `assets/${name}`)];
const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : [];
mkdirSync(path.join(root, 'assets'), { recursive: true });
for (const name of current) copyFileSync(path.join(dist, name), path.join(root, name));
for (const name of previous) {
  if (typeof name === 'string' && /^assets\/[\w.-]+$/.test(name) && !current.includes(name)) rmSync(path.join(root, name), { force: true });
}
writeFileSync(manifestPath, `${JSON.stringify(current, null, 2)}\n`);
writeFileSync(path.join(root, '.nojekyll'), '');
console.log('Prepared repository-root static files for GitHub Pages.');
