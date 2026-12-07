import { cpSync, rmSync, existsSync, mkdirSync } from 'fs';
import { execSync } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = resolve(root, 'subtitlecat');
const serverDir = resolve(pkgDir, 'app', 'server');

if (!existsSync(resolve(root, 'node_modules'))) {
  console.log('==> installing production dependencies ...');
  execSync('npm install --omit=dev', { cwd: root, stdio: 'inherit' });
}

console.log('==> cleaning', serverDir);
rmSync(serverDir, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });

cpSync(resolve(root, 'src'), resolve(serverDir, 'src'), { recursive: true });
cpSync(resolve(root, 'public'), resolve(serverDir, 'public'), { recursive: true });
const docsDir = resolve(pkgDir, 'docs');
rmSync(docsDir, { recursive: true, force: true });
if (existsSync(resolve(root, 'docs'))) cpSync(resolve(root, 'docs'), docsDir, { recursive: true });
cpSync(resolve(root, 'package.json'), resolve(serverDir, 'package.json'));
if (existsSync(resolve(root, 'package-lock.json'))) {
  cpSync(resolve(root, 'package-lock.json'), resolve(serverDir, 'package-lock.json'));
}
const nm = resolve(root, 'node_modules');
if (existsSync(nm)) cpSync(nm, resolve(serverDir, 'node_modules'), { recursive: true });

const runtime = resolve(root, 'vendor', 'node-linux-x64');
if (existsSync(runtime)) {
  console.log('==> bundling node runtime (linux-x64)');
  cpSync(runtime, resolve(serverDir, 'runtime'), { recursive: true });
} else {
  console.warn('[warn] vendor/node-linux-x64 missing, app will rely on system node');
}

const fnpack = process.env.FNPACK || 'D:/lrc/tmp/uploads/fnpack.exe';
console.log('==> fnpack build --nosign');
execSync(`"${fnpack}" build --nosign -d "${pkgDir}"`, { cwd: pkgDir, stdio: 'inherit' });
console.log('==> done. fpk should be in', pkgDir);
