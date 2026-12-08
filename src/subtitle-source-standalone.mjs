// 宿主侧独立字幕源服务（零依赖版，仅用 Node 内置模块）
// 目的：让飞牛影视(trim.media，官方应用，运行在宿主)的官方字幕面板使用让尘字幕助手的字幕。
// 背景：fnOS 第三方应用运行在沙箱，与宿主网络隔离，官方应用无法直连沙箱服务；
//       因此本服务以 systemd 服务形式运行在宿主，监听 127.0.0.1，由 trim.media 的 subtitle_url 指向。
// 契约（真机日志确认）：cloudsubtitle.SubtitleSearchResult{Msg string, Code int, Data []SubtitleItem}
// 环境变量: SUBTITLE_SOURCE_PORT(8798) SUBTITLE_SOURCE_HOST(127.0.0.1) SUBTITLE_SOURCE_APIKEY SUBTITLE_SOURCE_PROXY
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://www.subtitlecat.com/';
const PORT = Number(process.env.SUBTITLE_SOURCE_PORT || 8798);
const HOST = process.env.SUBTITLE_SOURCE_HOST || '127.0.0.1';
const APIKEY = String(process.env.SUBTITLE_SOURCE_APIKEY || '');
const PROXY = String(process.env.SUBTITLE_SOURCE_PROXY || '');
const LOG = path.join(process.env.SC_DATA_DIR || '/vol1/@appdata/subtitlecat', 'subtitle-source.log');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

function log(line) {
  try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + line + '\n'); } catch (e) {}
  console.log(line);
}

function abs(href) { try { return new URL(href, BASE).href; } catch (e) { return href; } }

async function fetchText(url) {
  const opt = { headers: { 'User-Agent': UA, Referer: BASE, Accept: 'text/html,*/*' } };
  if (PROXY) {
    const { ProxyAgent } = await import('undici');
    opt.dispatcher = new ProxyAgent(PROXY);
  }
  const r = await fetch(url, opt);
  return await r.text();
}

function parseSearch(html) {
  const rows = [];
  const trs = html.match(/<tr[\s\S]*?<\/tr>/g) || [];
  for (const tr of trs) {
    const m = tr.match(/<a[^>]+href=["']([^"']*subs\/\d+\/[^"']*\.html)["'][^>]*>([\s\S]*?)<\/a>/);
    if (!m) continue;
    const href = m[1];
    const name = m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
    if (!name) continue;
    const text = tr.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const size = (text.match(/([\d.]+\s*[KMGT]?B)/i) || [])[1] || '';
    const dl = (text.match(/([\d,]+)\s*downloads?/i) || [])[1];
    const lang = (text.match(/(\d+)\s*languages?/i) || [])[1];
    rows.push({
      name: name, href: href, url: abs(href),
      size: size,
      downloads: dl ? parseInt(dl.replace(/,/g, ''), 10) : null,
      languages: lang ? parseInt(lang, 10) : null,
      id: (href.match(/subs\/(\d+)\//) || [])[1] || ''
    });
  }
  return rows;
}

function guid(seed) {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 'sc:' + h.toString(16).padStart(8, '0') + String(Math.abs(h) % 100000).padStart(5, '0');
}

function buildItems(rows) {
  return (rows || []).map(function (row, i) {
    const name = row.name || ('subtitle-' + (i + 1));
    const url = row.url || row.href || '';
    const g = guid(row.href || name);
    const it = {};
    it.guid = g; it.id = g; it.sid = g; it.trim_id = g; it.subtitle_guid = g;
    it.name = name; it.title = name; it.display_title = name;
    it.file_name = name + '.srt'; it.filename = name + '.srt'; it.file = name + '.srt'; it.fileName = name + '.srt';
    it.language = 'zh-CN'; it.lang = 'zh-CN'; it.lan = 'zh-CN'; it.languages = ['zh-CN']; it.lan_name = 'zh-CN';
    it.cn_name = '简体中文'; it.en_name = 'Chinese';
    it.url = url; it.href = row.href || ''; it.subtitle_link = url; it.download_url = url; it.download = url;
    it.size = row.size || ''; it.file_size = row.size || '';
    it.downloads = row.downloads || 0; it.language_count = row.languages || 0;
    it.score = 1; it.is_zh = 1; it.codec_type = 'subtitle'; it.codec_name = 'subrip';
    it.format = 'srt'; it.ext = 'srt'; it.extra_file = 1; it.is_external = 1; it.is_bitmap = 0;
    it.FileName = name + '.srt'; it.FileSize = row.size || ''; it.FileHash = '';
    it.Url = url; it.Language = 'zh-CN'; it.Title = name;
    it.Release = ''; it.Uploader = '';
    it.SubtitleId = g; it.Score = 1; it.SubtitleType = 'subtitle'; it.Ext = 'srt';
    return it;
  });
}

async function doSearch(query) {
  const url = BASE + 'index.php?search=' + encodeURIComponent(query);
  const html = await fetchText(url);
  if (/just a moment|cf-challenge|challenge-platform/i.test(html.slice(0, 2000))) {
    throw new Error('blocked by human verification');
  }
  return parseSearch(html);
}

const QUERY_KEYS = ['Query', 'query', 'Keyword', 'keyword', 'Title', 'title', 'Name', 'name', 'FileName', 'file_name'];
function pickQuery(params) {
  for (const k of QUERY_KEYS) {
    const v = params[k];
    if (v === undefined || v === null) continue;
    const s = Array.isArray(v) ? String(v[0] || '') : String(v);
    if (s.trim()) return s.trim();
  }
  return '';
}

async function handleSearch(params, res) {
  const query = pickQuery(params);
  let items = [];
  if (query) {
    try { items = buildItems(await doSearch(query)); }
    catch (e) { log('search error query=' + query + ' : ' + ((e && e.message) || e)); }
  }
  log('search query=' + JSON.stringify(query) + ' count=' + items.length);
  const payload = {
    Code: 0, Msg: '', Data: items,
    code: 0, msg: '', data: items,
    subtitles: items, list: items, results: items, items: items, total: items.length
  };
  const buf = Buffer.from(JSON.stringify(payload));
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': buf.length });
  res.end(buf);
}

const server = http.createServer(function (req, res) {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const params = {};
  for (const [k, v] of u.searchParams) params[k] = v;
  if (APIKEY) {
    const key = params.apikey || params.api_key || req.headers['x-api-key'] || '';
    if (key !== APIKEY) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ Code: 401, Msg: 'invalid apikey' })); return; }
  }
  if (p === '/subtitle/v1/search' || p === '/v1/search' || p === '/search') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', function (c) { body += c; if (body.length > 65536) req.destroy(); });
      req.on('end', function () {
        try { Object.assign(params, JSON.parse(body || '{}')); } catch (e) {}
        handleSearch(params, res);
      });
      return;
    }
    handleSearch(params, res);
    return;
  }
  if (p === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, service: 'subtitle-source', port: PORT })); return; }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ Code: 404, Msg: 'not found' }));
});

server.listen(PORT, HOST, function () {
  log('subtitle source service listening on ' + HOST + ':' + PORT + (APIKEY ? ' (apikey required)' : ''));
});
process.on('SIGTERM', function () { try { server.close(); } catch (e) {} process.exit(0); });
process.on('SIGINT', function () { try { server.close(); } catch (e) {} process.exit(0); });
