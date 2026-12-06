import fs from 'node:fs';
import path from 'node:path';
import { baseOf, isVideo, isSubtitle, detectSubtitleLang } from './naming.js';

export const SKIP_DIRS = new Set(['@eaDir', '#recycle', '$RECYCLE.BIN', 'System Volume Information', 'node_modules', '.git', '.svn', '.Trash']);

function codeOf(stem) {
  const m = String(stem || '').match(/^([a-z]{2,10})[-_ ]?(\d{2,6})/i);
  return m ? (m[1].toLowerCase() + m[2]) : '';
}
function sameBase(name, base) {
  const b = baseOf(name);
  const lb = base.toLowerCase();
  const nb = b.toLowerCase();
  if (nb === lb) return true;
  if (nb.startsWith(lb + '.')) return true;   // 标准命名：<视频基名>.<语言>.srt
  if (lb.startsWith(nb + '.')) return true;   // 字幕基名是视频名前缀
  const cv = codeOf(lb);
  const cs = codeOf(nb);
  if (cv && cv === cs) return true;           // 同番号不同画质/语言（如 JUQ-519.FHD 与 JUQ-519.chs）
  return false;
}

export function listSubtitles(dir, base) {
  let ents = [];
  try { ents = fs.readdirSync(dir); } catch (e) {}
  return ents.filter(function (n) { return isSubtitle(n) && sameBase(n, base); }).map(function (name) {
    const full = path.join(dir, name);
    let sample = '';
    try { sample = fs.readFileSync(full).slice(0, 4096).toString('utf8'); } catch (e) {}
    return { name: name, path: full, lang: detectSubtitleLang(name, sample) };
  });
}

export function walkVideos(root, opts) {
  opts = opts || {};
  const maxDepth = typeof opts.maxDepth === 'number' ? opts.maxDepth : 12;
  const maxDirs = typeof opts.maxDirs === 'number' ? opts.maxDirs : 5000;
  const out = [];
  const stack = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (stack.length) {
    if (visited++ >= maxDirs) break;
    const cur = stack.pop();
    let ents = [];
    try { ents = fs.readdirSync(cur.dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of ents) {
      const full = path.join(cur.dir, e.name);
      if (e.isDirectory()) {
        if (e.name.startsWith('.')) continue;
        if (SKIP_DIRS.has(e.name)) continue;
        if (cur.depth < maxDepth) stack.push({ dir: full, depth: cur.depth + 1 });
      } else if (e.isFile() && isVideo(e.name)) {
        out.push(full);
      }
    }
  }
  out.sort(function (a, b) { return a.localeCompare(b, 'zh'); });
  return out;
}

export function subtitlesForVideo(videoPath) {
  return listSubtitles(path.dirname(videoPath), baseOf(path.basename(videoPath)));
}

export function scanFolder(root, opts) {
  const videos = walkVideos(root, opts);
  const items = videos.map(function (vp) {
    const subs = subtitlesForVideo(vp);
    return {
      path: vp,
      dir: path.dirname(vp),
      rel: path.relative(root, vp),
      name: path.basename(vp),
      base: baseOf(path.basename(vp)),
      subtitles: subs,
      hasSubtitle: subs.length > 0,
      hasChinese: subs.some(function (s) { return String(s.lang).toLowerCase().indexOf('zh') === 0; })
    };
  });
  items.sort(function (a, b) { return a.rel.localeCompare(b.rel, 'zh'); });
  return {
    root: root,
    total: items.length,
    withSub: items.filter(function (i) { return i.hasSubtitle; }).length,
    withChinese: items.filter(function (i) { return i.hasChinese; }).length,
    items: items
  };
}
