(function () {
  'use strict';
  var BASE = location.pathname.indexOf('/app/subtitlecat') === 0 ? '/app/subtitlecat' : '';
  var state = { roots: [], path: null, videos: [], videoMap: {}, scanItems: [], activeVideo: null, proxy: null };

  function api(path, opts) {
    opts = opts || {};
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      opts.body = JSON.stringify(opts.body);
    }
    return fetch(BASE + path, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) throw new Error((j && j.error) ? j.error : ('HTTP ' + r.status));
        return j;
      });
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function $(id) { return document.getElementById(id); }
  function dirOf(p) { var i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')); return i > 0 ? p.slice(0, i) : p; }
  function codeFromBase(b) { var m = b.match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/); return m ? (m[1].toUpperCase() + '-' + m[2]) : b; }
  function toast(msg, isErr) { var t = $('toast'); t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); clearTimeout(t._tm); t._tm = setTimeout(function () { t.className = 'toast hidden'; }, 3600); }
  function openModal(title) { $('modal-title').textContent = title; $('modal-body').innerHTML = ''; $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }

  // ---------- proxy ----------
  function updateChip(p) { var c = $('proxy-chip'); if (!p || !p.type || p.type === 'none') { c.textContent = '代理：未设置'; c.className = 'chip'; } else { c.textContent = '代理：' + p.type + ' ' + (p.host || '') + ':' + (p.port || ''); c.className = 'chip on'; } }
  function fillProxy(p) { p = p || {}; $('px-type').value = p.type || 'none'; $('px-host').value = p.host || ''; $('px-port').value = p.port || ''; $('px-user').value = p.username || ''; $('px-pass').value = p.password || ''; updateChip(p); }
  function readProxy() { return { type: $('px-type').value, host: $('px-host').value.trim(), port: $('px-port').value.trim(), username: $('px-user').value.trim(), password: $('px-pass').value }; }
  function loadConfig() { return api('/api/config').then(function (cfg) { state.proxy = cfg.proxy; fillProxy(cfg.proxy); }); }
  function loadVersion() {
    var c = $('version-chip');
    return api('/api/health').then(function (h) {
      state.version = h && h.version ? h.version : '未知';
      if (c) { c.textContent = '当前版本：v' + state.version; c.className = 'chip version on'; }
    }).catch(function () { if (c) { c.textContent = '当前版本：未知'; c.className = 'chip version'; } });
  }
  function saveProxy() { return api('/api/config', { method: 'POST', body: { proxy: readProxy() } }).then(function (r) { state.proxy = r.config.proxy; updateChip(r.config.proxy); toast('代理设置已保存'); }).catch(function (e) { toast('保存失败：' + e.message, true); }); }
  function testProxy() {
    var el = $('proxy-result'); el.textContent = '测试中…';
    api('/api/proxy/test', { method: 'POST', body: { proxy: readProxy() } }).then(function (r) {
      var parts = [];
      parts.push(r.ok ? '✅ 可用' : '❌ 不可用');
      if (r.exitIp) { var ip = r.exitIp.replace(/[{}"\s]/g, '').replace('ip:', '').replace(',', ' '); parts.push('出口IP: ' + ip.slice(0, 60)); }
      if (r.subtitlecat) parts.push('SubtitleCat: ' + (r.subtitlecat.ok ? '正常' : '异常') + (r.subtitlecat.status ? ('(' + r.subtitlecat.status + ')') : ''));
      if (r.ipError) parts.push('IP检测: ' + r.ipError);
      if (r.subtitlecat && r.subtitlecat.error) parts.push('站点: ' + r.subtitlecat.error);
      parts.push(r.ms + 'ms');
      el.textContent = parts.join(' · ');
    }).catch(function (e) { el.textContent = '测试失败：' + e.message; });
  }

  // ---------- browser ----------
  function loadRoots() {
    return api('/api/roots').then(function (r) {
      state.roots = r.roots || [];
      if (!state.roots.length) {
        $('roots').innerHTML = '<div class="hint">' + esc(r.hint || '尚未授权任何目录，请到飞牛应用设置里授权影片文件夹。') + '</div>';
      } else {
        $('roots').innerHTML = state.roots.map(function (p) { return '<button class="rootchip" data-action="root" data-path="' + esc(p) + '">📁 ' + esc(p) + '</button>'; }).join('');
      }
      if (!state.path && state.roots.length) return browse(state.roots[0]);
    });
  }
  function browse(p) {
    return api('/api/browse?path=' + encodeURIComponent(p || '')).then(function (r) {
      state.path = r.path; state.videos = r.videos || []; state.videoMap = {};
      $('path-input').value = r.path;
      $('crumb').textContent = r.path;
      $('dirs').innerHTML = (r.dirs || []).length ? r.dirs.map(function (d) {
        return '<div class="item"><span>📁 ' + esc(d.name) + '</span><button class="ghost sm" data-action="enter" data-path="' + esc(d.path) + '">进入</button></div>';
      }).join('') : '<div class="empty">没有子文件夹</div>';
      $('videos').innerHTML = state.videos.length ? state.videos.map(function (v) {
        var badge = v.hasChinese ? '<span class="tag ok">已有中文</span>' : (v.hasSubtitle ? '<span class="tag warn">有字幕·无中文</span>' : '<span class="tag no">无字幕</span>');
        return '<div class="item"><span>🎬 ' + esc(v.name) + ' ' + badge + '</span><button class="ghost sm" data-action="search-video" data-video="' + esc(v.path) + '">搜字幕</button></div>';
      }).join('') : '<div class="empty">当前目录没有影片（点“开始收集”可递归扫描子目录）</div>';
      state.videos.forEach(function (v) { state.videoMap[v.path] = v; });
    }).catch(function (e) { toast('浏览失败：' + e.message, true); });
  }

  // ---------- scan ----------
  function scanCurrent() {
    if (!state.path) return;
    var only = $('only-missing').checked;
    $('scan-summary').textContent = '扫描中…';
    api('/api/scan', { method: 'POST', body: { path: state.path, onlyMissing: only } }).then(function (r) {
      state.scanItems = r.items || [];
      $('scan-summary').textContent = '共 ' + r.total + ' 个影片，' + r.withSub + ' 个已有字幕，' + r.withChinese + ' 个已有中文字幕';
      renderScan(state.scanItems);
    }).catch(function (e) { $('scan-summary').textContent = ''; toast('扫描失败：' + e.message, true); });
  }
  function renderScan(items) {
    var box = $('scan-table');
    if (!items.length) { box.innerHTML = '<div class="empty">没有匹配的影片</div>'; return; }
    var rows = items.map(function (v, idx) {
      var subInfo = (v.subtitles && v.subtitles.length) ? v.subtitles.map(function (s) { return '<span class="tag">' + esc(s.lang || '?') + ' · ' + esc(s.name) + '</span>'; }).join(' ') : '<span class="tag no">缺失</span>';
      var dl = v.downloadedCount ? ('<span class="tag ok">已下载 ' + v.downloadedCount + '</span>') : '';
      var renameBtn = (v.subtitles || []).map(function (s) {
        if (/\.(zh|zh-tw)\./i.test(s.name)) return '';
        return '<button class="ghost sm" data-action="rename" data-dir="' + esc(v.dir) + '" data-base="' + esc(v.base) + '" data-file="' + esc(s.name) + '">重命名 ' + esc(s.name) + '</button>';
      }).join('');
      return '<tr><td>' + esc(v.rel || v.name) + '<div class="muted small">' + esc(v.base) + '</div></td><td>' + subInfo + ' ' + dl + '</td><td><button class="primary sm" data-action="search-scan" data-idx="' + idx + '">搜索字幕</button>' + renameBtn + '</td></tr>';
    }).join('');
    box.innerHTML = '<table class="tbl"><thead><tr><th>影片</th><th>字幕状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // ---------- search ----------
  function openSearchFor(v) {
    state.activeVideo = { dir: v.dir, base: v.base, name: v.name, path: v.path };
    openModal('搜索字幕 · ' + v.base);
    var q = codeFromBase(v.base);
    $('modal-body').innerHTML = '<div class="searchbar"><input id="q-input" value="' + esc(q) + '" placeholder="番号，如 juq-519 或 juq519"><button class="primary" data-action="do-search">搜索（带杠 / 不带杠）</button></div><div id="search-status" class="muted"></div><div id="search-results"></div>';
    doSearch(q);
  }
  function doSearch(q) {
    var av = state.activeVideo; if (!av) return;
    $('search-status').textContent = '搜索中（会依次尝试 带杠 / 不带杠 两种写法）…';
    $('search-results').innerHTML = '';
    api('/api/search', { method: 'POST', body: { query: q, dir: av.dir, base: av.base } }).then(function (r) {
      var parts = ['已搜索：' + (r.queries || []).join(' / ')];
      if (r.errors && r.errors.length) parts.push('部分写法失败：' + r.errors.map(function (e) { return e.query + '(' + e.error + ')'; }).join('; '));
      $('search-status').textContent = parts.join(' · ');
      renderResults(r.results || []);
    }).catch(function (e) { $('search-status').textContent = '搜索失败：' + e.message; });
  }
  function renderResults(list) {
    var box = $('search-results');
    if (!list.length) { box.innerHTML = '<div class="empty">没有找到字幕，换个番号试试</div>'; return; }
    box.innerHTML = list.map(function (r) {
      var qs = (r.queries || []).map(function (q) { return '<span class="tag q">' + esc(q) + '</span>'; }).join(' ');
      var meta = [r.size, r.downloads != null ? (r.downloads + ' 下载') : '', r.languages != null ? (r.languages + ' 语言') : '', r.translatedFrom ? ('译自 ' + r.translatedFrom) : ''].filter(Boolean).map(esc).join(' · ');
      var dl = r.downloaded ? ' <span class="tag ok">已下载过</span>' : '';
      return '<div class="result"><div class="r-main"><div class="r-name">' + esc(r.name) + dl + '</div><div class="r-meta">' + meta + '</div><div class="r-q">' + qs + '</div></div><div class="r-actions"><button class="ghost sm" data-action="detail" data-href="' + esc(r.href) + '">语言</button><button class="primary sm" data-action="dl-cn" data-href="' + esc(r.href) + '" data-name="' + esc(r.name) + '">下载中文</button></div></div>';
    }).join('');
  }
  function showDetail(href) {
    var dst = $('detail-panel');
    if (!dst) { dst = document.createElement('div'); dst.id = 'detail-panel'; $('modal-body').appendChild(dst); }
    dst.innerHTML = '<div class="muted">加载语言…</div>';
    api('/api/detail', { method: 'POST', body: { href: href } }).then(function (d) {
      var items = (d.languages || []).map(function (l) {
        var cn = l.isChinese ? ' <span class="tag ok">中文</span>' : '';
        return '<div class="langrow"><span>' + esc(l.language || l.tag || '未知') + cn + '</span><button class="ghost sm" data-action="dl-lang" data-href="' + esc(href) + '" data-tag="' + esc(l.tag) + '">下载此语言</button></div>';
      }).join('');
      dst.innerHTML = '<div class="detail-title">' + esc(d.title || '') + ' · 可选语言</div>' + (items || '<div class="empty">无可用下载语言</div>') + '<button class="ghost sm" data-action="close-detail" style="margin-top:10px">收起</button>';
    }).catch(function (e) { dst.innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; });
  }

  // ---------- actions ----------
  function doDownload(href, tag, name) {
    var av = state.activeVideo; if (!av) return;
    toast('下载中…');
    api('/api/download', { method: 'POST', body: { dir: av.dir, base: av.base, href: href, tag: tag, onExisting: 'overwrite', sourceName: name } }).then(function (r) {
      var msg = '✅ 已保存：' + r.fileName + (r.renamed && r.renamed.length ? ('，重命名旧字幕 ' + r.renamed.length + ' 个') : '');
      toast(msg);
      if (state.path) browse(state.path);
      if (state.scanItems.length) scanCurrent();
    }).catch(function (e) { toast('下载失败：' + e.message, true); });
  }
  function doRename(dir, base, file) {
    api('/api/rename-existing', { method: 'POST', body: { dir: dir, base: base, file: file } }).then(function (r) {
      toast('已重命名：' + file + ' → ' + r.to);
      scanCurrent();
    }).catch(function (e) { toast('重命名失败：' + e.message, true); });
  }

  // ---------- history ----------
  function loadHistory() {
    api('/api/history').then(function (r) {
      var items = r.items || []; var box = $('history-table');
      if (!items.length) { box.innerHTML = '<div class="empty">还没有下载记录</div>'; return; }
      var rows = items.map(function (h) {
        return '<tr><td>' + esc(new Date(h.time).toLocaleString()) + '</td><td>' + esc(h.base) + '<div class="muted small">' + esc(h.dir) + '</div></td><td>' + esc(h.fileName) + '</td><td>' + esc(h.language || h.langTag || '') + '</td><td class="muted small">' + esc(h.sourceName || h.sourceHref || '') + '</td></tr>';
      }).join('');
      box.innerHTML = '<table class="tbl"><thead><tr><th>时间</th><th>影片</th><th>字幕文件</th><th>语言</th><th>来源</th></tr></thead><tbody>' + rows + '</tbody></table>';
    }).catch(function (e) { toast('加载记录失败：' + e.message, true); });
  }

  // ---------- wiring ----------
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!t) return;
    var a = t.getAttribute('data-action');
    if (a === 'root' || a === 'enter') { browse(t.getAttribute('data-path')); }
    else if (a === 'search-video') { var pth = t.getAttribute('data-video'); var v = state.videoMap[pth]; if (v) openSearchFor({ dir: dirOf(pth), base: v.base, name: v.name, path: pth }); }
    else if (a === 'search-scan') { var idx = parseInt(t.getAttribute('data-idx'), 10); var sv = state.scanItems[idx]; if (sv) openSearchFor(sv); }
    else if (a === 'do-search') { doSearch($('q-input').value.trim()); }
    else if (a === 'detail') { showDetail(t.getAttribute('data-href')); }
    else if (a === 'dl-cn') { doDownload(t.getAttribute('data-href'), '', t.getAttribute('data-name')); }
    else if (a === 'dl-lang') { doDownload(t.getAttribute('data-href'), t.getAttribute('data-tag'), ''); }
    else if (a === 'close-detail') { var d = $('detail-panel'); if (d) d.remove(); }
    else if (a === 'rename') { doRename(t.getAttribute('data-dir'), t.getAttribute('data-base'), t.getAttribute('data-file')); }
  });
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.tabs button').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      var name = b.getAttribute('data-tab');
      document.querySelectorAll('.view').forEach(function (v) { v.classList.add('hidden'); });
      $('view-' + name).classList.remove('hidden');
      if (name === 'history') loadHistory();
    });
  });
  $('btn-up').addEventListener('click', function () { var p = state.path; if (!p) return; var parent = dirOf(p); if (parent && parent !== p) browse(parent); });
  $('btn-go').addEventListener('click', function () { var v = $('path-input').value.trim(); if (v) browse(v); });
  $('btn-refresh').addEventListener('click', function () { if (state.path) browse(state.path); });
  $('btn-scan').addEventListener('click', scanCurrent);
  $('only-missing').addEventListener('change', function () { if (state.scanItems.length) scanCurrent(); });
  $('px-type').addEventListener('change', function () { updateChip(readProxy()); });
  $('btn-save-proxy').addEventListener('click', saveProxy);
  $('btn-test-proxy').addEventListener('click', testProxy);
  $('btn-refresh-history').addEventListener('click', loadHistory);
  $('modal-close').addEventListener('click', closeModal);
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });

  loadConfig(); loadVersion(); loadRoots(); loadHistory();
})();
