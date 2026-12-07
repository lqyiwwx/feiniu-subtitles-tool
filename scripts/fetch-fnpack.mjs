// 下载飞牛 fnOS 打包工具 fnpack（Linux x64）到 tools/fnpack，并赋予执行权限。
// CI 中通过 FNPACK 环境变量或 PATH 找不到时使用；本地 Windows 可继续使用 FNPACK 指定exe路径。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destDir = path.join(root, 'tools');
const dest = path.join(destDir, 'fnpack');
const version = process.env.FNPACK_VERSION || '1.2.3';
const file = 'fnpack-' + version + '-linux-amd64';
const urls = [
  'https://raw.githubusercontent.com/fnnas-apps/fnpack/main/archives/' + file,
  'https://cdn.jsdelivr.net/gh/fnnas-apps/fnpack@main/archives/' + file,
  'https://ghproxy.net/https://raw.githubusercontent.com/fnnas-apps/fnpack/main/archives/' + file
];

fs.mkdirSync(destDir, { recursive: true });
if (fs.existsSync(dest)) {
  console.log('fnpack already ready:', dest);
  process.exit(0);
}
let ok = false;
for (const url of urls) {
  try {
    console.log('downloading fnpack:', url);
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024 || buf[0] !== 0x7f || buf[1] !== 0x45) throw new Error('not an ELF binary');
    fs.writeFileSync(dest, buf);
    ok = true;
    break;
  } catch (e) { console.warn('failed:', e.message); }
}
if (!ok) { console.error('all fnpack mirrors failed'); process.exit(1); }
try { execFileSync('chmod', ['+x', dest]); } catch (e) {}
console.log('fnpack ready:', dest);
