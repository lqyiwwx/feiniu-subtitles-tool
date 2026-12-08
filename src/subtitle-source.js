// 官方字幕源服务兼容实现。
// 飞牛影视前端通过 config.yaml 的 subtitle_url 调用字幕源服务（默认 https://subtitle-service.fygonas.com/v1），
// 端点为 GET /v1/search。把 subtitle_url 指向本服务后，官方字幕面板（手机 APP 与网页端）即使用我们的字幕。
// 由于官方服务的具体请求/响应字段名未公开，本实现采取「契约容错」策略：
//   - 请求侧：接受 keyword/title/name/query/q/search/file_name/filename/base_name/hash/content_hash/file_hash 等任意常见参数名；
//   - 响应侧：同时输出多种可能的字段别名（Go 的 json.Unmarshal 忽略未知字段，故超集是安全的）。
import fs from 'node:fs';
import path from 'node:path';
import { searchAll } from './subtitlecat.js';
import { baseOf } from './naming.js';

const KEY_ALIASES = ['Query', 'query', 'Keyword', 'keyword', 'Keywords', 'keywords', 'Title', 'title', 'Name', 'name', 'q', 'search', 'searchText', 'text',
  'file_name', 'filename', 'fileName', 'base_name', 'baseName', 'original_name', 'hash', 'content_hash',
  'file_hash', 'md5', 'series', 'show', 'source'];

function pickQuery(params) {
  for (const k of KEY_ALIASES) {
    const v = params[k];
    if (v === undefined || v === null) continue;
    const s = Array.isArray(v) ? String(v[0] || '') : String(v);
    if (s.trim()) return s.trim();
  }
  return '';
}

function collectParams(req) {
  const out = {};
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    for (const [k, v] of u.searchParams) out[k] = v;
  } catch (e) {}
  try {
    if (req.body && typeof req.body === 'object') {
      for (const [k, v] of Object.entries(req.body)) {
        if (v !== undefined && v !== null && !(k in out)) out[k] = v;
      }
    }
  } catch (e) {}
  return out;
}

// 生成一个稳定的本地字幕 id（sc: 前缀，官方前端用它做 guid 与下载路由）
function localGuid(seed) {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 'sc:' + h.toString(16).padStart(8, '0') + String(Math.abs(h) % 100000).padStart(5, '0');
}

function logSourceRequest(req, params, query, count) {
  try {
    const dir = process.env.SC_DATA_DIR || process.env.TRIM_PKGVAR || '/tmp';
    const line = new Date().toISOString() + ' ' + req.method + ' ' + req.url + ' query=' + JSON.stringify(query) + ' count=' + count + String.fromCharCode(10);
    fs.appendFileSync(path.join(dir, 'subtitle-source.log'), line);
  } catch (e) {}
}
export async function handleSubtitleSource(req, res) {
  const params = collectParams(req);
  let query = pickQuery(params);
  const lan = String(params.Language || params.language || params.lan || params.lan_name || 'zh-CN');
  if (!query) {
    // 无查询词：按媒体名/文件名再试一次
    query = String(params.media_name || params.item_name || params.name || '');
  }
  const variants = query ? [query, baseOf(query)] : [];
  let rows = [];
  if (variants.length) {
    try {
      const res = await searchAll(variants[0]);
      rows = (res && res.results) || (Array.isArray(res) ? res : []) || [];
    } catch (e) { rows = []; }
  }
  const items = (rows || []).map(function (r, i) {
    const name = r.name || r.title || ('subtitle-' + (i + 1));
    const href = r.href || r.url || '';
    const guid = localGuid(href || name);
    const url = r.url || href;
    const base = {
      guid: guid, id: guid, sid: guid, trim_id: guid, subtitle_guid: guid,
      name: name, title: name, display_title: name,
      file_name: name + '.srt', filename: name + '.srt', file: name + '.srt', fileName: name + '.srt',
      language: lan, lang: lan, lan: lan, languages: [lan], lan_name: lan,
      cn_name: lan === 'zh-CN' ? '简体中文' : lan, en_name: 'Chinese',
      url: url, href: href, subtitle_link: url, download_url: url, download: url,
      release: r.release || '', uploader: r.uploader || '',
      size: Number(r.size || 0), file_size: Number(r.size || 0),
      md5: r.md5 || '', content_hash: r.md5 || '', file_hash: r.md5 || '',
      score: 1, is_zh: 1, codec_type: 'subtitle', codec_name: 'subrip', format: 'srt', ext: 'srt',
      extra_file: 1, is_external: 1, is_bitmap: 0,
      // 官方结构体字段别名（Go 字段名即 JSON 键）
      'FileName': name + '.srt', 'FileSize': Number(r.size || 0), 'FileHash': r.md5 || '',
      'Url': url, 'Language': lan, 'Title': name, 'Release': r.release || '', 'Uploader': r.uploader || '',
      'SubtitleId': guid, 'Score': 1, 'SubtitleType': 'subtitle', 'Ext': 'srt'
    };
    return base;
  });
  // 官方契约（真机日志）：cloudsubtitle.SubtitleSearchResult{Msg string, Code int, Data []SubtitleItem}
  // Go 的 json 解析先精确匹配键名，故同时提供官方大写键与小写别名，两种客户端都能解析。
  const payload = {
    Code: 0, Msg: '', Data: items,
    code: 0, msg: '', data: items,
    subtitles: items, list: items, results: items, items: items, total: items.length
  };
  logSourceRequest(req, params, query, items.length);
  const buf = Buffer.from(JSON.stringify(payload));
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': buf.length });
  res.end(buf);
  return true;
}
