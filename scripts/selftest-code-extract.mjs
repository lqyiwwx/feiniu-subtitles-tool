#!/usr/bin/env node
// 验证从全名提取番号：VAGU-236-破解-C -> VAGU-236 / VAGU236
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const naming = fs.readFileSync(path.join(root, 'src/naming.js'), 'utf8');
const inject = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
// 动态导入真实 searchVariants 验证行为
const mod = await import('file://' + path.join(root, 'src/naming.js').replace(/\\/g, '/'));
const cases = [
  ['VAGU-236-破解-C', ['VAGU-236', 'VAGU236']],
  ['VAGU236-中字', ['VAGU-236', 'VAGU236']],
  ['JUQ-519', ['JUQ-519', 'JUQ519']],
  ['ABP-888-无码', ['ABP-888', 'ABP888']]
];
for (const [input, expect] of cases) {
  const q = mod.searchVariants(input);
  ok('提取番号 ' + input, expect.every(x => q.some(v => v.toUpperCase() === x)), 'got ' + JSON.stringify(q));
}
ok('纯番号规范化为大写带杠', mod.searchVariants('juq-519').some(v => v === 'JUQ-519'));
ok('注入脚本有 codeFromBase', inject.includes('function codeFromBase'));
ok('注入脚本默认填番号', inject.includes('inp.value=codeFromBase(media&&media.base)'));
ok('注入脚本搜索时也提取番号', inject.includes('v=codeFromBase(v)'));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
