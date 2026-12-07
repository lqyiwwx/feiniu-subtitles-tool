#!/usr/bin/env node
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const mod = await import('file://' + path.join(root, '..', 'src/subtitlecat.js').replace(/\\/g, '/'));
const c = spawn(process.execPath, ['src/server.js'], { cwd: process.argv[2], env: { ...process.env, PORT: '8921' } });
function post(p, b) { return new Promise((res, rej) => { const d = JSON.stringify(b); const r = http.request({ hostname: '127.0.0.1', port: 8921, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } }, rr => { let x = ''; rr.on('data', d => x += d); rr.on('end', () => res(x)); }); r.on('error', rej); r.write(d); r.end(); }); }
let i = 0;
function go() {
  http.get('http://127.0.0.1:8921/api/health', async () => {
    for (const q of ['RCT-858', 'RCT858']) {
      const s = JSON.parse(await post('/api/search', { query: q }));
      console.log('QUERY', q, 'count', s.results.length, 'errors', JSON.stringify(s.errors));
      for (const row of s.results.slice(0, 3)) {
        const d = await post('/api/detail', { href: row.href });
        try {
          const j = JSON.parse(d);
          const picked = mod.pickChinese(j.languages || []);
          console.log('  DETAIL', row.name, 'langTypes=', (j.languages||[]).slice(0,6).map(l => typeof l === 'string' ? l : (l.tag||'?')).join(','), 'picked=', JSON.stringify(picked && (picked.tag||picked)), 'pickedUrl=', picked && picked.url ? 'yes' : 'NO');
        } catch (e) { console.log('  DETAIL_ERR', row.name, d.slice(0, 80)); }
      }
    }
    try { c.kill(); } catch (e) {}
    process.exit(0);
  }).on('error', () => { if (++i > 30) process.exit(1); setTimeout(go, 500); });
}
setTimeout(go, 1000);
