import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from './config.js';

function dataDir() {
  return process.env.SC_DATA_DIR || process.env.TRIM_PKGVAR || path.join(process.cwd(), 'data');
}
function scanFile() { ensureDir(dataDir()); return path.join(dataDir(), 'scan-cache.json'); }
function logFile() { ensureDir(dataDir()); return path.join(dataDir(), 'autodownload.jsonl'); }

// 持久化最近一次扫描结果（含每个影片的本地字幕与线上来源匹配信息）
export function saveScan(result) {
  const rec = {
    time: new Date().toISOString(),
    root: result.root,
    total: result.total,
    withSub: result.withSub,
    withChinese: result.withChinese,
    items: result.items
  };
  fs.writeFileSync(scanFile(), JSON.stringify(rec));
  return rec;
}
export function loadScan() {
  try { return JSON.parse(fs.readFileSync(scanFile(), 'utf8')); } catch (e) { return null; }
}
export function clearScan() { try { fs.unlinkSync(scanFile()); } catch (e) {} }

// 定时自动下载日志（持久化）
export function appendAutoLog(entry) {
  const rec = Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), time: new Date().toISOString() }, entry);
  fs.appendFileSync(logFile(), JSON.stringify(rec) + '\n');
  return rec;
}
export function listAutoLog() {
  try {
    return fs.readFileSync(logFile(), 'utf8').split('\n').filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean).reverse();
  } catch (e) { return []; }
}
