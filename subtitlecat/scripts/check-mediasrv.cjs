// 检查影视后端 mediasrv 是否可用（socket 可连接）。
// 影视前端 trim-media 启动时会绑定 mediasrv；若 mediasrv 不可用，前端会一直返回 502。
const net = require('net');
const s = net.connect('/var/run/mediasrv.socket');
const done = (ok) => { console.log(ok ? 'OK' : 'FAIL'); process.exit(ok ? 0 : 1); };
s.on('connect', () => done(true));
s.on('error', () => done(false));
setTimeout(() => done(false), 2000);
