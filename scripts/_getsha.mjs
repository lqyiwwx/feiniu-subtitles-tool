import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
function get(u,n=0){return new Promise((res,rej)=>{https.get(u,{headers:{'User-Agent':'node'}},r=>{if(r.statusCode>=300&&r.statusCode<400&&r.headers.location){r.resume();return get(r.headers.location,n+1).then(res,rej)}if(r.statusCode!==200){r.resume();return rej(new Error('HTTP '+r.statusCode))}const b=[];r.on('data',d=>b.push(d));r.on('end',()=>res(Buffer.concat(b)))}).on('error',rej)})}
const sleep=m=>new Promise(r=>setTimeout(r,m));
let rel=null;
for(let i=0;i<60;i++){try{rel=JSON.parse((await get('https://api.github.com/repos/lqyiwwx/feiniu-subtitles-tool/releases?per_page=5')).toString()).find(x=>x.tag_name==='v1.4.0')||null}catch(e){}if(rel)break;await sleep(10000)}
if(!rel){console.log('NO_RELEASE');process.exit(1)}
const a=rel.assets.find(x=>x.name==='subtitlecat.fpk');console.log('API_SIZE',a&&a.size);
const buf=await get('https://gh-proxy.com/https://github.com/lqyiwwx/feiniu-subtitles-tool/releases/download/v1.4.0/subtitlecat.fpk');
console.log('DL_SIZE',buf.length);console.log('SHA256',crypto.createHash('sha256').update(buf).digest('hex'));
fs.writeFileSync('D:/lrc/tmp/sc-v140.fpk',buf);
