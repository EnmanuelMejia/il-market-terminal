'use strict';
/* IL Market Terminal — UI controller (v2.0, Bloomberg-paradigm rework).
 * A command line (ticker + function code) drives function screens:
 * MON monitor tiles, W watchlist grid, DES snapshot, GP chart (line +
 * candlesticks), MOV movers, TOP news wire, WEI / FXC / CMD boards,
 * CRY crypto + ledgers, HELP menu. All numbers come from MarketData;
 * a missing field renders as an em dash, never a guess. Provenance
 * (live / cache / demo) is stamped on every screen, never hidden. */
(function () {
  var MD = window.MarketData;
  var CMD = window.ILCommand;
  var $ = function (id) { return document.getElementById(id); };

  var MON_INDICES = ['^GSPC', '^IXIC', '^DJI', '^RUT', '^VIX', '^FTSE', '^GDAXI', '^N225'];
  var MON_FX = ['EURUSD=X', 'GBPUSD=X', 'USDJPY=X', 'DX-Y.NYB', 'USDCHF=X'];
  var MON_CMD = ['GC=F', 'SI=F', 'CL=F', 'BZ=F', 'NG=F'];
  var DEFAULT_WATCHLIST = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AMD', 'NFLX', 'SPY', 'QQQ', 'BTC-USD', 'ETH-USD'];
  var WL_KEY = 'ilmt_watchlist';

  var state = {
    view: 'monitor',
    watchlist: loadWatchlist(),
    lastSymbol: 'AAPL',
    chartSymbol: 'AAPL',
    chartRange: '1D',
    desSymbol: null,
    desQuote: null,
    tick: 0,
    p: {} /* per-loader in-flight promises */
  };

  function loadWatchlist() {
    try {
      var raw = JSON.parse(localStorage.getItem(WL_KEY) || 'null');
      if (Array.isArray(raw) && raw.length) {
        return raw.map(function (s) { return String(s).toUpperCase(); }).filter(Boolean);
      }
    } catch (e) { /* use defaults */ }
    return DEFAULT_WATCHLIST.slice();
  }
  function saveWatchlist() {
    try { localStorage.setItem(WL_KEY, JSON.stringify(state.watchlist)); } catch (e) { /* ignore */ }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, ms || 2800);
  }

  /* ---------------- formatting (missing -> em dash) ---------------- */
  function fmtPrice(v, currency) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    var a = Math.abs(v);
    var s;
    if (a !== 0 && a < 0.01) {
      s = v.toPrecision(4);
      if (s.indexOf('e') === -1 && s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
    } else {
      var digits = a >= 10 ? 2 : 4;
      s = v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    return currency === 'USD' || !currency ? s : s + ' ' + esc(currency);
  }
  function fmtSigned(v, digits) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(digits == null ? 2 : digits);
  }
  function fmtPct(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
  }
  function fmtVolume(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
    return String(Math.round(v));
  }
  function fmtBig(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    if (v >= 1e12) return (v / 1e12).toFixed(2) + 'T';
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
    return v.toLocaleString('en-US');
  }
  function fmtInt(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    return Math.round(v).toLocaleString('en-US');
  }
  function dirClass(v) {
    if (typeof v !== 'number' || !isFinite(v) || v === 0) return 'flat';
    return v > 0 ? 'up' : 'down';
  }
  function relTime(ts) {
    if (!ts) return '';
    var diff = Date.now() - ts;
    if (diff < 0) diff = 0;
    var mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + 'h ago';
    return Math.floor(hrs / 24) + 'd ago';
  }
  function clockTime(ts) {
    if (!ts) return '--:--';
    var d = new Date(ts);
    var hh = String(d.getHours()), mm = String(d.getMinutes());
    if (hh.length < 2) hh = '0' + hh;
    if (mm.length < 2) mm = '0' + mm;
    return hh + ':' + mm;
  }
  function sourceLabel(source, asOf) {
    if (source === 'live') return 'LIVE';
    if (source === 'cache') return 'CACHED ' + (asOf ? '(' + relTime(asOf) + ')' : '');
    if (source === 'unavailable') return 'UNAVAILABLE';
    return 'DEMO DATA';
  }
  function noteProvenance(source, asOf) {
    var badge = $('provenance-badge');
    if (source === 'live') { badge.textContent = 'LIVE'; badge.className = 'badge badge-live'; }
    else if (source === 'cache') {
      badge.textContent = 'CACHED' + (asOf ? ' · ' + new Date(asOf).toLocaleTimeString() : '');
      badge.className = 'badge badge-cache';
    } else if (source === 'unavailable') {
      badge.textContent = 'UNAVAILABLE'; badge.className = 'badge badge-demo';
    } else { badge.textContent = 'DEMO DATA'; badge.className = 'badge badge-demo'; }
  }
  function weakestSource(quotes) {
    var hasCache = false;
    for (var i = 0; i < quotes.length; i++) {
      if (!quotes[i]) continue;
      if (quotes[i].source === 'demo') return 'demo';
      if (quotes[i].source === 'cache') hasCache = true;
    }
    return hasCache ? 'cache' : 'live';
  }
  function oldestAsOf(quotes) {
    var oldest = null;
    quotes.forEach(function (q) {
      if (q && typeof q.asOf === 'number') oldest = oldest === null ? q.asOf : Math.min(oldest, q.asOf);
    });
    return oldest;
  }
  function stamp(elUpdated, elSource, quotes, note) {
    var src = weakestSource(quotes);
    var asOf = oldestAsOf(quotes);
    noteProvenance(src, src === 'live' ? Date.now() : asOf);
    if (elUpdated) elUpdated.textContent = 'Updated ' + new Date().toLocaleTimeString();
    if (elSource) elSource.textContent = 'source: ' + sourceLabel(src, asOf) + (note ? ' · ' + note : '');
    return src;
  }

  /* ---------------- clock + session ---------------- */
  function tickClock() {
    try {
      $('clock-et').textContent = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).format(new Date()) + ' ET';
    } catch (e) { $('clock-et').textContent = new Date().toLocaleTimeString(); }
    updateMarketStatus();
  }
  function updateMarketStatus() {
    var el = $('market-status');
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false
      }).formatToParts(new Date());
      var wd = '', hh = 0, mm = 0;
      parts.forEach(function (p) {
        if (p.type === 'weekday') wd = p.value;
        if (p.type === 'hour') hh = parseInt(p.value, 10) % 24;
        if (p.type === 'minute') mm = parseInt(p.value, 10);
      });
      var isWeekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].indexOf(wd) !== -1;
      var mins = hh * 60 + mm;
      var open = isWeekday && mins >= 570 && mins < 960;
      el.textContent = (open ? '● OPEN' : '○ CLOSED') + ' · NYSE approx.';
      el.classList.toggle('market-status-open', open);
    } catch (e) { el.textContent = 'Session —'; }
  }

  /* ---------------- bounded-parallel quote batch (proven pattern) ---- */
  async function fetchQuotes(symbols, onQuote) {
    var out = new Array(symbols.length).fill(null);
    var next = 0;
    async function worker() {
      while (next < symbols.length) {
        var i = next++;
        var q = null;
        try { q = await MD.getQuote(symbols[i]); } catch (e) { q = null; }
        out[i] = q;
        if (onQuote) { try { onQuote(symbols[i], q, i); } catch (e) { /* best effort */ } }
      }
    }
    var lanes = [];
    var n = Math.min(5, Math.max(1, symbols.length));
    for (var k = 0; k < n; k++) lanes.push(worker());
    await Promise.all(lanes);
    return out;
  }
  function guard(key, fn) {
    if (state.p[key]) return state.p[key];
    state.p[key] = (async function () {
      try { await fn(); } finally { state.p[key] = null; }
    })();
    return state.p[key];
  }

  /* ---------------- navigation ---------------- */
  function switchView(name) {
    state.view = name;
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.view === name);
    });
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    var target = $('view-' + name);
    if (target) target.classList.add('active');
    if (name === 'monitor') refreshMonitor();
    if (name === 'watchlist') refreshWatchlist();
    if (name === 'movers') refreshMovers();
    if (name === 'news') refreshNews();
    if (name === 'wei') refreshBoard('wei');
    if (name === 'fxc') refreshBoard('fxc');
    if (name === 'cmd') refreshBoard('cmd');
    if (name === 'crypto') refreshCrypto();
    if (name === 'des') openDES(state.desSymbol || state.lastSymbol);
    if (name === 'chart') { renderChartChips(); loadChart(); }
  }
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () { switchView(tab.dataset.view); });
  });
  document.querySelectorAll('[data-goto]').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.dataset.goto); });
  });

  /* ---------------- command line ---------------- */
  function dirProbe() {
    return { has: function (s) { return !!MD.directoryName(s); } };
  }
  function runCommand() {
    var raw = $('cmd-input').value;
    var res = CMD.resolve(raw, dirProbe());
    if (!res) { $('cmd-hint').textContent = 'Type a ticker or a function code — e.g. AAPL, MOV, TOP, HELP.'; return; }
    var label = res.code + (res.symbol ? ' · ' + res.symbol : '') +
      (res.symbol && MD.directoryName(res.symbol) ? ' · ' + MD.directoryName(res.symbol) : '');
    $('cmd-hint').textContent = res.raw + '  →  ' + label;
    if (res.view === 'des') openDES(res.symbol || state.lastSymbol);
    else if (res.view === 'chart') openChart(res.symbol || state.lastSymbol);
    else switchView(res.view);
    $('cmd-input').select();
  }
  $('btn-cmd-go').addEventListener('click', runCommand);
  $('cmd-input').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') runCommand(); });
  function renderFuncChips() {
    var wrap = $('func-chips');
    wrap.innerHTML = '';
    CMD.FUNCTIONS.forEach(function (f) {
      if (f.code === 'LEDG') return;
      var b = document.createElement('button');
      b.className = 'chip';
      b.innerHTML = '<span class="chip-code">' + esc(f.code) + '</span> ' + esc(f.name);
      b.addEventListener('click', function () {
        $('cmd-input').value = f.code;
        runCommand();
      });
      wrap.appendChild(b);
    });
  }

  /* ---------------- shared row builders ---------------- */
  function miniRow(sym, q) {
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td class="sym-cell">' + esc(sym) + '</td>' +
      '<td class="num">' + (q ? fmtPrice(q.price, q.currency) : '—') + '</td>' +
      '<td class="num ' + (q ? dirClass(q.changePct) : 'flat') + '">' + (q ? fmtPct(q.changePct) : '—') + '</td>';
    tr.addEventListener('click', function () { openDES(sym); });
    tr.style.cursor = 'pointer';
    return tr;
  }
  function paintMini(bodyId, symbols, quotes) {
    var body = $(bodyId);
    body.innerHTML = '';
    symbols.forEach(function (sym, i) { body.appendChild(miniRow(sym, quotes[i])); });
  }
  function gridRow(sym, q, withVol) {
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td class="sym-cell">' + esc(sym) + '<span class="name-cell">' + esc((q && q.name) || MD.directoryName(sym) || '') + '</span></td>' +
      '<td class="num">' + (q ? fmtPrice(q.price, q.currency) : '—') + '</td>' +
      '<td class="num ' + (q ? dirClass(q.change) : 'flat') + '">' + (q ? fmtSigned(q.change) : '—') + '</td>' +
      '<td class="num ' + (q ? dirClass(q.changePct) : 'flat') + '">' + (q ? fmtPct(q.changePct) : '—') + '</td>' +
      '<td class="num">' + (q ? fmtPrice(q.open, q.currency) : '—') + '</td>' +
      '<td class="num">' + (q ? fmtPrice(q.dayHigh, q.currency) : '—') + '</td>' +
      '<td class="num">' + (q ? fmtPrice(q.dayLow, q.currency) : '—') + '</td>' +
      (withVol ? '<td class="num">' + (q ? fmtVolume(q.volume) : '—') + '</td>' : '');
    tr.addEventListener('click', function () { openDES(sym); });
    return tr;
  }

  /* ---------------- MON — monitor tiles ---------------- */
  function refreshMonitor() { return guard('mon', refreshMonitorInner); }
  async function refreshMonitorInner() {
    var jobs = [];
    jobs.push(fetchQuotes(MON_INDICES).then(function (qs) { paintMini('mon-indices-body', MON_INDICES, qs); return qs; }));
    jobs.push(fetchQuotes(MON_FX).then(function (qs) { paintMini('mon-fx-body', MON_FX, qs); return qs; }));
    jobs.push(fetchQuotes(MON_CMD).then(function (qs) { paintMini('mon-cmd-body', MON_CMD, qs); return qs; }));
    jobs.push(MD.getCryptoMarkets(false).then(function (res) {
      var top = res.coins.slice(0, 5);
      var body = $('mon-crypto-body');
      body.innerHTML = '';
      top.forEach(function (c) { body.appendChild(miniRow(c.symbol, c)); });
      return top;
    }).catch(function () { return []; }));
    jobs.push(MD.getRates().then(function (r) {
      var body = $('mon-rates-body');
      body.innerHTML = '';
      if (!r.rows.length) {
        body.innerHTML = '<tr><td class="empty-cell">Rates unavailable — feed did not answer.</td></tr>';
      } else {
        r.rows.forEach(function (row) {
          var tr = document.createElement('tr');
          var bp = typeof row.changeBp === 'number'
            ? '<span class="' + dirClass(row.changeBp) + '">' + (row.changeBp > 0 ? '+' : '') + row.changeBp + ' bp</span>' : '—';
          tr.innerHTML = '<td>' + esc(row.label) + (row.date ? '<span class="name-cell">' + esc(row.date) + '</span>' : '') + '</td>' +
            '<td class="num">' + row.value.toFixed(2) + '%</td>' +
            '<td class="num">' + bp + '</td>';
          body.appendChild(tr);
        });
      }
      $('mon-rates-note').textContent = r.feed ? (r.feed.indexOf('FRED') === 0 ? 'FRED · daily, delayed' : r.feed) : '—';
      return [];
    }).catch(function () { return []; }));
    jobs.push(refreshMonMovers());
    jobs.push(refreshMonNews());
    var results = await Promise.all(jobs);
    var all = [];
    results.forEach(function (r) { if (Array.isArray(r)) all = all.concat(r); });
    if (all.length) stamp($('mon-updated'), $('mon-source'), all, 'public feeds may be delayed');
  }
  async function refreshMonMovers() {
    var quotes = await fetchQuotes(state.watchlist);
    var valid = quotes.filter(function (q) { return q && typeof q.changePct === 'number'; });
    if (valid.length) {
      var sorted = valid.slice().sort(function (a, b) { return b.changePct - a.changePct; });
      var g = sorted[0], l = sorted[sorted.length - 1];
      $('mon-gainer').innerHTML = esc(g.symbol) + ' <span class="up">' + fmtPct(g.changePct) + '</span>';
      $('mon-loser').innerHTML = esc(l.symbol) + ' <span class="down">' + fmtPct(l.changePct) + '</span>';
    }
    return quotes;
  }
  async function refreshMonNews() {
    try {
      var res = await MD.getNews();
      var list = $('mon-news-list');
      list.innerHTML = '';
      res.items.slice(0, 6).forEach(function (item) { list.appendChild(wireItem(item, true)); });
      if (!res.items.length) list.innerHTML = '<div class="empty">No headlines available right now.</div>';
    } catch (e) { /* monitor stays usable without the wire */ }
    return [];
  }

  /* ---------------- W — watchlist grid ---------------- */
  function sparklineSVG(points) {
    if (!points || points.length < 2) return '';
    var w = 72, h = 24, pad = 2;
    var vals = points.map(function (p) { return p.c; });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    var span = (max - min) || 1;
    var stepX = (w - pad * 2) / (points.length - 1);
    var coords = points.map(function (p, i) {
      var x = pad + i * stepX;
      var y = h - pad - ((p.c - min) / span) * (h - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var rising = vals[vals.length - 1] >= vals[0];
    var color = rising ? '#2fbf71' : '#ff5252';
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<polyline fill="none" stroke="' + color + '" stroke-width="1.5" points="' + coords + '"/></svg>';
  }
  function buildWlRow(sym, q) {
    var tr = gridRow(sym, q, true);
    var sparkTd = document.createElement('td');
    sparkTd.className = 'spark-cell';
    var rmTd = document.createElement('td');
    rmTd.innerHTML = '<button class="row-btn" type="button">Remove</button>';
    rmTd.querySelector('.row-btn').addEventListener('click', function (ev) {
      ev.stopPropagation();
      removeSymbol(sym);
    });
    tr.appendChild(sparkTd);
    tr.appendChild(rmTd);
    if (q) {
      MD.getSeries(sym, '1D').then(function (res) {
        if (res && res.points && res.points.length > 1) sparkTd.innerHTML = sparklineSVG(res.points);
      }).catch(function () { /* sparkline is best-effort */ });
    }
    return tr;
  }
  function refreshWatchlist() { return guard('wl', refreshWatchlistInner); }
  async function refreshWatchlistInner() {
    var body = $('watchlist-body');
    if (!state.watchlist.length) {
      body.innerHTML = '<tr><td colspan="10" class="empty-cell">Watchlist is empty.</td></tr>';
      $('wl-updated').textContent = 'Nothing to refresh';
      $('wl-source').textContent = 'source: —';
      return;
    }
    body.innerHTML = '';
    var rows = {};
    state.watchlist.forEach(function (sym) {
      var tr = buildWlRow(sym, null);
      rows[sym] = tr;
      body.appendChild(tr);
    });
    var quotes = await fetchQuotes(state.watchlist, function (sym, q) {
      var fresh = buildWlRow(sym, q);
      var old = rows[sym];
      if (old && old.parentNode) old.parentNode.replaceChild(fresh, old);
      rows[sym] = fresh;
    });
    stamp($('wl-updated'), $('wl-source'), quotes);
  }
  function refreshWatchlistSoon() {
    if (state.p.wl) state.p.wl.then(function () { refreshWatchlist(); });
    else refreshWatchlist();
  }
  function removeSymbol(sym) {
    state.watchlist = state.watchlist.filter(function (s) { return s !== sym; });
    saveWatchlist();
    toast(sym + ' removed');
    refreshWatchlistSoon();
  }
  function addSymbol() {
    var input = $('wl-add-input');
    var sym = String(input.value || '').trim().toUpperCase();
    if (!sym) { $('wl-add-hint').textContent = 'Type a symbol first.'; return; }
    if (state.watchlist.indexOf(sym) !== -1) { $('wl-add-hint').textContent = sym + ' is already on your watchlist.'; return; }
    state.watchlist.push(sym);
    saveWatchlist();
    input.value = '';
    var known = MD.directoryName(sym);
    $('wl-add-hint').innerHTML = known
      ? 'Added <b>' + esc(sym) + '</b> — ' + esc(known)
      : 'Added <b>' + esc(sym) + '</b> — not in the directory; it will be queried exactly as typed.';
    toast(sym + ' added');
    refreshWatchlistSoon();
  }
  function updateAddHint() {
    var sym = String($('wl-add-input').value || '').trim().toUpperCase();
    var hint = $('wl-add-hint');
    if (!sym) { hint.textContent = ''; return; }
    var known = MD.directoryName(sym);
    hint.innerHTML = known
      ? '<b>' + esc(sym) + '</b> — ' + esc(known)
      : esc(sym) + ' — not in the directory; still accepted and queried as typed.';
  }

  /* ---------------- DES — snapshot ---------------- */
  function statCell(label, value) {
    return '<div class="stat"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>';
  }
  function openDES(sym) {
    sym = String(sym || state.lastSymbol).toUpperCase();
    state.lastSymbol = sym;
    state.desSymbol = sym;
    switchViewSilent('des');
    loadDES();
  }
  function switchViewSilent(name) {
    if (state.view === name) return;
    state.view = name;
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.view === name);
    });
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    var target = $('view-' + name);
    if (target) target.classList.add('active');
  }
  async function loadDES() {
    var sym = state.desSymbol;
    $('des-title').textContent = sym;
    $('des-sub').textContent = MD.directoryName(sym) || 'Loading…';
    $('des-last').textContent = '…';
    $('des-chg').textContent = '';
    var q = null;
    try { q = await MD.getQuote(sym); } catch (e) { q = null; }
    if (state.desSymbol !== sym) return;
    if (!q) {
      $('des-last').textContent = '—';
      $('des-stats').innerHTML = statCell('Status', 'No data available for this symbol');
      $('des-source').textContent = 'source: —';
      return;
    }
    state.desQuote = q;
    state.lastSymbol = sym;
    var name = q.name || MD.directoryName(sym) || '';
    var basics = [name, q.exchangeFull || q.exchange, q.instrumentType].filter(Boolean).join(' · ');
    $('des-sub').textContent = basics || 'Queried as typed';
    $('des-last').textContent = fmtPrice(q.price, q.currency);
    $('des-chg').innerHTML = '<span class="' + dirClass(q.change) + '">' + fmtSigned(q.change) + '</span>' +
      ' <span class="' + dirClass(q.changePct) + '">(' + fmtPct(q.changePct) + ')</span>' +
      (q.marketTime ? ' · mkt ' + new Date(q.marketTime).toLocaleString() : '');
    $('des-chg').className = 'des-chg';
    var cells = [];
    if (typeof q.open === 'number') cells.push(statCell('Open', fmtPrice(q.open, q.currency)));
    if (typeof q.prevClose === 'number') cells.push(statCell('Prev close', fmtPrice(q.prevClose, q.currency)));
    if (typeof q.dayHigh === 'number') cells.push(statCell('Day high', fmtPrice(q.dayHigh, q.currency)));
    if (typeof q.dayLow === 'number') cells.push(statCell('Day low', fmtPrice(q.dayLow, q.currency)));
    if (typeof q.week52High === 'number') cells.push(statCell('52W high', fmtPrice(q.week52High, q.currency)));
    if (typeof q.week52Low === 'number') cells.push(statCell('52W low', fmtPrice(q.week52Low, q.currency)));
    if (typeof q.volume === 'number') cells.push(statCell('Volume', fmtVolume(q.volume)));
    if (q.currency) cells.push(statCell('Currency', q.currency));
    /* Crypto detail rides the CoinGecko batch when this is a coin. */
    if (/-USD$/.test(sym)) {
      try {
        var cg = await MD.getCryptoMarkets(false);
        var coin = null;
        cg.coins.forEach(function (c) { if (c.symbol === sym) coin = c; });
        if (coin) {
          if (typeof coin.marketCap === 'number') cells.push(statCell('Mkt cap', '$' + fmtBig(coin.marketCap)));
          if (typeof coin.supply === 'number') cells.push(statCell('Supply', fmtBig(coin.supply) + ' ' + coin.ticker));
          if (coin.rank) cells.push(statCell('CG rank', '#' + coin.rank));
        }
      } catch (e) { /* coin detail is additive only */ }
    }
    if (state.desSymbol !== sym) return;
    $('des-stats').innerHTML = cells.length ? cells.join('') : statCell('Status', 'Quote only — no extended stats in feed');
    noteProvenance(q.source, q.asOf);
    $('des-source').textContent = 'source: ' + sourceLabel(q.source, q.asOf) +
      ' · as of ' + new Date(q.asOf).toLocaleString() + ' · feed may be delayed';
    $('btn-des-watch').textContent = state.watchlist.indexOf(sym) !== -1 ? 'Watching ✓' : '+ Watchlist';
    /* mini chart: 1M line */
    try {
      var res = await MD.getSeries(sym, '1M');
      if (state.desSymbol === sym && res && res.points && res.points.length > 1) {
        drawSeries($('des-canvas'), res.points, q, 150);
      }
    } catch (e) { /* mini chart is additive */ }
  }

  /* ---------------- GP — chart ---------------- */
  function renderChartChips() {
    var wrap = $('chart-chips');
    wrap.innerHTML = '';
    state.watchlist.forEach(function (sym) {
      var b = document.createElement('button');
      b.className = 'chip' + (sym === state.chartSymbol ? ' active' : '');
      b.textContent = sym;
      b.addEventListener('click', function () {
        state.chartSymbol = sym;
        state.lastSymbol = sym;
        $('chart-symbol-input').value = sym;
        renderChartChips();
        loadChart();
      });
      wrap.appendChild(b);
    });
  }
  function openChart(sym) {
    sym = String(sym || state.lastSymbol).toUpperCase();
    state.chartSymbol = sym;
    state.lastSymbol = sym;
    $('chart-symbol-input').value = sym;
    switchViewSilent('chart');
    renderChartChips();
    loadChart();
  }
  async function loadChart() {
    var sym = state.chartSymbol;
    $('chart-title').textContent = sym;
    $('chart-subtitle').textContent = MD.directoryName(sym) || 'Queried as typed';
    $('chart-last').textContent = 'Loading…';
    var res = null;
    try { res = await MD.getSeries(sym, state.chartRange); } catch (e) { res = null; }
    if (!res || !res.points || !res.points.length) {
      $('chart-last').textContent = '—';
      $('chart-stats').innerHTML = statCell('Status', 'No series available');
      $('chart-source').textContent = 'source: —';
      drawSeries($('chart-canvas'), [], null, 280);
      return;
    }
    var q = res.quote;
    var lastPt = res.points[res.points.length - 1];
    var lastVal = q && typeof q.price === 'number' ? q.price : lastPt.c;
    $('chart-last').innerHTML = fmtPrice(lastVal, q ? q.currency : null) +
      (q ? ' <span class="' + dirClass(q.changePct) + '" style="font-size:13px">' + fmtPct(q.changePct) + '</span>' : '');
    if (q && (q.name || q.exchange)) {
      $('chart-subtitle').textContent = ((q.name || MD.directoryName(sym) || '') + (q.exchange ? ' · ' + q.exchange : '')).trim();
    }
    var cells = [];
    var closes = res.points.map(function (p) { return p.c; });
    if (q && typeof q.open === 'number') cells.push(statCell('Open', fmtPrice(q.open, q.currency)));
    if (q && typeof q.dayHigh === 'number') cells.push(statCell('Day high', fmtPrice(q.dayHigh, q.currency)));
    if (q && typeof q.dayLow === 'number') cells.push(statCell('Day low', fmtPrice(q.dayLow, q.currency)));
    cells.push(statCell('Last', fmtPrice(lastVal, q ? q.currency : null)));
    cells.push(statCell('Range high', fmtPrice(Math.max.apply(null, closes), q ? q.currency : null)));
    cells.push(statCell('Range low', fmtPrice(Math.min.apply(null, closes), q ? q.currency : null)));
    if (q && typeof q.volume === 'number') cells.push(statCell('Volume', fmtVolume(q.volume)));
    cells.push(statCell('Points', String(res.points.length)));
    $('chart-stats').innerHTML = cells.join('');
    noteProvenance(res.source, res.asOf);
    $('chart-source').textContent = 'source: ' + sourceLabel(res.source, res.asOf) +
      ' · as of ' + new Date(res.asOf).toLocaleString();
    drawSeries($('chart-canvas'), res.points, q, 280);
    renderChartChips();
  }
  var CANDLE_RANGES = { '1M': 1, '3M': 1, '6M': 1, '1Y': 1, '5Y': 1 };
  function drawSeries(canvas, points, q, cssH) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var cssW = canvas.clientWidth || 340;
    cssH = cssH || 260;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    if (!points || points.length < 2) {
      ctx.fillStyle = '#9d9d9d';
      ctx.font = '12px ui-monospace, Menlo, monospace';
      ctx.fillText('No chart data for this symbol / range.', 12, 26);
      return;
    }
    var vals = points.map(function (p) { return p.c; });
    var min = Math.min.apply(null, vals);
    var max = Math.max.apply(null, vals);
    points.forEach(function (p) {
      if (typeof p.h === 'number') max = Math.max(max, p.h);
      if (typeof p.l === 'number') min = Math.min(min, p.l);
    });
    if (max === min) { max = min + 1; }
    var padTop = 12, padBottom = 20, padLeft = 6, padRight = 62;
    var plotW = cssW - padLeft - padRight;
    var plotH = cssH - padTop - padBottom;
    function Y(v) { return padTop + (1 - (v - min) / (max - min)) * plotH; }
    ctx.strokeStyle = '#1c1c1c';
    ctx.fillStyle = '#9d9d9d';
    ctx.font = '10.5px ui-monospace, Menlo, monospace';
    ctx.lineWidth = 1;
    [0, 0.5, 1].forEach(function (f) {
      var y = padTop + plotH * (1 - f);
      ctx.beginPath(); ctx.moveTo(padLeft, y); ctx.lineTo(padLeft + plotW, y); ctx.stroke();
      var v = min + (max - min) * f;
      ctx.fillText(fmtPrice(v), padLeft + plotW + 5, y + 3);
    });
    var useCandles = CANDLE_RANGES[state.chartRange] &&
      points.length > 2 && typeof points[1].o === 'number' && typeof points[1].h === 'number';
    if (canvas.id === 'des-canvas') useCandles = false;
    if (useCandles) {
      var step = plotW / points.length;
      var bw = Math.max(1, Math.min(9, step * 0.68));
      points.forEach(function (p, i) {
        if (typeof p.o !== 'number' || typeof p.h !== 'number' || typeof p.l !== 'number') return;
        var x = padLeft + (i + 0.5) * step;
        var upC = p.c >= p.o;
        ctx.strokeStyle = upC ? '#2fbf71' : '#ff5252';
        ctx.fillStyle = upC ? '#2fbf71' : '#ff5252';
        ctx.beginPath(); ctx.moveTo(x, Y(p.h)); ctx.lineTo(x, Y(p.l)); ctx.stroke();
        var yO = Y(p.o), yC = Y(p.c);
        var top = Math.min(yO, yC), hgt = Math.max(1, Math.abs(yC - yO));
        ctx.fillRect(x - bw / 2, top, bw, hgt);
      });
    } else {
      var rising = vals[vals.length - 1] >= vals[0];
      var color = rising ? '#2fbf71' : '#ff5252';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      points.forEach(function (p, i) {
        var x = padLeft + (i / (points.length - 1)) * plotW;
        var y = Y(p.c);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    /* last-price dashed amber line + label */
    var last = vals[vals.length - 1];
    var ly = Y(last);
    ctx.strokeStyle = '#ff9e2c';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(padLeft, ly); ctx.lineTo(padLeft + plotW, ly); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffb84d';
    ctx.fillText(fmtPrice(last), padLeft + plotW + 5, ly - 5 < 9 ? ly + 11 : ly - 5);
    /* time labels */
    ctx.fillStyle = '#9d9d9d';
    var t0 = new Date(points[0].t), t1 = new Date(points[points.length - 1].t);
    var f0 = t0.toLocaleDateString() + ' ' + t0.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    var f1 = t1.toLocaleDateString() + ' ' + t1.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    ctx.fillText(f0, padLeft, cssH - 5);
    ctx.fillText(f1, Math.max(padLeft, padLeft + plotW - ctx.measureText(f1).width), cssH - 5);
    if (q && q.currency) ctx.fillText(q.currency, padLeft, 10);
  }

  /* ---------------- MOV — movers ---------------- */
  function refreshMovers() { return guard('mov', refreshMoversInner); }
  async function refreshMoversInner() {
    $('mov-source').textContent = 'scanning equities + crypto top 100…';
    var eqSyms = MD.directoryByClass('equities').map(function (e) { return e.sym; });
    var entries = [];
    var jobs = [fetchQuotes(eqSyms).then(function (qs) {
      qs.forEach(function (q) { if (q && typeof q.changePct === 'number') entries.push(q); });
    })];
    jobs.push(MD.getCryptoMarkets(false).then(function (res) {
      res.coins.forEach(function (c) { if (typeof c.changePct === 'number') entries.push(c); });
    }).catch(function () { /* equities alone still rank */ }));
    await Promise.all(jobs);
    entries.sort(function (a, b) { return b.changePct - a.changePct; });
    function paint(bodyId, list) {
      var body = $(bodyId);
      body.innerHTML = '';
      if (!list.length) {
        body.innerHTML = '<tr><td colspan="3" class="empty-cell">No movers data.</td></tr>';
        return;
      }
      list.forEach(function (q) {
        var tr = document.createElement('tr');
        tr.innerHTML =
          '<td class="sym-cell">' + esc(q.symbol) + '<span class="name-cell">' + esc(q.name || MD.directoryName(q.symbol) || '') + '</span></td>' +
          '<td class="num">' + fmtPrice(q.price, q.currency) + '</td>' +
          '<td class="num ' + dirClass(q.changePct) + '">' + fmtPct(q.changePct) + '</td>';
        tr.addEventListener('click', function () { openDES(q.symbol); });
        body.appendChild(tr);
      });
    }
    paint('mov-gainers-body', entries.slice(0, 10));
    paint('mov-losers-body', entries.slice(-10).reverse());
    stamp($('mov-updated'), $('mov-source'), entries, entries.length + ' securities scanned');
  }

  /* ---------------- TOP — news wire ---------------- */
  function wireItem(item, mini) {
    var b = document.createElement('button');
    b.className = 'wire-item';
    var when = item.ts ? clockTime(item.ts) : '--:--';
    var rel = item.ts ? relTime(item.ts) : '';
    b.innerHTML = '<span class="wire-time">' + esc(when) + '</span>' +
      '<span class="wire-body"><span class="wire-title">' + esc(item.title) + '</span>' +
      '<span class="wire-meta" style="display:block">' + esc(item.feed || domainOf(item.link)) +
      (rel ? ' · ' + esc(rel) : '') + (item.source === 'demo' ? ' · DEMO' : '') + '</span></span>';
    b.addEventListener('click', function () {
      if (item.link) {
        try { window.open(item.link, '_system'); }
        catch (e) { try { window.open(item.link, '_blank'); } catch (e2) { /* best effort */ } }
      }
    });
    return b;
  }
  function domainOf(link) {
    try { return new URL(link).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }
  function refreshNews() { return guard('news', refreshNewsInner); }
  async function refreshNewsInner() {
    var list = $('news-list');
    var res = null;
    try { res = await MD.getNews(); } catch (e) { res = null; }
    if (!res || !res.items || !res.items.length) {
      list.innerHTML = '<div class="empty">No headlines available right now.</div>';
      $('news-source').textContent = 'source: —';
      $('news-demo-note').classList.add('hidden');
      return;
    }
    $('news-demo-note').classList.toggle('hidden', res.source !== 'demo');
    list.innerHTML = '';
    res.items.forEach(function (item) { list.appendChild(wireItem(item, false)); });
    noteProvenance(res.source, res.asOf);
    $('news-source').textContent = 'source: ' + sourceLabel(res.source, res.asOf) +
      ' · MarketWatch / CNBC / CoinDesk wires · ' + new Date().toLocaleTimeString();
  }

  /* ---------------- WEI / FXC / CMD boards ---------------- */
  var BOARD_SYMS = {
    wei: function () { return MD.directoryByClass('indices').map(function (e) { return e.sym; }); },
    fxc: function () { return MD.directoryByClass('fx').map(function (e) { return e.sym; }); },
    cmd: function () {
      return MD.directoryByClass('metals').concat(MD.directoryByClass('energy'), MD.directoryByClass('agriculture'))
        .map(function (e) { return e.sym; });
    }
  };
  function refreshBoard(view) { return guard('board-' + view, function () { return refreshBoardInner(view); }); }
  async function refreshBoardInner(view) {
    var syms = BOARD_SYMS[view]();
    var body = $(view + '-body');
    body.innerHTML = '';
    var rows = {};
    syms.forEach(function (sym) {
      var tr = gridRow(sym, null, false);
      rows[sym] = tr;
      body.appendChild(tr);
    });
    var quotes = await fetchQuotes(syms, function (sym, q) {
      var fresh = gridRow(sym, q, false);
      var old = rows[sym];
      if (old && old.parentNode) old.parentNode.replaceChild(fresh, old);
      rows[sym] = fresh;
    });
    stamp($(view + '-updated'), $(view + '-source'), quotes);
  }

  /* ---------------- CRY — crypto + ledgers ---------------- */
  function refreshCrypto() { return guard('cry', refreshCryptoInner); }
  async function refreshCryptoInner() {
    var res = await MD.getCryptoMarkets(false);
    var body = $('crypto-body');
    body.innerHTML = '';
    res.coins.forEach(function (c) {
      var tr = document.createElement('tr');
      var inWl = state.watchlist.indexOf(c.symbol) !== -1;
      tr.innerHTML =
        '<td class="num">' + (c.rank || '—') + '</td>' +
        '<td class="sym-cell">' + esc(c.ticker) + '<span class="name-cell">' + esc(c.name) + '</span></td>' +
        '<td class="num">' + fmtPrice(c.price, 'USD') + '</td>' +
        '<td class="num ' + dirClass(c.changePct) + '">' + fmtPct(c.changePct) + '</td>' +
        '<td class="num">' + (typeof c.marketCap === 'number' ? '$' + fmtBig(c.marketCap) : '—') + '</td>' +
        '<td class="num">' + (typeof c.volume === 'number' ? '$' + fmtBig(c.volume) : '—') + '</td>' +
        '<td><button class="row-btn" type="button">' + (inWl ? 'Watching' : '+ Watch') + '</button></td>';
      tr.querySelector('.row-btn').addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (state.watchlist.indexOf(c.symbol) === -1) {
          state.watchlist.push(c.symbol);
          saveWatchlist();
          toast(c.symbol + ' added to watchlist');
          ev.target.textContent = 'Watching';
        } else toast(c.symbol + ' is already on your watchlist');
      });
      tr.addEventListener('click', function () { openDES(c.symbol); });
      body.appendChild(tr);
    });
    $('crypto-updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
    $('crypto-source').textContent = 'source: ' + sourceLabel(res.source, res.asOf) + ' · CoinGecko top 100 by market cap';
    noteProvenance(res.source, res.asOf);
    refreshLedgers();
  }
  async function refreshLedgers() {
    var res = await MD.getLedgerStats();
    function cells(stats, kind) {
      if (!stats) return statCell('Status', 'Unavailable');
      var out = [];
      out.push(statCell('Block height', fmtInt(stats.height)));
      out.push(statCell('Mempool tx', fmtInt(stats.mempoolTx)));
      if (kind === 'btc') {
        if (stats.mempoolMB != null) out.push(statCell('Mempool size', stats.mempoolMB.toFixed(1) + ' MB'));
        if (stats.hashrateEHS != null) out.push(statCell('Hashrate', stats.hashrateEHS.toFixed(0) + ' EH/s'));
        if (stats.feeFastSatVb != null) out.push(statCell('Fast fee', fmtInt(stats.feeFastSatVb) + ' sat/vB'));
        if (stats.difficulty != null) out.push(statCell('Difficulty', (stats.difficulty / 1e12).toFixed(1) + ' T'));
        if (stats.supply != null) out.push(statCell('Supply', fmtBig(stats.supply) + ' BTC'));
      } else {
        if (stats.gasGwei != null) out.push(statCell('Median gas', stats.gasGwei.toFixed(2) + ' gwei'));
        if (stats.tx24h != null) out.push(statCell('Tx / 24h', fmtBig(stats.tx24h)));
        if (stats.supply != null) out.push(statCell('Supply', fmtBig(stats.supply) + ' ETH'));
      }
      return out.join('');
    }
    $('ledger-btc-stats').innerHTML = cells(res.btc, 'btc');
    $('ledger-eth-stats').innerHTML = cells(res.eth, 'eth');
    $('ledger-btc-src').textContent = 'source: ' + sourceLabel(res.btcSource, res.asOf);
    $('ledger-eth-src').textContent = 'source: ' + sourceLabel(res.ethSource, res.asOf);
  }

  /* ---------------- HELP ---------------- */
  function renderHelp() {
    var body = $('help-functions');
    body.innerHTML = '';
    CMD.FUNCTIONS.forEach(function (f) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td class="sym-cell">' + esc(f.code) + '</td><td>' + esc(f.name) + '</td><td style="white-space:normal;font-family:inherit;font-size:12px;color:var(--dim)">' + esc(f.desc) + '</td>';
      tr.style.cursor = 'pointer';
      tr.addEventListener('click', function () {
        $('cmd-input').value = f.code;
        runCommand();
      });
      body.appendChild(tr);
    });
  }

  /* ---------------- wiring ---------------- */
  $('btn-mon-refresh').addEventListener('click', refreshMonitor);
  $('btn-wl-refresh').addEventListener('click', refreshWatchlist);
  $('btn-mov-refresh').addEventListener('click', refreshMovers);
  $('btn-news-refresh').addEventListener('click', refreshNews);
  $('btn-wei-refresh').addEventListener('click', function () { refreshBoard('wei'); });
  $('btn-fxc-refresh').addEventListener('click', function () { refreshBoard('fxc'); });
  $('btn-cmd-refresh').addEventListener('click', function () { refreshBoard('cmd'); });
  $('btn-crypto-refresh').addEventListener('click', function () {
    MD.getCryptoMarkets(true).then(function () { refreshCrypto(); });
  });
  $('btn-des-refresh').addEventListener('click', loadDES);
  $('btn-des-gp').addEventListener('click', function () { openChart(state.desSymbol || state.lastSymbol); });
  $('btn-des-watch').addEventListener('click', function () {
    var sym = state.desSymbol || state.lastSymbol;
    if (state.watchlist.indexOf(sym) === -1) {
      state.watchlist.push(sym);
      saveWatchlist();
      toast(sym + ' added to watchlist');
      $('btn-des-watch').textContent = 'Watching ✓';
    } else toast(sym + ' is already on your watchlist');
  });
  $('btn-ledger-btc-chart').addEventListener('click', function () { openChart('BTC-USD'); });
  $('btn-ledger-eth-chart').addEventListener('click', function () { openChart('ETH-USD'); });
  $('btn-wl-add').addEventListener('click', addSymbol);
  $('wl-add-input').addEventListener('input', updateAddHint);
  $('wl-add-input').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') addSymbol(); });
  $('btn-chart-go').addEventListener('click', function () {
    var sym = String($('chart-symbol-input').value || '').trim().toUpperCase();
    if (!sym) { toast('Type a symbol first'); return; }
    state.chartSymbol = sym;
    state.lastSymbol = sym;
    loadChart();
  });
  $('chart-symbol-input').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') $('btn-chart-go').click();
  });
  document.querySelectorAll('.range-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.range-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      state.chartRange = btn.dataset.range;
      loadChart();
    });
  });
  window.addEventListener('resize', function () {
    if (state.view === 'chart') loadChart();
    if (state.view === 'des' && state.desQuote) loadDES();
  });

  /* auto-refresh: current screen every 30s (news-bearing screens every
   * other tick); clock every second. In-flight guards join, never stack. */
  setInterval(tickClock, 1000);
  setInterval(function () {
    state.tick++;
    if (document.hidden) return;
    var v = state.view;
    if (v === 'monitor') refreshMonitor();
    else if (v === 'watchlist') refreshWatchlist();
    else if (v === 'wei') refreshBoard('wei');
    else if (v === 'fxc') refreshBoard('fxc');
    else if (v === 'cmd') refreshBoard('cmd');
    else if (v === 'crypto') refreshCrypto();
    else if (v === 'movers' && state.tick % 2 === 0) refreshMovers();
    else if (v === 'news' && state.tick % 2 === 0) refreshNews();
  }, 30000);

  tickClock();
  renderFuncChips();
  renderHelp();
  renderChartChips();
  refreshMonitor();
})();
