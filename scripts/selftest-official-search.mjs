#!/usr/bin/env node
// 验证：bridge 拦截官方 /v/api/v1/subtitle/search，把我们的搜索结果转成官方字幕格式。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let src = fs.readFileSync(path.join(root, 'src/trim-bridge.js'), 'utf8');
src = src.split('\n').filter(l => !/^import\s/.test(l)).join('\n');
src = src.replace(/fileURLToPath\(import\.meta\.url\)/g, "'/app/server/src/trim-bridge.js'");
src = src.slice(0, src.indexOf('const cmd = process.argv[2]'));
src += '\nglobalThis.__t={toOfficialSubtitles,codeFromBase,handleOfficialSubtitleSearch};';
const fsMock={existsSync:()=>false,readFileSync:()=>Buffer.from(''),writeFileSync:()=>{},appendFileSync:()=>{},mkdirSync:()=>{}};
let pass=0,fail=0;const ok=(n,c,d)=>{if(c){pass++;console.log('PASS '+n)}else{fail++;console.log('FAIL '+n+(d?' :: '+d:''))}};
const ctx={console:{log(){}},process:{env:{SC_DATA_DIR:'/d'},argv:[]},Buffer,Date,Math,JSON,String,Number,Array,Object,RegExp,Error,setTimeout,setInterval:()=>0,clearInterval(){},encodeURIComponent,decodeURIComponent,
 http:{request(){return {on(){},write(){},end(){}}}},net:{connect(){return {on(){}}}},fs:fsMock,path:path.posix,crypto:(await import('node:crypto')).default,
 loadConfig:()=>({takeover:{enabled:true,search:true,download:true}}),baseOf:n=>String(n).replace(/\.[^.]+$/,''),extOf:n=>(String(n).match(/\.[^.]+$/)||[''])[0],isSubtitle:()=>false,detectSubtitleLang:()=>'zh'};
vm.createContext(ctx);
vm.runInContext(src,ctx,{filename:'bridge.js'});
const T=ctx.__t;
ok('codeFromBase 提取番号', T.codeFromBase('JUR-040-破解')==='JUR-040', T.codeFromBase('JUR-040-破解'));
const rows=[{name:'JUR-040 Chinese zh-CN',href:'subs/1/a.html',url:'https://www.subtitlecat.com/subs/1/a.html',size:'50 KB',downloads:10},{name:'JUR-040.en',href:'subs/2/b.html',url:'https://www.subtitlecat.com/subs/2/b.html'}];
const subs=T.toOfficialSubtitles(rows);
ok('转换成官方字幕数组', subs.length===2, JSON.stringify(subs).slice(0,150));
ok('字幕有 guid/trim_id', subs[0].guid&&subs[0].guid.indexOf('sc:')===0&&subs[0].trim_id===subs[0].guid, JSON.stringify(subs[0]).slice(0,150));
ok('中文字幕标 chi', subs[0].language==='chi', subs[0].language);
ok('含 name/title/file_name', !!(subs[0].name&&subs[0].title&&subs[0].file_name));
ok('含 is_extra 字段', subs[0].is_external===1&&subs[0].extra_file===1);
console.log('PASS='+pass+' FAIL='+fail);
process.exit(fail?1:0);
