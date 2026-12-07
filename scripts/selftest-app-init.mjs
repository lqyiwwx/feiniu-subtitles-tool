#!/usr/bin/env node
// 回归守卫：确保 app.js 的关键初始化函数都存在，避免「检测中」卡死再次发生。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n); } };
['loadConfig','loadVersion','loadRoots','loadScanResult','fillScheduleFromCfg','fillTakeoverFromCfg','checkTakeover','saveTakeover','doSearch','api'].forEach(function (f) { ok('函数存在 ' + f, app.indexOf('function ' + f) !== -1); });
[['config','loadConfig'],['version','loadVersion'],['roots','loadRoots'],['scan','loadScanResult']].forEach(function (p) { ok('初始化调用 ' + p[1], app.indexOf("safe('" + p[0] + "', " + p[1]) !== -1); });
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
