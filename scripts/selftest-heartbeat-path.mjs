#!/usr/bin/env node
// 验证：注入脚本心跳走 B+'/heartbeat'（桥真实路由），静态脚本由桥托管。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inj = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'src/trim-bridge.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
// 心跳路径：必须用 json(B+'/heartbeat')，不能走 appApi（那会变成 /app/heartbeat，桥不认）
ok('心跳直发 B+/heartbeat', inj.includes("json(B+'/heartbeat'"));
ok('心跳不再走 appApi', !inj.includes("appApi('heartbeat'"));
ok('心跳带 phase', inj.includes("phase:phase||'search'"));
// 桥静态托管
ok('桥托管注入脚本路由', bridge.includes('/v\\/static\\/trim-inject'));
ok('桥心跳 POST 路由', bridge.includes("pathOnly === '/heartbeat' || pathOnly === '/app/heartbeat'"));
ok('桥心跳写文件', bridge.includes('fs.writeFileSync(HEARTBEAT_FILE'));
// 三处心跳调用
ok('boot 心跳', inj.includes("'boot')"));
ok('hooked 心跳', inj.includes("'hooked')"));
ok('search 心跳', inj.includes("'search')"));
// 版本可读：注入脚本 V 与 app 版本对齐标记
ok('脚本有版本标记', /var V='[0-9.]+'/.test(inj));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
