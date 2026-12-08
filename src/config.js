import fs from 'node:fs';
import path from 'node:path';

const CONFIG_DIR = process.env.SC_CONFIG_DIR || process.env.TRIM_PKGETC || path.join(process.cwd(), 'data');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const DEFAULTS = {
  proxy: { type: 'none', host: '', port: '', username: '', password: '' },
  naming: { chineseTag: 'zh', overwriteExisting: false },
  request: { timeoutMs: 20000, retry: 2, minGapMs: 700 },
  devRoots: [],
  schedule: { enabled: false, mode: 'daily', time: '03:00', weekday: 1, monthday: 1, root: '', roots: [], autoDownload: false, downloadMode: 'most', maxDownload: 10 },
  realtime: { enabled: false, roots: [], watchMode: 'native', autoDownload: true, downloadMode: 'most', maxDownload: 10 },
  scan: { autoDownload: false, downloadMode: 'most', maxDownload: 10 },
  // 接管方式：用 hard link 给官方 socket 留镜像路径，再把原路径换成我们的 socket。
  // 官方进程完全无感（socket 仍存活并在监听），不会重建也不会退出，播放零影响。
  takeover: { enabled: true, search: true, download: true }
};

function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(over || {})) {
    const v = over[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) { out[k] = v; }
  }
  return out;
}

export function ensureDir(p) { try { fs.mkdirSync(p, { recursive: true }); } catch (e) {} }
export function getConfigDir() { ensureDir(CONFIG_DIR); return CONFIG_DIR; }
export function getConfigFilePath() { return CONFIG_FILE; }

export function loadConfig() {
  ensureDir(CONFIG_DIR);
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    return deepMerge(structuredClone(DEFAULTS), JSON.parse(raw));
  } catch (e) { return structuredClone(DEFAULTS); }
}

export function saveConfig(patch) {
  const cur = loadConfig();
  const next = deepMerge(cur, patch || {});
  ensureDir(CONFIG_DIR);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2));
  return next;
}

// 首次安装：把 wizard 里填的扫描目录（SCAN_PATH，分号分隔）写入 devRoots 并持久化。
export function bootstrapScanRoots() {
  const raw = String(process.env.SCAN_PATH || '').trim();
  if (!raw) return;
  const add = raw.split(/[;；\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!add.length) return;
  const cur = loadConfig();
  const roots = Array.isArray(cur.devRoots) ? cur.devRoots.slice() : [];
  let changed = false;
  add.forEach(function (p) { if (roots.indexOf(p) === -1) { roots.push(p); changed = true; } });
  if (changed) saveConfig({ devRoots: roots });
}

export { DEFAULTS };
