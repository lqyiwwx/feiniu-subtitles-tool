(function () {
  'use strict';
  var BASE = location.pathname.indexOf('/app/subtitlecat') === 0 ? '/app/subtitlecat' : '';
  var state = { roots: [], path: null, scanItems: [], activeVideo: null, proxy: null, pollTimer: null };

  function api(path, opts) {
    opts = opts || {};
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      opts.body = JSON.stringify(opts.body);
    }
    return fetch(BASE + path, opts).then(function (r) {
      return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) throw new Error((j && j.error) ? j.error : ('HTTP ' + r.status)); return j; });
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function $(id) { return document.getElementById(id); }
  function codeFromBase(b) { var m = b.match(/([A-Za-z]{2,10})[-_ ]?(\d{2,6})/); return m ? (m[1].toUpperCase() + '-' + m[2]) : b; }
  function toast(msg, isErr) { var t = $('toast'); t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); clearTimeout(t._tm); t._tm = setTimeout(function () { t.className = 'toast hidden'; }, 3800); }
  function openModal(title) { $('modal-title').textContent = title; $('modal-body').innerHTML = ''; $('modal').classList.remove('hidden'); }
  function closeModal() { $('modal').classList.add('hidden'); }

  function updateChip(p) { var c = $('proxy-chip'); if (!p || !p.type || p.type === 'none') { c.textContent = '代理：未设置'; c.className = 'chip'; } else { c.textContent = '代理：' + p.type + ' ' + (p.host || '') + ':' + (p.port || ''); c.className = 'chip on'; } }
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

  function fillSchedule(cfg) {
    var s = cfg.schedule || {};
    $('sch-enabled').checked = !!s.enabled;
    $('sch-mode').value = s.mode || 'daily';
    $('sch-weekday').value = String(s.weekday || 0);
    $('sch-monthday').value = s.monthday || 1;
    $('sch-time').value = s.time || '03:00';
    $('sch-autodl').checked = !!s.autoDownload;
    $('sch-max').value = s.maxDownload || 5;
    toggleSchMode();
    var sel = $('sch-root');
    sel.innerHTML = '<option value="">（默认第一个授权目录）</option>' + state.roots.map(function (p) { return '<option value="' + esc(p) + '"' + (p === s.root ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('');
  }
  function toggleSchMode() {
    var m = $('sch-mode').value;
    $('sch-weekday-wrap').classList.toggle('hidden', m !== 'weekly');
    $('sch-monthday-wrap').classList.toggle('hidden', m !== 'monthly');
  }
  function saveSchedule() {
    var s = { enabled: $('sch-enabled').checked, mode: $('sch-mode').value, time: $('sch-time').value, weekday: Number($('sch-weekday').value), monthday: Number($('sch-monthday').value), root: $('sch-root').value, autoDownload: $('sch-autodl').checked, maxDownload: Number($('sch-max').value) };
    api('/api/config', { method: 'POST', body: { schedule: s } }).then(function () { $('sch-result').textContent = '✅ 已保存（' + new Date().toLocaleTimeString() + '）'; toast('定时设置已保存'); }).catch(function (e) { $('sch-result').textContent = '保存失败：' + e.message; });
  }

  function loadConfig() {
    return api('/api/config').then(function (cfg) { state.proxy = cfg.proxy; fillProxy(cfg.proxy); fillSchedule(cfg); });
  }
  function loadVersion() {
    var c = $('version-chip');
    return api('/api/health').then(function (h) { state.version = h && h.version ? h.version : '未知'; if (c) { c.textContent = '当前版本：v' + state.version; c.className = 'chip version on'; } })
      .catch(function () { if (c) { c.textContent = '当前版本：未知'; c.className = 'chip version'; } });
  }
  function loadRoots() {
    return api('/api/roots').then(function (r) {
      state.roots = r.roots || [];
      $('roots').innerHTML = state.roots.length ? state.roots.map(function (p) { return '<button class="rootchip" data-action="pick-root" data-path="' + esc(p) + '">📁 ' + esc(p) + '</button>'; }).join('')
        : '<div class="empty">' + esc(r.hint || '尚未授权任何目录，请到飞牛应用设置里授权影片文件夹。') + '</div>';
      var sel = $('sch-root');
      sel.innerHTML = '<option value="">（默认第一个授权目录）</option>' + state.roots.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + '</option>'; }).join('');
    });
  }

  function setScanButton(stateName) {
    var b = $('btn-scan');
    if (stateName === 'scanning') { b.textContent = '⏸ 暂停扫描'; b.className = 'warn'; }
    else if (stateName === 'paused') { b.textContent = '▶ 继续扫描'; b.className = 'primary'; }
    else { b.textContent = '▶ 开始扫描'; b.className = 'primary'; }
  }
  function pollScan() {
    api('/api/scan/status').then(function (s) {
      setScanButton(s.state);
      var pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
      $('scan-progress').style.width = pct + '%';
      if (s.state === 'scanning' || s.state === 'paused') {
        $('scan-summary').textContent = '扫描中 ' + s.done + '/' + s.total + (s.state === 'paused' ? '（已暂停）' : '') + '…';
      } else if (s.state === 'done') {
        $('scan-summary').textContent = '扫描完成';
        state.pollTimer && clearInterval(state.pollTimer); state.pollTimer = null;
        loadScanResult();
      } else if (s.state === 'idle' && s.err) {
        $('scan-summary').textContent = '扫描失败：' + s.err;
        state.pollTimer && clearInterval(state.pollTimer); state.pollTimer = null;
      }
    }).catch(function () {});
  }
  function startPolling() { if (state.pollTimer) clearInterval(state.pollTimer); state.pollTimer = setInterval(pollScan, 700); pollScan(); }
  function toggleScan() {
    api('/api/scan/status').then(function (s) {
      if (s.state === 'scanning') api('/api/scan/pause', { method: 'POST' }).then(pollScan);
      else if (s.state === 'paused') api('/api/scan/resume', { method: 'POST' }).then(pollScan);
      else startScan();
    });
  }
  function startScan(path) {
    var p = path || state.path || (state.roots[0]);
    if (!p) { toast('请先授权或选择目录', true); return; }
    state.path = p;
    api('/api/scan/start', { method: 'POST', body: { path: p, onlyMissing: $('only-missing').checked } }).then(function () {
      $('scan-summary').textContent = '扫描中…'; startPolling();
    }).catch(function (e) { toast('启动失败：' + e.message, true); });
  }
  function loadScanResult() {
    api('/api/scan/result').then(function (r) {
      var res = r.result;
      if (!res || !res.items) { $('scan-table').innerHTML = '<div class="empty">暂无扫描结果，点「开始扫描」</div>'; return; }
      state.scanItems = res.items;
      $('scan-summary').textContent = '扫描于 ' + new Date(res.time).toLocaleString() + ' · ' + res.total + ' 部影片 · ' + res.withChinese + ' 部已有中文';
      renderScan(res.items);
    });
  }
  function renderScan(items) {
    if (!items.length) { $('scan-table').innerHTML = '<div class="empty">没有匹配的影片</div>'; return; }
    var rows = items.map(function (v, idx) {
      var sub = v.hasChinese ? '<span class="tag ok">存在中文字幕</span>' : (v.hasSubtitle ? '<span class="tag warn">有字幕·无中文</span>' : '<span class="tag no">不存在字幕</span>');
      var dl = v.downloadedCount ? ' <span class="tag ok">已下载 ' + v.downloadedCount + '</span>' : '';
      return '<tr><td data-label="影片名称"><div>' + esc(v.name) + '</div><div class="muted small">' + esc(v.rel || '') + '</div></td>' +
        '<td data-label="字幕状态">' + sub + dl + '</td>' +
        '<td data-label="操作"><button class="primary sm" data-action="search-scan" data-idx="' + idx + '">搜索字幕</button> <button class="ghost sm" data-action="subtitle-list" data-idx="' + idx + '">字幕列表</button></td></tr>';
    }).join('');
    $('scan-table').innerHTML = '<table class="tbl"><thead><tr><th>影片名称</th><th>字幕状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>';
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
      var parts = ['已搜索：' + (r.queries || []).join(' / ')];
      if (r.errors && r.errors.length) parts.push('部分失败：' + r.errors.length + ' 项');
      $('search-status').textContent = parts.join(' · '); renderResults(r.results || []);
    }).catch(function (e) { $('search-status').textContent = '搜索失败：' + e.message; });
  }
  function renderResults(list) {
    if (!list.length) { $('search-results').innerHTML = '<div class="empty">没有找到字幕</div>'; return; }
    $('search-results').innerHTML = list.map(function (r) {
      var qs = (r.queries || []).map(function (q) { return '<span class="tag q">' + esc(q) + '</span>'; }).join(' ');
      var meta = [r.size, r.downloads != null ? (r.downloads + ' 下载') : '', r.languages != null ? (r.languages + ' 语言') : ''].filter(Boolean).map(esc).join(' · ');
      var dl = r.downloaded ? '<span class="tag ok">已下载</span>' : '';
      return '<div class="result"><div class="r-main"><div class="r-name">' + esc(r.name) + ' ' + dl + '</div><div class="r-meta">' + meta + '</div><div class="r-q">' + qs + '</div></div>' +
        '<div class="r-actions"><button class="ghost sm" data-action="detail" data-href="' + esc(r.href) + '">语言</button><button class="primary sm" data-action="dl-cn" data-href="' + esc(r.href) + '" data-name="' + esc(r.name) + '">下载中文</button></div></div>';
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
  function openSubtitleList(v) {
    state.activeVideo = v;
    openModal('字幕列表 · ' + v.base);
    $('modal-body').innerHTML = '<div class="muted">加载中…</div>';
    api('/api/subtitles?dir=' + encodeURIComponent(v.dir) + '&base=' + encodeURIComponent(v.base)).then(function (d) {
      var locals = (d.local || []).map(function (s) {
        var rename = /\.(zh|zh-cn|zh-tw)./i.test(s.name) ? '' : '<button class="ghost sm" data-action="rename" data-file="' + esc(s.name) + '">重命名为规范名</button>';
        return '<div class="subrow"><span><span class="tag ' + (s.isChinese ? 'ok' : '') + '">' + esc(s.lang || '未知') + '</span> ' + esc(s.name) + '</span>' + rename + '</div>';
      }).join('') || '<div class="empty">暂无本地字幕</div>';
      var onlines = (d.online || []).map(function (h) {
        return '<div class="subrow"><span><span class="tag ' + (h.auto ? 'q' : 'ok') + '">' + (h.auto ? '定时下载' : '手动下载') + '</span> ' + esc(h.fileName || '') + '<div class="small muted">' + esc(new Date(h.time).toLocaleString()) + ' · ' + esc(h.language || h.langTag || '') + '</div>' + (h.pageUrl ? '<a href="' + esc(h.pageUrl) + '" target="_blank" rel="noopener">' + esc(h.sourceName || h.pageUrl) + '</a>' : '') + '</span></div>';
      }).join('') || '<div class="empty">暂无下载记录</div>';
      $('modal-body').innerHTML = '<div class="section-title">本地字幕</div>' + locals + '<div class="section-title">已下载字幕 · 对应 SubtitleCat 线上链接</div>' + onlines;
    }).catch(function (e) { $('modal-body').innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; });
  }
  function doDownload(href, tag, name) {
    var av = state.activeVideo; if (!av) return;
    toast('下载中…');
    api('/api/download', { method: 'POST', body: Object.assign({ dir: av.dir, base: av.base, href: href, onExisting: 'keep' }, tag ? { tag: tag } : {}, name ? { sourceName: name } : {}) }).then(function (r) {
      toast('✅ 已保存：' + r.fileName); startPolling(); loadScanResult();
    }).catch(function (e) { toast('下载失败：' + e.message, true); });
  }
  function doRename(file) {
    var av = state.activeVideo; if (!av) return;
    api('/api/rename-existing', { method: 'POST', body: { dir: av.dir, base: av.base, file: file } }).then(function (r) {
      toast(r.unchanged ? '已是规范名' : ('已重命名 → ' + r.to)); openSubtitleList(av); loadScanResult();
    }).catch(function (e) { toast('重命名失败：' + e.message, true); });
  }

  function loadHistory() {
    Promise.all([api('/api/history'), api('/api/autolog')]).then(function (rs) {
      var items = rs[0].items || [];
      $('history-table').innerHTML = items.length ? '<table class="tbl"><thead><tr><th>时间</th><th>影片</th><th>字幕文件</th><th>语言</th><th>来源</th></tr></thead><tbody>' + items.map(function (h) {
        return '<tr><td data-label="时间">' + esc(new Date(h.time).toLocaleString()) + '</td><td data-label="影片">' + esc(h.base) + '<div class="muted small">' + esc(h.dir) + '</div></td><td data-label="字幕文件">' + esc(h.fileName) + '</td><td data-label="语言">' + esc(h.language || h.langTag || '') + '</td><td data-label="来源" class="small">' + esc(h.sourceName || '') + (h.auto ? ' <span class="tag q">定时</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">还没有下载记录</div>';
      var logs = rs[1].items || [];
      $('autolog-table').innerHTML = logs.length ? '<table class="tbl"><thead><tr><th>时间</th><th>状态</th><th>详情</th></tr></thead><tbody>' + logs.slice(0, 100).map(function (l) {
        return '<tr><td data-label="时间">' + esc(new Date(l.time).toLocaleString()) + '</td><td data-label="状态"><span class="tag ' + (l.status === 'downloaded' ? 'ok' : '') + '">' + esc(l.status) + '</span></td><td data-label="详情" class="small">' + esc(l.base || l.root || '') + ' ' + esc(l.fileName || l.error || '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">暂无定时下载日志</div>';
    }).catch(function (e) { toast('加载记录失败：' + e.message, true); });
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!t) return;
    var a = t.getAttribute('data-action');
    if (a === 'pick-root') { state.path = t.getAttribute('data-path'); toast('已选择：' + state.path); }
    else if (a === 'search-scan') { var idx = parseInt(t.getAttribute('data-idx'), 10); var sv = state.scanItems[idx]; if (sv) openSearchFor(sv); }
    else if (a === 'subtitle-list') { var i2 = parseInt(t.getAttribute('data-idx'), 10); var sv2 = state.scanItems[i2]; if (sv2) openSubtitleList(sv2); }
    else if (a === 'do-search') { doSearch($('q-input').value.trim()); }
    else if (a === 'detail') { showDetail(t.getAttribute('data-href')); }
    else if (a === 'dl-cn') { doDownload(t.getAttribute('data-href'), '', t.getAttribute('data-name')); }
    else if (a === 'dl-lang') { doDownload(t.getAttribute('data-href'), t.getAttribute('data-tag'), ''); }
    else if (a === 'close-detail') { var d = $('detail-panel'); if (d) d.remove(); }
    else if (a === 'rename') { doRename(t.getAttribute('data-file')); }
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
  $('btn-scan').addEventListener('click', toggleScan);
  $('btn-rescan').addEventListener('click', function () { api('/api/scan/stop', { method: 'POST' }).then(function () { setTimeout(function () { startScan(); }, 200); }); });
  $('sch-mode').addEventListener('change', toggleSchMode);
  $('btn-save-schedule').addEventListener('click', saveSchedule);
  $('px-type').addEventListener('change', function () { updateChip(readProxy()); });
  $('btn-save-proxy').addEventListener('click', saveProxy);
  $('btn-test-proxy').addEventListener('click', testProxy);
  $('btn-refresh-history').addEventListener('click', loadHistory);
  $('modal-close').addEventListener('click', closeModal);
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });

  loadConfig(); loadVersion(); loadRoots(); loadScanResult(); pollScan();
})();
