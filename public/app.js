(function () {
  'use strict';
  var BASE = location.pathname.indexOf('/app/subtitlecat') === 0 ? '/app/subtitlecat' : '';
  var state = { roots: [], path: null, hint: '', scanItems: [], activeVideo: null, proxy: null, pollTimer: null, starTargets: {}, openRow: null, searchSnapshot: null, cfgCache: null, scanCfg: {}, version: '未知', scanPage: 1, scanSort: 'name', scanDir: 'asc', scanFilter: '', onlyMissingFilter: false, histPage: 1, histSort: 'time', histDir: 'desc', histItems: [], autoItems: [], searchSort: 'name', searchDir: 'asc' };

  function api(path, opts) {
    opts = opts || {};
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      opts.body = JSON.stringify(opts.body);
    }
    var url = new URL(BASE + path, location.href).href;
    opts.cache = 'no-store';
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (r) {
      if (tm) clearTimeout(tm);
      return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) throw new Error((j && j.error) ? j.error : ('HTTP ' + r.status)); return j; });
    }).catch(function (e) { if (tm) clearTimeout(tm); throw e; });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function $(id) { return document.getElementById(id); }
  function codeFromBase(b) { var m = b.match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/); return m ? (m[1].toUpperCase() + '-' + m[2]) : b; }
  function toast(msg, isErr) { var t = $('toast'); if (!t) return; t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); clearTimeout(t._tm); t._tm = setTimeout(function () { t.className = 'toast hidden'; }, 3800); }
  function openModal(title) { $('modal-title').textContent = title; $('modal-body').innerHTML = ''; $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }
  function volPath(p) { var s = String(p || '').replace(/\\/g, '/'); var m = s.match(/\/vol\d+(\/.*)?$/); return m ? m[0] : s; }
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); res(); } catch (e) { rej(e); }
      document.body.removeChild(ta);
    });
  }

  var LANG_NAMES = {
    en:'英语', zh:'中文', 'zh-cn':'中文简体', 'zh-tw':'中文繁体', 'zh-hk':'中文繁体', chs:'中文简体', cht:'中文繁体',
    ja:'日语', ko:'韩语', fr:'法语', de:'德语', es:'西班牙语', it:'意大利语', pt:'葡萄牙语', ru:'俄语',
    ar:'阿拉伯语', nl:'荷兰语', tr:'土耳其语', vi:'越南语', th:'泰语', id:'印尼语', hi:'印地语', 'pt-br':'葡萄牙语(巴西)',
    cs:'捷克语', da:'丹麦语', fi:'芬兰语', el:'希腊语', he:'希伯来语', hu:'匈牙利语', is:'冰岛语', no:'挪威语', pl:'波兰语', ro:'罗马尼亚语', sk:'斯洛伐克语', sv:'瑞典语', uk:'乌克兰语',
    bg:'保加利亚语', hr:'克罗地亚语', sr:'塞尔维亚语', sl:'斯洛文尼亚语', et:'爱沙尼亚语', lv:'拉脱维亚语', lt:'立陶宛语', ca:'加泰罗尼亚语', eu:'巴斯克语', ga:'爱尔兰语',
    ms:'马来语', tl:'他加禄语', fa:'波斯语', ur:'乌尔都语', bn:'孟加拉语', ta:'泰米尔语', te:'泰卢固语', mr:'马拉地语', gu:'古吉拉特语', kn:'卡纳达语', ml:'马拉雅拉姆语',
    sw:'斯瓦希里语', af:'南非荷兰语', sq:'阿尔巴尼亚语', mk:'马其顿语', bs:'波斯尼亚语', cy:'威尔士语', la:'拉丁语'
  };
  function languageCN(tag, name) {
    tag = String(tag || '').toLowerCase(); name = String(name || '').trim();
    var cn = LANG_NAMES[tag] || '';
    if (!cn && /chinese/i.test(name)) cn = /traditional|繁體|繁体/i.test(name) ? '中文繁体' : '中文简体';
    if (!cn && /english/i.test(name)) cn = '英语';
    if (!cn && /japanese/i.test(name)) cn = '日语';
    if (!cn && /korean/i.test(name)) cn = '韩语';
    if (!cn && /french/i.test(name)) cn = '法语';
    if (!cn && /german/i.test(name)) cn = '德语';
    if (!cn && /spanish/i.test(name)) cn = '西班牙语';
    if (!cn && /portuguese/i.test(name)) cn = '葡萄牙语';
    if (!cn && /russian/i.test(name)) cn = '俄语';
    return cn;
  }
  function langLabel(l) {
    var tag = String(l.tag || '').toLowerCase();
    var name = String(l.language || '').trim();
    var cn = languageCN(tag, name);
    var isZh = /^(zh|chs|cht)/i.test(tag) || /chinese|中文/i.test(name);
    var isEn = /^en/i.test(tag) || /english|英语/i.test(name);
    return { tag: tag || '未知', name: name || cn || '未知', cn: cn || '未知', isZh: !!isZh, isEn: !!isEn };
  }

  function updateChip(p) { var c = $('proxy-chip'); if (!c) return; if (!p || !p.type || p.type === 'none') { c.textContent = '代理：未设置'; c.className = 'chip'; } else { c.textContent = '代理：' + p.type + ' ' + (p.host || '') + ':' + (p.port || ''); c.className = 'chip on'; } }
  function fillProxy(p) { p = p || {}; $('px-type').value = p.type || 'none'; $('px-host').value = p.host || ''; $('px-port').value = p.port || ''; $('px-user').value = p.username || ''; $('px-pass').value = p.password || ''; updateChip(p); }
  function readProxy() { return { type: $('px-type').value, host: $('px-host').value.trim(), port: $('px-port').value.trim(), username: $('px-user').value.trim(), password: $('px-pass').value }; }
  function saveProxy() { return api('/api/config', { method: 'POST', body: { proxy: readProxy() } }).then(function (r) { state.proxy = r.config.proxy; updateChip(r.config.proxy); toast('代理设置已保存'); }).catch(function (e) { toast('保存失败：' + e.message, true); }); }
  function testProxy() {
    var el = $('proxy-result'); el.textContent = '测试中…';
    api('/api/proxy/test', { method: 'POST', body: { proxy: readProxy() } }).then(function (r) {
      var parts = [r.ok ? '✅ 可用' : '❌ 不可用'];
      if (r.exitIp) parts.push('出口IP: ' + String(r.exitIp).replace(/[{}"\s]/g, '').replace('ip:', '').slice(0, 40));
      if (r.subtitlecat) parts.push('SubtitleCat: ' + (r.subtitlecat.ok ? '正常' : '异常'));
      parts.push(r.ms + 'ms'); el.textContent = parts.join(' · ');
    }).catch(function (e) { el.textContent = '测试失败：' + e.message; });
  }

  function rootChecklist(el, selected) {
    if (!el) return;
    selected = selected || [];
    var list = state.roots.slice();
    selected.forEach(function (p) { if (list.indexOf(p) === -1) list.push(p); });
    el.innerHTML = list.length ? list.map(function (p) {
      return '<label class="check rootcheck"><input type="checkbox" value="' + esc(p) + '"' + (selected.indexOf(p) !== -1 ? ' checked' : '') + '> <span>' + esc(p) + '</span></label>';
    }).join('') : '<div class="empty">尚未授权任何目录，请到飞牛应用设置里授权影片文件夹。</div>';
  }
  function checkedRoots(el) {
    var out = [];
    if (!el) return out;
    var boxes = el.querySelectorAll('input[type=checkbox]');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) out.push(boxes[i].value);
    return out;
  }
  function scheduleMode() { return $('sch-mode') ? $('sch-mode').value : 'daily'; }
  function toggleSchMode() {
    var m = scheduleMode();
    if ($('sch-weekday-wrap')) $('sch-weekday-wrap').classList.toggle('hidden', m !== 'weekly');
    if ($('sch-monthday-wrap')) $('sch-monthday-wrap').classList.toggle('hidden', m !== 'monthly');
  }
  function fillScheduleFromCfg() {
    var cfg = state.cfgCache || {};
    var s = cfg.schedule || {};
    var rt = cfg.realtime || {};
    if ($('sch-enabled')) $('sch-enabled').checked = !!s.enabled;
    if ($('sch-mode')) $('sch-mode').value = s.mode || 'daily';
    if ($('sch-weekday')) $('sch-weekday').value = String(s.weekday || 0);
    if ($('sch-monthday')) $('sch-monthday').value = s.monthday || 1;
    if ($('sch-time')) $('sch-time').value = s.time || '03:00';
    if ($('sch-autodl')) $('sch-autodl').checked = !!s.autoDownload;
    if ($('sch-dl-mode')) $('sch-dl-mode').value = s.downloadMode || 'most';
    if ($('sch-max')) $('sch-max').value = Number(s.maxDownload || 10) === 5 ? 10 : Number(s.maxDownload || 10);
    if ($('rt-enabled')) $('rt-enabled').checked = !!rt.enabled;
    if ($('rt-autodl')) $('rt-autodl').checked = rt.autoDownload !== false;
    if ($('rt-mode')) $('rt-mode').value = rt.watchMode || 'native';
    if ($('rt-dl-mode')) $('rt-dl-mode').value = rt.downloadMode || 'most';
    if ($('rt-max')) $('rt-max').value = Number(rt.maxDownload || 10) === 5 ? 10 : Number(rt.maxDownload || 10);
    toggleSchMode();
    rootChecklist($('sch-roots'), s.roots || (s.root ? [s.root] : []));
    rootChecklist($('rt-roots'), rt.roots || []);
  }
  function saveSchedule() {
    var roots = checkedRoots($('sch-roots'));
    if (!roots.length) { $('sch-result').textContent = '请至少选择一个扫描目录'; toast('请至少选择一个扫描目录', true); return; }
    var s = { enabled: $('sch-enabled').checked, mode: scheduleMode(), time: $('sch-time').value, weekday: Number($('sch-weekday').value), monthday: Number($('sch-monthday').value),
      roots: roots, root: roots[0], autoDownload: $('sch-autodl').checked, downloadMode: $('sch-dl-mode').value, maxDownload: Number($('sch-max').value) };
    api('/api/config', { method: 'POST', body: { schedule: s } }).then(function () { $('sch-result').textContent = '✅ 已保存（' + new Date().toLocaleTimeString() + '）'; toast('定时设置已保存'); }).catch(function (e) { $('sch-result').textContent = '保存失败：' + e.message; });
  }
  function saveRealtime() {
    var roots = checkedRoots($('rt-roots'));
    if (!roots.length) { $('rt-result').textContent = '请至少选择一个检测目录'; toast('请至少选择一个检测目录', true); return; }
    var r = { enabled: $('rt-enabled').checked, roots: roots, watchMode: $('rt-mode') ? $('rt-mode').value : 'native', autoDownload: $('rt-autodl') ? $('rt-autodl').checked : true, downloadMode: $('rt-dl-mode').value, maxDownload: Number($('rt-max').value) };
    api('/api/config', { method: 'POST', body: { realtime: r } }).then(function () { $('rt-result').textContent = '✅ 已保存（' + new Date().toLocaleTimeString() + '）'; toast('实时设置已保存'); }).catch(function (e) { $('rt-result').textContent = '保存失败：' + e.message; });
  }

  function updateScanMaxVisibility() { var sel = $('scan-dl-mode'), lab = $('scan-max-label'); if (!sel || !lab) return; if (sel.value === 'all') lab.classList.remove('hidden'); else lab.classList.add('hidden'); }
  function fillTakeoverFromCfg() { var t = (state.cfgCache || {}).takeover || {}; if ($('tk-enabled')) $('tk-enabled').checked = t.enabled !== false; if ($('tk-search')) $('tk-search').checked = t.search !== false; if ($('tk-download')) $('tk-download').checked = t.download !== false; }
  function saveTakeover() { var t = { enabled: $('tk-enabled').checked, search: $('tk-search').checked, download: $('tk-download').checked }; api('/api/config', { method: 'POST', body: { takeover: t } }).then(function () { $('tk-result').textContent = '✅ 已保存（' + new Date().toLocaleTimeString() + '）'; toast('接管设置已保存'); }).catch(function (e) { $('tk-result').textContent = '保存失败：' + e.message; }); }
  function checkTakeover() { var box = $('tk-status'); if (!box) return; box.classList.remove('hidden'); box.innerHTML = '检测中…'; api('/api/takeover/status').then(function (r) { var f = r.flags || {}; function row(k, v, ok) { return '<div>' + (ok === true ? '✅' : ok === false ? '❌' : '⚠️') + ' ' + k + '：' + esc(String(v)) + '</div>'; } var h = ''; h += row('总开关', f.enabled ? '已开启' : '已关闭', f.enabled); h += row('搜索接管', f.search ? '已开启' : '已关闭', f.search); h += row('下载接管', f.download ? '已开启' : '已关闭', f.download); h += row('接管状态', r.active ? '已接管影视 socket' : '未接管', !!r.active); h += row('桥进程', r.pidAlive ? ('运行中 PID ' + (r.pid || '')) : '未运行', !!r.pidAlive); h += row('前端注入', r.injected ? '已注入影视页面' : '未注入', !!r.injected); h += row('最近影片', r.lastMedia ? (r.lastMedia.name || r.lastMedia.path || '有') : '暂无', null); var p = r.searchProbe; if (p) { h += '<div style="margin-top:8px;font-weight:600">🔍 搜索自检（用最近影片番号实搜）</div>'; h += row('搜索词', p.query || '—', null); h += row('命中字幕', (p.count != null ? p.count + ' 条' : '—'), (p.count > 0)); h += row('含中文', p.hasChinese ? '有中文字幕' : (p.count > 0 ? '仅外文' : '无'), null); if (p.queries && p.queries.length) h += row('实际查询', p.queries.join(' / '), null); if (p.sample && p.sample.length) h += row('样例', p.sample.join(' | '), null); if (p.error) h += row('搜索错误', p.error, false); if (p.errors && p.errors.length) h += row('部分失败', p.errors.join(' | '), false); } if (r.hint) h += '<div class="muted" style="margin-top:6px">💡 ' + esc(r.hint) + '</div>'; var sm = r.scriptMeta || {}; h += '<div style="margin-top:8px;font-weight:600">🔧 脚本同步诊断</div>'; h += row('应用版本', sm.appVersion || '—', null); h += row('源脚本标记', sm.source || '—', null); h += row('影视实际脚本', sm.live || '未部署', !!(sm.live)); h += row('脚本是否同步', (sm.live && sm.source && sm.live === sm.source) ? '一致' : '不一致（影视可能用旧脚本，需清缓存/重启）', !!(sm.live && sm.source && sm.live === sm.source)); var hb = r.injectHeartbeat; if (hb) { h += '<div style="margin-top:8px;font-weight:600">📺 影视页面心跳</div>'; h += row('阶段', hb.phase === 'boot' ? '已加载' : hb.phase === 'hooked' ? '已挂钩字幕按钮' : hb.phase === 'search' ? '已搜索' : hb.phase === 'error' ? '搜索报错' : (hb.phase || '—'), !!hb.phase); h += row('心跳新鲜', sm.fresh ? '是（2分钟内）' : '否（>2分钟，影视页可能已关闭或脚本未运行）', !!sm.fresh); h += row('影视里搜索词', hb.query || '—', null); h += row('影视里命中', (hb.count != null ? hb.count + ' 条' : '—'), (hb.count > 0)); if (hb.error) h += row('影视里错误', hb.error, false); h += row('心跳时间', hb.at || '—', null); } else { h += '<div class="muted" style="margin-top:8px">📺 影视页面尚未上报心跳：在飞牛影视播放影片后点一次左下角「🎬 让尘字幕」按钮。</div>'; } if (r.logTail) h += '<pre style="max-height:160px;overflow:auto;background:#1a1a1e;padding:8px;border-radius:6px;font-size:11px;margin-top:8px">' + esc(r.logTail) + '</pre>'; box.innerHTML = h; }).catch(function (e) { box.innerHTML = '检测失败：' + esc(e.message); }); }
  function loadConfig() { return api('/api/config').then(function (cfg) { state.cfgCache = cfg; state.proxy = cfg.proxy; fillProxy(cfg.proxy); fillScheduleFromCfg(); fillTakeoverFromCfg(); state.scanCfg = cfg.scan || {}; if ($('scan-autodl')) { $('scan-autodl').checked = !!state.scanCfg.autoDownload; if ($('scan-dl-mode')) { $('scan-dl-mode').value = state.scanCfg.downloadMode || 'none'; updateScanMaxVisibility(); } if ($('scan-max')) $('scan-max').value = Number(state.scanCfg.maxDownload || 10) === 5 ? 10 : Number(state.scanCfg.maxDownload || 10); } }).catch(function (e) { updateChip(null); toast('配置加载失败：' + e.message, true); }); }
  function loadVersion() { var c = $('version-chip'); return api('/api/health').then(function (h) { state.version = h && h.version ? h.version : '未知'; if (c) { c.textContent = '当前版本：v' + state.version; c.className = 'chip version on'; } }).catch(function () { if (c) { c.textContent = '当前版本：未知'; c.className = 'chip version'; } }); }
  function renderRoots() {
    var el = $('roots'); if (!el) return;
    el.innerHTML = state.roots.length ? state.roots.map(function (p) { return '<button class="rootchip' + (p === state.path ? ' active' : '') + '" data-action="pick-root" data-path="' + esc(p) + '">📁 ' + esc(p) + '</button>'; }).join('') : '<div class="empty">' + esc(state.hint || '尚未授权任何目录，请到飞牛应用设置里授权影片文件夹。') + '</div>';
    fillScheduleFromCfg();
  }
  function loadRoots() { return api('/api/roots').then(function (r) { state.roots = r.roots || []; state.hint = r.hint || ''; if (!state.path && state.roots.length) { var saved = null; try { saved = window.localStorage.getItem('subtitlecat.scanPath'); } catch (e) { saved = null; } state.path = state.roots.indexOf(saved) !== -1 ? saved : state.roots[0]; } renderRoots(); }).catch(function (e) { state.roots = []; renderRoots(); toast('目录加载失败：' + e.message, true); }); }

  function setScanButton(s) {
    var b = $('btn-scan'), stop = $('btn-stop');
    if (!b) return;
    if (s.state === 'scanning') { b.textContent = '⏸ 暂停扫描'; b.className = 'warn'; stop.classList.remove('hidden'); }
    else if (s.state === 'paused') { b.textContent = '▶ 继续扫描'; b.className = 'primary'; stop.classList.remove('hidden'); }
    else if (s.state === 'done' || s.state === 'stopped') { b.textContent = '↻ 重新扫描'; b.className = 'primary'; stop.classList.add('hidden'); }
    else { b.textContent = '▶ 开始扫描'; b.className = 'primary'; stop.classList.add('hidden'); }
    state.scanState = s.state;
  }
  function pollScan() {
    return api('/api/scan/status').then(function (s) {
      setScanButton(s);
      var pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
      $('scan-progress').style.width = pct + '%';
      if (s.state === 'scanning' || s.state === 'paused') {
        $('scan-summary').textContent = '扫描中 ' + s.done + '/' + s.total + (s.state === 'paused' ? '（已暂停）' : '') + '…';
      } else if (s.state === 'done') {
        $('scan-summary').textContent = '扫描完成'; state.pollTimer && clearInterval(state.pollTimer); state.pollTimer = null; loadScanResult();
      } else if (s.state === 'idle' && s.err) { $('scan-summary').textContent = '扫描失败：' + s.err; state.pollTimer && clearInterval(state.pollTimer); state.pollTimer = null; }
    }).catch(function () {});
  }
  function startPolling() { if (state.pollTimer) clearInterval(state.pollTimer); state.pollTimer = setInterval(pollScan, 700); return pollScan(); }
  function toggleScan() {
    api('/api/scan/status').then(function (s) {
      if (s.state === 'scanning') api('/api/scan/pause', { method: 'POST' }).then(pollScan);
      else if (s.state === 'paused') api('/api/scan/resume', { method: 'POST' }).then(pollScan);
      else startScan();
    });
  }
  function stopScan() { api('/api/scan/stop', { method: 'POST' }).then(function () { state.pollTimer && clearInterval(state.pollTimer); state.pollTimer = null; pollScan(); }); }
  function startScan() {
    var p = state.path || state.roots[0];
    if (!p) { toast('请先授权或选择目录', true); return; }
    state.path = p; try { window.localStorage.setItem('subtitlecat.scanPath', p); } catch (e) {} renderRoots();
    var auto = !!($('scan-autodl') && $('scan-autodl').checked);
    var mode = $('scan-dl-mode') ? $('scan-dl-mode').value : 'none';
    var max = $('scan-max') ? Number($('scan-max').value) || 5 : 5;
    api('/api/scan/start', { method: 'POST', body: { path: p, autoDownload: auto, downloadMode: mode === 'none' ? 'most' : mode, maxDownload: max } }).then(function () { $('scan-summary').textContent = '扫描中…'; startPolling(); }).catch(function (e) { toast('启动失败：' + e.message, true); });
  }
  function pageBar(elId, total, page, pageSize) {
    var el = $(elId); if (!el) return;
    var pages = Math.max(1, Math.ceil(total / pageSize));
    if (page > pages) page = pages;
    var html = '<button class="ghost sm" data-action="page-prev" data-target="' + elId + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><span class="muted">' + page + ' / ' + pages + ' · 共 ' + total + ' 条</span><button class="ghost sm" data-action="page-next" data-target="' + elId + '"' + (page >= pages ? ' disabled' : '') + '>下一页</button>';
    el.innerHTML = html; return page;
  }
  function statusRank(v) { return v.hasChinese ? 2 : (v.hasSubtitle ? 1 : 0); }
  function viewSlice(items, page, size) { var s = Math.max(0, (page - 1) * size); return items.slice(s, s + size); }
  function loadScanResult() {
    return api('/api/scan/result').then(function (r) {
      var res = r.result;
      if (!res || !res.items) { $('scan-table').innerHTML = '<div class="empty">暂无扫描结果，点「开始扫描」</div>'; if ($('scan-pager')) $('scan-pager').innerHTML = ''; return; }
      state.scanItems = res.items;
      $('scan-summary').textContent = '扫描于 ' + new Date(res.time).toLocaleString() + ' · ' + res.total + ' 部影片 · ' + res.withChinese + ' 部已有中文';
      renderScan();
    }).catch(function () {});
  }
  function renderScan() {
    var items = (state.scanItems || []).filter(function (v) { return (!state.scanFilter || (v.name || '').toLowerCase().indexOf(state.scanFilter) !== -1) && (!state.onlyMissingFilter || !v.hasChinese); });
    var dir = state.scanDir === 'asc' ? 1 : -1;
    items.sort(function (a, b) {
      var x, y;
      if (state.scanSort === 'status') { x = statusRank(a); y = statusRank(b); if (x === y) { x = (a.name || '').toLowerCase(); y = (b.name || '').toLowerCase(); } }
      else { x = (a.name || '').toLowerCase(); y = (b.name || '').toLowerCase(); }
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
    if (!items.length) { $('scan-table').innerHTML = '<div class="empty">没有匹配的影片</div>'; if ($('scan-pager')) $('scan-pager').innerHTML = ''; return; }
    state.scanPage = pageBar('scan-pager', items.length, state.scanPage, 20) || state.scanPage;
    var view = viewSlice(items, state.scanPage, 20);
    var rows = view.map(function (v) {
      var idx = state.scanItems.indexOf(v);
      var sub = v.hasChinese ? '<span class="tag ok">存在中文字幕</span>' : (v.hasSubtitle ? '<span class="tag warn">有字幕·无中文</span>' : '<span class="tag no">不存在字幕</span>');
      var dl = v.downloadedCount ? ' <span class="tag ok">已下载 ' + v.downloadedCount + '</span>' : '';
      var full = volPath(v.path);
      return '<tr><td data-label="影片名称"><div class="namecell" data-action="copy-path" data-path="' + esc(full) + '" title="点击复制完整路径">' + esc(v.name) + '</div></td>' +
        '<td data-label="字幕状态"><button class="tagbtn" data-action="subtitle-list" data-idx="' + idx + '" title="查看字幕列表">' + sub + '</button>' + dl + '</td>' +
        '<td data-label="操作"><button class="primary sm" data-action="search-scan" data-idx="' + idx + '">搜索字幕</button></td></tr>';
    }).join('');
    var nameCls = state.scanSort === 'name' ? (' sortable ' + state.scanDir) : ' sortable';
    var statusCls = state.scanSort === 'status' ? (' sortable ' + state.scanDir) : ' sortable';
    $('scan-table').innerHTML = '<table class="tbl"><thead><tr><th class="' + nameCls + '" data-action="scan-sort" data-sort="name">影片名称</th><th class="' + statusCls + '" data-action="scan-sort" data-sort="status">字幕状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function openSearchFor(v) {
    state.activeVideo = v;
    openModal('搜索字幕 · ' + v.base);
    var q = codeFromBase(v.base);
    $('modal-body').innerHTML = '<div class="searchbar"><input id="q-input" value="' + esc(q) + '" placeholder="番号，如 juq-519"><button class="primary" data-action="do-search">搜索（带杠/不带杠）</button></div><div id="search-status" class="muted"></div><div id="search-results"></div>';
    doSearch(q);
  }
  function doSearch(q) {
    var av = state.activeVideo; if (!av) return;
    $('search-status').textContent = '搜索中…'; $('search-results').innerHTML = '';
    api('/api/search', { method: 'POST', body: { query: q, dir: av.dir, base: av.base } }).then(function (r) {
      state.searchSnapshot = (r.results || []).slice().sort(function (a, b) { var x = String(a.name || a.sourceName || '').toLowerCase(); var y = String(b.name || b.sourceName || '').toLowerCase(); return (x < y ? -1 : x > y ? 1 : 0); });
      state.searchSort = 'name'; state.searchDir = 'asc'; state.searchPage = 1;
      var parts = ['已搜索：' + (r.queries || []).join(' / ')];
      if (r.errors && r.errors.length) parts.push('部分失败：' + r.errors.length + ' 项');
      $('search-status').textContent = parts.join(' · '); renderResults(state.searchSnapshot);
    }).catch(function (e) { $('search-status').textContent = '搜索失败：' + e.message; });
  }
  function renderResults(list) {
    if (!list.length) { $('search-results').innerHTML = '<div class="empty">没有找到字幕</div>'; return; }
    state.searchPage = pageBar('search-pager', list.length, state.searchPage || 1, 10) || 1;
    var pageItems = viewSlice(list, state.searchPage, 10);
    $('search-results').innerHTML = pageItems.map(function (r) {
      var i = list.indexOf(r);
      var meta = [r.size, r.downloads != null ? (r.downloads + ' 下载') : '', r.languages != null ? (r.languages + ' 语言') : ''].filter(Boolean).map(esc).join(' · ');
      var dl = r.downloaded ? '<span class="tag ok">已下载</span>' : '';
      var vote = r.vote === 'up' ? '<span class="tag ok" title="' + esc(r.voteTitle || '用户好评') + '">👍 好评</span>' : (r.vote === 'down' ? '<span class="tag no" title="' + esc(r.voteTitle || '用户差评') + '">👎 差评</span>' : '');
      var dlMeta = r.downloaded ? '<div class="r-meta dl-meta">本地文件：' + esc(r.downloadedFile || '—') + '</div><div class="r-meta dl-meta">下载时间：' + esc(fmtTime(r.downloadedTime) || '—') + '</div>' : '';
      var star = r.downloaded ? '<button class="ghost sm star' + (r.starred ? ' on' : '') + '" data-action="star" data-id="' + esc(r.downloadedId || '') + '" data-file="' + esc(r.downloadedFile || '') + '" data-star="' + (r.starred ? '0' : '1') + '" title="' + (r.starred ? '取消精品标记' : '标记为精品字幕') + '">' + (r.starred ? '★' : '☆') + '</button>' : '';
      var key = 's' + i; state.starTargets[key] = { id: r.downloadedId || '', file: r.downloadedFile || '' };
      var href = r.url || ('https://www.subtitlecat.com/' + r.href);
      var open = state.openRow === i;
      return '<div class="result"><div class="r-main"><div class="r-name"><a class="orig-link" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(r.name || r.sourceName || 'SubtitleCat 字幕') + ' ↗</a> ' + dl + ' ' + vote + '</div><div class="r-meta">' + meta + '</div>' + dlMeta + '</div>' +
        '<div class="r-actions">' + star + '<button class="ghost sm lang-toggle' + (open ? ' open' : '') + '" data-action="lang-toggle" data-row="' + i + '">' + (open ? '▲ 收起语言' : '▼ 选语言') + '</button><button class="primary sm" data-action="dl-cn" data-href="' + esc(r.href) + '" data-name="' + esc(r.name) + '">下载中文</button></div>' +
        '<div class="lang-drop' + (open ? '' : ' hidden') + '" id="lang-row-' + i + '"></div></div>';
    }).join('') + '<div class="pager" id="search-pager"></div>';
    pageBar('search-pager', list.length, state.searchPage, 10);
  }
  function toggleLangRow(i) {
    var el = $('lang-row-' + i); if (!el) return;
    if (!el.classList.contains('hidden')) { el.classList.add('hidden'); state.openRow = null; renderResults(state.searchSnapshot || []); return; }
    if (state.openRow != null) { var old = $('lang-row-' + state.openRow); if (old) old.classList.add('hidden'); }
    state.openRow = i; renderResults(state.searchSnapshot || []);
    el = $('lang-row-' + i); if (!el) return;
    if (el.dataset.loaded === '1') return;
    el.innerHTML = '<div class="muted">加载语言…</div>'; el.dataset.loaded = '1';
    var r = state.searchSnapshot && state.searchSnapshot[i];
    api('/api/detail', { method: 'POST', body: { href: r.href } }).then(function (d) {
      var items = (d.languages || []).map(function (l) {
        var lb = langLabel(l);
        var cls = 'langcard' + (lb.isZh ? ' zh' : '') + (lb.isEn ? ' en' : '');
        var label = '<span class="langcode">' + esc(lb.tag) + '</span><span class="langname' + (lb.isZh ? ' zh' : '') + (lb.isEn ? ' en' : '') + '">' + esc(lb.cn) + '</span>';
        return '<button class="' + cls + '" data-action="dl-lang" data-href="' + esc(r.href) + '" data-tag="' + esc(l.tag) + '" title="点击下载 ' + esc(lb.tag + ' ' + lb.cn) + '">' + label + '</button>';
      }).join('');
      el.innerHTML = '<div class="lang-grid">' + (items || '<div class="empty">无可用下载语言</div>') + '</div>';
    }).catch(function (e) { el.innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; });
  }
  function fmtSize(n) { n = Number(n || 0); if (!n) return '—'; return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB'; }
  function fmtTime(t) { if (!t) return ''; try { return new Date(t).toLocaleString(); } catch (e) { return ''; } }
  function starButton(h) {
    if (!h || !h.id) return '';
    return '<button class="ghost sm star' + (h.star ? ' on' : '') + '" data-action="star" data-id="' + esc(h.id) + '" data-file="' + esc(h.fileName || '') + '" data-star="' + (h.star ? '0' : '1') + '" title="' + (h.star ? '取消精品标记' : '标记为精品字幕') + '">' + (h.star ? '★' : '☆') + '</button>';
  }
  function subRow(h, loc, src) {
    var sa = state.activeVideo;
    var srcName = (src && src.name) || (h && h.sourceName) || '';
    var url = (src && (src.url || (src.href ? 'https://www.subtitlecat.com/' + String(src.href).replace(/^\//, '') : ''))) || (h && h.pageUrl) || '';
    var nm = srcName ? (url ? '<a class="orig-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(srcName) + ' ↗</a>' : esc(srcName)) : '<span class="muted">' + esc((loc && loc.name) || (h && h.fileName) || '') + '</span>';
    var lang = (loc && loc.lang) || (h && h.langTag) || '';
    var cn = languageCN(lang, (h && h.language) || '');
    var size = (loc && loc.size != null) ? loc.size : (h && h.bytes);
    var time = h && h.time;
    var starred = (loc && loc.star) || (h && h.star);
    var tag = cn ? '<span class="tag ok">' + esc(cn) + '</span>' : '<span class="tag">未知</span>';
    var origin = h ? (h.auto ? '<span class="tag q">定时下载</span>' : '<span class="tag ok">手动下载</span>') : '<span class="tag">本地</span>';
    var meta = [size != null ? ('大小 ' + fmtSize(size)) : '', time ? ('下载 ' + fmtTime(time)) : '', loc && loc.name ? ('本地文件：' + esc(loc.name)) : ''].filter(Boolean).join(' · ');
    var rename = loc && sa && !/\.(zh|zh-cn|zh-tw)(\.\d+)?\./i.test(loc.name) ? '<button class="ghost sm" data-action="rename" data-file="' + esc(loc.name) + '">重命名为规范名</button>' : '';
    return '<div class="result"><div class="r-main"><div class="r-name">' + nm + ' ' + (starred ? '<span class="tag star-tag">★ 精品</span>' : '') + ' ' + tag + ' ' + origin + '</div><div class="r-meta">' + meta + '</div></div><div class="r-actions">' + starButton(h) + rename + '</div></div>';
  }
  function refreshSubtitleList(v) {
    if (!v) return;
    return api('/api/subtitles?dir=' + encodeURIComponent(v.dir) + '&base=' + encodeURIComponent(v.base)).then(function (d) {
      var locals = d.local || [], onlines = d.online || [], used = {}, rows = [];
      onlines.forEach(function (h) {
        var li = -1;
        for (var i = 0; i < locals.length; i++) { if (!used[i] && locals[i].name === h.fileName) { li = i; break; } }
        if (li >= 0) used[li] = true;
        var src = null;
        var srcs = (state.scanItems || []).filter(function (x) { return x.dir === v.dir && x.base === v.base; })[0];
        if (srcs && srcs.downloadedSources) src = srcs.downloadedSources.filter(function (x) { return x.name === h.sourceName || x.href === h.sourceHref || x.url === h.sourceUrl; })[0];
        rows.push(subRow(h, li >= 0 ? locals[li] : null, src));
      });
      locals.forEach(function (s, i) { if (!used[i]) rows.push(subRow(null, s, null)); });
      $('modal-body').innerHTML = rows.length ? ('<div class="list-tip">搜索结果名称即原页链接；本地文件与下载记录合并同行；☆ 加精品标记</div>' + rows.join('')) : '<div class="empty">暂无字幕，点字幕状态旁按钮搜索并下载</div>';
    }).catch(function (e) { $('modal-body').innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; });
  }
  function openSubtitleList(v) { state.activeVideo = v; openModal('字幕列表 · ' + v.base); $('modal-body').innerHTML = '<div class="muted">加载中…</div>'; return refreshSubtitleList(v); }
  function doDownload(href, tag, name) {
    var av = state.activeVideo; if (!av) return;
    toast('下载中…');
    api('/api/download', { method: 'POST', body: Object.assign({ dir: av.dir, base: av.base, href: href, onExisting: 'keep' }, tag ? { tag: tag } : {}, name ? { sourceName: name } : {}) }).then(function (r) {
      toast('✅ 已保存：' + r.fileName);
      loadScanResult().then(function () {
        if (!$('modal').classList.contains('hidden') && state.activeVideo && state.activeVideo.base === av.base) refreshSubtitleList(av);
      });
      loadHistory();
    }).catch(function (e) { toast('下载失败：' + e.message, true); });
  }
  function doRename(file) {
    var av = state.activeVideo; if (!av) return;
    api('/api/rename-existing', { method: 'POST', body: { dir: av.dir, base: av.base, file: file } }).then(function (r) { toast(r.unchanged ? '已是规范名' : ('已重命名 → ' + r.to)); refreshSubtitleList(av); loadScanResult(); }).catch(function (e) { toast('重命名失败：' + e.message, true); });
  }
  function doStar(id, file, wantStar) {
    var av = state.activeVideo; if (!av) return;
    api('/api/star', { method: 'POST', body: { dir: av.dir, id: id, file: file, star: wantStar !== false } }).then(function (r) {
      toast(r.star ? ('★ 已标记精品：' + r.fileName) : ('☆ 已取消精品：' + r.fileName));
      var modal = $('modal');
      if (!modal.classList.contains('hidden')) {
        var title = $('modal-title').textContent || '';
        if (title.indexOf('搜索字幕') === 0 && state.searchSnapshot) {
          for (var i = 0; i < state.searchSnapshot.length; i++) { var row = state.searchSnapshot[i]; if (row.downloadedId === id) { row.starred = !!r.star; row.downloadedFile = r.fileName; } }
          renderResults(state.searchSnapshot);
        } else refreshSubtitleList(av);
      }
      loadScanResult(); loadHistory();
    }).catch(function (e) { toast('标记失败：' + e.message, true); });
  }
  function renderHistory() {
    var items = state.histItems.slice();
    var d = state.histDir === 'asc' ? 1 : -1;
    items.sort(function (a, b) {
      var key = state.histSort;
      var x = String(key === 'time' ? a.time : (a[key] || ''));
      var y = String(key === 'time' ? b.time : (b[key] || ''));
      if (x === y) { x = String(a.time || ''); y = String(b.time || ''); }
      return (x < y ? -1 : x > y ? 1 : 0) * d;
    });
    if (!items.length) { $('history-table').innerHTML = '<div class="empty">还没有下载日志</div>'; if ($('hist-pager')) $('hist-pager').innerHTML = ''; return; }
    state.histPage = pageBar('hist-pager', items.length, state.histPage, 20) || state.histPage;
    function hcls(key) { return state.histSort === key ? (' sortable ' + state.histDir) : ' sortable'; }
    $('history-table').innerHTML = '<table class="tbl"><thead><tr><th class="' + hcls('time') + '" data-action="hist-sort" data-sort="time">时间</th><th class="' + hcls('base') + '" data-action="hist-sort" data-sort="base">影片</th><th class="' + hcls('fileName') + '" data-action="hist-sort" data-sort="fileName">字幕文件</th><th>语言</th><th>来源</th></tr></thead><tbody>' + viewSlice(items, state.histPage, 20).map(function (h) {
        return '<tr><td data-label="时间">' + esc(new Date(h.time).toLocaleString()) + '</td><td data-label="影片">' + esc(h.base) + '<div class="muted small">' + esc(h.dir) + '</div></td><td data-label="字幕文件">' + esc(h.fileName) + (h.star ? ' <span class="tag star-tag">★</span>' : '') + '</td><td data-label="语言">' + esc(h.language || h.langTag || '') + '</td><td data-label="来源" class="small">' + esc(h.sourceName || '') + (h.auto ? ' <span class="tag q">定时</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function renderAutoLog() {
    var logs = state.autoItems || [];
    if (!logs.length) { $('autolog-table').innerHTML = '<div class="empty">暂无扫描日志</div>'; if ($('auto-pager')) $('auto-pager').innerHTML = ''; return; }
    state.autoPage = pageBar('auto-pager', logs.length, state.autoPage || 1, 20) || 1;
    $('autolog-table').innerHTML = '<table class="tbl"><thead><tr><th>时间</th><th>状态</th><th>详情</th></tr></thead><tbody>' + viewSlice(logs, state.autoPage, 20).map(function (l) {
      return '<tr><td data-label="时间">' + esc(new Date(l.time).toLocaleString()) + '</td><td data-label="状态"><span class="tag ' + (l.status === 'downloaded' ? 'ok' : '') + '">' + esc(l.status) + '</span></td><td data-label="详情" class="small">' + esc(l.base || l.root || '') + ' ' + esc(l.fileName || l.error || '') + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function loadHistory() {
    Promise.all([api('/api/history'), api('/api/autolog')]).then(function (rs) {
      state.histItems = rs[0].items || [];
      state.autoItems = rs[1].items || [];
      renderHistory(); renderAutoLog();
    }).catch(function (e) { toast('加载记录失败：' + e.message, true); });
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!t) return;
    var a = t.getAttribute('data-action');
    if (a === 'copy-path') { var p = t.getAttribute('data-path') || ''; copyText(p).then(function () { toast('已复制路径：' + p); }).catch(function () { toast('复制失败：' + p, true); }); }
    else if (a === 'pick-root') { state.path = t.getAttribute('data-path'); try { window.localStorage.setItem('subtitlecat.scanPath', state.path); } catch (e) {} renderRoots(); }
    else if (a === 'search-scan') { var idx = parseInt(t.getAttribute('data-idx'), 10); var sv = state.scanItems[idx]; if (sv) openSearchFor(sv); }
    else if (a === 'subtitle-list') { var i2 = parseInt(t.getAttribute('data-idx'), 10); var sv2 = state.scanItems[i2]; if (sv2) openSubtitleList(sv2); }
    else if (a === 'do-search') { doSearch($('q-input').value.trim()); }
    else if (a === 'lang-toggle') { toggleLangRow(parseInt(t.getAttribute('data-row'), 10)); }
    else if (a === 'dl-cn') { doDownload(t.getAttribute('data-href'), '', t.getAttribute('data-name')); }
    else if (a === 'dl-lang') { doDownload(t.getAttribute('data-href'), t.getAttribute('data-tag'), ''); }
    else if (a === 'star') { doStar(t.getAttribute('data-id'), t.getAttribute('data-file'), t.getAttribute('data-star') !== '0'); }
    else if (a === 'log-tab') { var which = t.getAttribute('data-log'); each(document.querySelectorAll('.subtabs-log button'), function (x) { if (x.getAttribute('data-log') === which) x.classList.add('active'); else x.classList.remove('active'); }); var dl = $('log-download'), sl = $('log-scan'); if (dl) { if (which === 'download') dl.classList.remove('hidden'); else dl.classList.add('hidden'); } if (sl) { if (which === 'scan') sl.classList.remove('hidden'); else sl.classList.add('hidden'); } }
    else if (a === 'settings-tab') { var panel = t.getAttribute('data-panel'); each(document.querySelectorAll('.subtabs-settings button'), function (x) { if (x.getAttribute('data-panel') === panel) x.classList.add('active'); else x.classList.remove('active'); }); each(document.querySelectorAll('.settings-panel'), function (p) { if (p.id === 'settings-' + panel) p.classList.remove('hidden'); else p.classList.add('hidden'); }); }
    else if (a === 'rename') { doRename(t.getAttribute('data-file')); }
    else if (a === 'page-prev' || a === 'page-next') { var target = t.getAttribute('data-target'); var step = a === 'page-next' ? 1 : -1; if (target === 'scan-pager') { state.scanPage = Math.max(1, state.scanPage + step); renderScan(); } else if (target === 'hist-pager') { state.histPage = Math.max(1, state.histPage + step); renderHistory(); } else if (target === 'auto-pager') { state.autoPage = Math.max(1, (state.autoPage || 1) + step); renderAutoLog(); } else if (target === 'search-pager') { state.searchPage = Math.max(1, (state.searchPage || 1) + step); renderResults(state.searchSnapshot || []); } }
    else if (a === 'scan-sort') { var sk = t.getAttribute('data-sort'); if (state.scanSort === sk) { state.scanDir = state.scanDir === 'asc' ? 'desc' : 'asc'; } else { state.scanSort = sk; state.scanDir = 'asc'; } state.scanPage = 1; renderScan(); }
    else if (a === 'hist-sort') { var hk = t.getAttribute('data-sort'); if (state.histSort === hk) { state.histDir = state.histDir === 'asc' ? 'desc' : 'asc'; } else { state.histSort = hk; state.histDir = 'asc'; } state.histPage = 1; renderHistory(); }
  });
  document.addEventListener('contextmenu', function (ev) { var t = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null; if (t && (t.getAttribute('data-action') === 'copy-path' || t.getAttribute('data-action') === 'star')) ev.preventDefault(); });
  function each(list, fn) { for (var i = 0; i < list.length; i++) fn(list[i]); }
  each(document.querySelectorAll('.tabs button'), function (b) { b.addEventListener('click', function () { each(document.querySelectorAll('.tabs button'), function (x) { x.classList.remove('active'); }); b.classList.add('active'); var name = b.getAttribute('data-tab'); each(document.querySelectorAll('.view'), function (v) { v.classList.add('hidden'); }); $('view-' + name).classList.remove('hidden'); if (name === 'history') loadHistory(); }); });
  $('btn-scan').addEventListener('click', toggleScan);
  $('btn-stop').addEventListener('click', stopScan);
  if ($('sch-mode')) $('sch-mode').addEventListener('change', toggleSchMode);
  if ($('scan-dl-mode')) $('scan-dl-mode').addEventListener('change', updateScanMaxVisibility);
  if ($('scan-filter')) $('scan-filter').addEventListener('input', function () { state.scanFilter = this.value.trim().toLowerCase(); state.scanPage = 1; renderScan(); });
  if ($('only-missing')) $('only-missing').addEventListener('change', function () { state.onlyMissingFilter = !!this.checked; state.scanPage = 1; renderScan(); });
  if ($('btn-save-schedule')) $('btn-save-schedule').addEventListener('click', saveSchedule);
  if ($('btn-save-realtime')) $('btn-save-realtime').addEventListener('click', saveRealtime);
  if ($('btn-save-takeover')) $('btn-save-takeover').addEventListener('click', saveTakeover);
  if ($('btn-check-takeover')) $('btn-check-takeover').addEventListener('click', checkTakeover);
  $('px-type').addEventListener('change', function () { updateChip(readProxy()); });
  $('btn-save-proxy').addEventListener('click', saveProxy);
  $('btn-test-proxy').addEventListener('click', testProxy);
  $('btn-refresh-history').addEventListener('click', loadHistory);
  $('modal-close').addEventListener('click', closeModal);
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });

  // ES5-safe init: every loader is isolated; a single failure must not freeze the whole page.
  function safe(name, fn) { try { var p = fn(); if (p && p.then) return p.catch(function (e) { console.log(name + ' failed', e); }); return p; } catch (e) { console.log(name + ' threw', e); } }
  var jobs = [
    safe('config', loadConfig),
    safe('version', loadVersion),
    safe('roots', loadRoots),
    safe('scan', loadScanResult)
  ];
  var done = 0;
  function after() { done++; if (done >= jobs.length) { try { pollScan(); } catch (e) {} } }
  for (var ji = 0; ji < jobs.length; ji++) {
    (function (p) { if (p && p.then) p.then(after, after); else after(); })(jobs[ji]);
  }
})();