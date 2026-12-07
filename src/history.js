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

function canonSourceRef(ref) {
  return String(ref || '').trim().replace(/^https?:\/\/(www\.)?subtitlecat\.com\//i, '').replace(/^\/+/, '').toLowerCase();
}

export function downloadedSourceIds(dir, base) {
  const set = new Set();
  for (const h of historyForVideo(dir, base)) {
    const key = canonSourceRef(h.sourceHref || h.sourceUrl || h.id);
    if (key) set.add(key);
  }
  return set;
}

export function downloadedSourceMap(dir, base) {
  const map = new Map();
  for (const h of historyForVideo(dir, base)) {
    const keys = [h.sourceHref, h.sourceUrl].map(canonSourceRef).filter(Boolean);
    for (const k of keys) if (!map.has(k)) map.set(k, h);
  }
  return map;
}

export function findHistoryById(id) {
  return listHistory().find(function (h) { return h.id === id; }) || null;
}

export function updateHistoryRecord(id, patch) {
  const file = histFile();
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  let changed = false;
  const out = lines.map(function (line) {
    if (!line.trim()) return line;
    let rec = null;
    try { rec = JSON.parse(line); } catch (e) { return line; }
    if (rec && rec.id === id) { rec = Object.assign({}, rec, patch); changed = true; return JSON.stringify(rec); }
    return line;
  });
  if (changed) fs.writeFileSync(file, out.join('\n'));
  return changed;
}
