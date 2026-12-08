import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { loadConfig } from './config.js';
import { baseOf, extOf, isSubtitle, detectSubtitleLang } from './naming.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 保守接管模式：启动时把官方 socket 换名到 upstream，我们监听原路径实现字幕接管；
// 一旦发现官方重建了 socket（inode 变化），立即让位恢复官方，保证播放永不受影响。
// 宁可暂时失去字幕接管，也绝不打断用户播放。
const OFFICIAL_SOCKET = process.env.TRIM_MEDIA_SOCKET || '/var/run/trim_media.sock';
const LISTEN = OFFICIAL_SOCKET;
const UPSTREAM = process.env.TRIM_MEDIA_SOCKET_UPSTREAM || (LISTEN.replace(/\/[^/]*$/, '') + '/trim_media_upstream.sock');
const STATE_DIR = process.env.SC_DATA_DIR || process.env.TRIM_PKGVAR || path.join(process.cwd(), 'data');
const LOG_FILE = path.join(STATE_DIR, 'trim-bridge.log');
const INDEX_FILE = path.join(STATE_DIR, 'subtitle-index.json');
const LAST_FILE = path.join(STATE_DIR, 'last-media.json');
const HEARTBEAT_FILE = path.join(STATE_DIR, 'inject-heartbeat.json');
const GUID_MAP_FILE = path.join(STATE_DIR, 'media-guid-map.json');
const PID_FILE = path.join(STATE_DIR, 'trim-bridge.pid');
const APP_PORT = Number(process.env.PORT || process.env.APP_PORT || process.env.TRIM_SERVICE_PORT || 8797);
const APP_VERSION = (function () {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || '1.0.4'; }
  catch (e) { return '1.0.4'; }
})();
const BRIDGE_PREFIX = '/v/__subtitlecat';
// 官方 trim-media 实例数：>1 说明官方在重建 socket（多实例互抢），此时不接管，播放优先
function officialMediaProcessCount() {
  return trimMediaPids().length;
}
function takeoverFlags() { try { var c = loadConfig() || {}, t = c.takeover || {}; return { enabled: t.enabled !== false, search: t.search !== false, download: t.download !== false }; } catch (e) { return { enabled: true, search: true, download: true }; } }
function takeoverEnabled() { return takeoverFlags().enabled; }
// 网页端注入开关：与 socket 接管解耦，默认开启
function injectEnabled() { const f = takeoverFlags(); return f.inject === undefined ? true : !!f.inject; }
const SUB_PREFIX = 'sc:';
const TEXT_SUB_RE = /\.(srt|ass|ssa|vtt|smi|sbv|ttml)$/i;

let server = null;
let listenerIno = 0;
let socketMeta = { mode: 0o666, uid: 0, gid: 0 };
let subtitleIndex = new Map();
let lastMedia = null;
let lastTakeoverError = '';
let takeoverRetryAt = 0;
let lastInjectionError = '';
let takeoverActive = false;

function ensureDir(p) { try { fs.mkdirSync(p, { recursive: true }); } catch (e) {} }
function log() {
  const line = new Date().toISOString() + ' ' + Array.from(arguments).join(' ');
  try { ensureDir(STATE_DIR); fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) {}
  console.log('[trim-bridge] ' + line);
}
function sha1(s) { return crypto.createHash('sha1').update(String(s)).digest('hex'); }
function guidFor(file) { return SUB_PREFIX + sha1(path.resolve(file)).slice(0, 24); }

function loadIndex() {
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    for (const k of Object.keys(raw || {})) {
      if (raw[k] && raw[k].path) subtitleIndex.set(k, raw[k]);
    }
  } catch (e) {}
}
function saveIndex() {
  try {
    ensureDir(STATE_DIR);
    const obj = {};
    for (const [k, v] of subtitleIndex.entries()) obj[k] = v;
    fs.writeFileSync(INDEX_FILE, JSON.stringify(obj, null, 2));
  } catch (e) { log('save index failed', e.message); }
}
function loadLast() {
  try { lastMedia = JSON.parse(fs.readFileSync(LAST_FILE, 'utf8')); } catch (e) {}
}
function saveLast() {
  try { ensureDir(STATE_DIR); fs.writeFileSync(LAST_FILE, JSON.stringify(lastMedia, null, 2)); } catch (e) {}
}

function filterHeaders(h, keepEncoding) {
  const out = Object.assign({}, h || {});
  delete out.connection;
  delete out['keep-alive'];
  delete out['proxy-connection'];
  delete out['transfer-encoding'];
  if (!keepEncoding) delete out['accept-encoding'];
  return out;
}

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(body);
}
function sendText(res, code, text) {
  const body = Buffer.isBuffer(text) ? text : Buffer.from(String(text || ''));
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(body);
}

function isBridgePath(u) {
  return u === '/__subtitlecat' || u.indexOf('/__subtitlecat/') === 0 ||
    u === BRIDGE_PREFIX || u.indexOf(BRIDGE_PREFIX + '/') === 0;
}
function bridgeSubPath(u) {
  let p = u;
  if (p.indexOf(BRIDGE_PREFIX) === 0) p = p.slice(BRIDGE_PREFIX.length);
  else if (p.indexOf('/__subtitlecat') === 0) p = p.slice('/__subtitlecat'.length);
  if (!p) p = '/';
  return p;
}
function isStreamUrl(u) { return /\/api\/v1\/stream(?:\?|$)/.test(String(u || '')); }
function isDownloadUrl(u) { return /\/api\/v1\/subtitle\/dl\//i.test(String(u || '')); }
function downloadGuid(u) {
  const m = /\/api\/v1\/subtitle\/dl\/([^/?#]+)/i.exec(String(u || ''));
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
}

function proxyRaw(req, res, opts) {
  opts = opts || {};
  const headers = filterHeaders(req.headers, opts.keepEncoding);
  if (opts.forceIdentity) headers['accept-encoding'] = 'identity';
  const preq = http.request({ socketPath: UPSTREAM, path: req.url, method: req.method, headers: headers }, function (pres) {
    const outHeaders = Object.assign({}, pres.headers);
    delete outHeaders.connection;
    delete outHeaders['keep-alive'];
    delete outHeaders['transfer-encoding'];
    res.writeHead(pres.statusCode || 502, outHeaders);
    pres.pipe(res);
  });
  preq.on('error', function (e) {
    log('upstream error', req.method, req.url, e.message);
    if (!res.headersSent) sendJson(res, 502, { error: 'upstream unavailable', detail: e.message });
    else try { res.end(); } catch (x) {}
  });
  req.pipe(preq);
}

function labelFor(name) {
  const lang = detectSubtitleLang(name, '');
  if (lang === 'zh') return '简体中文';
  if (lang === 'zh-TW') return '繁体中文';
  if (lang === 'en') return 'English';
  if (lang === 'ja') return '日本語';
  if (lang === 'ko') return '한국어';
  return '字幕';
}
function codecFor(name) {
  const e = extOf(name);
  if (e === '.ass' || e === '.ssa') return 'ass';
  if (e === '.vtt') return 'webvtt';
  if (e === '.ttml') return 'ttml';
  return 'subrip';
}
function languageFor(name) {
  const lang = detectSubtitleLang(name, '');
  if (lang === 'zh' || lang === 'zh-TW') return 'chi';
  if (lang === 'en') return 'eng';
  if (lang === 'ja') return 'jpn';
  if (lang === 'ko') return 'kor';
  return 'und';
}

function addSiblingSubtitles(filePath, streams) {
  if (!filePath) return [];
  let names = [];
  try { names = fs.readdirSync(path.dirname(filePath)); } catch (e) { return []; }
  const base = baseOf(path.basename(filePath)).toLowerCase();
  const existing = new Set((streams || []).map(function (s) { return String(s && (s.file_name || s.path || '')).toLowerCase(); }));
  const added = [];
  let seq = 9000;
  for (const name of names) {
    const lower = name.toLowerCase();
    if (!lower.startsWith(base + '.')) continue;
    if (!TEXT_SUB_RE.test(name)) continue;
    if (existing.has(lower)) continue;
    const full = path.join(path.dirname(filePath), name);
    try { if (!fs.statSync(full).isFile()) continue; } catch (e) { continue; }
    const guid = guidFor(full);
    const rec = { guid: guid, path: full, name: name, at: new Date().toISOString() };
    subtitleIndex.set(guid, rec);
    added.push({
      guid: guid,
      index: seq++,
      codec_name: codecFor(name),
      codec_type: 'subtitle',
      format: extOf(name).replace('.', ''),
      is_external: 1,
      extra_file: 1,
      is_bitmap: 0,
      language: languageFor(name),
      title: labelFor(name) + ' · 让尘',
      file_name: name,
      path: full,
      subtitle_link: '/v/api/v1/subtitle/dl/' + encodeURIComponent(guid)
    });
    existing.add(lower);
  }
  if (added.length) saveIndex();
  return added;
}

function enhanceStream(json) {
  const d = json && (json.data || json);
  if (!d || typeof d !== 'object') return false;
  const files = Array.isArray(d.files) ? d.files : (d.file_stream ? [d.file_stream] : []);
  const vs = Array.isArray(d.video_streams) ? d.video_streams : (d.video_stream ? [d.video_stream] : []);
  const v = vs[0] || {};
  const f = files[0] || {};
  const fp = f.path || '';
  if (fp) {
    lastMedia = {
      path: fp,
      dir: path.dirname(fp),
      base: baseOf(f.file_name || path.basename(fp)),
      name: f.file_name || path.basename(fp),
      title: v.title || f.file_name || path.basename(fp),
      mediaGuid: v.media_guid || d.media_guid || '',
      at: new Date().toISOString()
    };
    saveLast();
    // 持久化 mediaGuid -> 影片信息，供官方字幕搜索拦截映射番号
    try {
      let gm = {};
      try { gm = JSON.parse(fs.readFileSync(GUID_MAP_FILE, 'utf8')) || {}; } catch (e) {}
      const mg = v.media_guid || d.media_guid || '';
      if (mg) { gm[mg] = { dir: lastMedia.dir, base: lastMedia.base, name: lastMedia.name, path: lastMedia.path }; fs.writeFileSync(GUID_MAP_FILE, JSON.stringify(gm)); }
    } catch (e) {}
  }
  const streams = Array.isArray(d.subtitle_streams) ? d.subtitle_streams : [];
  const added = addSiblingSubtitles(fp, streams);
  if (added.length) d.subtitle_streams = streams.concat(added);
  return true;
}

function proxyStream(req, res) {
  const headers = filterHeaders(req.headers);
  headers['accept-encoding'] = 'identity';
  const preq = http.request({ socketPath: UPSTREAM, path: req.url, method: req.method, headers: headers }, function (pres) {
    const chunks = [];
    let total = 0;
    let tooBig = false;
    pres.on('data', function (c) {
      total += c.length;
      if (total > 8 * 1024 * 1024) tooBig = true;
      if (!tooBig) chunks.push(c);
    });
    pres.on('end', function () {
      const raw = tooBig ? null : Buffer.concat(chunks);
      let json = null;
      if (raw) { try { json = JSON.parse(raw.toString('utf8')); } catch (e) {} }
      if (json && enhanceStream(json)) {
        const body = Buffer.from(JSON.stringify(json));
        const h = Object.assign({}, pres.headers);
        delete h['content-encoding'];
        delete h['transfer-encoding'];
        h['content-type'] = 'application/json; charset=utf-8';
        h['content-length'] = String(body.length);
        res.writeHead(pres.statusCode || 200, h);
        res.end(body);
      } else {
        const h = Object.assign({}, pres.headers);
        delete h.connection;
        delete h['keep-alive'];
        delete h['transfer-encoding'];
        res.writeHead(pres.statusCode || 502, h);
        res.end(raw || Buffer.alloc(0));
      }
    });
    pres.on('error', function (e) { if (!res.headersSent) sendJson(res, 502, { error: e.message }); else try { res.end(); } catch (x) {} });
  });
  preq.on('error', function (e) {
    log('stream upstream error', req.url, e.message);
    if (!res.headersSent) sendJson(res, 502, { error: 'upstream unavailable', detail: e.message }); else try { res.end(); } catch (x) {}
  });
  req.pipe(preq);
}

function serveSubtitle(req, res, guid) {
  let rec = subtitleIndex.get(guid);
  if (!rec) {
    for (const [k, v] of subtitleIndex.entries()) { if (k === guid) { rec = v; break; } }
  }
  if (!rec || !rec.path || !fs.existsSync(rec.path)) return sendJson(res, 404, { error: 'subtitle not found', guid: guid });
  let body;
  try { body = fs.readFileSync(rec.path); } catch (e) { return sendJson(res, 500, { error: e.message }); }
  const headers = {
    'content-type': 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-store',
    'content-disposition': 'inline; filename="' + encodeURIComponent(rec.name || path.basename(rec.path)) + '"'
  };
  if (req.method === 'HEAD') { res.writeHead(200, headers); res.end(); return; }
  res.writeHead(200, headers);
  res.end(body);
}

function proxyApp(req, res, subPath) {
  let p = subPath || '/';
  if (p.indexOf('/app') === 0) p = p.slice(4) || '/';
  if (p === '') p = '/';
  const headers = filterHeaders(req.headers);
  delete headers.host;
  headers.host = '127.0.0.1:' + APP_PORT;
  const preq = http.request({ host: '127.0.0.1', port: APP_PORT, path: p, method: req.method, headers: headers }, function (pres) {
    const h = Object.assign({}, pres.headers);
    delete h.connection;
    delete h['keep-alive'];
    delete h['transfer-encoding'];
    res.writeHead(pres.statusCode || 502, h);
    pres.pipe(res);
  });
  preq.on('error', function (e) {
    log('app proxy error', p, e.message);
    if (!res.headersSent) sendJson(res, 502, { error: '字幕助手服务未启动', detail: e.message }); else try { res.end(); } catch (x) {}
  });
  req.pipe(preq);
}

function handleBridge(req, res, u) {
  const p = bridgeSubPath(u);
  const pathOnly = p.split('?')[0];
  if (pathOnly === '/last' || pathOnly === '/last/') {
    if (!lastMedia) return sendJson(res, 200, { ok: false, media: null });
    const age = Date.now() - Date.parse(lastMedia.at || 0);
    return sendJson(res, 200, { ok: true, ageMs: age, media: lastMedia });
  }
  if ((pathOnly === '/heartbeat' || pathOnly === '/app/heartbeat') && req.method === 'POST') {
    let chunks = [];
    req.on('data', function (c) { chunks.push(c); });
    req.on('end', function () {
      try {
        var hb = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        hb.at = new Date().toISOString();
        fs.writeFileSync(HEARTBEAT_FILE, JSON.stringify(hb));
        sendJson(res, 200, { ok: true });
      } catch (e) { sendJson(res, 400, { error: e.message }); }
    });
    return;
  }
  if (pathOnly === '/heartbeat' || pathOnly === '/app/heartbeat') {
    try { return sendJson(res, 200, { ok: true, heartbeat: JSON.parse(fs.readFileSync(HEARTBEAT_FILE, 'utf8')) }); }
    catch (e) { return sendJson(res, 200, { ok: true, heartbeat: null }); }
  }
  if (pathOnly === '/status' || pathOnly === '/health') {
    return sendJson(res, 200, {
      ok: true, version: APP_VERSION, listen: LISTEN, upstream: UPSTREAM,
      listening: !!(server && server.listening), lastMedia: lastMedia, subtitles: subtitleIndex.size,
      takeoverEnabled: takeoverEnabled(), takeover: takeoverFlags(),
      takeoverActive: takeoverActive, listenIno: listenerIno,
      lastError: lastTakeoverError, injectionError: lastInjectionError,
      mediaStatic: findMediaStatic()
    });
  }
  if (pathOnly === '/app' || pathOnly.indexOf('/app/') === 0) return proxyApp(req, res, p);
  if (pathOnly.indexOf('/dl/') === 0) return serveSubtitle(req, res, decodeURIComponent(pathOnly.slice(4)));
  return sendJson(res, 404, { error: 'bridge route not found', path: p });
}


// ---- 接管官方字幕搜索/下载：让飞牛影视原生UI显示我们的字幕（网页端+手机端通用）----
function mediaGuidOf() { return (lastMedia && lastMedia.mediaGuid) || ''; }
function codeFromBase(b) { var m = String(b || '').match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/); return m ? (m[1].toUpperCase() + '-' + m[2]) : String(b || ''); }
function appApiJson(method, p, body) {
  return new Promise(function (resolve, reject) {
    const data = body ? JSON.stringify(body) : null;
    const headers = { host: '127.0.0.1:' + APP_PORT };
    if (data) { headers['content-type'] = 'application/json'; headers['content-length'] = Buffer.byteLength(data); }
    const preq = http.request({ host: '127.0.0.1', port: APP_PORT, path: p, method: method, headers: headers }, function (pres) {
      const chunks = []; pres.on('data', function (c) { chunks.push(c); });
      pres.on('end', function () { const txt = Buffer.concat(chunks).toString('utf8'); try { resolve(JSON.parse(txt)); } catch (e) { resolve(null); } });
    });
    preq.on('error', reject); if (data) preq.write(data); preq.end();
  });
}
// 把我们的搜索结果映射成飞牛官方 subtitle 条目（guid 用 sc: 前缀，下载由桥接管）
function toOfficialSubtitles(rows) {
  return (rows || []).map(function (r, i) {
    const guid = SUB_PREFIX + 's' + crypto.createHash('sha1').update(String(r.href || r.url || r.name || i)).digest('hex').slice(0, 20);
    // 记录 guid -> href，供下载使用
    subtitleIndex.set(guid, { guid: guid, href: r.href || '', url: r.url || '', name: r.name || '', title: r.name || '', at: new Date().toISOString(), remote: true });
    // 与主软件一致：中文优先；用请求的语言代码，兼容官方语言匹配
    const lang = 'zh-CN';
    return {
      guid: guid,
      trim_id: guid,
      subtitle_guid: guid,
      index: 9000 + i,
      language: lang,
      lang: lang,
      language_code: lang,
      is_zh: 1,
      codec_type: 'subtitle',
      codec_name: 'subrip',
      format: 'srt',
      is_external: 1,
      extra_file: 1,
      is_bitmap: 0,
      name: r.name || '',
      title: (r.name || '字幕') + ' · 让尘',
      file_name: (r.name || 'subtitle') + '.srt',
      subtitle_link: '/v/api/v1/subtitle/dl/' + encodeURIComponent(guid),
      size: r.size || '',
      downloads: r.downloads || 0,
      vote: r.vote || '',
      dir: (lastMedia && lastMedia.dir) || '',
      base: (lastMedia && lastMedia.base) || '',
      path: (lastMedia && lastMedia.path) || ''
    };
  });
}
function handleOfficialSubtitleSearch(req, res) {
  const flags = takeoverFlags();
  if (!flags.enabled || flags.search === false) return false;
  let chunks = [];
  req.on('data', function (c) { chunks.push(c); });
  req.on('end', function () {
    let body = {}; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
    log('official search request: ' + JSON.stringify(body) + ' lastMedia=' + JSON.stringify(lastMedia && { base: lastMedia.base, mediaGuid: lastMedia.mediaGuid }));
    // 优先用 media_guid 查映射，确保搜索的是用户当前观看的影片
    let media = lastMedia || {};
    const mg = String(body.media_guid || '');
    if (mg) {
      try {
        const gm = JSON.parse(fs.readFileSync(GUID_MAP_FILE, 'utf8')) || {};
        if (gm[mg]) media = gm[mg];
      } catch (e) {}
    }
    const base = codeFromBase(media.base || media.name);
    if (!base) { sendJson(res, 200, { msg: '', code: 0, data: { lan: String(body.lan || 'zh-CN'), subtitles: [] } }); return; }
    const dir = media.dir || '';
    appApiJson('POST', '/api/search', { query: base, dir: dir, base: media.base || '' }).then(function (r) {
      const rows = (r && r.results) || [];
      const subs = toOfficialSubtitles(rows);
      if (subs.length) saveIndex();
      log('official subtitle/search intercepted: query=' + base + ' count=' + subs.length);
      // 不再向上游做诊断探测：避免每次搜索都额外打扰官方上游。
      // 官方走 Bl 拦截器：需顶层 code:0 + data.subtitles
      // 与飞牛官方响应结构完全一致: {msg:'', code:0, data:{lan, subtitles:[]}}
      sendJson(res, 200, { msg: '', code: 0, data: { lan: String(body.lan || 'zh-CN'), subtitles: subs } });
    }).catch(function (e) { sendJson(res, 200, { msg: '', code: 0, data: { lan: String(body.lan || 'zh-CN'), subtitles: [] } }); });
  });
  return true;
}


// 接管官方字幕下载：guid 为 sc: 时由本应用下载并写回影片目录
function handleOfficialSubtitleDownload(req, res) {
  const flags = takeoverFlags();
  if (!flags.enabled || flags.download === false) return false;
  let chunks = [];
  req.on('data', function (c) { chunks.push(c); });
  req.on('end', function () {
    let body = {}; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
    const guid = String(body.subtitle_guid || body.guid || (body.subtitle && body.subtitle.guid) || '');
    if (guid.indexOf(SUB_PREFIX) !== 0) { sendJson(res, 200, { code: 4000, msg: 'not our subtitle', data: null }); return; }
    const rec = subtitleIndex.get(guid);
    if (!rec || !rec.href) { sendJson(res, 200, { code: 4000, msg: 'subtitle not found', data: null }); return; }
    const bodyMedia = String(body.media_guid || '');
    let media = lastMedia || {};
    if (bodyMedia) { try { const gm = JSON.parse(fs.readFileSync(GUID_MAP_FILE, 'utf8')) || {}; if (gm[bodyMedia]) media = gm[bodyMedia]; } catch (e) {} }
    const subObj = body.subtitle || body;
    const dir = subObj.dir || media.dir || '';
    const base = subObj.base || media.base || '';
    appApiJson('POST', '/api/download', { href: rec.href, dir: dir, base: base, tag: '', onExisting: 'rename-old' }).then(function (r) {
      log('official subtitle/download intercepted: ' + base + ' -> ' + (r && r.fileName || 'ok'));
      sendJson(res, 200, { msg: '', code: 0, data: r || {} });
    }).catch(function (e) { sendJson(res, 200, { code: 5000, msg: e.message, data: null }); });
  });
  return true;
}

function handleRequest(req, res) {
  const u = req.url || '/';
  // 注入脚本由桥自己提供，避免转发给官方后端导致 404
  if (/^\/v\/static\/trim-inject\.js(?:\?|$)/.test(u)) {
    const src = scriptSource();
    if (!src) { res.writeHead(404); res.end(); return; }
    try {
      let body = fs.readFileSync(src, 'utf8');
      // 动态注入真实版本：左下角角标即桥实际运行版本，无法造假，便于确认脚本新旧
      body = body.replace(/var V='[0-9.]+'/, "var V='" + APP_VERSION + "'");
      const outBuf = Buffer.from(body);
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'content-length': outBuf.length, 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
      res.end(outBuf);
    } catch (e) { res.writeHead(404); res.end(); }
    return;
  }
  if (isBridgePath(u)) return handleBridge(req, res, u);
  // 接管官方字幕搜索：飞牛影视原生UI直接显示我们的字幕（网页端+手机端）
  if (req.method === 'POST' && /\/(?:v\/)?api\/v1\/subtitle\/search(?:\?|$)/.test(u)) {
    if (handleOfficialSubtitleSearch(req, res)) return;
  }
  if (req.method === 'POST' && /\/(?:v\/)?api\/v1\/subtitle\/download(?:\?|$)/.test(u)) {
    if (handleOfficialSubtitleDownload(req, res)) return;
  }
  if (isDownloadUrl(u)) {
    const guid = downloadGuid(u);
    if (guid.indexOf(SUB_PREFIX) === 0) return serveSubtitle(req, res, guid);
    return proxyRaw(req, res);
  }
  // 字幕轨列表接口也走我们（便于客户端显示已下载的字幕）
  if (/\/(?:v\/)?api\/v1\/subtitle\/(?:list|mark)(?:\?|$)/.test(u)) {
    return proxyRaw(req, res);
  }
  if (isStreamUrl(u)) return proxyStream(req, res);
  return proxyRaw(req, res);
}

function handleUpgrade(req, socket, head) {
  const up = net.connect(UPSTREAM);
  up.on('connect', function () {
    if (head && head.length) up.write(head);
    socket.pipe(up);
    up.pipe(socket);
  });
  up.on('error', function () { try { socket.destroy(); } catch (e) {} });
  socket.on('error', function () { try { up.destroy(); } catch (e) {} });
}

function currentSocketIsOurs() {
  if (!server || !server.listening) return false;
  try { return fs.statSync(LISTEN).ino === listenerIno; } catch (e) { return false; }
}
function readSocketMeta() {
  try {
    const st = fs.statSync(LISTEN);
    socketMeta = { mode: st.mode & 0o777, uid: st.uid, gid: st.gid };
  } catch (e) {}
}
const STAGED = LISTEN + '.subtitlecat.staged';
// 官方 trim-media 进程列表
function trimMediaPids() {
  const pids = [];
  try {
    for (const name of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue;
      try {
        // 用 exe 链接精确识别：只统计真正的 trim-media 可执行文件，
        // 避免把 setsid/bash 包装进程也算成官方实例而误判为多实例。
        const exe = fs.readlinkSync('/proc/' + name + '/exe');
        if (path.basename(exe) === 'trim-media') pids.push(name);
      } catch (e) {}
    }
  } catch (e) {}
  return pids;
}

// 判断官方前端是否正真正监听 LISTEN 路径：比对 socket inode 与官方进程 fd 中的 socket inode。
// 不一致说明路径上是孤儿 socket（官方已重启或被我们改过），此时绝不能接管，否则转发必然失败。
// 路径对应的内核 socket id（/proc/net/unix 的 St 列），
// 注意：stat() 的文件系统 inode 与 socket id 是两套编号，不可混用。
function socketIdOfPath(p) {
  try {
    const lines = fs.readFileSync('/proc/net/unix', 'utf8').split('\n');
    for (const l of lines) {
      const cols = l.trim().split(/\s+/);
      if (cols.length >= 8 && cols[7] === p) return parseInt(cols[6], 10) || 0;
    }
  } catch (e) {}
  return 0;
}

// 判断官方前端是否正真正监听 LISTEN 路径：比对路径的 socket id 与官方进程 fd 持有的 socket id。
function officialOwnsListenSocket() {
  const sid = socketIdOfPath(LISTEN);
  if (!sid) return false;
  for (const pid of trimMediaPids()) {
    let fds = [];
    try { fds = fs.readdirSync('/proc/' + pid + '/fd'); } catch (e) { continue; }
    for (const fd of fds) {
      let link = '';
      try { link = fs.readlinkSync('/proc/' + pid + '/fd/' + fd); } catch (e) { continue; }
      const m = link.match(/^socket:\[(\d+)\]$/);
      if (m && parseInt(m[1], 10) === sid) return true;
    }
  }
  return false;
}

// 探测上游 socket 是否仍有监听者（官方前端重启后旧 listener 消失，转发必然失败）
function upstreamReachable() {
  return new Promise(function (resolve) {
    const sk = net.connect(UPSTREAM);
    let done = false;
    const finish = function (ok) { if (done) return; done = true; try { sk.destroy(); } catch (e) {} resolve(ok); };
    sk.on('connect', function () { finish(true); });
    sk.on('error', function () { finish(false); });
    setTimeout(function () { finish(false); }, 1500);
  });
}

// 运行时自愈：接管期间上游失效（官方前端重启）时释放 socket 路径并重启官方前端，
// 播放优先恢复；官方前端重建 socket 后再重新接管字幕。
var healing = false;
async function healIfUpstreamDead() {
  if (healing) return;
  // 接管关闭时完全不碰官方前端与 socket，保证播放绝对不受影响。
  if (!takeoverEnabled()) return;
  let curIno = 0;
  try { curIno = fs.statSync(LISTEN).ino; } catch (e) { curIno = 0; }
  const holding = !!(server && listenerIno);
  if (holding) {
    if (!curIno || curIno !== listenerIno) return;
    const ok = await upstreamReachable();
    if (ok) return;
  } else {
    // 未接管时：路径存在但官方前端并不拥有它 → 路径上是孤儿 socket，nginx 连上必然 502，需要修复
    if (!curIno) return;
    if (officialOwnsListenSocket()) return;
    if (!trimMediaPids().length) return;
  }
  healing = true;
  log('upstream socket dead, releasing path and restarting official trim-media (playback first)');
  try { if (server) server.close(); } catch (e) {}
  server = null;
  // 清掉路径上的孤儿 socket：官方前端要重新绑定同一路径，路径被占会导致它绑不上
  try { if (fs.existsSync(LISTEN)) fs.unlinkSync(LISTEN); } catch (e) {}
  try { if (fs.existsSync(UPSTREAM)) fs.unlinkSync(UPSTREAM); } catch (e) {}
  listenerIno = 0;
  takeoverActive = false;
  // 必须自己把官方前端拉起来：fnOS 不会自动重启被杀死的影视应用，只杀不启会导致影视永久停摆。
  // 不再直接杀官方影视前端：fnOS 不会自动重启被杀死的影视应用，只杀不启会让影视永久停摆。
  // socket 接管默认关闭（见 config.js takeover.enabled），此处保留仅为将来受控启用时使用。
  const killOfficial = false;
  if (killOfficial) { try { execSync("pkill -TERM -f 'trim-media --port=8005' 2>/dev/null || true"); } catch (e) {} }
  try { execSync("sleep 3"); } catch (e) {}
  const MEDIA_CMD = '/usr/local/apps/@appcenter/trim.media/trim-media --port=8005 --root=/usr/local/apps/@appdata/trim.media --meta=/vol1/@appmeta/trim.media --static=/usr/local/apps/@appcenter/trim.media --trim-appname=trim.media --trim-username=trim-media --log-dir=/usr/local/apps/@appdata/trim.media/logs';
  try {
    execSync('setsid ' + MEDIA_CMD + ' > /dev/null 2>&1 < /dev/null &', { shell: '/bin/bash' });
    log('official trim-media restarted by bridge');
  } catch (e) { log('failed to restart official trim-media', e.message); }
  takeoverRetryAt = Date.now() + 25000;
  setTimeout(function () { healing = false; }, 20000);
}

function ensureListener() {
  if (!takeoverEnabled()) { stopListener(); takeoverActive = false; return; }
  if (currentSocketIsOurs()) {
    // 官方重建 socket（inode 变化）时主动让位：把官方 socket 换回原位，播放优先
    try {
      const cur = fs.statSync(LISTEN).ino;
      if (cur !== listenerIno) {
        log('official socket rebuilt (ino ' + cur + ' != ours ' + listenerIno + '), yielding to official');
        stopListener();
        takeoverActive = false;
        takeoverRetryAt = Date.now() + 60000;
      } else takeoverActive = true;
    } catch (e) {}
    return;
  }
  if (takeoverRetryAt && Date.now() < takeoverRetryAt) return;
  takeoverRetryAt = 0;
  // 官方多实例时官方 socket 正在重建，此时不接管，避免反复抢占影响播放
  const mediaProcs = officialMediaProcessCount();
  if (mediaProcs > 1) {
    const w = 'multi-official:' + mediaProcs;
    if (lastTakeoverError !== w) { log('official trim-media has ' + mediaProcs + ' instances, skipping takeover (playback first)'); lastTakeoverError = w; }
    takeoverActive = false;
    takeoverRetryAt = Date.now() + 15000;
    return;
  }
  if (server) { try { server.close(); } catch (e) {} server = null; listenerIno = 0; }
  // 建立镜像路径：用 hard link 给官方 socket 留一条别名，原路径随后换成我们的 socket。
  // 官方进程对此完全无感（它的 socket 仍存活、仍在监听），不会重建、不会退出，播放零影响。
  // 转发时走镜像路径即可把非字幕请求原样交回官方前端。
  try {
    let needLink = true;
    if (fs.existsSync(UPSTREAM) && fs.existsSync(LISTEN)) {
      try { needLink = fs.statSync(UPSTREAM).ino !== fs.statSync(LISTEN).ino; } catch (e) {}
    }
    if (needLink) {
      if (fs.existsSync(UPSTREAM)) fs.unlinkSync(UPSTREAM);
      if (fs.existsSync(LISTEN)) fs.linkSync(LISTEN, UPSTREAM);
      log('official socket mirrored to ' + UPSTREAM);
    }
  } catch (e) { log('mirror link failed', e.message); }
  // 没有镜像就无法把非字幕请求交回官方，此时不接管（播放优先）
  if (!fs.existsSync(UPSTREAM)) {
    const w = 'no-mirror';
    if (lastTakeoverError !== w) { log('cannot mirror official socket, skipping takeover (playback first)'); lastTakeoverError = w; }
    takeoverActive = false;
    takeoverRetryAt = Date.now() + 5000;
    return;
  }
  // 暂存 socket 上先监听，确认可用后再原子换名
  const s = http.createServer(handleRequest);
  s.on('upgrade', handleUpgrade);
  s.on('clientError', function (err, sock) { try { sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (e) {} });
  s.on('error', function (e) {
    log('listen error', e.message);
    lastTakeoverError = 'listen:' + e.message;
    takeoverActive = false;
    if (server === s) { server = null; listenerIno = 0; }
  });
  const STAGED = LISTEN + '.subtitlecat.staged';
  try { if (fs.existsSync(STAGED)) fs.unlinkSync(STAGED); } catch (e) {}
  s.listen(STAGED, function () {
    try {
      // 官方 socket 已在镜像路径上存活，这里只需把原路径腾出来给我们的 socket。
      // 绝不 rename 官方 socket：Unix socket 改名后内核按路径名匹配，
      // 官方进程与客户端都无法再 connect 该路径，会直接打断播放。
      if (fs.existsSync(LISTEN)) fs.unlinkSync(LISTEN);
      fs.renameSync(STAGED, LISTEN);
      fs.chmodSync(LISTEN, 0o666);
      server = s;
      listenerIno = fs.statSync(LISTEN).ino;
      takeoverActive = true;
      lastTakeoverError = '';
      log('takeover OK: ' + LISTEN + ' (official mirrored at ' + UPSTREAM + ') mode=666 ino=' + listenerIno);
    } catch (e) {
      const key = (e.code || '') + ':' + e.message;
      if (key !== lastTakeoverError) { log('listen setup failed', e.message); lastTakeoverError = key; }
      takeoverActive = false;
      takeoverRetryAt = Date.now() + 10000;
      try { s.close(); } catch (x) {}
      try { if (fs.existsSync(STAGED)) fs.unlinkSync(STAGED); } catch (x) {}
    }
  });
}
function stopListener() {
  const ino = listenerIno;
  listenerIno = 0;
  if (server) { try { server.close(); } catch (e) {} server = null; }
  // 删除我们自己的 socket（仅当仍是我们占用）
  try {
    if (ino && fs.existsSync(LISTEN)) {
      const st = fs.statSync(LISTEN);
      if (st.ino === ino) fs.unlinkSync(LISTEN);
    }
  } catch (e) {}
  // 把官方 socket 换回原路径，让播放立刻恢复
  try {
    if (fs.existsSync(UPSTREAM) && !fs.existsSync(LISTEN)) {
      fs.renameSync(UPSTREAM, LISTEN);
      log('restored official socket ' + LISTEN);
    }
  } catch (e) { log('restore official socket failed', e.message); }
}

function findMediaStatic() {
  const candidates = [];
  if (process.env.TRIM_MEDIA_STATIC) candidates.push(process.env.TRIM_MEDIA_STATIC);
  candidates.push('/usr/local/apps/@appcenter/trim.media/static');
  candidates.push('/usr/local/apps/trim.media/static');
  for (let i = 1; i <= 9; i++) {
    candidates.push('/vol' + i + '/@appcenter/trim.media/static');
    candidates.push('/vol' + i + '/@appstore/trim.media/static');
    candidates.push('/vol' + i + '/@apps/trim.media/static');
    candidates.push('/vol' + i + '/trim.media/static');
  }
  for (const c of candidates) {
    try { if (fs.existsSync(path.join(c, 'index.html'))) return c; } catch (e) {}
  }
  return null;
}
function scriptSource() {
  const candidates = [
    path.join(__dirname, '..', 'public', 'trim-inject.js'),
    path.join(process.env.TRIM_APPDEST || '', 'server', 'public', 'trim-inject.js'),
    path.join(process.cwd(), 'public', 'trim-inject.js')
  ];
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch (e) {} }
  return null;
}
function ensureFrontendInjection() {
  // 网页端注入与 socket 接管相互独立：接管关闭时网页面板依然可用（不影响播放）
  if (!injectEnabled()) { removeFrontendInjection(); return false; }
  const staticDir = findMediaStatic();
  if (!staticDir) { lastInjectionError = '影视静态目录未找到'; return false; }
  const src = scriptSource();
  if (!src) { lastInjectionError = 'trim-inject.js 源文件未找到'; log('trim-inject.js source not found'); return false; }
  const htmlPath = path.join(staticDir, 'index.html');
  const jsTarget = path.join(staticDir, 'trim-inject.js');
  try {
    let html = fs.readFileSync(htmlPath, 'utf8');
    // 用脚本内容 hash 作为 cache-buster：内容一变 tag 必变，浏览器绝不会用到缓存旧脚本
    const latest = fs.readFileSync(src);
    const hash = crypto.createHash('sha1').update(latest).digest('hex').slice(0, 10);
    const tag = '<script src="/v/static/trim-inject.js?v=' + hash + '"></script>';
    const hasCurrent = html.indexOf('/v/static/trim-inject.js?v=' + hash) !== -1;
    let curSame = false;
    try { curSame = fs.existsSync(jsTarget) && fs.readFileSync(jsTarget).equals(latest); } catch (e) {}
    if (!hasCurrent || !curSame) {
      if (!fs.existsSync(htmlPath + '.trim-orig')) fs.copyFileSync(htmlPath, htmlPath + '.trim-orig');
      html = html.replace(/<script[^>]*trim-inject\.js[^>]*><\/script>/ig, '');
      if (/<head[^>]*>/i.test(html)) html = html.replace(/<head([^>]*)>/i, '<head$1>' + tag);
      else { log('no <head> in ' + htmlPath); return false; }
      fs.writeFileSync(htmlPath, html, 'utf8');
      fs.copyFileSync(src, jsTarget);
      try { fs.chmodSync(jsTarget, 0o644); } catch (e) {}
      log('frontend injection applied/updated hash=' + hash + ' to ' + htmlPath);
    }
    return true;
  } catch (e) { lastInjectionError = e.message; log('frontend injection failed', e.message); return false; }
  lastInjectionError = '';
  return true;
}
function removeFrontendInjection() {
  const staticDir = findMediaStatic();
  if (!staticDir) return;
  const htmlPath = path.join(staticDir, 'index.html');
  try {
    let html = fs.readFileSync(htmlPath, 'utf8');
    const next = html.replace(/<script[^>]*trim-inject\.js[^>]*><\/script>/ig, '');
    if (next !== html) fs.writeFileSync(htmlPath, next, 'utf8');
    const jsTarget = path.join(staticDir, 'trim-inject.js');
    if (fs.existsSync(jsTarget)) fs.unlinkSync(jsTarget);
    log('frontend injection removed');
  } catch (e) { log('remove injection failed', e.message); }
}

function printStatus() {
  const staticDir = findMediaStatic();
  let injected = false;
  if (staticDir) { try { injected = fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8').indexOf('trim-inject.js') !== -1; } catch (e) {} }
  console.log(JSON.stringify({
    listen: LISTEN, upstream: UPSTREAM,
    upstreamExists: fs.existsSync(UPSTREAM), listenExists: fs.existsSync(LISTEN),
    running: !!(server && server.listening), lastMedia: lastMedia,
    mediaStatic: staticDir, injected: injected, subtitles: subtitleIndex.size,
    takeoverEnabled: takeoverEnabled(), takeoverActive: takeoverActive,
    listenIno: listenerIno, lastError: lastTakeoverError, injectionError: lastInjectionError
  }, null, 2));
}

function shutdown() {
  log('shutdown requested');
  try { if (fs.existsSync(PID_FILE) && fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) fs.unlinkSync(PID_FILE); } catch (e) {}
  stopListener();
  removeFrontendInjection();
  process.exit(0);
}

const cmd = process.argv[2] || '--run';
loadIndex();
loadLast();
if (cmd === '--status') { ensureFrontendInjection(); printStatus(); process.exit(0); }
if (cmd === '--remove') { stopListener(); removeFrontendInjection(); process.exit(0); }
if (cmd === '--install') { ensureFrontendInjection(); process.exit(0); }
if (cmd === '--run' || cmd === '--supervise') {
  ensureDir(STATE_DIR);
  // 单实例锁：若已有存活bridge，直接退出，避免多进程争抢socket导致影视播不出
  try {
    if (fs.existsSync(PID_FILE)) {
      const oldPid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
      if (oldPid && oldPid !== process.pid) {
        try { process.kill(oldPid, 0); log('another bridge alive (pid ' + oldPid + '), exiting'); process.exit(0); } catch (e) {}
      }
    }
  } catch (e) {}
  try { fs.writeFileSync(PID_FILE, String(process.pid)); } catch (e) {}
  log('starting trim bridge v' + APP_VERSION + ' appPort=' + APP_PORT);
  ensureFrontendInjection();
  ensureListener();
  setInterval(ensureListener, 2000);
  setInterval(function () { healIfUpstreamDead(); }, 6000);
  setInterval(ensureFrontendInjection, 5000);
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  process.on('uncaughtException', function (e) { log('uncaught', e && e.stack || e); });
} else {
  console.log('usage: node src/trim-bridge.js [--run|--supervise|--install|--status|--remove]');
  process.exit(1);
}
