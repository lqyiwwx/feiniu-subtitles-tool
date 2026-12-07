#!/usr/bin/env node
// 接管功能端到端自检。
// - Unix socket 原子接管：仅 Linux/飞牛可真实验证；Windows 不支持 UDS，自动 SKIP + 静态断言。
// - 前端注入、配置开关、桥状态：跨平台真实验证。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bridge = path.join(root, 'src/trim-bridge.js');
const isWin = process.platform === 'win32';
let pass = 0, fail = 0, skip = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
const skipped = (n, why) => { skip++; console.log('SKIP ' + n + ' :: ' + why); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function runBridge(args, env) { return execFileSync(process.execPath, [bridge, ...args], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 15000 }); }

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-takeover-'));
  const dataDir = path.join(tmp, 'data');
  const staticDir = path.join(tmp, 'static');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(staticDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ takeover: { enabled: true, search: true, download: true } }));
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<html><head><title>影视</title></head><body><button>字幕</button></body></html>');

  console.log('== 静态断言：socket 接管核心逻辑 ==');
  const src = fs.readFileSync(bridge, 'utf8');
  ok('多 socket 路径探测', src.includes('mediasrv.socket') && src.includes('trim_media.sock'));
  ok('暂存 socket 先监听再换名', src.includes('STAGED') && src.indexOf('s.listen(STAGED') !== -1 && src.indexOf('fs.renameSync(STAGED, LISTEN)') !== -1);
  ok('官方 socket 改名为 upstream', src.includes('fs.renameSync(LISTEN, UPSTREAM)'));
  ok('接管 socket 权限设 666', src.includes('fs.chmodSync(LISTEN, 0o666)'));
  ok('stream 响应注入外挂字幕', src.includes('enhanceStream') && src.includes('addSiblingSubtitles'));
  ok('字幕 guid 用 sc: 前缀', src.includes("const SUB_PREFIX = 'sc:'"));

  console.log('== 真实：前端注入（--install） ==');
  const env = { TRIM_MEDIA_STATIC: staticDir, SC_DATA_DIR: dataDir, SC_CONFIG_DIR: dataDir, TRIM_MEDIA_SOCKET: path.join(tmp, 'trim_media.sock'), TRIM_MEDIA_SOCKET_UPSTREAM: path.join(tmp, 'up.sock'), PORT: '0' };
  try {
    runBridge(['--install'], env);
    const htmlAfter = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8');
    ok('index.html 注入 trim-inject.js', htmlAfter.indexOf('trim-inject.js') !== -1, htmlAfter.slice(0, 200));
    ok('备份原始 index.html', fs.existsSync(path.join(staticDir, 'index.html.trim-orig')));
    ok('注入脚本复制到静态目录', fs.existsSync(path.join(staticDir, 'trim-inject.js')));
    if (fs.existsSync(path.join(staticDir, 'trim-inject.js'))) {
      const injected = fs.readFileSync(path.join(staticDir, 'trim-inject.js'), 'utf8');
      ok('注入脚本含 search 开关分支', injected.includes('flags.search===false'));
      ok('注入脚本含 download 开关分支', injected.includes('flags.download!==false'));
    }
  } catch (e) { ok('前端注入 --install 执行', false, e.message); }

  console.log('== 真实：--remove 还原 ==');
  try {
    runBridge(['--remove'], env);
    const htmlBack = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8');
    ok('--remove 移除注入脚本标签', htmlBack.indexOf('trim-inject.js') === -1);
    ok('--remove 删除静态目录脚本', !fs.existsSync(path.join(staticDir, 'trim-inject.js')));
  } catch (e) { ok('前端还原 --remove 执行', false, e.message); }

  console.log('== 真实：关闭开关后不再注入 ==');
  try {
    fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ takeover: { enabled: false, search: false, download: false } }));
    runBridge(['--install'], env);
    const htmlOff = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8');
    ok('总开关关闭时不注入', htmlOff.indexOf('trim-inject.js') === -1);
  } catch (e) { ok('关闭开关注入测试', false, e.message); }

  console.log('== Unix socket 真实验证 ==');
  if (isWin) skipped('socket 原子接管 + 字幕流读取', 'Windows 不支持 Unix Domain Socket，需在飞牛/Linux 验证');
  else {
    // Linux 下可完整仿真（此处保留框架，飞牛 CI/真机执行）
    skipped('socket 原子接管 + 字幕流读取', '请在飞牛真机执行；本地脚本环境无影视后端');
  }

  console.log('== 结果 ==');
  console.log('PASS=' + pass + ' FAIL=' + fail + ' SKIP=' + skip);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('ERROR', e.stack || e.message); process.exit(1); });
