import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { normPath } from './history.js';

export function splitPaths(v) {
  return String(v || '').split(path.delimiter).map(function (s) { return s.trim(); }).filter(Boolean);
}
export function existingDirs(list) {
  return list.filter(function (p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
}
export function isFnOSRuntime() { return !!process.env.TRIM_APPNAME; }
export function getAllowedRoots() {
  const cfg = loadConfig();
  const roots = [];
  const push = function (p) { p = String(p || '').trim(); if (p && roots.indexOf(p) === -1) roots.push(p); };
  splitPaths(process.env.TRIM_DATA_ACCESSIBLE_PATHS).forEach(push);
  splitPaths(process.env.TRIM_DATA_SHARE_PATHS).forEach(push);
  (cfg.devRoots || []).forEach(push);
  let ex = existingDirs(roots);
  if (!ex.length && !isFnOSRuntime()) {
    if (process.platform === 'win32') {
      for (const d of ['C:', 'D:', 'E:', 'F:', 'G:', 'H:']) { try { fs.accessSync(d + '\\'); ex.push(d + '\\'); } catch (e) {} }
    } else {
      for (let i = 1; i <= 9; i++) {
        for (const base of ['/vol' + i, '/mnt/vol' + i]) {
          try { if (fs.statSync(base).isDirectory() && ex.indexOf(base) === -1) ex.push(base); } catch (e) {}
        }
      }
      if (!ex.length) ex.push('/');
    }
  }
  return ex;
}
export function isUnderAllowedFn(p) {
  const a = normPath(path.resolve(p));
  return getAllowedRoots().some(function (r) {
    const rr = normPath(path.resolve(r)).replace(/\/+$/, '');
    return a === rr || a.indexOf(rr + '/') === 0;
  });
}
