#!/usr/bin/env node
// 校验飞牛影视签名器与字幕源服务实现
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
const { fnosAuthx, fnosHeaders } = await import(pathToFileURL(path.join(root, 'src/fnos-auth.js')).href);
ok('authx 格式', /^nonce=\d{6}&timestamp=\d{13}&sign=[0-9a-f]{32}$/.test(fnosAuthx('/v/api/v1/sys/version', '')));
ok('同参数签名稳定可复算', (() => {
  const a = fnosAuthx('/v/api/v1/sys/version', '');
  const m = a.match(/nonce=(\d{6})&timestamp=(\d{13})&sign=([0-9a-f]{32})/);
  if (!m) return false;
  const expect = crypto.createHash('md5').update(['NDzZTVxnRKP8Z0jXg1VAMonaG8akvh', '/v/api/v1/sys/version', m[1], m[2], crypto.createHash('md5').update('').digest('hex'), '16CCEB3D-AB42-077D-36A1-F355324E4237'].join('_')).digest('hex');
  return expect === m[3];
})());
ok('路径自动补 /v', (() => {
  const a = fnosAuthx('/api/v1/sys/version', '');
  const m = a.match(/nonce=(\d{6})&timestamp=(\d{13})&sign=([0-9a-f]{32})/);
  const expect = crypto.createHash('md5').update(['NDzZTVxnRKP8Z0jXg1VAMonaG8akvh', '/v/api/v1/sys/version', m[1], m[2], crypto.createHash('md5').update('').digest('hex'), '16CCEB3D-AB42-077D-36A1-F355324E4237'].join('_')).digest('hex');
  return expect === m[3];
})());
ok('headers 含 authx', !!fnosHeaders('/v/api/v1/sys/version', '').authx);
const ss = fs.readFileSync(path.join(root, 'src/subtitle-source.js'), 'utf8');
ok('接受多种查询参数名', ['keyword', 'title', 'name', 'query', 'file_name', 'content_hash'].every(k => ss.includes("'" + k + "'")));
ok('响应含多种别名字段', ['subtitles', 'list', 'results', 'items'].every(k => ss.includes(k + ':')));
ok('条目含guid/sid等别名', ['guid:', 'sid:', 'trim_id:', 'file_name:', 'download_url:'].every(k => ss.includes(k)));
ok('server 挂载字幕源端点', fs.readFileSync(path.join(root, 'src/server.js'), 'utf8').includes('/subtitle/v1/search'));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
