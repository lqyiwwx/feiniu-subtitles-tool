import { loadConfig } from './config.js';

let timer = null;
let lastFire = '';
let handler = null;

function fireKey(now, s) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate(), s.time || '00:00', s.mode || 'daily', s.weekday || 0, s.monthday || 1].join('-');
}

function shouldFire(now, s) {
  if (!s || !s.enabled || !s.time) return false;
  const parts = String(s.time).split(':');
  if (parts.length < 2) return false;
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (now.getHours() !== hh || now.getMinutes() !== mm) return false;
  const key = fireKey(now, s);
  if (lastFire === key) return false;
  if (s.mode === 'weekly' && now.getDay() !== Number(s.weekday || 0)) return false;
  if (s.mode === 'monthly' && now.getDate() !== Number(s.monthday || 1)) return false;
  return true;
}

export function startScheduler(fn) {
  handler = fn;
  if (timer) clearInterval(timer);
  // 每 20 秒检查一次，命中分钟窗口内只触发一次（lastFire 去重）
  timer = setInterval(async function () {
    try {
      const cfg = loadConfig();
      const s = cfg.schedule || {};
      const now = new Date();
      if (shouldFire(now, s)) {
        lastFire = fireKey(now, s);
        console.log('[scheduler] firing', s.mode, s.time);
        if (handler) await handler(s, cfg);
      }
    } catch (e) { console.log('[scheduler] error', e.message); }
  }, 20000);
  if (timer.unref) timer.unref();
  console.log('[scheduler] started');
}
export function stopScheduler() { if (timer) clearInterval(timer); timer = null; }
export function resetLastFire() { lastFire = ''; }
