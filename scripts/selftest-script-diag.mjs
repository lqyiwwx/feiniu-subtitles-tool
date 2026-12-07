#!/usr/bin/env node
// 验证状态 API 的脚本同步诊断逻辑存在且正确。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srv = fs.readFileSync(path.join(root, 'src/server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
ok('读取影视实际脚本版本', srv.includes("scriptVersionLive") && srv.includes("trim-inject.js"));
ok('读取源脚本版本', srv.includes("scriptVersionSource") && srv.includes("public', 'trim-inject.js'"));
ok('计算心跳新鲜度', srv.includes("heartbeatAgeMs") && srv.includes("Date.parse(injectHeartbeat.at)"));
ok('新鲜度阈值 2 分钟', srv.includes('120000'));
ok('返回 scriptMeta', srv.includes('scriptMeta: scriptMeta'));
ok('面板显示脚本同步诊断', app.includes('脚本同步诊断') && app.includes('脚本是否同步'));
ok('面板显示心跳新鲜', app.includes('心跳新鲜'));
ok('面板显示影视错误', app.includes('影视里错误'));
const bridge = fs.readFileSync(path.join(root, 'src/trim-bridge.js'), 'utf8');
ok('脚本 hash cache-buster', bridge.includes("createHash('sha1').update(latest)") && bridge.includes('trim-inject.js?v='));
ok('hash 变化时强制重写 tag', bridge.includes('if (!hasCurrent || !curSame)'));
const inj = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
ok('自愈重载存在', inj.includes('self-heal reload') && inj.includes('trim-inject.js?force='));
ok('自愈防循环用 sessionStorage', inj.includes('rc_reloaded_') && inj.includes('sessionStorage.getItem'));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
