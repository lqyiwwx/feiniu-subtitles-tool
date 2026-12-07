import { loadConfig } from './config.js';

let timer = null;
let lastFireS = '';
let lastFireR = '';
let handler = null;
let lastSigS = '';
let lastSigR = '';

function signature(s) {
  return [s.mode || 'daily', s.time || '', s.weekday || 0, s.monthday || 1, s.enabled ? '1' : '0', (s.roots || []).join(',')].join('|');
}
function fireKey(now, s) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate(), s.time || '00:00', signature(s)].join('-');
}
function shouldFire(now, s) {
  if (!s || !s.enabled || !s.time) return false;
  const parts = String(s.time).split(':');
  if (parts.length < 2) return false;
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (now.getHours() !== hh || now.getMinutes() !== mm) return false;
  const key = fireKey(now, s);
  if (lastFireS === key) return false;
  if (s.mode === 'weekly' && now.getDay() !== Number(s.weekday || 0)) return false;
  if (s.mode === 'monthly' && now.getDate() !== Number(s.monthday || 1)) return false;
  return true;
}

export function startScheduler(fn) {
  handler = fn;
  if (timer) clearInterval(timer);
  // 每 20 秒检查：定时任务按分钟窗口触发；实时模式用目录快照检测新增影片。
  timer = setInterval(async function () {
    try {
      const cfg = loadConfig();
      const s = cfg.schedule || {};
      const r = cfg.realtime || {};
      const sigS = signature(s), sigR = signature(r);
      if (sigS !== lastSigS) { lastSigS = sigS; lastFireS = ''; }
      if (sigR !== lastSigR) { lastSigR = sigR; lastFireR = ''; }
      const now = new Date();
      if (shouldFire(now, s)) {
        lastFireS = fireKey(now, s);
        console.log('[scheduler] firing schedule', s.mode, s.time);
        if (handler) await handler(s, cfg, 'scheduled');
      }
      if (r.enabled && handler) await handler(r, cfg, 'realtime');
    } catch (e) { console.log('[scheduler] error', e.message); }
  }, 20000);
  if (timer.unref) timer.unref();
  console.log('[scheduler] started');
}
export function stopScheduler() { if (timer) clearInterval(timer); timer = null; }
export function resetLastFire() { lastFireS = ''; lastFireR = ''; lastSigS = ''; lastSigR = ''; }