import * as cheerio from 'cheerio';
import { httpGet } from './neta.js';
import { searchVariants } from './naming.js';

const BASE = 'https://www.subtitlecat.com/';

function abs(href) { try { return new URL(href, BASE).href; } catch (e) { return href; } }
function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, ''); }

function parseSearch(html) {
  const $ = cheerio.load(html);
  const rows = [];
  $('table.sub-table tr').each(function (i, tr) {
    const $tr = $(tr);
    const a = $tr.find('td a[href]').first();
    let href = a.attr('href') || '';
    if (!href || !/subs\/\d+\//.test(href) || href.slice(-5) !== '.html') return;
    const name = a.text().trim();
    if (!name) return;
    let joined = '';
    $tr.find('.sub-table__metric-value').each(function (j, m) { joined += ' ' + $(m).text().trim(); });
    const sizeMatch = joined.match(/([\d.]+\s*[KMGT]?B)/i);
    const dlMatch = joined.match(/([\d,]+)\s*downloads?/i);
    const langMatch = joined.match(/(\d+)\s*languages?/i);
    const tdText = $tr.find('td').first().text().trim();
    const tf = /translated from\s+([^)]+?)\)?\s*$/i.exec(tdText);
    const starCell = $tr.find('td.sub-table__stars').first();
    const starText = starCell.text().trim();
    const starTitle = starCell.find('span').attr('title') || '';
    let vote = '';
    if (/👍|good/i.test(starText + ' ' + starTitle)) vote = 'up';
    else if (/👎|bad/i.test(starText + ' ' + starTitle)) vote = 'down';
    rows.push({
      name: name, href: href, url: abs(href),
      vote: vote, voteTitle: starTitle || starText,
      size: sizeMatch ? sizeMatch[1] : '',
      downloads: dlMatch ? parseInt(dlMatch[1].replace(/,/g, ''), 10) : null,
      languages: langMatch ? parseInt(langMatch[1], 10) : null,
      translatedFrom: tf ? tf[1].trim() : '',
      id: (href.match(/subs\/(\d+)\//) || [])[1] || ''
    });
  });
  return rows;
}

export async function searchOne(query, proxy) {
  const url = BASE + 'index.php?search=' + encodeURIComponent(query);
  const r = await httpGet(url, { proxy: proxy, headers: { Referer: BASE } });
  const html = typeof r.data === 'string' ? r.data : String(r.data);
  if (/just a moment|cf-challenge|challenge-platform/i.test(html.slice(0, 2000))) {
    const e = new Error('网站出现人机验证，请稍后重试或配置代理'); e.code = 'BLOCKED'; throw e;
  }
  return parseSearch(html);
}

export async function searchAll(input, proxy) {
  const queries = searchVariants(input);
  const seen = new Map();
  const errors = [];
  for (const q of queries) {
    try {
      const rows = await searchOne(q, proxy);
      const qn = norm(q);
      for (const row of rows) {
        let keep = true;
        if (/\d/.test(q) && qn.length >= 4) keep = norm(row.name).indexOf(qn) !== -1;
        if (!keep) continue;
        if (seen.has(row.href)) {
          const e = seen.get(row.href);
          if (e.queries.indexOf(q) === -1) e.queries.push(q);
          if (!e.vote && row.vote) { e.vote = row.vote; e.voteTitle = row.voteTitle; }
        } else {
          const cloned = Object.assign({}, row);
          cloned.queries = [q];
          seen.set(row.href, cloned);
        }
      }
    } catch (e) { errors.push({ query: q, error: e.message, code: e.code || '' }); }
  }
  return { queries: queries, results: Array.from(seen.values()), errors: errors };
}

export async function getDetail(detailRef, proxy) {
  const url = /^https?:/i.test(detailRef) ? detailRef : abs(detailRef);
  const r = await httpGet(url, { proxy: proxy, headers: { Referer: BASE } });
  const html = typeof r.data === 'string' ? r.data : String(r.data);
  const $ = cheerio.load(html);
  const langs = [];
  $('.sub-single').each(function (i, el) {
    const $el = $(el);
    const language = ($el.find('span').first().text() || '').trim();
    let href = '';
    $el.find('a[href]').each(function (j, x) {
      const h = $(x).attr('href') || '';
      if (/\.(srt|ass|ssa|vtt|sub)$/i.test(h) && !href) href = h;
    });
    if (!href) return;
    const m = href.match(/-([A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?)\.(srt|ass|ssa|vtt|sub)$/i);
    const tag = m ? m[1] : '';
    const ext = m ? ('.' + m[2].toLowerCase()) : '.srt';
    langs.push({ language: language, tag: tag, ext: ext, href: href, url: abs(href), isChinese: /chinese/i.test(language) || /^zh/i.test(tag) });
  });
  const uniq = []; const s = new Set();
  for (const l of langs) { if (!s.has(l.href)) { s.add(l.href); uniq.push(l); } }
  return { url: url, title: $('title').text().trim(), languages: uniq };
}

export function pickChinese(languages) {
  if (!languages || !languages.length) return null;
  const score = function (raw) {
    // 详情页语言项可能是纯字符串（如 'zh-CN'），也可能是 {tag,language,url,...} 对象
    const l = (typeof raw === 'string') ? { tag: raw, language: raw } : (raw || {});
    const t = String(l.tag || '').toLowerCase();
    const n = String(l.language || '').toLowerCase();
    if (t === 'zh-cn' || /chinese \(simplified\)/.test(n)) return 100;
    if (t === 'zh' || t === 'chs' || (/chinese/.test(n) && !/traditional/.test(n))) return 90;
    if (t === 'zh-tw' || /chinese \(traditional\)/.test(n)) return 70;
    if (t.indexOf('zh') === 0) return 60;
    return 0;
  };
  let best = null; let bs = 0;
  for (const l of languages) {
    const sc = score(l);
    if (sc > bs) { bs = sc; best = (typeof l === 'string') ? { tag: l, language: l, url: '', ext: '.srt' } : l; }
  }
  return bs > 0 ? best : null;
}

export async function downloadSubtitle(subUrl, refererUrl, proxy) {
  const r = await httpGet(subUrl, { proxy: proxy, binary: true, headers: { Referer: refererUrl || BASE, Accept: '*/*' } });
  return Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data);
}
