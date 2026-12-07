import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { getDetail, pickChinese, downloadSubtitle } from './subtitlecat.js';
import { listSubtitles } from './scan.js';
import { standardSubName, extOf, bufferToText, normalizeSrt } from './naming.js';
import { addHistory, normPath } from './history.js';
import { isUnderAllowedFn } from './server-path.js';

// 执行下载并写历史；返回记录。用于手动下载与定时自动下载共用。
export async function performDownload(href, dir, base, opts) {
  opts = opts || {};
  const targetDir = path.resolve(dir);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) throw new Error('目标目录不存在');
  if (!isUnderAllowedFn(targetDir)) throw new Error('目标目录不在授权范围');
  const cfg = loadConfig();
  const detail = await getDetail(href, cfg.proxy);
  let lang = null;
  if (opts.tag) lang = detail.languages.find(function (l) { return String(l.tag).toLowerCase() === String(opts.tag).toLowerCase(); }) || null;
  if (!lang) lang = pickChinese(detail.languages);
  if (!lang) { const e = new Error('该字幕页没有中文字幕'); e.noChinese = true; e.languages = detail.languages; throw e; }
  const buf = await downloadSubtitle(lang.url, detail.url, cfg.proxy);
  let text = bufferToText(buf);
  if (!text || text.length < 10) throw new Error('下载内容为空或过短');
  text = normalizeSrt(text);
  const ext = lang.ext || '.srt';
  const isZh = /^zh/i.test(String(lang.tag)) || /chinese/i.test(lang.language);
  const langTag = isZh ? (/^zh-tw$/i.test(lang.tag) ? 'zh-TW' : 'zh') : (lang.tag || 'und');
  const mode = opts.onExisting || 'overwrite';
  const existing = listSubtitles(targetDir, base);
  const renamed = [];
  if (mode === 'rename-old') {
    for (const e of existing) {
      const std = standardSubName(base, e.lang || 'und', extOf(e.name) || '.srt');
      if (e.name !== std) { try { fs.renameSync(e.path, path.join(targetDir, std)); renamed.push({ from: e.name, to: std }); } catch (err) {} }
    }
  }
  let savedName = standardSubName(base, langTag, ext);
  if (fs.existsSync(path.join(targetDir, savedName)) && mode === 'keep') {
    let i = 1;
    while (fs.existsSync(path.join(targetDir, standardSubName(base, langTag + '.' + i, ext)))) i++;
    savedName = standardSubName(base, langTag + '.' + i, ext);
  }
  const outPath = path.join(targetDir, savedName);
  fs.writeFileSync(outPath, text, 'utf8');
  const rec = addHistory({
    dir: targetDir, base: base, videoKey: normPath(path.join(targetDir, base)),
    sourceHref: href, sourceUrl: detail.url, sourceName: detail.title || opts.sourceName || base,
    language: lang.language, langTag: langTag, tag: lang.tag,
    fileName: savedName, savedPath: outPath, bytes: Buffer.byteLength(text, 'utf8'),
    renamed: renamed, query: opts.query || '', auto: !!opts.auto, star: false
  });
  return { ok: true, savedPath: outPath, fileName: savedName, language: lang.language, tag: lang.tag, renamed: renamed, record: rec };
}
