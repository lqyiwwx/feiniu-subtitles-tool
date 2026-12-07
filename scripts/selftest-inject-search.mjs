#!/usr/bin/env node
// vm 端到端：模拟飞牛影视页面，验证注入脚本搜索链路；DOM 的 innerHTML setter 会清空 children。
import fs from 'node:fs';
import vm from 'node:vm';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
const BASE = process.env.TEST_BASE || 'http://127.0.0.1:8915';
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function mk(tag) {
  const e = {
    tagName: tag, _className: '', textContent: '', _innerHTML: '', value: '', placeholder: '',
    style: { cssText: '' }, dataset: {}, children: [], _h: {},
    get className() { return this._className; }, set className(v) { this._className = v; },
    get innerHTML() { return this._innerHTML; }, set innerHTML(v) { this._innerHTML = v; if (v === '') this.children = []; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(ev, fn) { this._h[ev] = fn; },
    remove() {}, setAttribute() {}, getAttribute() { return null; },
    querySelector(sel) { return findIn(this, sel); }, querySelectorAll() { return []; }
  };
  function findIn(node, sel) {
    for (const c of node.children || []) {
      if (('.' + (c.className || '')) === sel) return c;
      const r = findIn(c, sel); if (r) return r;
    }
    return null;
  }
  return e;
}
async function backend(p, body) {
  return new Promise((res, rej) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ hostname: new URL(BASE).hostname, port: new URL(BASE).port, path: p, method: 'POST', headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {} }, r => {
      let b = ''; r.on('data', d => b += d); r.on('end', () => res({ status: r.statusCode, text: b }));
    });
    req.on('error', rej); if (data) req.write(data); req.end();
  });
}
async function main() {
  const intervals = [];
  const subtitleBtn = mk('button'); subtitleBtn.textContent = '字幕';
  const doc = { readyState: 'complete', _byId: {}, getElementById(id) { return this._byId[id] || null; }, createElement: mk, querySelector() { return null; }, querySelectorAll(sel) { return /button|span|a/.test(sel) ? [subtitleBtn] : []; }, addEventListener() {}, head: mk('head'), body: mk('body') };
  const logs = [], fetchCalls = [], searchResponses = [], heartbeats = [];
  function fakeFetch(url, opts) {
    const s = String(url); fetchCalls.push(s);
    if (s.indexOf('/heartbeat') !== -1) { heartbeats.push(opts && opts.body ? JSON.parse(opts.body) : {}); return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{}') }); }
    if (s.indexOf('/status') !== -1) return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ takeover: { enabled: true, search: true, download: true } })) });
    if (s.indexOf('/last') !== -1) return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ ok: true, media: { path: '/vol1/影视/VAGU-236-破解-C.mp4', dir: '/vol1/影视', base: 'VAGU-236-破解-C', name: 'VAGU-236-破解-C.mp4', at: new Date().toISOString() } })) });
    if (s.indexOf('/app/api/search') !== -1) {
      const body = opts && opts.body ? JSON.parse(opts.body) : {};
      logs.push('SEARCH_BODY ' + JSON.stringify(body));
      return backend('/api/search', body).then(r => { searchResponses.push(r.text); logs.push('SEARCH_RESP ' + r.text.slice(0, 150)); return { ok: true, status: r.status, text: () => Promise.resolve(r.text) }; });
    }
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{}') });
  }
  const ctx = { console: { log: (...a) => logs.push(a.join(' ')) }, document: doc, window: { open() {} }, fetch: fakeFetch, setInterval: fn => { intervals.push(fn); return intervals.length; }, setTimeout, clearTimeout, clearInterval() {}, Date, Math, JSON, String, Number, Array, Object, parseInt, URL, Error };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'trim-inject.js' });
  await sleep(300);
  intervals.forEach((f, i) => { try { f(); } catch (e) { console.log('INT_ERR', i, e.message); } });
  await sleep(300);
  ok('字幕按钮已挂钩', subtitleBtn.__rcHooked === true);
  if (subtitleBtn._h.click) subtitleBtn._h.click({ preventDefault() {}, stopImmediatePropagation() {} });
  await sleep(9000);
  const modal = doc.body.children.find(c => c.className === 'rc-mask');
  ok('弹出搜索框', !!modal);
  let list = null;
  if (modal) { const walk = n => { for (const c of n.children || []) { if (c.className === 'rc-list') list = c; walk(c); } }; walk(modal); }
  ok('找到结果列表容器', !!list);
  if (list) {
    const items = (list.children || []).filter(c => c.className === 'rc-item');
    ok('渲染出字幕结果条目', items.length > 0, 'items=' + items.length);
    ok('结果文案非「无结果」', !(list.children || []).some(c => (c.textContent || '').includes('无结果')));
  }
  ok('boot 阶段心跳', heartbeats.some(h => h.phase === 'boot'), JSON.stringify(heartbeats.map(h => h.phase)));
  ok('hooked 阶段心跳', heartbeats.some(h => h.phase === 'hooked'));
  ok('search 阶段心跳', heartbeats.some(h => h.phase === 'search' && h.count > 0), JSON.stringify(heartbeats.filter(h => h.phase === 'search')));
  console.log('HEARTBEATS', JSON.stringify(heartbeats));
  console.log('SEARCH BODY:', logs.find(l => l.startsWith('SEARCH_BODY')) || 'none');
  console.log('SEARCH RESP:', searchResponses[0] ? searchResponses[0].slice(0, 400) : 'none');
  console.log('PASS=' + pass + ' FAIL=' + fail);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('ERROR', e.stack || e.message); process.exit(1); });
