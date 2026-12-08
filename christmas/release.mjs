import { readFile, writeFile, mkdir, copyFile, access, chmod } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { TYPES } from './shared.js';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Usage: node christmas/release.mjs <new-release-directory>');
const destination = resolve(process.argv[2]);
try { await access(destination); throw new Error('Release directory already exists'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const sourcePackage = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const sourceLock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
const runtime = { name: 'naiwa-christmas-tree', version: '2.0.0', private: true, type: 'module', engines: { node: '>=24' }, dependencies: { three: sourcePackage.dependencies.three } };
const lockedThree = sourceLock.packages['node_modules/three'];
if (lockedThree.version !== runtime.dependencies.three || lockedThree.dependencies) throw new Error('Review the Three.js dependency lock before releasing');
const files = [
  ...['index.html', 'styles.css', 'boot.js', 'app.js', 'personal.js', 'motion.js', 'snow.js', 'turn-gesture.js', 'art.js', 'shared.js', 'scene3d.js', 'server.mjs', 'store.mjs', 'identity.mjs', 'favicon.svg'].map(name => 'christmas/' + name),
  ...new Set(Object.values(TYPES).map(item => item.image?.slice(1)).filter(Boolean)),
  'assets/ui/icon-64.png',
  'christmas/deploy/christmas-tree.service', 'christmas/deploy/christmas-tree.conf', 'christmas/deploy/christmas-tree-port-8449.conf',
];
await mkdir(destination, { recursive: true });
// Source files may be private to the developer (0600); the service account on the server must be able to read them.
for (const name of files) { await mkdir(dirname(resolve(destination, name)), { recursive: true, mode: 0o755 }); await copyFile(resolve(root, name), resolve(destination, name)); await chmod(resolve(destination, name), 0o644); }
await writeFile(resolve(destination, 'package.json'), JSON.stringify(runtime, null, 2) + '\n');
await writeFile(resolve(destination, 'package-lock.json'), JSON.stringify({ name: runtime.name, version: runtime.version, lockfileVersion: 3, requires: true, packages: { '': { name: runtime.name, version: runtime.version, dependencies: runtime.dependencies }, 'node_modules/three': lockedThree } }, null, 2) + '\n');
await writeFile(resolve(destination, 'REVISION'), execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }));
const sums = [];
for (const name of [...files, 'package.json', 'package-lock.json', 'REVISION']) sums.push(createHash('sha256').update(await readFile(resolve(destination, name))).digest('hex') + '  ' + name);
await writeFile(resolve(destination, 'SHA256SUMS'), sums.join('\n') + '\n');
console.log(destination);
