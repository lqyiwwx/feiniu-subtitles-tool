import fs from 'node:fs';
import path from 'node:path';

const CONFIG_DIR = process.env.SC_CONFIG_DIR || process.env.TRIM_PKGETC || path.join(process.cwd(), 'data');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const DEFAULTS = {
  proxy: { type: 'none', host: '', port: '', username: '', password: '' },
  naming: { chineseTag: 'zh', overwriteExisting: false },
  request: { timeoutMs: 20000, retry: 2, minGapMs: 700 },
  devRoots: [],
  schedule: { enabled: false, mode: 'daily', time: '03:00', weekday: 1, monthday: 1, root: '', autoDownload: false, maxDownload: 5 }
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

export { DEFAULTS };
