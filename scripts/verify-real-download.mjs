import http from 'node:http';
function post(path,body){return new Promise((res,rej)=>{const d=JSON.stringify(body);const r=http.request({hostname:'192.168.68.11',port:5666,path,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}},rr=>{let b=[];rr.on('data',x=>b.push(x));rr.on('end',()=>res({status:rr.statusCode,text:Buffer.concat(b).toString()}))});r.on('error',rej);r.write(d);r.end()})}
// 先搜索拿guid
const s=await post('/v/api/v1/subtitle/search',{lan:'zh-CN',media_guid:'2c2e8b2e7f0b4431b0e2a75f8fd6bb73'});
const j=JSON.parse(s.text);const sub=j.data.subtitles[0];console.log('GUID',sub.guid,'TITLE',sub.name);
// 调官方下载API
const d=await post('/v/api/v1/subtitle/download',{media_guid:'2c2e8b2e7f0b4431b0e2a75f8fd6bb73',subtitle_guid:sub.guid,guid:sub.guid});
console.log('DOWNLOAD_STATUS',d.status,'BODY',d.text.slice(0,400));
