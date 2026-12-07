#!/usr/bin/env node
// 本地接管功能自检：配置开关、bridge 启停、搜索/下载 API 形状。
// 用法：node scripts/selftest-takeover.mjs [baseUrl]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || process.env.APP_URL || 'http://127.0.0.1:8797';
let pass = 0, fail = 0;
const has = (s, ...parts) => parts.every(p => s.includes(p));
function ok(name, cond, detail) { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (detail ? ' :: ' + detail : '')); } }
function read(p) { return fs.readFileSync(path.join(root, p), 'utf8'); }
function req(pathname, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const u = new URL(pathname, base);
    const data = opts.body ? JSON.stringify(opts.body) : null;
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: opts.method || 'GET', headers: Object.assign({}, data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) }, res => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let body = null; try { body = JSON.parse(text); } catch (e) {} resolve({ status: res.statusCode, body, text }); });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
console.log('== 静态检查 ==');
const configSrc = read('src/config.js');
ok('config 默认含 takeover 开关', has(configSrc, 'takeover:', 'enabled: true', 'search: true', 'download: true'));
const bridgeSrc = read('src/trim-bridge.js');
ok('bridge 读取 takeover 开关', has(bridgeSrc, 'takeoverFlags', 'loadConfig'));
ok('bridge 按开关启停接管', has(bridgeSrc, '!takeoverEnabled()', 'stopListener()', 'removeFrontendInjection()'));
ok('bridge 状态暴露 takeover', has(bridgeSrc, 'takeoverEnabled: takeoverEnabled()', 'takeover: takeoverFlags()'));
ok('bridge 打印状态含开关', has(bridgeSrc, 'takeoverEnabled: takeoverEnabled()'));
const html = read('public/index.html');
ok('设置页有接管开关卡片', has(html, 'id="card-takeover"'));
ok('设置页有总开关/搜索/下载', has(html, 'id="tk-enabled"', 'id="tk-search"', 'id="tk-download"', 'id="btn-save-takeover"'));
const appSrc = read('public/app.js');
ok('app 实现接管配置保存', has(appSrc, 'function saveTakeover', 'takeover: t', 'btn-save-takeover'));
const injectSrc = read('public/trim-inject.js');
ok('前端注入按开关处理搜索', has(injectSrc, 'flags.search===false'));
ok('前端注入按开关处理下载', has(injectSrc, 'flags.download!==false'));
console.log('== 在线检查 ==');
let online = false;
try { const h = await req('/api/health'); online = h.status === 200 && h.body && h.body.app === 'subtitlecat'; ok('应用健康接口', online, JSON.stringify(h)); }
catch (e) { ok('应用健康接口（未启动则跳过）', false, e.message); }
if (online) {
  try {
    const before = await req('/api/config');
    ok('配置接口返回 takeover', !!(before.body && before.body.takeover), JSON.stringify(before.body && before.body.takeover));
    const t = { enabled: true, search: true, download: true };
    const set = await req('/api/config', { method: 'POST', body: { takeover: t } });
    ok('保存接管开关', set.status === 200, JSON.stringify(set.body));
    const after = await req('/api/config');
    ok('接管开关已持久化', JSON.stringify(after.body.takeover) === JSON.stringify(t), JSON.stringify(after.body.takeover));
    await req('/api/config', { method: 'POST', body: { takeover: before.body.takeover || t } });
    const s = await req('/api/search', { method: 'POST', body: { query: 'JUQ-519' } });
    ok('搜索接口可用', s.status === 200 && Array.isArray(s.body.results), 'status=' + s.status + ' body=' + s.text.slice(0, 120));
    const href = s.body && s.body.results && s.body.results[0] && (s.body.results[0].href || s.body.results[0].url);
    ok('搜索结果含 href', !!href, href || '');
    const d = await req('/api/download', { method: 'POST', body: { href: '__selftest_invalid__', dir: path.join(root, 'data'), base: '__selftest__' } });
    ok('下载接口有响应且非 404', d.status !== 404, 'status=' + d.status + ' body=' + d.text.slice(0, 120));
  } catch (e) { ok('在线检查执行', false, e.message); }
} else { console.log('SKIP 在线检查：本地应用未启动'); }
console.log('== 结果 ==');
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
