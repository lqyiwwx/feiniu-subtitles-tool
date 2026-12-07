#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await import('file://' + path.join(root, 'src/subtitlecat.js').replace(/\\/g, '/'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
const langs = ['zh-CN','zh-TW','en','tl','fr','de','id','it','ko','es','th','tr','vi'];
const picked = mod.pickChinese(langs);
ok('字符串数组选中中文', !!picked && /^zh/i.test(picked.tag || ''), JSON.stringify(picked));
ok('字符串数组优先 zh-CN', picked && picked.tag === 'zh-CN', picked && picked.tag);
const objs = langs.map(t => ({ tag: t, language: t, url: 'https://x/' + t + '.srt', ext: '.srt' }));
const pickedObj = mod.pickChinese(objs);
ok('对象数组选中 zh-CN', pickedObj && pickedObj.tag === 'zh-CN' && !!pickedObj.url, JSON.stringify(pickedObj));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
