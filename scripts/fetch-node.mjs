// 下载并解压 Linux x64 的 Node.js 运行时到 vendor/node-linux-x64/bin/node
// 用法: node scripts/fetch-node.mjs [版本号，默认 v22.14.0]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ver = process.argv[2] || 'v22.14.0';
const name = `node-${ver}-linux-x64`;
const urls = [
  `https://npmmirror.com/mirrors/node/${ver}/${name}.tar.gz`,
  `https://nodejs.org/dist/${ver}/${name}.tar.gz`,
];
const outDir = path.join(root, 'vendor', 'node-linux-x64', 'bin');
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nodefetch-'));
const tarPath = path.join(tmp, name + '.tar.gz');

let ok = false;
for (const url of urls) {
  try {
    console.log('downloading', url);
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    fs.writeFileSync(tarPath, Buffer.from(await res.arrayBuffer()));
    ok = true; break;
  } catch (e) { console.warn('failed:', e.message); }
}
if (!ok) { console.error('all mirrors failed'); process.exit(1); }

console.log('extracting ...');
execFileSync('tar', ['-xzf', tarPath, '-C', tmp], { stdio: 'inherit' });
const src = path.join(tmp, name, 'bin', 'node');
const dst = path.join(outDir, 'node');
fs.copyFileSync(src, dst);
try { fs.chmodSync(dst, 0o755); } catch (e) {}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('node runtime ready:', dst);
