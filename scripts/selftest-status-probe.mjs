#!/usr/bin/env node
// 验证 server.js 的 /api/takeover/status 已改为真实文件系统探测，不再依赖短命 --status 进程的内存变量。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src/server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
ok('不再用 --status 短命进程读状态', !src.includes("execFileAsync(process.execPath, [bridgeScript, '--status']"));
ok('真实探测 upstream socket 换名', src.includes('upstreamExists') && src.includes('fs.existsSync(upstream)'));
ok('真实读 last-media 判定处理过 stream', src.includes('last-media.json') && src.includes('lastMedia && lastMedia.path'));
ok('真实读 bridge pid 判活', src.includes('trim-bridge.pid') && src.includes('process.kill(pid, 0)'));
ok('真实探测静态目录与注入', src.includes('trim-inject.js') && src.includes('staticDir'));
ok('返回真实 active 判据', src.includes('const active =') && src.includes('res.json({ ok: true, flags: flags, active: active'));
ok('前端显示桥进程真实状态', app.includes('r.pidAlive') && app.includes('r.active'));
ok('前端显示 socket 换名', app.includes('r.upstreamExists'));
ok('前端显示日志尾便于定位', app.includes('r.logTail'));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
