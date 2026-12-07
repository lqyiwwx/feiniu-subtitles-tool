#!/usr/bin/env node
// 真实 socket 端到端测试：用 Windows named pipe 模拟 Unix socket，验证 trim-bridge 的原子接管全链路。
// Linux 上可直接用文件路径替换 pipe 名（同一套 Node socketPath API）。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const tag = Date.now().toString(36);
const LISTEN = isWin ? '\\\\.\\pipe\\sc-listen-' + tag : path.join(os.tmpdir(), 'sc-listen-' + tag + '.sock');
const UPSTREAM = isWin ? '\\\\.\\pipe\\sc-up-' + tag : path.join(os.tmpdir(), 'sc-up-' + tag + '.sock');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-sock-'));
const staticDir = path.join(dataDir, 'static');
fs.mkdirSync(staticDir, { recursive: true });
fs.writeFileSync(path.join(staticDir, 'index.html'), '<html><head></head><body>media</body></html>');
fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ takeover: { enabled: true, search: true, download: true } }));
// 准备一部影片 + 同名字幕
const movieDir = path.join(dataDir, 'media');
fs.mkdirSync(movieDir, { recursive: true });
fs.writeFileSync(path.join(movieDir, 'RCT-858.mkv'), 'fake video');
fs.writeFileSync(path.join(movieDir, 'RCT-858.zh.srt'), '1\n00:00:01,000 --> 00:00:02,000\n真实socket测试中文\n');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function req(sockPath, urlPath) { return new Promise((res, rej) => { const r = http.request({ socketPath: sockPath, path: urlPath, method: 'GET', agent: false, headers: { host: 'localhost' } }, rr => { let b = ''; rr.on('data', d => b += d); rr.on('end', () => res({ status: rr.statusCode, text: b })); }); r.on('error', rej); r.end(); }); }

async function main() {
  console.log('== 启动官方影视后端（监听 LISTEN socket） ==');
  const official = http.createServer((q, r) => {
    if (q.url.indexOf('/api/v1/stream') !== -1) {
      r.writeHead(200, { 'content-type': 'application/json' });
      r.end(JSON.stringify({ data: { files: [{ path: path.join(movieDir, 'RCT-858.mkv'), file_name: 'RCT-858.mkv' }], video_streams: [{ title: 'Movie' }], subtitle_streams: [] } }));
    } else if (q.url.indexOf('/health') === 0) { r.writeHead(200); r.end('official'); }
    else { r.writeHead(404); r.end('nf'); }
  });
  await new Promise((resolve, reject) => { official.once('error', reject); official.listen(LISTEN, resolve); });
  // 确认官方在 LISTEN 上工作
  const before = await req(LISTEN, '/health');
  ok('官方 socket 初始可用', before.text === 'official', before.text);

  console.log('== 启动 trim-bridge --run ==');
  const child = spawn(process.execPath, ['src/trim-bridge.js', '--run'], {
    cwd: root,
    env: { ...process.env, TRIM_MEDIA_SOCKET: LISTEN, TRIM_MEDIA_SOCKET_UPSTREAM: UPSTREAM, TRIM_MEDIA_STATIC: staticDir, SC_DATA_DIR: dataDir, SC_CONFIG_DIR: dataDir, PORT: '0' }
  });
  let log = '';
  child.stdout.on('data', d => log += d.toString());
  child.stderr.on('data', d => log += d.toString());
  try {
    await sleep(3000);
    console.log('== 验证 socket 原子接管 ==');
    // 诊断：打印接管后各路径的 inode 与响应
    try { console.log('DIAG_INODES', 'LISTEN=' + fs.statSync(LISTEN).ino, 'UPSTREAM=' + (fs.existsSync(UPSTREAM) ? fs.statSync(UPSTREAM).ino : 'none')); } catch (e) { console.log('DIAG_INODE_ERR', e.message); }
    try { const h1 = await req(LISTEN, '/health'); console.log('DIAG_LISTEN_HEALTH', h1.status, h1.text.slice(0,40)); } catch (e) { console.log('DIAG_LISTEN_HEALTH_ERR', e.message); }
    try { const h2 = await req(UPSTREAM, '/health'); console.log('DIAG_UP_HEALTH', h2.status, h2.text.slice(0,40)); } catch (e) { console.log('DIAG_UP_HEALTH_ERR', e.message); }
    try { const h3 = await req(LISTEN, '/v/static/trim-inject.js'); console.log('DIAG_STATIC', h3.status, h3.text.slice(0,60)); } catch (e) { console.log('DIAG_STATIC_ERR', e.message); }
    // 用桥特有路由判断接管：/health 会被桥透明转发给官方（正确行为），不能用它判断
    let through = null;
    try { through = await req(LISTEN, '/v/__subtitlecat/status'); } catch (e) { through = { status: 0, text: 'ERR ' + e.message }; }
    let bsj = {}; try { bsj = JSON.parse(through.text); } catch (e) {}
    ok('socket 已被桥接管', !!bsj.version && bsj.takeoverActive === true, 'status=' + through.status + ' body=' + through.text.slice(0, 120));
    // 上游 socket 存在（官方被改名）
    if (!isWin) ok('官方 socket 改名为 upstream', fs.existsSync(UPSTREAM));
    // 桥状态
    const st = await req(LISTEN, '/v/__subtitlecat/status');
    let sj = {}; try { sj = JSON.parse(st.text); } catch (e) {}
    ok('桥状态 takeoverActive', sj.takeoverActive === true, st.text.slice(0, 200));

    console.log('== 验证 stream 字幕注入（经被接管的 socket） ==');
    const sr = await req(LISTEN, '/v/api/v1/stream?id=1');
    console.log('DIAG_STREAM', sr.status, sr.text.slice(0, 200));
    let injected = false, guid = '';
    try { const j = JSON.parse(sr.text); const ss = (j.data && j.data.subtitle_streams) || []; injected = ss.some(s => s.is_external === 1 && String(s.guid).indexOf('sc:') === 0); guid = (ss.find(s => String(s.guid).indexOf('sc:') === 0) || {}).guid || ''; } catch (e) {}
    ok('stream 经桥注入外挂字幕', injected, sr.text.slice(0, 250));
    if (guid) {
      const dl = await req(LISTEN, '/v/api/v1/subtitle/dl/' + encodeURIComponent(guid));
      ok('字幕内容经桥可取回', dl.status === 200 && dl.text.includes('真实socket测试中文'), 'status=' + dl.status + ' body=' + dl.text.slice(0, 80));
    }
    console.log('== 验证心跳写入 ==');
    // 用 http POST 到心跳端点
    const hb = await new Promise((res, rej) => { const d = JSON.stringify({ phase: 'search', query: 'RCT-858', count: 7, zhCount: 7 }); const r = http.request({ socketPath: LISTEN, path: '/v/__subtitlecat/heartbeat', method: 'POST', agent: false, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, rr => { let b=''; rr.on('data',x=>b+=x); rr.on('end',()=>res({status:rr.statusCode,text:b})); }); r.on('error',rej); r.write(d); r.end(); });
    ok('心跳 POST 经桥写入', hb.status === 200, 'status=' + hb.status);
    ok('心跳文件存在', fs.existsSync(path.join(dataDir, 'inject-heartbeat.json')));

    console.log('BRIDGE_LOG_TAIL', log.split('\n').slice(-5).join(' | '));
  } finally {
    child.kill('SIGTERM');
    await sleep(2000);
    try { official.close(); } catch (e) {}
  }
  console.log('== 结果 ==');
  console.log('PASS=' + pass + ' FAIL=' + fail);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('ERROR', e.stack || e.message); process.exit(1); });
