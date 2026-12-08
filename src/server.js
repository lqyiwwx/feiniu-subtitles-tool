import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig, bootstrapScanRoots } from './config.js';
import { testProxy } from './neta.js';
import { searchAll, getDetail } from './subtitlecat.js';
import { handleSubtitleSource } from './subtitle-source.js';
import { fnosAuthx } from './fnos-auth.js';
import { scanFolder, listSubtitles, subtitlesForVideo, SKIP_DIRS } from './scan.js';
import { addHistory, listHistory, downloadedSourceIds, downloadedSourceMap, findHistoryById, updateHistoryRecord, normPath, historyForVideo } from './history.js';
import { baseOf, extOf, isVideo, detectSubtitleLang } from './naming.js';
import { splitPaths, existingDirs, isFnOSRuntime, getAllowedRoots, isUnderAllowedFn } from './server-path.js';
import { performDownload } from './download-helper.js';
import { saveScan, loadScan, appendAutoLog, listAutoLog } from './scanstore.js';
import { startScheduler, resetLastFire } from './scheduler.js';
import { nextAvailableSubName } from './naming.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let APP_VERSION = '1.0.0';
try { APP_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || APP_VERSION; } catch (e) {}

bootstrapScanRoots();
const app = express();
app.use(express.json({ limit: '4mb' }));
app.use(function (req, res, next) {
  if (req.url.indexOf('/app/subtitlecat/api') === 0) req.url = req.url.slice('/app/subtitlecat'.length);
  next();
});
const PORT = Number(process.env.PORT || process.env.TRIM_SERVICE_PORT || 8797);
const HOST = process.env.HOST || '0.0.0.0';

function isUnderAllowed(p) { return isUnderAllowedFn(p); }

// ---------- scan job state machine ----------
let job = { state: 'idle', total: 0, done: 0, items: [], root: '', onlyMissing: false, err: '' };
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function jobStart(root, onlyMissing, autoDownload, downloadMode, maxDownload) {
  if (job.state === 'scanning' || job.state === 'paused') return false;
  job = { state: 'scanning', total: 0, done: 0, items: [], root: root, onlyMissing: !!onlyMissing, autoDownload: !!autoDownload, downloadMode: downloadMode || 'most', maxDownload: maxDownload || 10, err: '' };
  runJob();
  return true;
}
async function runJob() {
  try {
    const roots = getAllowedRoots();
    const target = path.resolve(job.root || roots[0]);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error('目录不存在：' + target);
    if (!isUnderAllowed(target)) throw new Error('该目录不在授权范围内');
    const resolvedT = path.resolve(target);
    if (resolvedT === path.parse(resolvedT).root) throw new Error('请选择具体的影片文件夹再扫描，避免扫描整个磁盘');
    const result = scanFolder(target, { maxDepth: 12 });
    let items = result.items;
    job.total = items.length;
    for (let i = 0; i < items.length; i++) {
      while (job.state === 'paused') { await wait(200); if (job.state === 'stopped') break; }
      if (job.state === 'stopped') return;
      const it = items[i];
      const ids = downloadedSourceIds(it.dir, it.base);
      it.downloadedCount = ids.size;
      it.downloadedIds = Array.from(ids);
      job.items.push(it);
      job.done = i + 1;
      if (i % 8 === 0) await wait(0);
    }
    if (job.onlyMissing) job.items = job.items.filter(function (i) { return !i.hasChinese; });
    const final = {
      root: target,
      total: job.items.length,
      withSub: job.items.filter(function (i) { return i.hasSubtitle; }).length,
      withChinese: job.items.filter(function (i) { return i.hasChinese; }).length,
      items: job.items
    };
    saveScan(final);
    if (job.autoDownload) {
      const max = Math.max(1, Number(job.maxDownload || 10) === 5 ? 10 : Number(job.maxDownload || 10));
      let count = 0;
      for (const it of final.items) {
        if (it.hasChinese) continue;
        try {
          const q = (it.base.match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/) || []);
          const query = q ? (q[1] + '-' + q[2]) : it.base;
          count += await autoDownloadForItem(it, job.downloadMode, query, { mode: 'scan' }, max);
        } catch (e) { appendAutoLog({ status: 'error', dir: it.dir, base: it.base, error: e.message }); }
      }
      appendAutoLog({ status: 'finish', downloaded: count, max: max, mode: 'scan' });
    }
    job.state = 'done';
    console.log('[scan] done', final.total, 'items');
  } catch (e) {
    job.err = e.message;
    job.state = 'idle';
    console.log('[scan] error', e.message);
  }
}

app.get('/api/health', function (req, res) {
  res.json({ ok: true, app: 'subtitlecat', version: APP_VERSION, platform: process.platform, node: process.version, uptime: Math.round(process.uptime()) });
});
// ---- 官方字幕源接管开关（默认关闭）----
// 飞牛影视前端从其应用目录下的 config.yaml 读取 subtitle_url / subtitle_url_mainland / subtitle_apikey；
// 把 subtitle_url 指向本应用的字幕源服务后，官方字幕面板（手机 APP 与网页端同一链路）即使用让尘字幕助手的字幕。
// 默认关闭：开启需写入官方配置文件并让影视前端重启，故需显式确认。
const TRIM_MEDIA_APP_DIR = '/usr/local/apps/@appcenter/trim.media';
const TRIM_MEDIA_CFG = path.join(TRIM_MEDIA_APP_DIR, 'config.yaml');
const SUBTITLE_SOURCE_BASE = 'http://127.0.0.1:' + (Number(process.env.PORT) || 8797) + '/subtitle/v1';

function readTrimMediaConfig() {
  try {
    const txt = fs.readFileSync(TRIM_MEDIA_CFG, 'utf8');
    const out = {};
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/);
      if (m) out[m[1]] = m[2].trim();
    }
    return out;
  } catch (e) { return {}; }
}

function writeTrimMediaConfig(patch) {
  const cur = readTrimMediaConfig();
  const merged = Object.assign({}, cur, patch);
  const body = Object.keys(merged).map(function (k) { return k + ': ' + merged[k]; }).join('\n') + '\n';
  fs.writeFileSync(TRIM_MEDIA_CFG, body);
  return merged;
}

function subtitleSourceEnabled() {
  const c = readTrimMediaConfig();
  return String(c.subtitle_url || '').indexOf('/subtitle/v1') >= 0;
}

// 让飞牛影视前端重启：结束当前进程，由 fnOS 应用中心检测后自动拉起，避免多实例并存。
function restartTrimMedia() {
  try { execFile('pkill', ['-TERM', '-f', 'trim-media --port=8005'], function () {}); } catch (e) {}
}
// 官方字幕源接管状态
app.get('/api/takeover/subtitle-source', function (req, res) {
  res.json({
    enabled: subtitleSourceEnabled(),
    source: SUBTITLE_SOURCE_BASE,
    configPath: TRIM_MEDIA_CFG,
    note: '开启后飞牛影视官方字幕面板将使用让尘字幕助手的字幕；需要重启影视前端生效。'
  });
});

// 开启/关闭官方字幕源接管
app.post('/api/takeover/subtitle-source', function (req, res) {
  const body = req.body || {};
  const on = body.enabled === true || body.enabled === 'true' || body.enabled === 1;
  try {
    if (on) {
      writeTrimMediaConfig({
        subtitle_url: SUBTITLE_SOURCE_BASE,
        subtitle_url_mainland: SUBTITLE_SOURCE_BASE,
        subtitle_apikey: 'localtest'
      });
      restartTrimMedia();
      res.json({ ok: true, enabled: true, restarted: true });
    } else {
      const cur = readTrimMediaConfig();
      delete cur.subtitle_url; delete cur.subtitle_url_mainland; delete cur.subtitle_apikey;
      const txt = Object.keys(cur).map(function (k) { return k + ': ' + cur[k]; }).join('\n') + '\n';
      fs.writeFileSync(TRIM_MEDIA_CFG, txt);
      restartTrimMedia();
      res.json({ ok: true, enabled: false, restarted: true });
    }
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});
app.get('/api/takeover/status', async function (req, res) {
  const cfg = loadConfig();
  const flags = cfg.takeover || { enabled: true, search: true, download: true };
  const dataDir = process.env.SC_DATA_DIR || process.env.TRIM_PKGVAR || path.join(__dirname, '..', 'data');
  const listen = process.env.TRIM_MEDIA_SOCKET || ['/var/run/trim_media.sock', '/var/run/mediasrv.socket', '/run/trim_media.sock'].find(function (p) { try { return fs.existsSync(p); } catch (e) { return false; } }) || '/var/run/trim_media.sock';
  const upstream = process.env.TRIM_MEDIA_SOCKET_UPSTREAM || (listen.replace(/\/[^/]*$/, '') + '/trim_media_upstream.sock');
  const listenExists = fs.existsSync(listen);
  const upstreamExists = fs.existsSync(upstream);
  let lastMedia = null, subtitleCount = 0, logTail = '';
  try { lastMedia = JSON.parse(fs.readFileSync(path.join(dataDir, 'last-media.json'), 'utf8')); } catch (e) {}
  try { subtitleCount = Object.keys(JSON.parse(fs.readFileSync(path.join(dataDir, 'subtitle-index.json'), 'utf8')) || {}).length; } catch (e) {}
  try { logTail = fs.readFileSync(path.join(dataDir, 'trim-bridge.log'), 'utf8').split('\n').slice(-20).join('\n'); } catch (e) {}
  let injectHeartbeat = null;
  try { injectHeartbeat = JSON.parse(fs.readFileSync(path.join(dataDir, 'inject-heartbeat.json'), 'utf8')); } catch (e) {}
  let pid = 0, pidAlive = false;
  try { pid = parseInt(fs.readFileSync(path.join(dataDir, 'trim-bridge.pid'), 'utf8').trim(), 10); if (pid) { process.kill(pid, 0); pidAlive = true; } } catch (e) {}
  const staticCands = ['/usr/local/apps/@appcenter/trim.media/static', '/usr/local/apps/trim.media/static'];
  for (let i = 1; i <= 9; i++) { staticCands.push('/vol' + i + '/@appcenter/trim.media/static'); staticCands.push('/vol' + i + '/@appstore/trim.media/static'); staticCands.push('/vol' + i + '/@apps/trim.media/static'); staticCands.push('/vol' + i + '/trim.media/static'); }
  if (process.env.TRIM_MEDIA_STATIC) staticCands.unshift(process.env.TRIM_MEDIA_STATIC);
  let staticDir = null;
  for (const c of staticCands) { try { if (fs.existsSync(path.join(c, 'index.html'))) { staticDir = c; break; } } catch (e) {} }
  let injected = false;
  if (staticDir) { try { injected = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8').indexOf('trim-inject.js') !== -1; } catch (e) {} }
  // 影视静态目录里实际脚本的版本 vs 应用源脚本版本：定位「角标版本旧/脚本没同步」
  let scriptVersionLive = null, scriptVersionSource = null, scriptMeta = null;
  try {
    if (staticDir && fs.existsSync(path.join(staticDir, 'trim-inject.js'))) {
      const liveSrc = fs.readFileSync(path.join(staticDir, 'trim-inject.js'), 'utf8');
      const m = liveSrc.match(/var V='([0-9.]+)'/); scriptVersionLive = m ? m[1] : 'unknown';
    }
    const srcPath = path.join(__dirname, '..', 'public', 'trim-inject.js');
    if (fs.existsSync(srcPath)) { const srcTxt = fs.readFileSync(srcPath, 'utf8'); const m2 = srcTxt.match(/var V='([0-9.]+)'/); scriptVersionSource = m2 ? m2[1] : 'unknown'; }
  } catch (e) {}
  // 心跳新鲜度：多久之前影视页面上报过
  let heartbeatAgeMs = null;
  if (injectHeartbeat && injectHeartbeat.at) { heartbeatAgeMs = Date.now() - Date.parse(injectHeartbeat.at); }
  scriptMeta = { live: scriptVersionLive, source: scriptVersionSource, appVersion: APP_VERSION, heartbeatAgeMs: heartbeatAgeMs,
    fresh: heartbeatAgeMs != null && heartbeatAgeMs < 120000 };
  const active = !!(upstreamExists || (lastMedia && lastMedia.path));
  // 真实搜索探针：用最近影片番号实搜 SubtitleCat，定位「未搜索到字幕」根因
  let searchProbe = null;
  const rawBase = (lastMedia && (lastMedia.base || lastMedia.name)) || '';
  const code = (String(rawBase).match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/) || []);
  const probeQuery = code ? (code[1].toUpperCase() + '-' + code[2]) : rawBase;
  if (probeQuery) {
    try {
      const r = await searchAll(probeQuery, cfg.proxy);
      searchProbe = { query: probeQuery, queries: r.queries || [], count: (r.results || []).length,
        hasChinese: (r.results || []).some(function (x) { return /[\u4e00-\u9fa5]|\.zh|\.cn|chinese/i.test(x.name || ''); }),
        errors: (r.errors || []).map(function (e) { return e.error || e.message || String(e); }).slice(0, 3),
        sample: (r.results || []).slice(0, 3).map(function (x) { return x.name; }) };
    } catch (e) { searchProbe = { query: probeQuery, count: 0, error: e.message }; }
  }
  let hint = '';
  if (!flags.enabled) hint = '接管开关已关闭';
  else if (active) hint = '接管已生效：桥正在转发影视请求并注入字幕';
  else if (!pidAlive) hint = '接管进程未运行，请重启应用';
  else if (!listenExists) hint = '未找到影视后端 socket，请确认飞牛影视已启动';
  else hint = 'socket 存在但尚未换名接管，查看下方日志';
  res.json({ ok: true, flags: flags, active: active,
    listen: listen, listenExists: listenExists, upstream: upstream, upstreamExists: upstreamExists,
    pid: pid, pidAlive: pidAlive, lastMedia: lastMedia, subtitleCount: subtitleCount,
    staticDir: staticDir, injected: injected, logTail: logTail, hint: hint, searchProbe: searchProbe, injectHeartbeat: injectHeartbeat, scriptMeta: scriptMeta });
});
app.get('/api/config', function (req, res) { res.json(loadConfig()); });
app.post('/api/config', function (req, res) {
  try {
    const cfg = saveConfig(req.body || {});
    resetLastFire();
    if (typeof resetRtState === 'function') resetRtState();
    res.json({ ok: true, config: cfg });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/proxy/test', async function (req, res) {
  try { const body = req.body || {}; res.json(await testProxy(body.proxy || loadConfig().proxy)); }
  catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.get('/api/roots', function (req, res) {
  const roots = getAllowedRoots();
  res.json({ roots: roots, needAuthorization: roots.length === 0,
    hint: roots.length === 0 ? '尚未授权任何目录：请到 飞牛应用中心 → 字幕助手 → 设置 → 授权目录，添加影片文件夹后点刷新。' : '',
    env: { accessible: splitPaths(process.env.TRIM_DATA_ACCESSIBLE_PATHS), share: splitPaths(process.env.TRIM_DATA_SHARE_PATHS) } });
});

// ---------- scan endpoints ----------
app.post('/api/scan/start', function (req, res) {
  const body = req.body || {};
  const roots = getAllowedRoots();
  const root = path.resolve(body.path || roots[0]);
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) return res.status(400).json({ error: '目录不存在：' + root });
  if (!isUnderAllowed(root)) return res.status(403).json({ error: '该目录不在授权范围内' });
  if (body.autoDownload !== undefined || body.downloadMode !== undefined || body.maxDownload !== undefined) saveConfig({ scan: { autoDownload: !!body.autoDownload, downloadMode: body.downloadMode || 'most', maxDownload: Math.max(1, Number(body.maxDownload) || 10) } });
  const started = jobStart(root, body.onlyMissing, body.autoDownload, body.downloadMode, body.maxDownload);
  res.json({ ok: true, started, state: job.state });
});
app.post('/api/scan/pause', function (req, res) {
  if (job.state === 'scanning') job.state = 'paused';
  res.json({ ok: true, state: job.state });
});
app.post('/api/scan/resume', function (req, res) {
  if (job.state === 'paused') job.state = 'scanning';
  res.json({ ok: true, state: job.state });
});
app.post('/api/scan/stop', function (req, res) {
  job.state = 'stopped';
  setTimeout(function () { if (job.state === 'stopped') job.state = 'idle'; }, 100);
  res.json({ ok: true, state: 'idle' });
});
app.get('/api/scan/status', function (req, res) {
  res.json({ state: job.state, total: job.total, done: job.done, err: job.err, root: job.root });
});
app.get('/api/scan/result', function (req, res) {
  // 每次读取时按当前磁盘重新计算字幕状态，下载/重命名后无需重新扫描也能即时反映。
  const cached = loadScan();
  if (!cached || !cached.items) return res.json({ result: cached });
  let changed = false;
  for (const it of cached.items) {
    try {
      const subs = listSubtitles(it.dir, it.base);
      const hasChinese = subs.some(function (s) { return String(s.lang || '').toLowerCase().indexOf('zh') === 0; });
      const ids = downloadedSourceIds(it.dir, it.base);
      if (it.hasSubtitle !== (subs.length > 0) || it.hasChinese !== hasChinese || it.downloadedCount !== ids.size) changed = true;
      it.subtitles = subs;
      it.hasSubtitle = subs.length > 0;
      it.hasChinese = hasChinese;
      it.downloadedCount = ids.size;
      it.downloadedIds = Array.from(ids);
      it.downloadedSources = historyForVideo(it.dir, it.base).map(function (h) { return { name: h.sourceName || h.fileName || '', url: h.sourceUrl || '', href: h.sourceHref || '', time: h.time }; });
    } catch (e) {}
  }
  const result = changed ? saveScan(cached) : cached;
  res.json({ result: result });
});

// ---------- subtitle list: local files + online source links from history ----------
app.get('/api/subtitles', function (req, res) {
  try {
    const dir = path.resolve(String(req.query.dir || ''));
    const base = String(req.query.base || '');
    if (!dir || !base) return res.status(400).json({ error: '缺少 dir/base' });
    if (!isUnderAllowed(dir)) return res.status(403).json({ error: '目录不在授权范围' });
    const local = listSubtitles(dir, base).map(function (s) {
      let size = null;
      try { size = fs.statSync(s.path).size; } catch (e) {}
      let mtime = null;
      try { mtime = fs.statSync(s.path).mtime.toISOString(); } catch (e) {}
      return { name: s.name, path: s.path, lang: s.lang, isChinese: String(s.lang || '').toLowerCase().indexOf('zh') === 0, size: size, mtime: mtime, star: String(s.name).indexOf('.★.') !== -1 };
    });
    const hist = historyForVideo(dir, base);
    const online = hist.map(function (h) {
      return {
        id: h.id, time: h.time, fileName: h.fileName, language: h.language, langTag: h.langTag,
        sourceName: h.sourceName, sourceHref: h.sourceHref, sourceUrl: h.sourceUrl,
        auto: !!h.auto, star: !!h.star, pageUrl: h.sourceUrl || (h.sourceHref ? ('https://www.subtitlecat.com/' + String(h.sourceHref).replace(/^\//, '')) : '')
      };
    });
    res.json({ dir: dir, base: base, local: local, online: online, searchHrefById: online.reduce(function (m, h) { if (h.id && h.sourceHref) m[h.id] = h.sourceHref; return m; }, {}) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 官方字幕源服务兼容端点：把飞牛影视的 subtitle_url 指向本服务，官方字幕面板即使用我们的字幕。
app.all(['/subtitle/v1/search', '/v1/search', '/subtitle/search'], async function (req, res) {
  try { await handleSubtitleSource(req, res); } catch (e) { res.status(500).json({ code: 5000, msg: String((e && e.message) || e) }); }
});

// 飞牛影视 API 签名（authx）自检
app.get('/api/fnos/authx', function (req, res) {
  const p = String(req.query.path || '/v/api/v1/sys/version');
  res.json({ path: p, authx: fnosAuthx(p, '') });
});

app.post('/api/search', async function (req, res) {
  try {
    const body = req.body || {};
    const query = String(body.query || '').trim();
    if (!query) return res.status(400).json({ error: '请输入番号或名称' });
    const cfg = loadConfig();
    const r = await searchAll(query, cfg.proxy);
    if (body.dir && body.base) {
      const map = downloadedSourceMap(body.dir, body.base);
      function keyOf(ref) { return String(ref || '').trim().replace(/^https?:\/\/(www\.)?subtitlecat\.com\//i, '').replace(/^\/+/, '').toLowerCase(); }
      for (const row of r.results) {
        const rec = map.get(keyOf(row.href)) || map.get(keyOf(row.url));
        if (!rec) continue;
        row.downloaded = true;
        row.downloadedTime = rec.time || '';
        row.downloadedFile = rec.fileName || '';
        row.downloadedId = rec.id || '';
        row.starred = !!rec.star;
        row.sourceName = rec.sourceName || row.name;
      }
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
    if (!body.dir || !body.base || !body.href) return res.status(400).json({ error: '缺少 dir/base/href' });
    const r = await performDownload(body.href, body.dir, body.base, body);
    res.json(r);
  } catch (e) { res.status(502).json({ error: e.message, code: e.code || '', languages: e.languages }); }
});
app.post('/api/rename-existing', function (req, res) {
  try {
    const body = req.body || {};
    const dir = path.resolve(String(body.dir || ''));
    const base = String(body.base || '');
    const file = String(body.file || '');
    if (!dir || !base || !file) return res.status(400).json({ error: '缺少参数' });
    if (!isUnderAllowed(dir)) return res.status(403).json({ error: '目录不在授权范围' });
    const from = path.join(dir, file);
    if (!fs.existsSync(from)) return res.status(404).json({ error: '文件不存在' });
    const lang = body.lang || detectSubtitleLang(file, '') || 'und';
    let to = base + '.' + lang + (extOf(file) || '.srt');
    if (file === to) return res.json({ ok: true, unchanged: true, to: to });
    const toPath = path.join(dir, to);
    if (fs.existsSync(toPath) && path.resolve(toPath) !== path.resolve(from)) {
      const ext = extOf(to) || '.srt';
      let numbered = to;
      for (let i = 1; i < 10000; i++) { numbered = base + '.' + lang + '.' + i + ext; if (!fs.existsSync(path.join(dir, numbered))) break; }
      const np = path.join(dir, numbered);
      fs.renameSync(from, np);
      return res.json({ ok: true, from: file, to: numbered });
    }
    fs.renameSync(from, toPath);
    res.json({ ok: true, from: file, to: to });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/star', function (req, res) {
  try {
    const body = req.body || {};
    const dir = path.resolve(String(body.dir || ''));
    const id = String(body.id || '');
    const wantStar = body.star !== false;
    if (!dir || !id) return res.status(400).json({ error: '缺少 dir/id' });
    if (!isUnderAllowed(dir)) return res.status(403).json({ error: '目录不在授权范围' });
    const rec = findHistoryById(id);
    if (!rec) return res.status(404).json({ error: '下载记录不存在' });
    const file = String(body.file || rec.fileName || '');
    let full = path.resolve(rec.savedPath || path.join(dir, file));
    if (path.dirname(full) !== dir || !fs.existsSync(full)) {
      full = path.join(dir, file);
      if (!fs.existsSync(full)) return res.status(404).json({ error: '字幕文件不存在：' + file });
    }
    function applyStar(n, star) {
      const ext = path.extname(n);
      let stem = n.slice(0, n.length - ext.length).replace(/\.★/g, '');
      if (!star) return stem + ext;
      const parts = stem.split('.');
      if (parts.length > 1) parts.splice(parts.length - 1, 0, '★');
      else parts.push('★');
      return parts.join('.') + ext;
    }
    const targetName = applyStar(path.basename(full), wantStar);
    const target = path.join(dir, targetName);
    if (target !== full) {
      if (fs.existsSync(target)) {
        const ext = path.extname(targetName);
        const stem = targetName.slice(0, targetName.length - ext.length);
        let n = 1, alt = stem + '.' + n + ext;
        while (fs.existsSync(path.join(dir, alt))) { n++; alt = stem + '.' + n + ext; }
        targetName = alt;
      }
      fs.renameSync(full, path.join(dir, targetName));
    }
    updateHistoryRecord(id, { star: wantStar, fileName: targetName, savedPath: target });
    res.json({ ok: true, star: wantStar, fileName: targetName, from: path.basename(full), to: targetName });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/history', function (req, res) { res.json({ items: listHistory() }); });
app.get('/api/autolog', function (req, res) { res.json({ items: listAutoLog() }); });
app.get('/api/subtitle/preview', function (req, res) {
  try {
    const p = String(req.query.path || '');
    if (!p) return res.status(400).json({ error: '缺少 path' });
    if (!isUnderAllowed(p)) return res.status(403).json({ error: '路径不在授权范围' });
    if (!fs.existsSync(p)) return res.status(404).json({ error: '文件不存在' });
    const text = fs.readFileSync(p).toString('utf8');
    res.json({ path: p, text: text.slice(0, 8000), truncated: text.length > 8000 });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- scheduled scan + auto download ----------
let autoRunning = false;
const rtState = { known: null };
function resetRtState() { rtState.known = null; }

function rootList(s) {
  const cfg = loadConfig();
  const arr = [];
  function push(p) { p = String(p || '').trim(); if (p && arr.indexOf(p) === -1 && fs.existsSync(p) && fs.statSync(p).isDirectory() && isUnderAllowed(p)) arr.push(p); }
  if (s && Array.isArray(s.roots)) s.roots.forEach(push);
  else if (s && s.root) push(s.root);
  else if (cfg.schedule && Array.isArray(cfg.schedule.roots)) cfg.schedule.roots.forEach(push);
  else getAllowedRoots().forEach(push);
  return arr;
}
function snapshotRoots(roots) {
  const snap = {};
  for (const root of roots) {
    try {
      const r = scanFolder(path.resolve(root), { maxDepth: 12 });
      for (const it of r.items) snap[normPath(it.path)] = true;
    } catch (e) {}
  }
  return snap;
}
function videoKeyOf(p) { return normPath(p); }
function selectStrategy(rows, mode) {
  const input = (rows || []).slice();
  if (mode === 'upmost') {
    const ups = input.filter(function (x) { return x.vote === 'up' || x.vote === 1 || x.vote === '1' || (x.voteTitle && /good/i.test(x.voteTitle)); });
    if (ups.length) input = ups;
  }
  function dn(x) { return Number(x.downloads != null ? x.downloads : (x.downloadCount || x.count || 0)) || 0; }
  return input.sort(function (a, b) { return dn(b) - dn(a); });
}
async function autoDownloadForItem(it, mode, query, logPrefix, perItemMax) {
  const r = await searchAll(query, loadConfig().proxy);
  if (!r.results.length) return 0;
  let ranked = selectStrategy(r.results, mode);
  const cap = Math.max(1, Number(perItemMax || 10));
  if (mode === 'all') {
    let n = 0;
    for (const row of ranked.slice(0, cap)) {
      try {
        const d = await performDownload(row.href, it.dir, it.base, { onExisting: 'keep', query: query, auto: true, sourceName: row.name });
        appendAutoLog(Object.assign({ status: 'downloaded', dir: it.dir, base: it.base, fileName: d.fileName, sourceHref: row.href, sourceName: row.name, pageUrl: d.record.sourceUrl }, logPrefix || {}));
        n++;
      } catch (de) { appendAutoLog({ status: 'skip', dir: it.dir, base: it.base, sourceHref: row.href, error: de.message }); }
    }
    return n;
  }
  for (const row of ranked) {
    try {
      const d = await performDownload(row.href, it.dir, it.base, { onExisting: 'keep', query: query, auto: true, sourceName: row.name });
      appendAutoLog(Object.assign({ status: 'downloaded', dir: it.dir, base: it.base, fileName: d.fileName, sourceHref: row.href, sourceName: row.name, pageUrl: d.record.sourceUrl }, logPrefix || {}));
      return 1;
    } catch (de) { appendAutoLog({ status: 'skip', dir: it.dir, base: it.base, sourceHref: row.href, error: de.message }); }
  }
  return 0;
}
async function scheduledTask(s) {
  if (autoRunning) return;
  autoRunning = true;
  try {
    const arg = arguments[2] || '';
    const mode = arg.indexOf('realtime') === 0 ? 'realtime' : 'scheduled';
    const roots = mode === 'realtime' ? rootList(s) : [rootList(s)[0]].filter(Boolean);
    if (!roots.length) { appendAutoLog({ status: 'error', error: '无授权目录' }); return; }
    let result = null;
    if (mode === 'realtime') {
      const snap = snapshotRoots(roots);
      if (!rtState.known) { rtState.known = snap; appendAutoLog({ status: 'scan', root: roots.join(' | '), total: Object.keys(snap).length, note: '实时模式初始化，已记录现有影片' }); return; }
      const added = Object.keys(snap).filter(function (k) { return !rtState.known[k]; });
      rtState.known = snap;
      if (!added.length) return;
      appendAutoLog({ status: 'scan', root: roots.join(' | '), total: added.length, note: '检测到新增影片' });
      result = { items: [] };
      for (const root of roots) {
        const r = scanFolder(path.resolve(root), { maxDepth: 12 });
        for (const it of r.items) if (added.indexOf(videoKeyOf(it.path)) !== -1) result.items.push(it);
      }
      appendAutoLog({ status: 'detected', count: result.items.length });
    } else {
      const root = roots[0];
      result = scanFolder(path.resolve(root), { maxDepth: 12 });
      saveScan(result);
      appendAutoLog({ status: 'scan', root: root, total: result.total });
    }
    if (!s.autoDownload) return;
    const max = Math.max(1, Number(s.maxDownload || 10) === 5 ? 10 : Number(s.maxDownload || 10));
    const dlMode = s.downloadMode || 'most';
    let count = 0;
    const missing = result.items.filter(function (i) { return !i.hasChinese; });
    for (const it of missing) {
      try {
        const q = (it.base.match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/) || []);
        const query = q ? (q[1] + '-' + q[2]) : it.base;
        count += await autoDownloadForItem(it, dlMode, query, { mode: mode }, max);
      } catch (e) { appendAutoLog({ status: 'error', dir: it.dir, base: it.base, error: e.message }); }
    }
    appendAutoLog({ status: 'finish', downloaded: count, max: max, mode: mode });
  } finally { autoRunning = false; }
}
startScheduler(scheduledTask);

function resolvePublicDir() {
  const cands = [path.join(__dirname, '..', 'public'), path.join(__dirname, 'public'), path.join(process.cwd(), 'public'), path.join(process.cwd(), '..', 'public')];
  for (const c of cands) { try { if (fs.existsSync(path.join(c, 'index.html'))) return c; } catch (e) {} }
  return cands[0];
}
const pub = resolvePublicDir();
console.log('[subtitlecat] static dir=' + pub);
function sendIndex(req, res) {
  var f = path.join(pub, 'index.html');
  try {
    var html = fs.readFileSync(f, 'utf8').replace(/__APP_VER__/g, APP_VERSION);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.send(html);
  } catch (e) { res.sendFile(f); }
}
app.get(['/', '/app/subtitlecat', '/app/subtitlecat/', '/app/subtitlecat/*'], sendIndex);
app.use(express.static(pub));
app.use('/app/subtitlecat', express.static(pub));
app.use('/api', function (req, res) { res.status(404).json({ error: 'not found' }); });

const server = app.listen(PORT, HOST, function () {
  console.log('[subtitlecat] listening on ' + HOST + ':' + PORT);
  console.log('[subtitlecat] data=' + (process.env.SC_DATA_DIR || '(cwd)/data') + ' config=' + (process.env.SC_CONFIG_DIR || '(cwd)/data'));
  console.log('[subtitlecat] roots=' + JSON.stringify(getAllowedRoots()));
});
process.on('SIGTERM', function () { console.log('[subtitlecat] SIGTERM, shutting down'); server.close(function () { process.exit(0); }); setTimeout(function () { process.exit(0); }, 3000); });
process.on('SIGINT', function () { process.exit(0); });
