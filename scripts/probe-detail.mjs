#!/usr/bin/env node
import { spawn } from 'node:child_process';
import http from 'node:http';
const c = spawn(process.execPath, ['src/server.js'], { cwd: process.argv[2], env: { ...process.env, PORT: '8917' } });
function post(p, b) { return new Promise((res, rej) => { const d = JSON.stringify(b); const r = http.request({ hostname: '127.0.0.1', port: 8917, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, rr => { let x = ''; rr.on('data', d => x += d); rr.on('end', () => res(x)); }); r.on('error', rej); r.write(d); r.end(); }); }
let i = 0;
function go() {
  http.get('http://127.0.0.1:8917/api/health', async () => {
    const s = JSON.parse(await post('/api/search', { query: 'VAGU-236' }));
    console.log('COUNT', s.results.length);
    for (const row of s.results.slice(0, 4)) {
      const d = await post('/api/detail', { href: row.href });
      try { const j = JSON.parse(d); console.log('DETAIL', row.name, 'LANGS=', JSON.stringify((j.languages || []).map(l => l.name || l.label || l.lang || l.tag || l))); }
      catch (e) { console.log('ERR', d.slice(0, 100)); }
    }
    try { c.kill(); } catch (e) {}
    process.exit(0);
  }).on('error', () => { if (++i > 30) process.exit(1); setTimeout(go, 500); });
}
setTimeout(go, 1000);
