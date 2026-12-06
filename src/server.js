import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig } from './config.js';
import { testProxy } from './neta.js';
import { searchAll, getDetail, pickChinese, downloadSubtitle } from './subtitlecat.js';
import { scanFolder, listSubtitles, subtitlesForVideo, SKIP_DIRS } from './scan.js';
import { addHistory, listHistory, downloadedSourceIds, normPath } from './history.js';
import { baseOf, extOf, isVideo, standardSubName, bufferToText, normalizeSrt, detectSubtitleLang } from './naming.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let APP_VERSION = '1.0.0';
try { APP_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || APP_VERSION; } catch (e) {}
const app = express();
app.use(express.json({ limit: '4mb' }));
// 允许页面在 /app/subtitlecat 前缀下访问 API（网关/iframe 模式）
app.use(function (req, res, next) {
  if (req.url.indexOf('/app/subtitlecat/api') === 0) req.url = req.url.slice('/app/subtitlecat'.length);
  next();
});

const PORT = Number(process.env.PORT || process.env.TRIM_SERVICE_PORT || 8797);
const HOST = process.env.HOST || '0.0.0.0';

function splitPaths(v) {
  // fnOS/Linux 用 ":" 分隔，Windows 用 ";"（path.delimiter 自动适配）
  return String(v || '').split(path.delimiter).map(function (s) { return s.trim(); }).filter(Boolean);
}
function existingDirs(list) {
  return list.filter(function (p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
}
// 在飞牛(fnOS)环境运行时，只允许用户明确授权的目录 + 应用共享目录，不做磁盘探测。
function isFnOSRuntime() { return !!process.env.TRIM_APPNAME; }
function getAllowedRoots() {
  const cfg = loadConfig();
  const roots = [];
  const push = function (p) { p = String(p || '').trim(); if (p && roots.indexOf(p) === -1) roots.push(p); };
  // 1) 用户在飞牛应用设置中“授权目录”的路径（TRIM_DATA_ACCESSIBLE_PATHS）
  splitPaths(process.env.TRIM_DATA_ACCESSIBLE_PATHS).forEach(push);
  // 2) 应用 data-share 共享目录（TRIM_DATA_SHARE_PATHS，系统自动授予 ACL）
  splitPaths(process.env.TRIM_DATA_SHARE_PATHS).forEach(push);
  // 3) 开发模式下的自定义根目录
  (cfg.devRoots || []).forEach(push);
  let ex = existingDirs(roots);
  if (!ex.length && !isFnOSRuntime()) {
    // 仅本地开发时探测磁盘，方便调试；飞牛运行时绝不探测
    if (process.platform === 'win32') {
      const drives = ['C:', 'D:', 'E:', 'F:', 'G:', 'H:'];
      for (const d of drives) { try { fs.accessSync(d + '\\'); ex.push(d + '\\'); } catch (e) {} }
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
function isUnderAllowed(p) {
  const a = normPath(path.resolve(p));
  const roots = getAllowedRoots();
  return roots.some(function (r) {
    const rr = normPath(path.resolve(r)).replace(/\/+$/, '');
    return a === rr || a.indexOf(rr + '/') === 0;
  });
}

app.get('/api/health', function (req, res) {
  res.json({ ok: true, app: 'subtitlecat', version: APP_VERSION, platform: process.platform, node: process.version, uptime: Math.round(process.uptime()) });
});
app.get('/api/config', function (req, res) { res.json(loadConfig()); });
app.post('/api/config', function (req, res) {
  try { res.json({ ok: true, config: saveConfig(req.body || {}) }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/proxy/test', async function (req, res) {
  try {
    const body = req.body || {};
    const proxy = body.proxy || loadConfig().proxy;
    res.json(await testProxy(proxy));
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.get('/api/roots', function (req, res) {
  const roots = getAllowedRoots();
  res.json({
    roots: roots,
    needAuthorization: roots.length === 0,
    hint: roots.length === 0 ? '尚未授权任何目录：请到 飞牛应用中心 → 字幕助手 → 设置 → 授权目录，添加影片文件夹后点刷新。' : '',
    env: { accessible: splitPaths(process.env.TRIM_DATA_ACCESSIBLE_PATHS), share: splitPaths(process.env.TRIM_DATA_SHARE_PATHS) }
  });
});
app.get('/api/browse', function (req, res) {
  try {
    const roots = getAllowedRoots();
    let target = req.query.path ? String(req.query.path) : roots[0];
    target = path.resolve(target);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return res.status(400).json({ error: '目录不存在：' + target });
    if (!isUnderAllowed(target)) return res.status(403).json({ error: '该目录不在授权范围内，请先在飞牛应用设置里授权目录' });
    const ents = fs.readdirSync(target, { withFileTypes: true });
    const dirs = ents.filter(function (e) { return e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name); })
      .map(function (e) { return { name: e.name, path: path.join(target, e.name) }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); });
    const videos = ents.filter(function (e) { return e.isFile() && isVideo(e.name); }).map(function (e) {
      const vp = path.join(target, e.name);
      const subs = subtitlesForVideo(vp);
      return { name: e.name, base: baseOf(e.name), path: vp, subtitles: subs, hasSubtitle: subs.length > 0, hasChinese: subs.some(function (s) { return String(s.lang).toLowerCase().indexOf('zh') === 0; }) };
    });
    const parent = path.dirname(target);
    res.json({ path: target, parent: parent === target ? null : parent, dirs: dirs, videos: videos, roots: roots });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/scan', function (req, res) {
  try {
    const body = req.body || {};
    const roots = getAllowedRoots();
    const target = path.resolve(body.path || roots[0]);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return res.status(400).json({ error: '目录不存在：' + target });
    if (!isUnderAllowed(target)) return res.status(403).json({ error: '该目录不在授权范围内' });
    const resolvedT = path.resolve(target);
    if (resolvedT === path.parse(resolvedT).root) {
      return res.status(400).json({ error: '请选择具体的影片文件夹再扫描，避免扫描整个磁盘' });
    }
    const result = scanFolder(target, { maxDepth: body.maxDepth || 12 });
    for (const it of result.items) {
      const ids = downloadedSourceIds(it.dir, it.base);
      it.downloadedCount = ids.size;
      it.downloadedIds = Array.from(ids);
    }
    if (body.onlyMissing) {
      result.items = result.items.filter(function (i) { return !i.hasChinese; });
      result.total = result.items.length;
    }
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/search', async function (req, res) {
  try {
    const body = req.body || {};
    const query = String(body.query || '').trim();
    if (!query) return res.status(400).json({ error: '请输入番号或名称' });
    const cfg = loadConfig();
    const r = await searchAll(query, cfg.proxy);
    if (body.dir && body.base) {
      const ids = downloadedSourceIds(body.dir, body.base);
      for (const row of r.results) row.downloaded = ids.has(row.href) || ids.has(row.url);
    }
    res.json(r);
  } catch (e) { res.status(502).json({ error: e.message, code: e.code || '' }); }
});
app.post('/api/detail', async function (req, res) {
  try {
    const body = req.body || {};
    if (!body.href) return res.status(400).json({ error: '缺少 href' });
    res.json(await getDetail(body.href, loadConfig().proxy));
  } catch (e) { res.status(502).json({ error: e.message, code: e.code || '' }); }
});
app.post('/api/download', async function (req, res) {
  try {
    const body = req.body || {};
    const dir = body.dir, base = body.base;
    if (!dir || !base) return res.status(400).json({ error: '缺少目标目录或影片文件名' });
    const targetDir = path.resolve(dir);
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) return res.status(400).json({ error: '目标目录不存在' });
    if (!isUnderAllowed(targetDir)) return res.status(403).json({ error: '目标目录不在授权范围' });
    const cfg = loadConfig();
    const detail = await getDetail(body.href, cfg.proxy);
    let lang = null;
    if (body.tag) lang = detail.languages.find(function (l) { return String(l.tag).toLowerCase() === String(body.tag).toLowerCase(); }) || null;
    if (!lang) lang = pickChinese(detail.languages);
    if (!lang) return res.status(404).json({ error: '该字幕页没有中文字幕', languages: detail.languages });
    const buf = await downloadSubtitle(lang.url, detail.url, cfg.proxy);
    let text = bufferToText(buf);
    if (!text || text.length < 10) return res.status(502).json({ error: '下载内容为空或过短' });
    text = normalizeSrt(text);
    const ext = lang.ext || '.srt';
    const isZh = /^zh/i.test(String(lang.tag)) || /chinese/i.test(lang.language);
    const langTag = isZh ? (/^zh-tw$/i.test(lang.tag) ? 'zh-TW' : 'zh') : (lang.tag || 'und');
    const mode = body.onExisting || 'overwrite';
    const existing = listSubtitles(targetDir, base);
    const renamed = [];
    if (mode === 'rename-old') {
      for (const e of existing) {
        const std = standardSubName(base, e.lang || 'und', extOf(e.name) || '.srt');
        if (e.name !== std) {
          try { fs.renameSync(e.path, path.join(targetDir, std)); renamed.push({ from: e.name, to: std }); } catch (err) {}
        }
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
      sourceHref: body.href, sourceUrl: detail.url, sourceName: detail.title || body.sourceName || base,
      language: lang.language, langTag: langTag, tag: lang.tag,
      fileName: savedName, savedPath: outPath, bytes: Buffer.byteLength(text, 'utf8'),
      renamed: renamed, query: body.query || ''
    });
    res.json({ ok: true, savedPath: outPath, fileName: savedName, language: lang.language, tag: lang.tag, renamed: renamed, record: rec });
  } catch (e) { res.status(502).json({ error: e.message, code: e.code || '' }); }
});
app.post('/api/rename-existing', function (req, res) {
  try {
    const body = req.body || {};
    const dir = body.dir, base = body.base, file = body.file;
    if (!dir || !base || !file) return res.status(400).json({ error: '缺少参数' });
    const targetDir = path.resolve(dir);
    if (!isUnderAllowed(targetDir)) return res.status(403).json({ error: '目录不在授权范围' });
    const from = path.join(targetDir, file);
    if (!fs.existsSync(from)) return res.status(404).json({ error: '文件不存在' });
    const lang = body.lang || detectSubtitleLang(file, '') || 'und';
    const to = standardSubName(base, lang, extOf(file) || '.srt');
    if (file === to) return res.json({ ok: true, unchanged: true, to: to });
    const toPath = path.join(targetDir, to);
    if (fs.existsSync(toPath) && path.resolve(toPath) !== path.resolve(from)) return res.status(409).json({ error: '目标文件名已存在：' + to });
    fs.renameSync(from, toPath);
    res.json({ ok: true, from: file, to: to });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/history', function (req, res) { res.json({ items: listHistory() }); });
app.get('/api/subtitle/preview', function (req, res) {
  try {
    const p = String(req.query.path || '');
    if (!p) return res.status(400).json({ error: '缺少 path' });
    if (!isUnderAllowed(p)) return res.status(403).json({ error: '路径不在授权范围' });
    if (!fs.existsSync(p)) return res.status(404).json({ error: '文件不存在' });
    const text = bufferToText(fs.readFileSync(p));
    res.json({ path: p, text: text.slice(0, 8000), truncated: text.length > 8000 });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

function resolvePublicDir() {
  const cands = [
    path.join(__dirname, '..', 'public'),   // 开发/打包：<app>/src/server.js -> <app>/public
    path.join(__dirname, 'public'),
    path.join(process.cwd(), 'public'),
    path.join(process.cwd(), '..', 'public'),
  ];
  for (const c of cands) {
    try { if (fs.existsSync(path.join(c, 'index.html'))) return c; } catch (e) {}
  }
  return cands[0];
}
const pub = resolvePublicDir();
console.log('[subtitlecat] static dir=' + pub);
app.use(express.static(pub));
app.use('/app/subtitlecat', express.static(pub));
app.get(['/', '/app/subtitlecat', '/app/subtitlecat/*'], function (req, res) {
  res.sendFile(path.join(pub, 'index.html'));
});
app.use('/api', function (req, res) { res.status(404).json({ error: 'not found' }); });

const server = app.listen(PORT, HOST, function () {
  console.log('[subtitlecat] listening on ' + HOST + ':' + PORT);
  console.log('[subtitlecat] data=' + (process.env.SC_DATA_DIR || '(cwd)/data') + ' config=' + (process.env.SC_CONFIG_DIR || '(cwd)/data'));
  console.log('[subtitlecat] roots=' + JSON.stringify(getAllowedRoots()));
});
process.on('SIGTERM', function () {
  console.log('[subtitlecat] SIGTERM, shutting down');
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 3000);
});
process.on('SIGINT', function () { process.exit(0); });
