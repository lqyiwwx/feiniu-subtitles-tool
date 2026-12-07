import { loadConfig } from './config.js';
import fs from 'node:fs';
import path from 'node:path';

let timer = null;
let lastFireS = '';
let handler = null;
let lastSigS = '';
let lastSigR = '';
let nativeWatchers = {};
let nativeRootsKey = '';
let nativeUnavailable = false;
let lastPollAt = 0;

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
  if (now.getHours() !== Number(parts[0]) || now.getMinutes() !== Number(parts[1])) return false;
  if (lastFireS === fireKey(now, s)) return false;
  if (s.mode === 'weekly' && now.getDay() !== Number(s.weekday || 0)) return false;
  if (s.mode === 'monthly' && now.getDate() !== Number(s.monthday || 1)) return false;
  return true;
}
function rtKey(r) { return [signature(r), r.watchMode || 'native'].join('|'); }
function closeNative() {
  Object.keys(nativeWatchers).forEach(function (k) { try { nativeWatchers[k].close(); } catch (e) {} });
  nativeWatchers = {};
}
function addTreeWatch(dir, onChange, depth) {
  if (depth > 12) return;
  try {
    nativeWatchers[dir] = fs.watch(dir, function () { onChange(); });
    const ents = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of ents) if (e.isDirectory() && !/^(node_modules|\.git|@appdata)$/.test(e.name)) addTreeWatch(path.join(dir, e.name), onChange, depth + 1);
  } catch (e) {}
}
function setupNative(r, cfg) {
  closeNative();
  nativeRootsKey = rtKey(r);
  nativeUnavailable = false;
  const roots = (r.roots || []).filter(function (p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
  if (!roots.length) { nativeUnavailable = true; return; }
  let pending = null;
  const onChange = function () { if (pending) clearTimeout(pending); pending = setTimeout(function () {
    closeNative(); setupNative(r, cfg);
    if (handler) handler(r, cfg, 'realtime-native');
  }, 1500); };
  roots.forEach(function (p) { addTreeWatch(p, onChange, 0); });
  if (!Object.keys(nativeWatchers).length) nativeUnavailable = true;
  else console.log('[scheduler] native watchers:', Object.keys(nativeWatchers).length, 'dirs');
}
export function startScheduler(fn) {
  handler = fn;
  if (timer) clearInterval(timer);
  timer = setInterval(async function () {
    try {
      const cfg = loadConfig();
      const s = cfg.schedule || {};
      const r = cfg.realtime || {};
      const sigS = signature(s), sigR = rtKey(r);
      if (sigS !== lastSigS) { lastSigS = sigS; lastFireS = ''; }
      if (sigR !== lastSigR) { lastSigR = sigR; closeNative(); nativeRootsKey = ''; nativeUnavailable = false; lastPollAt = 0; }
      const now = new Date();
      if (shouldFire(now, s)) { lastFireS = fireKey(now, s); console.log('[scheduler] firing schedule', s.mode, s.time); if (handler) await handler(s, cfg, 'scheduled'); }
      if (!r.enabled) return;
      const useNative = r.watchMode === 'native' || !r.watchMode;
      if (useNative && !nativeUnavailable) {
        if (nativeRootsKey !== rtKey(r)) setupNative(r, cfg);
      } else if (Date.now() - lastPollAt >= 30000) {
        lastPollAt = Date.now();
        if (handler) await handler(r, cfg, 'realtime-poll');
      }
    } catch (e) { console.log('[scheduler] error', e.message); }
  }, 10000);
  if (timer.unref) timer.unref();
  console.log('[scheduler] started');
}
export function stopScheduler() { if (timer) clearInterval(timer); timer = null; closeNative(); }
export function resetLastFire() { lastFireS = ''; lastSigS = ''; lastSigR = ''; nativeRootsKey = ''; nativeUnavailable = false; lastPollAt = 0; closeNative(); }
