import fs from 'node:fs';
import path from 'node:path';

const VIDEO_EXTS = ['.strm', '.mp4', '.mkv', '.avi', '.wmv', '.mov', '.m4v', '.ts', '.m2ts', '.mts', '.mpg', '.mpeg', '.flv', '.webm', '.rmvb', '.rm', '.divx', '.3gp'];
const SUB_EXTS = ['.srt', '.ass', '.ssa', '.sub', '.vtt', '.smi', '.idx', '.ttml', '.sbv'];

export function extOf(name) {
  const m = /\.[^.]+$/.exec(String(name || ''));
  return m ? m[0].toLowerCase() : '';
}
export function baseOf(name) {
  const n = String(name || '');
  const e = extOf(n);
  return n.slice(0, n.length - e.length);
}
export function isVideo(name) { return VIDEO_EXTS.includes(extOf(name)); }
export function isSubtitle(name) { return SUB_EXTS.includes(extOf(name)); }
export { VIDEO_EXTS, SUB_EXTS };

export function normPath(p) {
  return String(p || '').replace(/\\/g, '/').toLowerCase();
}

export function searchVariants(input) {
  const raw = String(input || '').trim();
  if (!raw) return [];
  const out = [];
  const add = function (v) {
    v = String(v || '').trim();
    if (v && !out.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) out.push(v);
  };
  const m = raw.match(/^([A-Za-z]{2,10})[\s_-]*(\d{2,6})$/);
  if (m) {
    const L = m[1].toUpperCase();
    const D = m[2];
    add(L + '-' + D);
    add(L + D);
    add(raw);
  } else {
    // 从带后缀的全名中提取番号，如 VAGU-236-破解-C / VAGU236-中字 -> VAGU-236 / VAGU236
    const c = raw.match(/([A-Za-z]{2,10})[\s_-]*(\d{2,6})/);
    if (c) {
      const L = c[1].toUpperCase(), D = c[2];
      add(L + '-' + D);
      add(L + D);
      add(raw);
    } else add(raw);
  }
  return out;
}

export function detectLangFromName(name) {
  const b = baseOf(name).toLowerCase();
  const tokens = b.split(/[.\-_\[\]()\s]+/).filter(Boolean);
  const has = function () {
    for (let i = 0; i < arguments.length; i++) { if (tokens.includes(arguments[i])) return true; }
    return false;
  };
  if (/(简体|简中|chs|zh-?cn|zh-?hans)/i.test(b) || has('zh', 'cn', 'chs', 'sc', 'chi')) return 'zh';
  if (/(繁体|cht|zh-?tw|zh-?hant)/i.test(b) || has('cht', 'tw')) return 'zh-TW';
  if (has('en', 'eng')) return 'en';
  if (has('ja', 'jp', 'jpn')) return 'ja';
  if (has('ko', 'kor')) return 'ko';
  return '';
}

export function detectLangFromText(sample) {
  const s = String(sample || '');
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  if (cjk === 0 && latin === 0) return '';
  if (cjk * 3 > latin) return 'zh';
  return 'en';
}

export function detectSubtitleLang(filePath, sampleText) {
  return detectLangFromName(filePath) || detectLangFromText(sampleText) || '';
}

export function standardSubName(base, langTag, ext) {
  let tag = String(langTag || 'und');
  if (/^zh[-_]cn$/i.test(tag) || /^chs$/i.test(tag)) tag = 'zh';
  const e = (ext || '.srt').toLowerCase();
  return base + '.' + tag + e;
}
// 若目标已存在，生成 base.<lang>.<n>.srt 序号名（点序号，Plex/Emby/Jellyfin/VLC 都能作为同一影片的外挂字幕自动读取）
export function nextAvailableSubName(targetDir, base, langTag, ext) {
  const first = standardSubName(base, langTag, ext);
  try { if (!fs.existsSync(path.join(targetDir, first))) return first; } catch (e) { return first; }
  for (let i = 1; i < 10000; i++) {
    const n = standardSubName(base, String(langTag) + '.' + i, ext);
    try { if (!fs.existsSync(path.join(targetDir, n))) return n; } catch (e) { return n; }
  }
  return first;
}

export function bufferToText(buf) {
  if (!buf || !buf.length) return '';
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return b.slice(2).toString('utf16le');
  if (b[0] === 0xfe && b[1] === 0xff) {
    const t = Buffer.from(b.slice(2));
    if (t.length % 2 === 0) t.swap16();
    return t.toString('utf16le');
  }
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.slice(3).toString('utf8');
  return b.toString('utf8');
}

export function normalizeSrt(text) {
  let s = String(text || '');
  s = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  s = s.replace(/[\u200b\ufeff]/g, '');
  const timeLine = /^(\s*)(\d{1,2}[:：]\d{2}[:：]\d{2}[.,]\d{1,3})\s*-{1,3}>\s*(\d{1,2}[:：]\d{2}[:：]\d{2}[.,]\d{1,3})(.*)$/;
  const lines = s.split('\n').map(function (line) {
    const m = line.match(timeLine);
    if (!m) return line;
    const a = m[2].replace(/：/g, ':').replace(/\./g, ',');
    const bx = m[3].replace(/：/g, ':').replace(/\./g, ',');
    return m[1] + a + ' --> ' + bx + (m[4] || '');
  });
  return lines.join('\n');
}
