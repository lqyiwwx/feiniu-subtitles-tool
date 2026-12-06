import axios from 'axios';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { loadConfig } from './config.js';

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

export function buildProxyUrl(proxy) {
  if (!proxy || !proxy.type || proxy.type === 'none') return null;
  const host = String(proxy.host || '').trim();
  const port = String(proxy.port || '').trim();
  if (!host || !port) return null;
  let scheme = String(proxy.type).toLowerCase();
  if (scheme === 'socks') scheme = 'socks5';
  const auth = proxy.username ? encodeURIComponent(proxy.username) + ':' + encodeURIComponent(proxy.password || '') + '@' : '';
  return scheme + '://' + auth + host + ':' + port;
}

export function proxyAgents(proxy) {
  const url = buildProxyUrl(proxy);
  if (!url) return null;
  const scheme = url.split('://')[0];
  if (scheme === 'socks4' || scheme === 'socks5') {
    const agent = new SocksProxyAgent(url);
    return { httpAgent: agent, httpsAgent: agent, url: url };
  }
  return { httpAgent: new HttpProxyAgent(url), httpsAgent: new HttpsProxyAgent(url), url: url };
}

let lastAt = 0;
let chain = Promise.resolve();
export function throttle(minGapMs) {
  const gap = Math.max(0, Number(minGapMs) || 0);
  const p = chain.then(function () {
    return new Promise(function (resolve) {
      const wait = Math.max(0, lastAt + gap - Date.now());
      if (wait > 0) setTimeout(function () { lastAt = Date.now(); resolve(); }, wait);
      else { lastAt = Date.now(); resolve(); }
    });
  });
  chain = p.catch(function () {});
  return p;
}

export async function httpGet(url, opts) {
  opts = opts || {};
  const cfg = opts.config || loadConfig();
  const req = (cfg && cfg.request) || {};
  const timeout = opts.timeoutMs != null ? opts.timeoutMs : (req.timeoutMs || 20000);
  const retry = opts.retry != null ? opts.retry : (req.retry != null ? req.retry : 2);
  const gap = opts.minGapMs != null ? opts.minGapMs : (req.minGapMs != null ? req.minGapMs : 700);
  const proxy = opts.proxy != null ? opts.proxy : cfg.proxy;
  const agents = proxyAgents(proxy);
  const headers = Object.assign({
    'User-Agent': opts.ua || DEFAULT_UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
  }, opts.headers || {});
  let attempt = 0;
  let lastErr;
  while (attempt <= retry) {
    try {
      if (!opts.noThrottle) await throttle(gap);
      const resp = await axios.get(url, {
        headers: headers,
        timeout: timeout,
        responseType: opts.binary ? 'arraybuffer' : 'text',
        decompress: true,
        maxRedirects: 5,
        validateStatus: function (s) { return s >= 200 && s < 400; },
        httpAgent: agents ? agents.httpAgent : undefined,
        httpsAgent: agents ? agents.httpsAgent : undefined,
        proxy: false,
        transformResponse: opts.binary ? undefined : [function (d) { return d; }]
      });
      return { status: resp.status, headers: resp.headers, data: resp.data, url: url };
    } catch (e) {
      lastErr = e;
      const st = e.response && e.response.status;
      if (st === 403 || st === 429) {
        const err = new Error('目标站点返回 ' + st + '（被风控或限流），请稍后重试或配置代理');
        err.code = 'BLOCKED'; err.status = st; throw err;
      }
      attempt++;
      if (attempt > retry) break;
      await new Promise(function (r) { setTimeout(r, 800 * attempt); });
    }
  }
  let msg = lastErr && lastErr.message ? lastErr.message : '请求失败';
  if (lastErr && (lastErr.code === 'ECONNABORTED' || /timeout/i.test(msg))) msg = '请求超时';
  const err = new Error(msg); err.code = lastErr && lastErr.code; throw err;
}

export async function testProxy(proxy) {
  const t0 = Date.now();
  const res = { ok: false };
  try {
    const r = await httpGet('https://api.ipify.org?format=json', { proxy: proxy, noThrottle: true, timeoutMs: 12000, retry: 0 });
    const txt = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
    res.exitIp = txt.slice(0, 200);
    res.ok = true;
  } catch (e) { res.ipError = e.message; }
  try {
    const r2 = await httpGet('https://www.subtitlecat.com/', { proxy: proxy, noThrottle: true, timeoutMs: 15000, retry: 0 });
    const body = typeof r2.data === 'string' ? r2.data : String(r2.data);
    const blocked = /just a moment|cf-challenge|challenge-platform/i.test(body.slice(0, 2000));
    res.subtitlecat = { ok: r2.status < 400 && !blocked, status: r2.status, blocked: blocked };
  } catch (e) { res.subtitlecat = { ok: false, error: e.message }; }
  res.ms = Date.now() - t0;
  res.ok = !!(res.ok || (res.subtitlecat && res.subtitlecat.ok));
  return res;
}
