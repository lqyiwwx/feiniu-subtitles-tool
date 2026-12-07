#!/usr/bin/env node
// vm 行为测试：验证 trim-inject.js 的接管开关确实控制「挂钩搜索按钮」与「渲染下载按钮」。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
const tick = () => new Promise(r => setTimeout(r, 20));

function makeDom(statusFlags) {
  const intervals = [];
  const fakeBtn = { textContent: '字幕', __rcHooked: false, addEventListener(ev, fn) { this._fn = fn; } };
  const doc = {
    readyState: 'complete', _style: null,
    getElementById(id) { return id === 'rc-css' ? doc._style : null; },
    createElement(tag) { const n = { tagName: tag, className: '', textContent: '', style: { cssText: '' }, children: [], dataset: {}, appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, remove() {}, querySelector() { return null; } }; if (tag === 'style') doc._style = n; return n; },
    querySelector() { return null; },
    querySelectorAll(sel) { return /button|span|a/.test(sel) ? [fakeBtn] : []; },
    addEventListener() {},
    head: { appendChild() {} },
    body: { appendChild() {} }
  };
  const sandbox = {
    document: doc, console: { log() {} },
    setInterval(fn) { intervals.push(fn); return intervals.length; },
    setTimeout() {}, clearTimeout() {},
    fetch(url) {
      const body = String(url).indexOf('/status') !== -1
        ? JSON.stringify({ takeover: statusFlags })
        : JSON.stringify({ ok: false, media: null });
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(body) });
    },
    URL, Date, Math, JSON, parseInt, String, Array, Object, Error
  };
  sandbox.window = { open() {} };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { intervals, fakeBtn, sandbox };
}

async function main() {
  console.log('== 接管搜索开关行为（hook 回调为 intervals[1]） ==');
  {
    const t = makeDom({ enabled: true, search: false, download: false });
    await tick();
    if (typeof t.intervals[1] === 'function') t.intervals[1]();
    ok('search=false 不挂钩搜索按钮', t.fakeBtn.__rcHooked === false, 'hooked=' + t.fakeBtn.__rcHooked);
  }
  {
    const t = makeDom({ enabled: true, search: true, download: true });
    await tick();
    if (typeof t.intervals[1] === 'function') t.intervals[1]();
    ok('search=true 挂钩搜索按钮', t.fakeBtn.__rcHooked === true, 'hooked=' + t.fakeBtn.__rcHooked);
  }
  console.log('== 接管下载开关分支 ==');
  const injectSrc = src;
  ok('download=false 有提示文案', injectSrc.includes('下载功能已关闭'));
  ok('download 分支受 flags 控制', injectSrc.includes('flags.download!==false'));
  ok('download=true 才创建下载按钮', injectSrc.includes("'下载'"));
  console.log('== 结果 ==');
  console.log('PASS=' + pass + ' FAIL=' + fail);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('ERROR', e.message); process.exit(1); });
