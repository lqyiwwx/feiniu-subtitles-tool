#!/usr/bin/env node
// 高保真复刻飞牛影视官方数据流，验证我们的响应能让 ZB 组件拿到字幕。
// 官方链路：R.subtitle.search() -> Ig() -> Pg=Bl() -> 返回 {code,data,isOk} -> ZB 读 i.data.subtitles
let pass=0,fail=0;const ok=(n,c,d)=>{if(c){pass++;console.log('PASS '+n)}else{fail++;console.log('FAIL '+n+(d?' :: '+d:''))}};

// 官方 Bl 拦截器（从前端JS逐字复刻）
function Rl(res){const base={isOk:false,code:-1,msg:'',data:null};const i=res||base;return {...base,...i,isOk:i.code===0}}
function Bl(executeRequest){return async function(req){
  const {statusText,status,data:o}=await executeRequest(req);
  const c=Rl({statusCode:status,msg:o.msg||statusText,code:o.code,data:o.data});
  return o.code===0 ? Promise.resolve(c) : Promise.reject(c);
}}
// 官方 ZB 数据读取
function ZB_read(i,subtitleStreams){return Array.isArray(i?.data?.subtitles)?i.data.subtitles.map(e=>{const n=subtitleStreams.find(t=>t.trimId===e.trim_id);return {...e,subtitle_guid:n?.guid??''}}):[]}

// 模拟 executeRequest 返回我们的 v1.5.5 响应
const subs=[{guid:'sc:abc',trim_id:'sc:abc',language:'zh-CN',title:'中文字幕 · 让尘',name:'test',file_name:'test.srt'}];
const ourResponse={code:0,msg:'ok',data:{subtitles:subs}};
const Pg=Bl(async()=>({status:200,statusText:'OK',data:ourResponse}));

(async()=>{
  const i=await Pg({});
  ok('Bl返回isOk=true',i.isOk===true,JSON.stringify(i).slice(0,200));
  ok('Bl返回code=0',i.code===0);
  ok('Bl返回data.subtitles',Array.isArray(i.data&&i.data.subtitles),JSON.stringify(i.data).slice(0,150));
  const rendered=ZB_read(i,[]);
  ok('ZB组件拿到字幕(rendered非空)',rendered.length===2||rendered.length===1,JSON.stringify(rendered).slice(0,200));
  ok('rendered字幕有title',rendered[0]&&!!rendered[0].title);

  // 反证：v1.5.4 无code响应会被Bl reject
  const badResp={subtitles:subs,data:{subtitles:subs}};
  const PgBad=Bl(async()=>({status:200,statusText:'OK',data:badResp}));
  let rejected=false;try{await PgBad({})}catch(e){rejected=true}
  ok('反证:无code响应被官方当网络异常',rejected===true);

  // 反证: code:0但无data包装 -> ZB读不到
  const noData={code:0,msg:'ok',subtitles:subs};
  const Pg2=Bl(async()=>({status:200,statusText:'OK',data:noData}));
  const i2=await Pg2({});
  ok('反证:无data包装ZB读不到',ZB_read(i2,[]).length===0,'len='+ZB_read(i2,[]).length);

  console.log('PASS='+pass+' FAIL='+fail);
  process.exit(fail?1:0);
})();
