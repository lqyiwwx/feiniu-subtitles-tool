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

function which(cmd) {
  try {
    const out = execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { encoding: 'utf8' });
    const line = out.split(/\r?\n/).find(Boolean);
    return line || null;
  } catch (e) { return null; }
}
const bundled = resolve(root, 'tools', 'fnpack');
const fnpack = process.env.FNPACK || which('fnpack') || (existsSync(bundled) ? bundled : null);
if (!fnpack) {
  console.error('fnpack not found. Set FNPACK, put fnpack in PATH, or run: node scripts/fetch-fnpack.mjs');
  process.exit(1);
}
function supportsNoSign() {
  try {
    const help = execSync(`"${fnpack}" build --help`, { cwd: pkgDir, encoding: 'utf8', stdio: 'pipe' });
    return /--nosign/.test(help);
  } catch (e) { return false; }
}
const noSign = supportsNoSign();
console.log('==> fnpack build using', fnpack, noSign ? '(with --nosign)' : '(no --nosign flag available)');
try {
  execSync(`"${fnpack}" build ${noSign ? '--nosign ' : ''}-d "${pkgDir}"`, { cwd: pkgDir, stdio: 'inherit' });
} catch (e) {
  if (noSign) throw e;
  console.warn('==> build without --nosign failed, retrying with --nosign ...');
  execSync(`"${fnpack}" build --nosign -d "${pkgDir}"`, { cwd: pkgDir, stdio: 'inherit' });
}
console.log('==> done. fpk should be in', pkgDir);
