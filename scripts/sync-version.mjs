// 根据 git tag（或显式参数）同步所有版本文件，供 CI 自行编译时使用。
// 用法: node scripts/sync-version.mjs [版本，如 1.0.5]；CI 中默认读取 GITHUB_REF_NAME。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let ver = process.argv[2] || process.env.GITHUB_REF_NAME || process.env.VERSION || '';
ver = String(ver).replace(/^v/i, '').trim();
if (!/^\d+\.\d+\.\d+/.test(ver)) {
  console.error('无法从 "' + ver + '" 解析版本号，期望 v1.2.3 或 1.2.3');
  process.exit(1);
}
const repo = 'https://github.com/lqyiwwx/feiniu-subtitles-tool';
const url = 'https://gh-proxy.com/' + repo + '/releases/download/v' + ver + '/subtitlecat.fpk';

const pjPath = path.join(root, 'package.json');
const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
pj.version = ver;
fs.writeFileSync(pjPath, JSON.stringify(pj, null, 2) + '\n');

const lockPath = path.join(root, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = ver;
    if (lock.packages && lock.packages['']) lock.packages[''].version = ver;
    fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  } catch (e) { console.warn('package-lock.json 同步失败:', e.message); }
}

const mfPath = path.join(root, 'subtitlecat', 'manifest');
let mf = fs.readFileSync(mfPath, 'utf8');
if (/^version\s*=.*$/m.test(mf)) mf = mf.replace(/^version\s*=.*$/m, 'version               = ' + ver);
else mf = 'version               = ' + ver + '\n' + mf;
fs.writeFileSync(mfPath, mf);

for (const rel of ['fnpack.json', path.join('deploy', 'fnpack.json')]) {
  const fp = path.join(root, rel);
  if (!fs.existsSync(fp)) continue;
  const obj = JSON.parse(fs.readFileSync(fp, 'utf8'));
  const app = obj.apps && obj.apps.subtitlecat;
  if (!app) continue;
  app.releases = app.releases || {};
  app.releases[ver] = { packages: { x86: { download_url: url } } };
  fs.writeFileSync(fp, JSON.stringify(obj, null, 2) + '\n');
}
const injPath = path.join(root, 'public', 'trim-inject.js');
try {
  let inj = fs.readFileSync(injPath, 'utf8');
  inj = inj.replace(/var V='[^']*'/, "var V='" + ver + "'");
  fs.writeFileSync(injPath, inj);
} catch (e) { console.warn('trim-inject.js 版本同步失败:', e.message); }
console.log('版本已同步为', ver);
