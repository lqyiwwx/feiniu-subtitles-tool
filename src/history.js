import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from './config.js';

export function normPath(p) {
  return String(p || '').replace(/\\/g, '/').toLowerCase();
}

function dataDir() {
  return process.env.SC_DATA_DIR || process.env.TRIM_PKGVAR || path.join(process.cwd(), 'data');
}
function histFile() {
  ensureDir(dataDir());
  return path.join(dataDir(), 'downloads.jsonl');
}

export function addHistory(entry) {
  const rec = Object.assign(
    { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), time: new Date().toISOString() },
    entry
  );
  fs.appendFileSync(histFile(), JSON.stringify(rec) + '\n');
  return rec;
}

export function listHistory() {
  try {
    return fs.readFileSync(histFile(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean)
      .reverse();
  } catch (e) { return []; }
}

export function historyForVideo(dir, base) {
  const target = normPath(path.join(dir, base));
  return listHistory().filter(function (h) {
    if (h.videoKey) return h.videoKey === target;
    return h.dir && h.base && normPath(path.join(h.dir, h.base)) === target;
  });
}

export function downloadedSourceIds(dir, base) {
  const set = new Set();
  for (const h of historyForVideo(dir, base)) {
    if (h.sourceHref) set.add(h.sourceHref);
    if (h.sourceUrl) set.add(h.sourceUrl);
  }
  return set;
}
