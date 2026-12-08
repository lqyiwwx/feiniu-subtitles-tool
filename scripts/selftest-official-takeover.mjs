#!/usr/bin/env node
// 验证 bridge 完整接管官方字幕搜索+下载：vm 加载 bridge，mock 应用后端，真实调用拦截函数。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let src = fs.readFileSync(path.join(root, 'src/trim-bridge.js'), 'utf8');
src = src.split('\n').filter(l => !/^import\s/.test(l)).join('\n');
src = src.replace(/fileURLToPath\(import\.meta\.url\)/g, "'/app/server/src/trim-bridge.js'");
src = src.slice(0, src.indexOf('const cmd = process.argv[2]'));
src += '\nglobalThis.__t={toOfficialSubtitles,handleOfficialSubtitleSearch,handleOfficialSubtitleDownload,codeFromBase};';
let pass=0,fail=0;const ok=(n,c,d)=>{if(c){pass++;console.log('PASS '+n)}else{fail++;console.log('FAIL '+n+(d?' :: '+d:''))}};

// mock 数据
const mem=new Map();
const gm={ 'guid-abc': { dir:'/movies/JUR/JUR-040', base:'JUR-040-破解', name:'JUR-040-破解.mp4', path:'/movies/JUR/JUR-040/JUR-040-破解.mp4' } };
mem.set('/d/media-guid-map.json', JSON.stringify(gm));
const searchResult={results:[{name:'JUR-040 Chinese',href:'subs/1/a.html',url:'https://www.subtitlecat.com/subs/1/a.html'}]};
const appCalls=[];
const httpMock={
  request(opts,cb){
    appCalls.push({path:opts.path,method:opts.method});
    const pres={statusCode:200,headers:{},_ev:{},on(ev,fn){(this._ev[ev]=this._ev[ev]||[]).push(fn)},pipe(){}};
    const preq={_ev:{},on(ev,fn){(this._ev[ev]=this._ev[ev]||[]).push(fn);return this},write(){},end(){if(cb)cb(pres);setTimeout(()=>{const body=opts.path.indexOf('search')>=0?JSON.stringify(searchResult):JSON.stringify({ok:true,fileName:'JUR-040-破解.zh.srt'});(pres._ev.data||[]).forEach(f=>f(Buffer.from(body)));(pres._ev.end||[]).forEach(f=>f())},0)}};
    return preq;
  }
};
const fsMock={
  existsSync:p=>mem.has(p),readFileSync:(p,e)=>{const v=mem.get(p);if(v===undefined)throw new Error('ENOENT');return e==='utf8'?v:Buffer.from(v)},writeFileSync:(p,d)=>mem.set(p,String(d)),appendFileSync(){},mkdirSync(){}
};
function makeReq(method,body){const r={method,url:'/v/api/v1/subtitle/search',headers:{},_ev:{},_body:body||'',on(ev,fn){(this._ev[ev]=this._ev[ev]||[]).push(fn);return this}};setTimeout(()=>{(r._ev.data||[]).forEach(f=>f(Buffer.from(r._body)));(r._ev.end||[]).forEach(f=>f())},0);return r}
function makeRes(){return {statusCode:0,headers:null,body:'',writeHead(c,h){this.statusCode=c;this.headers=h},end(b){this.body=b&&b.toString?b.toString():String(b||'')}}}
const ctx={console:{log(){}},process:{env:{SC_DATA_DIR:'/d'},argv:[]},Buffer,Date,Math,JSON,String,Number,Array,Object,RegExp,Error,setTimeout,setInterval:()=>0,clearInterval(){},encodeURIComponent,decodeURIComponent,
 http:httpMock,net:{connect(){return{on(){}}}},fs:fsMock,path:path.posix,crypto:(await import('node:crypto')).default,
 loadConfig:()=>({takeover:{enabled:true,search:true,download:true}}),baseOf:n=>String(n).replace(/\.[^.]+$/,''),extOf:n=>(String(n).match(/\.[^.]+$/)||[''])[0],isSubtitle:()=>false,detectSubtitleLang:()=>'zh'};
vm.createContext(ctx);vm.runInContext(src,ctx,{filename:'bridge.js'});const T=ctx.__t;

// 场景1：搜索拦截 - 用 media_guid 映射番号
let sharedGuid='';
{
  const res=makeRes();
  const consumed=T.handleOfficialSubtitleSearch(makeReq('POST',JSON.stringify({lan:'zh-CN',media_guid:'guid-abc'})),res);
  await new Promise(r=>setTimeout(r,50));
  ok('搜索请求被拦截',consumed===true);
  ok('调用了应用/api/search',appCalls.some(c=>c.path==='/api/search'&&c.method==='POST'),JSON.stringify(appCalls));
  let j={};try{j=JSON.parse(res.body)}catch(e){}
  ok('成功响应code=0(Bl拦截器要求)',j.code===0,res.body.slice(0,150));
  ok('msg为空串(与官方一致)',j.msg==='',JSON.stringify(j.msg));
  ok('data.lan回显请求语言',j.data&&j.data.lan==='zh-CN',JSON.stringify(j.data&&j.data.lan));
  ok('data.subtitles数组(官方读取路径)',Array.isArray(j.data&&j.data.subtitles),res.body.slice(0,150));
  ok('字幕标为中文',j.data&&j.data.subtitles&&j.data.subtitles[0]&&/zh|chi/i.test(j.data.subtitles[0].language),JSON.stringify(j.data&&j.data.subtitles&&j.data.subtitles[0]));
  ok('字幕条目有sc:guid',j.data&&j.data.subtitles&&j.data.subtitles[0]&&String(j.data.subtitles[0].guid).indexOf('sc:')===0);
  sharedGuid=(j.data&&j.data.subtitles&&j.data.subtitles[0]&&j.data.subtitles[0].guid)||'';
}

// 场景2：下载拦截 - guid 为 sc: 时调我们 /api/download
{
  // 从搜索结果里拿一个 guid
  const guid=sharedGuid;
  ok('有可下载guid',!!guid,guid||'none');
  if(guid){
    appCalls.length=0;
    const dres=makeRes();
    const consumed=T.handleOfficialSubtitleDownload(makeReq('POST',JSON.stringify({subtitle_guid:guid,media_guid:'guid-abc'})),dres);
    await new Promise(r=>setTimeout(r,50));
    ok('下载请求被拦截',consumed===true);
    ok('调用了应用/api/download',appCalls.some(c=>c.path==='/api/download'),JSON.stringify(appCalls));
    let dj={};try{dj=JSON.parse(dres.body)}catch(e){}
    ok('下载成功响应code=0',dj.code===0,dres.body.slice(0,150));
  }
}
console.log('PASS='+pass+' FAIL='+fail);
process.exit(fail?1:0);
