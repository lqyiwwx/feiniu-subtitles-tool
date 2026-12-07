#!/usr/bin/env node
// 桥行为仿真测试：用 vm 加载 trim-bridge.js，mock http/fs，直接调用内部路由函数验证真实行为。
// Windows 无 unix socket，故用内存 mock，但验证的是源码里真实的路由分发逻辑。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let src = fs.readFileSync(path.join(root, 'src/trim-bridge.js'), 'utf8');
// 去掉 ESM import 与末尾命令分发，改为注入 mock
src = src.split('\n').filter(l => !/^import\s/.test(l)).join('\n');
src = src.replace(/fileURLToPath\(import\.meta\.url\)/g, "'/app/server/src/trim-bridge.js'");
src = src.slice(0, src.indexOf('const cmd = process.argv[2]'));
src += '\nglobalThis.__b = { handleRequest, handleBridge, serveSubtitle, proxyApp, proxyStream, ensureFrontendInjection, printStatus, enhanceStream, addSiblingSubtitles, scriptSource, findMediaStatic };';
src += '\nglobalThis.__c = { APP_VERSION, LISTEN, UPSTREAM, HEARTBEAT_FILE, INDEX_FILE, LAST_FILE, SUB_PREFIX, APP_PORT, STATE_DIR };';

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };

// ---- 内存 FS mock ----
const mem = new Map();
function norm(p) { return String(p).replace(/\\/g, '/'); }
const fsMock = {
  existsSync: p => mem.has(norm(p)),
  statSync: p => { if (!mem.has(norm(p))) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); const v = mem.get(norm(p)); return { ino: v.ino || 1, mode: v.mode || 0o666, uid: 0, gid: 0, isFile: () => v.file !== false, isDirectory: () => v.file === false }; },
  readFileSync: (p, enc) => { const k = norm(p); if (!mem.has(k)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); const d = mem.get(k).data || ''; return enc === 'utf8' ? d : Buffer.from(d); },
  writeFileSync: (p, d) => { mem.set(norm(p), { data: String(d), mode: 0o644, ino: Date.now() }); },
  appendFileSync: (p, d) => { const k = norm(p); mem.set(k, { data: (mem.get(k)?.data || '') + String(d) }); },
  readdirSync: p => { const pre = norm(p).replace(/\/$/, '') + '/'; const out = []; for (const k of mem.keys()) if (k.startsWith(pre) && k.slice(pre.length).indexOf('/') === -1) out.push(k.slice(pre.length)); return out; },
  mkdirSync: () => {}, copyFileSync: (a, b) => { mem.set(norm(b), { ...(mem.get(norm(a)) || {}) }); },
  unlinkSync: p => { mem.delete(norm(p)); }, renameSync: (a, b) => { mem.set(norm(b), mem.get(norm(a)) || {}); mem.delete(norm(a)); },
  chmodSync: () => {}, chownSync: () => {}
};
// ---- http mock ----
const httpCalls = [];
let upstreamHandler = (opts) => ({ statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ok: true }) });
function makePres(opts) {
  const r = upstreamHandler(opts);
  const pres = { statusCode: r.statusCode, headers: r.headers || {}, _ev: {}, on(ev, fn) { (this._ev[ev] = this._ev[ev] || []).push(fn); }, pipe(dest) { dest.end(r.body || ''); }, _body: r.body || '' };
  return pres;
}
const httpMock = {
  request(opts, cb) {
    httpCalls.push(opts);
    const pres = makePres(opts);
    const preq = {
      _ev: {}, _body: '',
      on(ev, fn) { (this._ev[ev] = this._ev[ev] || []).push(fn); return this; },
      write(d) { this._body += d; },
      end() { if (cb) cb(pres); const fire = () => { (pres._ev.data || []).forEach(f => f(Buffer.from(pres._body))); (pres._ev.end || []).forEach(f => f()); }; this._fire = fire; setTimeout(fire, 0); }
    };
    const fire = () => { (pres._ev.data || []).forEach(f => f(Buffer.from(pres._body))); (pres._ev.end || []).forEach(f => f()); };
    preq.pipe = () => { setTimeout(fire, 0); return preq; };
    return preq;
  }
};
const netMock = { connect: () => ({ on() {}, write() {}, pipe() {} }) };
function makeRes() { return { statusCode: 0, headers: null, body: null, writeHead(c, h) { this.statusCode = c; this.headers = h; }, end(b) { this.body = b && b.toString ? b.toString() : String(b || ''); this._done = true; }, setHeader() {} }; }
function makeReq(method, url, body) { const r = { url, method, headers: { host: 'localhost' }, _ev: {}, _body: body || '', on(ev, fn) { (this._ev[ev] = this._ev[ev] || []).push(fn); return this; }, pipe() {}, resume() {} }; setTimeout(() => { (r._ev.data || []).forEach(f => f(Buffer.from(r._body))); (r._ev.end || []).forEach(f => f()); }, 0); return r; }

// ---- 运行桥源码 ----
const ctx = {
  console: { log() {} }, process: { env: { SC_DATA_DIR: '/data', TRIM_MEDIA_SOCKET: '/var/run/trim_media.sock', TRIM_MEDIA_SOCKET_UPSTREAM: '/var/run/up.sock', PORT: '8797' }, argv: ['node', 'bridge', '--test'], cwd: () => '/app/server' },
  Buffer, Date, Math, JSON, String, Number, Array, Object, RegExp, Error, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  URL, encodeURIComponent, decodeURIComponent, parseInt, isNaN,
  require: () => ({})
};
mem.set('/app/server/package.json', { data: '{"version":"1.3.4"}' });
ctx.__dirname = '/app/server/src';
ctx.http = httpMock; ctx.net = netMock; ctx.fs = fsMock; ctx.path = path.posix; ctx.crypto = (await import('node:crypto')).default;
ctx.loadConfig = () => ({ takeover: { enabled: true, search: true, download: true }, proxy: {} });
ctx.baseOf = n => String(n).replace(/\.[^.]+$/, ''); ctx.extOf = n => (String(n).match(/\.[^.]+$/) || [''])[0]; ctx.isSubtitle = () => false; ctx.detectSubtitleLang = () => 'zh';
vm.createContext(ctx);
try { vm.runInContext(src, ctx, { filename: 'trim-bridge.js' }); console.log('LOAD_OK'); }
catch (e) { console.log('LOAD_ERR', e.stack || e.message); process.exit(1); }
const B = ctx.__b, C = ctx.__c;
console.log('CONSTS', JSON.stringify({ APP_VERSION: C.APP_VERSION, HEARTBEAT_FILE: C.HEARTBEAT_FILE, APP_PORT: C.APP_PORT }));

// ---- 场景1：静态脚本托管 + 动态版本注入 ----
{
  const injectSrc = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
  mem.set('/app/server/public/trim-inject.js', { data: injectSrc });
  mem.set('/app/public/trim-inject.js', { data: injectSrc });
  console.log('STATIC_ROUTE_IN_SRC', src.includes('/v/static/trim-inject.js'), /^\/v\/static\/trim-inject\.js(?:\?|$)/.test('/v/static/trim-inject.js?v=1.3.4'));
  console.log('SCRIPT_SOURCE_ACTUAL', B.scriptSource());
  console.log('SCRIPT_CANDIDATES', ['/app/server/public/trim-inject.js','/app/public/trim-inject.js'].filter(p=>mem.has(p)));
  console.log('MEM_KEYS', [...mem.keys()].filter(k=>k.includes('trim-inject')));
  const res = makeRes();
  B.handleRequest(makeReq('GET', '/v/static/trim-inject.js?v=1.3.4'), res);
  ok('静态脚本返回 200', res.statusCode === 200, 'status=' + res.statusCode);
  ok('静态脚本 content-type 为 JS', !!(res.headers && /javascript/.test(res.headers['content-type'] || '')), JSON.stringify(res.headers));
  ok('脚本注入真实版本', res.body && res.body.includes("var V='" + C.APP_VERSION + "'"), res.body ? res.body.slice(0, 60) : 'empty');
  ok('静态脚本 no-store', res.headers && res.headers['cache-control'] === 'no-store');
}

// ---- 场景2：心跳 POST 写入文件 ----
{
  const hb = { phase: 'search', query: 'RCT-858', count: 7, zhCount: 7, scriptVer: '1.3.4' };
  const res = makeRes();
  B.handleRequest(makeReq('POST', '/v/__subtitlecat/heartbeat', JSON.stringify(hb)), res);
  await new Promise(r => setTimeout(r, 20));
  const saved = mem.has(C.HEARTBEAT_FILE) ? JSON.parse(mem.get(C.HEARTBEAT_FILE).data) : null;
  ok('心跳 POST 写入文件', !!saved, 'file=' + C.HEARTBEAT_FILE);
  ok('心跳内容正确', saved && saved.query === 'RCT-858' && saved.count === 7 && saved.phase === 'search', JSON.stringify(saved));
  // GET 读取
  const res2 = makeRes();
  B.handleRequest(makeReq('GET', '/v/__subtitlecat/heartbeat'), res2);
  const got = JSON.parse(res2.body || '{}');
  ok('心跳 GET 可读回', got.heartbeat && got.heartbeat.query === 'RCT-858', res2.body ? res2.body.slice(0, 120) : 'empty');
}

// ---- 场景3：状态端点 ----
{
  const res = makeRes();
  B.handleRequest(makeReq('GET', '/v/__subtitlecat/status'), res);
  const st = JSON.parse(res.body || '{}');
  ok('状态含 version', !!st.version, JSON.stringify(st).slice(0, 100));
  ok('状态含 takeover 开关', st.takeover && st.takeover.enabled === true);
}

// ---- 场景4：搜索代理路径 ----
{
  httpCalls.length = 0;
  upstreamHandler = () => ({ statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: ['RCT-858'], results: [{ name: 'rct 858', href: 'subs/1/x.html' }] }) });
  const res = makeRes();
  B.handleRequest(makeReq('POST', '/v/__subtitlecat/app/api/search', JSON.stringify({ query: 'RCT-858' })), res);
  await new Promise(r => setTimeout(r, 20));
  const appCall = httpCalls.find(c => c.host === '127.0.0.1' && c.port === C.APP_PORT);
  ok('搜索走应用代理', !!appCall, JSON.stringify(httpCalls.map(c => ({ host: c.host, port: c.port, path: c.path }))));
  ok('代理路径剥掉 /app 后为 /api/search', appCall && appCall.path === '/api/search', appCall && appCall.path);
}

// ---- 场景5：字幕流注入 ----
{
  // 准备字幕索引 + 字幕文件
  const fp = '/vol1/movie/RCT-858.zh.srt';
  mem.set(fp, { data: '1\n00:00:01,000 --> 00:00:02,000\n中文测试\n' });
  // readdirSync mock 需返回目录内文件名
  fsMock.readdirSync = p => (norm(p) === '/vol1/movie') ? ['RCT-858.zh.srt'] : [];
  upstreamHandler = () => ({ statusCode: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: { files: [{ path: '/vol1/movie/RCT-858.mkv', file_name: 'RCT-858.mkv' }], video_streams: [{ title: 'Movie' }], subtitle_streams: [] } }) });
  // 直接测 enhanceStream 逻辑（隔离 mock 的 http 链路）
  const directJson = { data: { files: [{ path: '/vol1/movie/RCT-858.mkv', file_name: 'RCT-858.mkv' }], video_streams: [{}], subtitle_streams: [] } };
  const directOk = B.enhanceStream(directJson);
  console.log('DIRECT_ENHANCE', directOk, JSON.stringify(directJson.data.subtitle_streams).slice(0, 200));
  // 直接验证 enhanceStream 的注入结果（http mock 链路不作为被测对象）
  const streams = directJson.data.subtitle_streams || [];
  const ext = streams.find(s => s.is_external === 1 && String(s.guid).indexOf('sc:') === 0);
  ok('stream 注入外挂字幕流', !!ext && ext.language === 'chi' && /简体中文/.test(ext.title), JSON.stringify(ext));
  ok('字幕流 guid 用 sc: 前缀', !!ext && ext.guid.indexOf('sc:') === 0, ext && ext.guid);
  ok('字幕流含 subtitle_link', !!ext && String(ext.subtitle_link).indexOf('/v/api/v1/subtitle/dl/') === 0, ext && ext.subtitle_link);
  // 直接验证 serveSubtitle 能按 guid 读回字幕文本
  if (ext) {
    const res2 = makeRes();
    B.serveSubtitle(makeReq('GET', '/v/api/v1/subtitle/dl/' + encodeURIComponent(ext.guid)), res2, ext.guid);
    ok('字幕内容可读', res2.statusCode === 200 && res2.body.includes('中文测试'), 'status=' + res2.statusCode + ' body=' + String(res2.body).slice(0, 60));
  }
}


// ---- 场景6：前端注入 hash 随脚本内容变化而更新 ----
{
  // 准备影视静态目录和源脚本
  const staticDir = '/usr/local/apps/@appcenter/trim.media/static';
  mem.set(staticDir + '/index.html', { data: '<html><head></head><body>media</body></html>' });
  mem.set('/app/server/public/trim-inject.js', { data: "// v1 content\nvar V='1.0.9';" });
  const r1 = B.ensureFrontendInjection();
  const html1 = mem.get(staticDir + '/index.html').data;
  const m1 = html1.match(/trim-inject\.js\?v=([a-f0-9]+)/);
  ok('首次注入成功', r1 === true, 'ret=' + r1);
  ok('首次注入带 hash tag', !!m1, html1.slice(0, 160));
  // 改变源脚本内容，再次注入
  mem.set('/app/server/public/trim-inject.js', { data: "// v2 content changed\nvar V='1.0.9';function extra(){}" });
  const r2 = B.ensureFrontendInjection();
  const html2 = mem.get(staticDir + '/index.html').data;
  const m2 = html2.match(/trim-inject\.js\?v=([a-f0-9]+)/);
  ok('内容变化后再次注入成功', r2 === true);
  ok('hash 随内容变化', !!m1 && !!m2 && m1[1] !== m2[1], 'h1=' + (m1&&m1[1]) + ' h2=' + (m2&&m2[1]));
  ok('静态脚本同步为最新内容', mem.get(staticDir + '/trim-inject.js').data.includes('function extra'));
}

console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
