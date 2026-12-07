#!/usr/bin/env node
// 验证 bridge 自己托管 /v/static/trim-inject.js（关键修复：之前转发给官方后端导致 404，脚本从未加载）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src/trim-bridge.js'), 'utf8');
const inj = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
ok('bridge 有静态脚本路由正则', src.includes('/v\\/static\\/trim-inject\\.js') || src.includes('v/static/trim-inject.js'));
ok('bridge 用 scriptSource 读取脚本', src.includes('const src = scriptSource();') && src.indexOf('fs.readFileSync(src)') !== -1);
ok('返回 JS content-type', src.includes("'content-type': 'application/javascript"));
ok('返回 no-store 避免缓存旧脚本', src.includes("'cache-control': 'no-store'"));
ok('路由在 isBridgePath 之前', src.indexOf('/v\\/static\\/trim-inject') < src.indexOf('if (isBridgePath(u))'));
ok('注入脚本有 boot 心跳', inj.includes("reportHeartbeat('',null,null,'boot')"));
ok('注入脚本有 hooked 心跳', inj.includes("reportHeartbeat('',null,null,'hooked')"));
ok('注入脚本有 search 心跳', inj.includes("'search');render()"));
ok('findBtn 扩大匹配范围', inj.includes('[class*=subtitle]'));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
