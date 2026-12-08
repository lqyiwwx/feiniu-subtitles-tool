#!/usr/bin/env node
// 验证：1) 搜索结果保留 downloaded 字段并渲染已下载标签+文件名 2) 官方字幕按钮hook强化(MutationObserver+广selector)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inj = fs.readFileSync(path.join(root, 'public/trim-inject.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d ? ' :: ' + d : '')); } };
// 需求1
ok('搜索保留 downloaded 字段', inj.includes('downloaded:!!x.downloaded'));
ok('搜索保留 downloadedFile', inj.includes('downloadedFile:x.downloadedFile'));
ok('渲染已下载标记', inj.includes('已下载') && inj.includes('r.downloaded'));
ok('渲染本地文件名', inj.includes('📁 '+''+'r.downloadedFile') || inj.includes('r.downloadedFile'));
ok('已下载按钮改为重新下载', inj.includes("r.downloaded?'重新下载':'下载中文'"));
// 需求2
ok('findBtn 广selector含div/span/svg', inj.includes('div,li,i,svg') || inj.includes('span,div,li,i'));
ok('hookAll 全覆盖', inj.includes('function hookAll'));
ok('MutationObserver 监听DOM', inj.includes('MutationObserver') && inj.includes('childList:true,subtree:true'));
ok('多语言字幕文案匹配', inj.includes('caption') && inj.includes('字幕'));
ok('hook 定时500ms', inj.includes('setInterval(hookAll,500)'));
console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
