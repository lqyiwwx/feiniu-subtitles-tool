#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const src=fs.readFileSync(path.join(root,'src/trim-bridge.js'),'utf8');
let pass=0,fail=0;const ok=(n,c)=>{if(c){pass++;console.log('PASS '+n)}else{fail++;console.log('FAIL '+n)}};
ok('PID_FILE常量',src.includes("const PID_FILE = path.join(STATE_DIR, 'trim-bridge.pid')"));
ok('存活进程检查',src.includes('process.kill(oldPid, 0)'));
ok('已有实例则退出',src.includes('another bridge alive'));
ok('启动时写PID',src.includes('fs.writeFileSync(PID_FILE, String(process.pid))'));
ok('shutdown清理PID',src.includes("fs.unlinkSync(PID_FILE)"));
ok('官方重建即让位',src.includes('official socket rebuilt')&&src.includes('yielding to official'));
ok('让位时恢复官方socket',src.includes('restored official socket')&&src.includes('fs.renameSync(UPSTREAM, LISTEN)'));
ok('不反复抢占(60s退避)',src.includes('takeoverRetryAt = Date.now() + 60000'));
console.log('PASS='+pass+' FAIL='+fail);
process.exit(fail?1:0);
