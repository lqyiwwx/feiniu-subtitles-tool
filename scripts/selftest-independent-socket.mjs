#!/usr/bin/env node
// 独立 socket 模式本地验证：bridge 监听自己的 socket，绝不触碰官方 socket。
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass=0,fail=0;const ok=(n,c,d)=>{if(c){pass++;console.log('PASS '+n)}else{fail++;console.log('FAIL '+n+(d?' :: '+d:''))}};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sc-independent-'));
const sock=path.join(tmp,'subtitlecat.sock');
const official=path.join(tmp,'official.sock');
const dataDir=path.join(tmp,'data');fs.mkdirSync(dataDir,{recursive:true});
fs.writeFileSync(path.join(dataDir,'config.json'),JSON.stringify({takeover:{enabled:true,search:true,download:true}}));
// 假的官方后端
const off=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({code:0,msg:'official-ok',data:{official:true}}))});
await new Promise(res=>off.listen(official,res));
// 应用后端
const app=spawn(process.execPath,['src/server.js'],{cwd:root,env:{...process.env,PORT:'8931',SC_DATA_DIR:dataDir,SC_CONFIG_DIR:dataDir}});
await new Promise(r=>setTimeout(r,2500));
// bridge
const bridge=spawn(process.execPath,['src/trim-bridge.js','--run'],{cwd:root,env:{...process.env,PORT:'8931',SC_DATA_DIR:dataDir,SC_CONFIG_DIR:dataDir,SUBTITLECAT_SOCKET:sock,TRIM_MEDIA_SOCKET:official}});
await new Promise(r=>setTimeout(r,2500));
try{
  ok('bridge socket 已创建',fs.existsSync(sock));
  ok('官方 socket 未被改动',fs.existsSync(official));
  const offAlive=await new Promise(res=>{http.get({socketPath:official,path:'/x'},rr=>{rr.resume();rr.on('end',()=>res(true))}).on('error',()=>res(false))});
  ok('官方 socket 仍是官方在监听',offAlive===true);
  // 字幕搜索走我们
  const sr=await new Promise(res=>{const d=JSON.stringify({lan:'zh-CN',media_guid:'g1'});const r=http.request({socketPath:sock,path:'/api/v1/subtitle/search',method:'POST',headers:{'content-type':'application/json','content-length':Buffer.byteLength(d)}},rr=>{const cs=[];rr.on('data',x=>cs.push(x));rr.on('end',()=>res({status:rr.statusCode,text:Buffer.concat(cs).toString()}))});r.write(d);r.end()});
  let j={};try{j=JSON.parse(sr.text)}catch(e){}
  ok('字幕搜索返回我们的结构',j.code===0&&!!(j.data&&j.data.subtitles),sr.text.slice(0,150));
  ok('msg为空串与官方一致',j.msg==='');
  // 其他路径透传到官方
  const pr=await new Promise(res=>{http.get({socketPath:sock,path:'/other/api'},rr=>{const cs=[];rr.on('data',x=>cs.push(x));rr.on('end',()=>res({status:rr.statusCode,text:Buffer.concat(cs).toString()}))}).on('error',e=>res({status:0,text:'ERR'}))});
  ok('其他路径透传官方',pr.text.includes('official-ok'),pr.text.slice(0,120));
}finally{
  bridge.kill('SIGTERM');app.kill('SIGTERM');off.close();
  await new Promise(r=>setTimeout(r,1200));
}
console.log('PASS='+pass+' FAIL='+fail);
process.exit(fail?1:0);
