'use strict';
/* IL Market Terminal — data layer (v2.0, Bloomberg-paradigm rework).
 * Free public sources only, no keys. Every result carries
 * {source:'live'|'cache'|'demo', asOf:<ms epoch>} so the UI can stamp
 * provenance honestly; cached and demo values are never labelled live.
 * v2.0 additions: OHLC series points (candlesticks), DES fields from the
 * Yahoo chart meta (52-week range, names, instrument type, market time),
 * the US Dollar Index (DX-Y.NYB), a FRED daily rates panel (fredgraph
 * CSV, no key; Yahoo yield indices as fallback), and a merged 3-feed
 * news wire (MarketWatch + CNBC + CoinDesk RSS).
 *
 * Chain per call (quotes/series):
 *   transport: CapacitorHttp (native, bypasses WebView CORS) when present,
 *              else fetch() with an AbortController timeout. Every request
 *              carries an explicit browser User-Agent: Yahoo's chart edge
 *              429s non-browser UAs (incl. OkHttp's default) and serves no
 *              CORS headers, so the native path + browser UA is the only
 *              route that can return live data (diagnosis 2026-11-01).
 *   sources:   1) Yahoo Finance chart JSON (quotes + series), ~6s budget
 *              2) Stooq CSV (quotes only), demoted: hard-capped at 2.5s —
 *                 it tarpits from every estate egress (diagnosis 2026-11-01)
 *              3) localStorage last-good cache (ilmt_cache_<sym>)
 *              4) bundled demo dataset (source:'demo')
 *
 * v1.1 additions:
 *   - Class-organized directory (indices / equities / crypto / metals /
 *     energy / agriculture / rates / fx) driving the Markets browse view.
 *   - Crypto top-100 by market cap from CoinGecko's free public API
 *     (one batched markets call; per-coin detail rides the same payload).
 *     The 100 coins join the directory at runtime so search, watchlist
 *     and charts can name them; their quotes chart via Yahoo TICKER-USD.
 *   - Ledger (on-chain) stats for BTC + ETH: mempool.space first for BTC
 *     (height / mempool / hashrate / fees), Blockchair public stats as
 *     the cross-chain primary for ETH and the BTC fallback; supply comes
 *     from the CoinGecko batch when present, else Blockchair circulation.
 *     Same live -> cache -> demo provenance chain as quotes.
 */
(function () {

  /* ---------------- class metadata ---------------- */
  var CLASSES = [
    { id: 'indices', label: 'Indices' },
    { id: 'equities', label: 'Equities' },
    { id: 'crypto', label: 'Crypto' },
    { id: 'metals', label: 'Metals' },
    { id: 'energy', label: 'Energy' },
    { id: 'agriculture', label: 'Agriculture' },
    { id: 'rates', label: 'Rates' },
    { id: 'fx', label: 'FX' }
  ];

  /* ---------------- symbol directory (class-organized) ----------------
   * Static universe verified symbol-by-symbol against the live Yahoo
   * chart endpoint 2026-11-02 (estate egress); the crypto class is the
   * static majors below PLUS the CoinGecko top-100 merged at runtime. */
  var SYMBOL_DIRECTORY = [
    /* indices — US + global */
    { sym: '^GSPC', name: 'S&P 500 Index', cls: 'indices' },
    { sym: '^IXIC', name: 'Nasdaq Composite', cls: 'indices' },
    { sym: '^DJI', name: 'Dow Jones Industrial Average', cls: 'indices' },
    { sym: '^RUT', name: 'Russell 2000 Index', cls: 'indices' },
    { sym: '^VIX', name: 'CBOE Volatility Index', cls: 'indices' },
    { sym: '^FTSE', name: 'FTSE 100 (London)', cls: 'indices' },
    { sym: '^GDAXI', name: 'DAX (Frankfurt)', cls: 'indices' },
    { sym: '^FCHI', name: 'CAC 40 (Paris)', cls: 'indices' },
    { sym: '^N225', name: 'Nikkei 225 (Tokyo)', cls: 'indices' },
    { sym: '^HSI', name: 'Hang Seng (Hong Kong)', cls: 'indices' },
    { sym: '000001.SS', name: 'SSE Composite (Shanghai)', cls: 'indices' },
    { sym: '^AXJO', name: 'S&P/ASX 200 (Sydney)', cls: 'indices' },
    /* equities — US large caps + index/sector ETFs */
    { sym: 'AAPL', name: 'Apple Inc.', cls: 'equities' },
    { sym: 'MSFT', name: 'Microsoft Corporation', cls: 'equities' },
    { sym: 'NVDA', name: 'NVIDIA Corporation', cls: 'equities' },
    { sym: 'AMZN', name: 'Amazon.com, Inc.', cls: 'equities' },
    { sym: 'GOOGL', name: 'Alphabet Inc. Class A', cls: 'equities' },
    { sym: 'GOOG', name: 'Alphabet Inc. Class C', cls: 'equities' },
    { sym: 'META', name: 'Meta Platforms, Inc.', cls: 'equities' },
    { sym: 'TSLA', name: 'Tesla, Inc.', cls: 'equities' },
    { sym: 'AMD', name: 'Advanced Micro Devices, Inc.', cls: 'equities' },
    { sym: 'NFLX', name: 'Netflix, Inc.', cls: 'equities' },
    { sym: 'AVGO', name: 'Broadcom Inc.', cls: 'equities' },
    { sym: 'BRK-B', name: 'Berkshire Hathaway Inc. Class B', cls: 'equities' },
    { sym: 'JPM', name: 'JPMorgan Chase & Co.', cls: 'equities' },
    { sym: 'BAC', name: 'Bank of America Corporation', cls: 'equities' },
    { sym: 'WFC', name: 'Wells Fargo & Company', cls: 'equities' },
    { sym: 'GS', name: 'The Goldman Sachs Group, Inc.', cls: 'equities' },
    { sym: 'XOM', name: 'Exxon Mobil Corporation', cls: 'equities' },
    { sym: 'CVX', name: 'Chevron Corporation', cls: 'equities' },
    { sym: 'WMT', name: 'Walmart Inc.', cls: 'equities' },
    { sym: 'HD', name: 'The Home Depot, Inc.', cls: 'equities' },
    { sym: 'PG', name: 'The Procter & Gamble Company', cls: 'equities' },
    { sym: 'JNJ', name: 'Johnson & Johnson', cls: 'equities' },
    { sym: 'UNH', name: 'UnitedHealth Group Incorporated', cls: 'equities' },
    { sym: 'MA', name: 'Mastercard Incorporated', cls: 'equities' },
    { sym: 'V', name: 'Visa Inc.', cls: 'equities' },
    { sym: 'CRM', name: 'Salesforce, Inc.', cls: 'equities' },
    { sym: 'ORCL', name: 'Oracle Corporation', cls: 'equities' },
    { sym: 'INTC', name: 'Intel Corporation', cls: 'equities' },
    { sym: 'DIS', name: 'The Walt Disney Company', cls: 'equities' },
    { sym: 'SPY', name: 'SPDR S&P 500 ETF Trust', cls: 'equities' },
    { sym: 'QQQ', name: 'Invesco QQQ Trust', cls: 'equities' },
    { sym: 'DIA', name: 'SPDR Dow Jones Industrial Average ETF', cls: 'equities' },
    { sym: 'IWM', name: 'iShares Russell 2000 ETF', cls: 'equities' },
    { sym: 'XLK', name: 'Technology Select Sector SPDR', cls: 'equities' },
    { sym: 'XLF', name: 'Financial Select Sector SPDR', cls: 'equities' },
    { sym: 'XLE', name: 'Energy Select Sector SPDR', cls: 'equities' },
    { sym: 'XLV', name: 'Health Care Select Sector SPDR', cls: 'equities' },
    { sym: 'XLY', name: 'Consumer Discretionary Select Sector SPDR', cls: 'equities' },
    { sym: 'XLP', name: 'Consumer Staples Select Sector SPDR', cls: 'equities' },
    { sym: 'XLI', name: 'Industrial Select Sector SPDR', cls: 'equities' },
    { sym: 'XLB', name: 'Materials Select Sector SPDR', cls: 'equities' },
    { sym: 'XLRE', name: 'Real Estate Select Sector SPDR', cls: 'equities' },
    { sym: 'XLU', name: 'Utilities Select Sector SPDR', cls: 'equities' },
    { sym: 'XLC', name: 'Communication Services Select Sector SPDR', cls: 'equities' },
    /* crypto — static majors; the top-100 merges in at runtime */
    { sym: 'BTC-USD', name: 'Bitcoin USD', cls: 'crypto', cgid: 'bitcoin' },
    { sym: 'ETH-USD', name: 'Ethereum USD', cls: 'crypto', cgid: 'ethereum' },
    { sym: 'SOL-USD', name: 'Solana USD', cls: 'crypto', cgid: 'solana' },
    /* metals — futures complex + listed proxies */
    { sym: 'GC=F', name: 'Gold Futures', cls: 'metals' },
    { sym: 'SI=F', name: 'Silver Futures', cls: 'metals' },
    { sym: 'PL=F', name: 'Platinum Futures', cls: 'metals' },
    { sym: 'PA=F', name: 'Palladium Futures', cls: 'metals' },
    { sym: 'HG=F', name: 'Copper Futures', cls: 'metals' },
    { sym: 'GLD', name: 'SPDR Gold Shares (proxy)', cls: 'metals' },
    { sym: 'SLV', name: 'iShares Silver Trust (proxy)', cls: 'metals' },
    { sym: 'PPLT', name: 'abrdn Platinum ETF (proxy)', cls: 'metals' },
    { sym: 'PALL', name: 'abrdn Palladium ETF (proxy)', cls: 'metals' },
    /* energy futures */
    { sym: 'CL=F', name: 'Crude Oil WTI Futures', cls: 'energy' },
    { sym: 'BZ=F', name: 'Brent Crude Futures', cls: 'energy' },
    { sym: 'NG=F', name: 'Natural Gas Futures', cls: 'energy' },
    { sym: 'HO=F', name: 'Heating Oil Futures', cls: 'energy' },
    { sym: 'RB=F', name: 'RBOB Gasoline Futures', cls: 'energy' },
    /* agriculture + livestock futures */
    { sym: 'ZC=F', name: 'Corn Futures', cls: 'agriculture' },
    { sym: 'ZW=F', name: 'Wheat Futures', cls: 'agriculture' },
    { sym: 'ZS=F', name: 'Soybean Futures', cls: 'agriculture' },
    { sym: 'KC=F', name: 'Coffee Futures', cls: 'agriculture' },
    { sym: 'SB=F', name: 'Sugar Futures', cls: 'agriculture' },
    { sym: 'CC=F', name: 'Cocoa Futures', cls: 'agriculture' },
    { sym: 'CT=F', name: 'Cotton Futures', cls: 'agriculture' },
    { sym: 'LE=F', name: 'Live Cattle Futures', cls: 'agriculture' },
    { sym: 'HE=F', name: 'Lean Hogs Futures', cls: 'agriculture' },
    /* rates — US Treasury yield indices (price field = yield %) */
    { sym: '^IRX', name: '13-Week T-Bill Yield', cls: 'rates' },
    { sym: '^FVX', name: '5-Year Treasury Yield', cls: 'rates' },
    { sym: '^TNX', name: '10-Year Treasury Yield', cls: 'rates' },
    { sym: '^TYX', name: '30-Year Treasury Yield', cls: 'rates' },
    /* fx — majors + crosses vs USD */
    { sym: 'EURUSD=X', name: 'Euro / US Dollar', cls: 'fx' },
    { sym: 'GBPUSD=X', name: 'British Pound / US Dollar', cls: 'fx' },
    { sym: 'USDJPY=X', name: 'US Dollar / Japanese Yen', cls: 'fx' },
    { sym: 'USDCHF=X', name: 'US Dollar / Swiss Franc', cls: 'fx' },
    { sym: 'USDCAD=X', name: 'US Dollar / Canadian Dollar', cls: 'fx' },
    { sym: 'AUDUSD=X', name: 'Australian Dollar / US Dollar', cls: 'fx' },
    { sym: 'NZDUSD=X', name: 'New Zealand Dollar / US Dollar', cls: 'fx' },
    { sym: 'USDCNY=X', name: 'US Dollar / Chinese Yuan', cls: 'fx' },
    { sym: 'USDMXN=X', name: 'US Dollar / Mexican Peso', cls: 'fx' },
    { sym: 'DX-Y.NYB', name: 'US Dollar Index (DXY)', cls: 'fx' }
  ];
  var DIR_MAP = {};
  SYMBOL_DIRECTORY.forEach(function (e) { DIR_MAP[e.sym.toUpperCase()] = e.name; });
  function directoryName(sym) { return DIR_MAP[String(sym || '').toUpperCase()] || null; }
  function directoryByClass(cls) {
    return SYMBOL_DIRECTORY.filter(function (e) { return e.cls === cls; });
  }
  function searchDirectory(query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    return SYMBOL_DIRECTORY.filter(function (e) {
      return e.sym.toLowerCase().indexOf(q) !== -1 || e.name.toLowerCase().indexOf(q) !== -1;
    });
  }

  /* ---------------- bundled demo dataset ----------------
   * Plausible static values, used ONLY when live + cache both fail and
   * always returned with source:'demo'. */
  var DEMO_QUOTES = {
    '^GSPC': { price: 6842.10, prevClose: 6795.44, currency: 'USD' },
    '^IXIC': { price: 21874.55, prevClose: 21690.20, currency: 'USD' },
    '^DJI': { price: 46712.30, prevClose: 46480.05, currency: 'USD' },
    '^RUT': { price: 2418.62, prevClose: 2431.90, currency: 'USD' },
    '^VIX': { price: 14.82, prevClose: 15.40, currency: 'USD' },
    'GC=F': { price: 2684.20, prevClose: 2661.50, currency: 'USD' },
    'CL=F': { price: 71.34, prevClose: 72.08, currency: 'USD' },
    'BTC-USD': { price: 97412.00, prevClose: 95180.00, currency: 'USD' },
    'ETH-USD': { price: 3412.75, prevClose: 3355.10, currency: 'USD' },
    'EURUSD=X': { price: 1.0842, prevClose: 1.0811, currency: 'USD' },
    'AAPL': { price: 232.14, prevClose: 229.72, currency: 'USD' },
    'MSFT': { price: 428.66, prevClose: 425.10, currency: 'USD' },
    'NVDA': { price: 131.28, prevClose: 126.44, currency: 'USD' },
    'AMZN': { price: 205.43, prevClose: 203.88, currency: 'USD' },
    'GOOGL': { price: 171.52, prevClose: 169.95, currency: 'USD' },
    'META': { price: 585.20, prevClose: 578.40, currency: 'USD' },
    'TSLA': { price: 248.90, prevClose: 255.31, currency: 'USD' },
    'AMD': { price: 122.47, prevClose: 120.90, currency: 'USD' },
    'NFLX': { price: 762.35, prevClose: 751.20, currency: 'USD' },
    'SPY': { price: 683.11, prevClose: 678.42, currency: 'USD' },
    'QQQ': { price: 585.74, prevClose: 580.19, currency: 'USD' }
  };
  var DEMO_NEWS = [
    { title: 'Markets hold steady as investors weigh rate path and earnings season', link: 'https://finance.yahoo.com/', pubDate: null },
    { title: 'Chip stocks lead the session as data-center spending outlook firms', link: 'https://finance.yahoo.com/', pubDate: null },
    { title: 'Treasury yields drift while traders look ahead to inflation data', link: 'https://finance.yahoo.com/', pubDate: null },
    { title: 'Energy names slip with crude as inventories come in above expectations', link: 'https://finance.yahoo.com/', pubDate: null },
    { title: 'Small caps lag the majors in a quiet, low-volume afternoon session', link: 'https://finance.yahoo.com/', pubDate: null }
  ];
  /* Demo ledger stats: plausible static samples, ONLY for the offline
   * fallback and always stamped source:'demo' by getLedgerStats. */
  var DEMO_LEDGER = {
    btc: { height: 974100, mempoolTx: 45200, mempoolMB: 74.5, hashrateEHS: 742.0, feeFastSatVb: 3, supply: 20105000, difficulty: 1.48e14 },
    eth: { height: 26326000, mempoolTx: 310, gasGwei: 0.11, tx24h: 1757000, supply: 122370000 }
  };

  /* Deterministic pseudo-series for the demo fallback: a seeded walk
   * ending at the demo price, so charts/sparklines still render offline. */
  function hashSeed(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) || 1;
  }
  function seededRand(seedRef) {
    seedRef.v = (Math.imul(seedRef.v, 1664525) + 1013904223) >>> 0;
    return seedRef.v / 4294967296;
  }
  function demoSeries(symbol, range) {
    var dq = DEMO_QUOTES[String(symbol || '').toUpperCase()];
    var end = dq ? dq.price : 100;
    var counts = { '1D': 78, '5D': 60, '1M': 22, '3M': 66, '6M': 126, '1Y': 52, '5Y': 60 };
    var n = counts[range] || 78;
    var stepMs = range === '1D' ? 300000 : range === '5D' ? 1800000 : range === '1Y' ? 604800000 : 86400000;
    var ref = { v: hashSeed(String(symbol) + '|' + range) };
    var deltas = [];
    var i;
    for (i = 0; i < n - 1; i++) deltas.push((seededRand(ref) - 0.485) * 0.012);
    var points = new Array(n);
    points[n - 1] = end;
    for (i = n - 2; i >= 0; i--) points[i] = points[i + 1] / (1 + deltas[i]);
    var now = Date.now();
    return points.map(function (p, idx) {
      return { t: now - (n - 1 - idx) * stepMs, c: Math.round(p * 10000) / 10000 };
    });
  }
  function demoQuote(symbol) {
    var key = String(symbol || '').toUpperCase();
    var dq = DEMO_QUOTES[key];
    if (!dq) {
      /* Unknown symbol: derive a stable plausible value from its name hash
       * so the demo path still renders a coherent (labelled) row. */
      var ref = { v: hashSeed(key) };
      var price = Math.round((20 + seededRand(ref) * 380) * 100) / 100;
      dq = { price: price, prevClose: Math.round(price * (0.97 + seededRand(ref) * 0.05) * 100) / 100, currency: 'USD' };
    }
    var change = dq.price - dq.prevClose;
    return {
      symbol: key, name: directoryName(key), price: dq.price, prevClose: dq.prevClose,
      change: change, changePct: dq.prevClose ? (change / dq.prevClose) * 100 : null,
      currency: dq.currency, exchange: null, open: null, dayHigh: null, dayLow: null,
      volume: null, source: 'demo', asOf: Date.now()
    };
  }

  /* ---------------- transport ---------------- */
  var BROWSER_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 9 Pro XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.86 Mobile Safari/537.36';
  function nativeHttp() {
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp) {
        return window.Capacitor.Plugins.CapacitorHttp;
      }
    } catch (e) { /* fall through to fetch */ }
    return null;
  }
  async function httpGet(url, timeoutMs) {
    var t = timeoutMs || 6000;
    var http = nativeHttp();
    if (http) {
      var res = await http.get({
        url: url,
        headers: { 'User-Agent': BROWSER_UA, 'Accept': '*/*' },
        connectTimeout: t, readTimeout: t
      });
      if (res.status < 200 || res.status >= 300) throw new Error('HTTP ' + res.status);
      return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    }
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, t);
    try {
      var r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': BROWSER_UA } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } finally { clearTimeout(timer); }
  }
  async function httpGetJson(url, timeoutMs) {
    var t = timeoutMs || 6000;
    var http = nativeHttp();
    if (http) {
      var res = await http.get({
        url: url,
        headers: { 'User-Agent': BROWSER_UA, 'Accept': '*/*' },
        connectTimeout: t, readTimeout: t
      });
      if (res.status < 200 || res.status >= 300) throw new Error('HTTP ' + res.status);
      return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    }
    var text = await httpGet(url, t);
    return JSON.parse(text);
  }

  /* ---------------- cache ---------------- */
  function cacheKey(sym) { return 'ilmt_cache_' + String(sym).toUpperCase(); }
  function seriesCacheKey(sym, range) { return 'ilmt_series_' + String(sym).toUpperCase() + '_' + range; }
  function readCache(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : null;
    } catch (e) { return null; }
  }
  function writeCache(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) { /* storage full/blocked */ }
  }

  /* ---------------- Yahoo chart ---------------- */
  var RANGE_MAP = {
    '1D': { range: '1d', interval: '5m' },
    '5D': { range: '5d', interval: '30m' },
    '1M': { range: '1mo', interval: '1d' },
    '3M': { range: '3mo', interval: '1d' },
    '6M': { range: '6mo', interval: '1d' },
    '1Y': { range: '1y', interval: '1wk' },
    '5Y': { range: '5y', interval: '1mo' }
  };
  function yahooUrl(symbol, rangeKey) {
    var cfg = RANGE_MAP[rangeKey] || RANGE_MAP['1D'];
    return 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) +
      '?range=' + cfg.range + '&interval=' + cfg.interval + '&includePrePost=false';
  }
  function numOrNull(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  function parseYahooChart(symbol, json) {
    var result = json && json.chart && json.chart.result && json.chart.result[0];
    if (!result || !result.meta) throw new Error('empty chart result');
    var meta = result.meta;
    var price = numOrNull(meta.regularMarketPrice);
    if (price === null) throw new Error('no price in chart meta');
    var prevClose = numOrNull(meta.chartPreviousClose);
    if (prevClose === null) prevClose = numOrNull(meta.previousClose);
    var change = (prevClose !== null) ? price - prevClose : null;
    var quote = {
      symbol: String(symbol).toUpperCase(),
      name: meta.longName || meta.shortName || directoryName(symbol),
      price: price,
      prevClose: prevClose,
      change: change,
      changePct: (change !== null && prevClose) ? (change / prevClose) * 100 : null,
      currency: meta.currency || null,
      exchange: meta.exchangeName || null,
      exchangeFull: meta.fullExchangeName || null,
      instrumentType: meta.instrumentType || null,
      marketTime: typeof meta.regularMarketTime === 'number' ? meta.regularMarketTime * 1000 : null,
      tzName: meta.exchangeTimezoneName || null,
      open: numOrNull(meta.regularMarketOpen),
      dayHigh: numOrNull(meta.regularMarketDayHigh),
      dayLow: numOrNull(meta.regularMarketDayLow),
      week52High: numOrNull(meta.fiftyTwoWeekHigh),
      week52Low: numOrNull(meta.fiftyTwoWeekLow),
      volume: numOrNull(meta.regularMarketVolume),
      source: 'live', asOf: Date.now()
    };
    var points = [];
    var ts = result.timestamp || [];
    var q0 = result.indicators && result.indicators.quote && result.indicators.quote[0]
      ? result.indicators.quote[0] : null;
    var closes = q0 ? q0.close : null;
    if (Array.isArray(ts) && Array.isArray(closes)) {
      for (var i = 0; i < ts.length; i++) {
        if (typeof closes[i] === 'number' && isFinite(closes[i])) {
          points.push({
            t: ts[i] * 1000, c: closes[i],
            o: q0 && Array.isArray(q0.open) ? numOrNull(q0.open[i]) : null,
            h: q0 && Array.isArray(q0.high) ? numOrNull(q0.high[i]) : null,
            l: q0 && Array.isArray(q0.low) ? numOrNull(q0.low[i]) : null
          });
        }
      }
    }
    return { quote: quote, points: points, meta: meta };
  }

  /* ---------------- Stooq fallback (quotes only) ----------------
   * Stooq's file carries no previous close, so the fallback day change is
   * measured against the day Open — that basis is noted here and in About. */
  var STOOQ_SPECIAL = {
    'BTC-USD': 'btcusd', 'ETH-USD': 'ethusd',
    '^GSPC': '^spx', '^IXIC': '^ndq', '^DJI': '^dji'
  };
  function stooqSymbol(symbol) {
    var key = String(symbol || '').toUpperCase();
    if (STOOQ_SPECIAL[key]) return STOOQ_SPECIAL[key];
    if (/^[A-Z][A-Z0-9.-]*$/.test(key) && key.indexOf('=') === -1 && key.indexOf('^') !== 0) {
      return key.toLowerCase().replace(/-/g, '.') + '.us';
    }
    return null; /* no Stooq mapping (futures, FX, other indexes) */
  }
  function parseStooqQuote(symbol, csv) {
    var lines = String(csv || '').trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error('empty stooq csv');
    var cols = lines[1].split(',');
    /* f=sd2t2ohlcv -> Symbol,Date,Time,Open,High,Low,Close,Volume */
    var open = parseFloat(cols[3]);
    var close = parseFloat(cols[6]);
    if (!isFinite(close)) throw new Error('no close in stooq csv');
    var change = isFinite(open) ? close - open : null;
    return {
      symbol: String(symbol).toUpperCase(),
      name: directoryName(symbol),
      price: close,
      prevClose: isFinite(open) ? open : null,
      change: change,
      changePct: (change !== null && open) ? (change / open) * 100 : null,
      currency: 'USD',
      exchange: 'Stooq',
      open: isFinite(open) ? open : null,
      dayHigh: isFinite(parseFloat(cols[4])) ? parseFloat(cols[4]) : null,
      dayLow: isFinite(parseFloat(cols[5])) ? parseFloat(cols[5]) : null,
      volume: isFinite(parseFloat(cols[7])) ? parseFloat(cols[7]) : null,
      source: 'live', asOf: Date.now()
    };
  }

  /* ---------------- public quote/series API ---------------- */
  async function getQuote(symbol) {
    var sym = String(symbol || '').trim().toUpperCase();
    if (!sym) throw new Error('empty symbol');
    /* 1) Yahoo (~6s total budget) */
    try {
      var json = await httpGetJson(yahooUrl(sym, '1D'), 6000);
      var parsed = parseYahooChart(sym, json);
      writeCache(cacheKey(sym), { kind: 'quote', quote: parsed.quote, cachedAt: parsed.quote.asOf });
      if (parsed.points.length) {
        writeCache(seriesCacheKey(sym, '1D'), { kind: 'series', points: parsed.points, cachedAt: Date.now() });
      }
      return parsed.quote;
    } catch (e) { /* try next source */ }
    /* 2) Stooq — demoted behind Yahoo and hard-capped at 2.5s: it
     * tarpits/blackholes from every estate egress (diagnosis 2026-11-01)
     * and at the old 8s timeout contributed ~145s of stall per refresh. */
    var mapped = stooqSymbol(sym);
    if (mapped) {
      try {
        var csv = await httpGet('https://stooq.com/q/l/?s=' + encodeURIComponent(mapped) + '&f=sd2t2ohlcv&h&e=csv', 2500);
        var sq = parseStooqQuote(sym, csv);
        writeCache(cacheKey(sym), { kind: 'quote', quote: sq, cachedAt: sq.asOf });
        return sq;
      } catch (e) { /* try cache */ }
    }
    /* 3) last-good cache */
    var cached = readCache(cacheKey(sym));
    if (cached && cached.quote && typeof cached.quote.price === 'number') {
      var q = Object.assign({}, cached.quote, { source: 'cache', asOf: cached.cachedAt || cached.quote.asOf || Date.now() });
      return q;
    }
    /* 4) demo */
    return demoQuote(sym);
  }

  async function getSeries(symbol, range) {
    var sym = String(symbol || '').trim().toUpperCase();
    var rk = RANGE_MAP[range] ? range : '1D';
    if (!sym) throw new Error('empty symbol');
    try {
      var json = await httpGetJson(yahooUrl(sym, rk), 8000);
      var parsed = parseYahooChart(sym, json);
      if (!parsed.points.length) throw new Error('no series points');
      writeCache(seriesCacheKey(sym, rk), { kind: 'series', points: parsed.points, cachedAt: Date.now() });
      /* Keep the quote fresh alongside the series. */
      writeCache(cacheKey(sym), { kind: 'quote', quote: parsed.quote, cachedAt: parsed.quote.asOf });
      return {
        symbol: sym, range: rk, points: parsed.points, quote: parsed.quote,
        meta: {
          open: parsed.quote.open, dayHigh: parsed.quote.dayHigh, dayLow: parsed.quote.dayLow,
          volume: parsed.quote.volume, currency: parsed.quote.currency, exchange: parsed.quote.exchange
        },
        source: 'live', asOf: Date.now()
      };
    } catch (e) { /* fall through */ }
    var cached = readCache(seriesCacheKey(sym, rk));
    if (cached && Array.isArray(cached.points) && cached.points.length) {
      var cq = readCache(cacheKey(sym));
      return {
        symbol: sym, range: rk, points: cached.points,
        quote: cq && cq.quote ? Object.assign({}, cq.quote, { source: 'cache' }) : null,
        meta: {}, source: 'cache', asOf: cached.cachedAt || Date.now()
      };
    }
    var dq = demoQuote(sym);
    return {
      symbol: sym, range: rk, points: demoSeries(sym, rk), quote: dq,
      meta: {}, source: 'demo', asOf: Date.now()
    };
  }

  /* ---------------- CoinGecko crypto markets (top 100) ----------------
   * ONE batched call per refresh: /coins/markets returns the top 100 by
   * market cap with price, 24h change, market cap, volume and supply —
   * per-coin detail for the top set rides this same payload, so the
   * Crypto view never fires per-coin requests. Free tier, no key.
   * Coins register into the directory (keyed by CoinGecko id) so search,
   * watchlist and charts can resolve them; quote symbol = TICKER-USD,
   * which is also the Yahoo chart symbol for series/watchlist fetches. */
  var CG_MARKETS_URL = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd' +
    '&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h';
  var CG_CACHE_KEY = 'ilmt_cg_markets';
  var CG_FRESH_MS = 60000; /* join/refetch throttle for the free tier */
  var cgCache = null;      /* {coins:[...], source, asOf} in-memory */
  var cgInFlight = null;

  function registerCryptoCoins(coins) {
    coins.forEach(function (c) {
      var key = c.symbol.toUpperCase();
      if (!DIR_MAP[key]) {
        DIR_MAP[key] = c.name;
        SYMBOL_DIRECTORY.push({ sym: c.symbol, name: c.name, cls: 'crypto', cgid: c.cgid });
      }
    });
  }
  function parseCgMarkets(json, source, asOf) {
    if (!Array.isArray(json) || !json.length) throw new Error('empty coingecko markets');
    var coins = json.map(function (row) {
      var ticker = String(row.symbol || '').toUpperCase();
      var pct = numOrNull(row.price_change_percentage_24h);
      var price = numOrNull(row.current_price);
      var prevClose = (price !== null && pct !== null && pct !== -100)
        ? price / (1 + pct / 100) : null;
      return {
        cgid: String(row.id || ''),
        rank: numOrNull(row.market_cap_rank),
        symbol: ticker + '-USD',
        ticker: ticker,
        name: String(row.name || ticker),
        price: price,
        prevClose: prevClose,
        change: (price !== null && prevClose !== null) ? price - prevClose : null,
        changePct: pct,
        marketCap: numOrNull(row.market_cap),
        volume: numOrNull(row.total_volume),
        supply: numOrNull(row.circulating_supply),
        dayHigh: numOrNull(row.high_24h),
        dayLow: numOrNull(row.low_24h),
        currency: 'USD', exchange: 'CoinGecko',
        open: null,
        source: source, asOf: asOf
      };
    }).filter(function (c) { return c.cgid && c.price !== null; });
    if (!coins.length) throw new Error('no usable coingecko rows');
    return coins;
  }
  function demoCryptoCoins() {
    var majors = ['BTC-USD', 'ETH-USD', 'SOL-USD'];
    return majors.map(function (sym, i) {
      var q = demoQuote(sym);
      return {
        cgid: ['bitcoin', 'ethereum', 'solana'][i], rank: i + 1, symbol: sym,
        ticker: sym.replace('-USD', ''), name: q.name || sym, price: q.price,
        prevClose: q.prevClose, change: q.change, changePct: q.changePct,
        marketCap: null, volume: null, supply: null, dayHigh: null, dayLow: null,
        currency: 'USD', exchange: 'CoinGecko', open: null, source: 'demo', asOf: Date.now()
      };
    });
  }
  async function getCryptoMarkets(force) {
    if (!force && cgCache && (Date.now() - cgCache.asOf) < CG_FRESH_MS) return cgCache;
    if (cgInFlight) return cgInFlight;
    cgInFlight = (async function () {
      try {
        var json = await httpGetJson(CG_MARKETS_URL, 10000);
        var coins = parseCgMarkets(json, 'live', Date.now());
        registerCryptoCoins(coins);
        /* Per-coin quote cache too, so watchlist/charts resolve offline-ish. */
        coins.forEach(function (c) {
          writeCache(cacheKey(c.symbol), { kind: 'quote', quote: c, cachedAt: c.asOf });
        });
        writeCache(CG_CACHE_KEY, { coins: coins, cachedAt: Date.now() });
        cgCache = { coins: coins, source: 'live', asOf: Date.now() };
        return cgCache;
      } catch (e) { /* fall through to cache/demo */ }
      var cached = readCache(CG_CACHE_KEY);
      if (cached && Array.isArray(cached.coins) && cached.coins.length) {
        var coins2 = cached.coins.map(function (c) {
          return Object.assign({}, c, { source: 'cache', asOf: cached.cachedAt || c.asOf });
        });
        registerCryptoCoins(coins2);
        cgCache = { coins: coins2, source: 'cache', asOf: cached.cachedAt || Date.now() };
        return cgCache;
      }
      var demo = demoCryptoCoins();
      registerCryptoCoins(demo);
      cgCache = { coins: demo, source: 'demo', asOf: Date.now() };
      return cgCache;
    })();
    try { return await cgInFlight; } finally { cgInFlight = null; }
  }

  /* ---------------- ledger (on-chain) stats ----------------
   * BTC: mempool.space first (tip height, mempool, 3-day hashrate,
   * recommended fees) — 4 short GETs in parallel; Blockchair /bitcoin/
   * stats as fallback (height, mempool, hashrate, difficulty, supply).
   * ETH: Blockchair /ethereum/stats (best block, mempool, median gas,
   * 24h tx count, circulation). Supply prefers the CoinGecko batch
   * (circulating_supply) and falls back to Blockchair circulation.
   * Provenance chain per chain: live -> cache -> demo, weakest wins. */
  var LEDGER_CACHE_KEY = 'ilmt_ledger_stats';
  async function fetchBtcMempool() {
    var base = 'https://mempool.space/api';
    var results = await Promise.all([
      httpGet(base + '/blocks/tip/height', 4000),
      httpGetJson(base + '/mempool', 4000),
      httpGetJson(base + '/v1/mining/hashrate/3d', 4000),
      httpGetJson(base + '/v1/fees/recommended', 4000)
    ]);
    var height = parseInt(String(results[0]).trim(), 10);
    if (!isFinite(height)) throw new Error('bad tip height');
    var mp = results[1] || {};
    var hr = results[2] || {};
    var fees = results[3] || {};
    return {
      height: height,
      mempoolTx: numOrNull(mp.count),
      mempoolMB: typeof mp.vsize === 'number' ? Math.round(mp.vsize / 100000) / 10 : null,
      hashrateEHS: typeof hr.currentHashrate === 'number' ? hr.currentHashrate / 1e18 : null,
      feeFastSatVb: numOrNull(fees.fastestFee),
      difficulty: null,
      supply: null
    };
  }
  async function fetchBlockchair(chain) {
    var json = await httpGetJson('https://api.blockchair.com/' + chain + '/stats', 8000);
    var d = json && json.data;
    if (!d) throw new Error('empty blockchair stats');
    return d;
  }
  function btcFromBlockchair(d) {
    var hr = Number(d.hashrate_24h); /* arrives as a string integer (H/s) */
    return {
      height: numOrNull(d.best_block_height),
      mempoolTx: numOrNull(d.mempool_transactions),
      mempoolMB: typeof d.mempool_size === 'number' ? Math.round(d.mempool_size / 100000) / 10 : null,
      hashrateEHS: isFinite(hr) && hr > 0 ? hr / 1e18 : null,
      feeFastSatVb: numOrNull(d.suggested_transaction_fee_per_byte_sat),
      difficulty: numOrNull(d.difficulty),
      supply: typeof d.circulation === 'number' ? d.circulation / 1e8 : null
    };
  }
  function ethFromBlockchair(d) {
    return {
      height: numOrNull(d.best_block_height),
      mempoolTx: numOrNull(d.mempool_transactions),
      gasGwei: typeof d.mempool_median_gas_price === 'number'
        ? Math.round(d.mempool_median_gas_price / 1e7) / 100 : null,
      tx24h: numOrNull(d.transactions_24h),
      supply: d.circulation_approximate != null
        ? Math.round(Number(d.circulation_approximate) / 1e18) : null
    };
  }
  async function getLedgerStats() {
    var supplyById = {};
    try {
      var cg = await getCryptoMarkets(false);
      cg.coins.forEach(function (c) { if (c.supply) supplyById[c.cgid] = c.supply; });
    } catch (e) { /* supply stays with the chain sources */ }

    /* The two chains resolve concurrently — neither waits on the other. */
    var btcEth = await Promise.all([
      (async function () {
        try { return await fetchBtcMempool(); }
        catch (e) {
          try { return btcFromBlockchair(await fetchBlockchair('bitcoin')); }
          catch (e2) { return null; }
        }
      })(),
      (async function () {
        try { return ethFromBlockchair(await fetchBlockchair('ethereum')); }
        catch (e) { return null; }
      })()
    ]);
    var btc = btcEth[0], eth = btcEth[1], btcSource = 'live', ethSource = 'live';
    if (btc) {
      if (!btc.supply && supplyById.bitcoin) btc.supply = supplyById.bitcoin;
    } else btcSource = null;
    if (eth) {
      if (!eth.supply && supplyById.ethereum) eth.supply = supplyById.ethereum;
    } else ethSource = null;

    if (btc || eth) {
      var out = {
        btc: btc, eth: eth,
        btcSource: btc ? btcSource : 'demo',
        ethSource: eth ? ethSource : 'demo',
        source: (btc && eth) ? 'live' : ((btc || eth) ? 'live' : 'demo'),
        asOf: Date.now()
      };
      if (!out.btc) out.btc = DEMO_LEDGER.btc;
      if (!out.eth) out.eth = DEMO_LEDGER.eth;
      writeCache(LEDGER_CACHE_KEY, { stats: out, cachedAt: out.asOf });
      return out;
    }
    var cached = readCache(LEDGER_CACHE_KEY);
    if (cached && cached.stats) {
      return Object.assign({}, cached.stats, {
        btcSource: 'cache', ethSource: 'cache', source: 'cache',
        asOf: cached.cachedAt || cached.stats.asOf || Date.now()
      });
    }
    return {
      btc: DEMO_LEDGER.btc, eth: DEMO_LEDGER.eth,
      btcSource: 'demo', ethSource: 'demo', source: 'demo', asOf: Date.now()
    };
  }

  /* News wire (TOP): three public RSS feeds merged into one timestamped
   * stream — MarketWatch top stories (verified live 2026-11-02 and again
   * 2026-11-04), CNBC top news, CoinDesk (crypto wire). The Yahoo headline
   * RSS shape was retired (404 verified 2026-11-01) and stays out. Each
   * feed is fetched via the same native transport; a feed that fails
   * drops out silently and the wire is LIVE if at least one feed answered.
   * Only when every feed fails does the honestly-labelled demo set show. */
  var NEWS_FEEDS = [
    { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
    { name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
    { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' }
  ];
  function parseRssItems(xmlText, feedName) {
    var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('feed parse error');
    return Array.prototype.slice.call(doc.querySelectorAll('item')).slice(0, 25).map(function (it) {
      function txt(sel) { var n = it.querySelector(sel); return n ? (n.textContent || '').trim() : ''; }
      var pd = txt('pubDate');
      var ts = pd ? new Date(pd).getTime() : null;
      return {
        title: txt('title'), link: txt('link'),
        pubDate: pd || null, ts: (typeof ts === 'number' && isFinite(ts)) ? ts : null,
        feed: feedName, source: 'live', asOf: Date.now()
      };
    }).filter(function (n) { return n.title; });
  }
  async function getNews(symbols) {
    var results = await Promise.all(NEWS_FEEDS.map(async function (f) {
      try { return parseRssItems(await httpGet(f.url, 8000), f.name); }
      catch (e) { return []; }
    }));
    var seen = {}, items = [];
    results.forEach(function (list) {
      list.forEach(function (n) {
        var key = n.title.toLowerCase().replace(/\s+/g, ' ').slice(0, 90);
        if (seen[key]) return;
        seen[key] = true;
        items.push(n);
      });
    });
    items.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    items = items.slice(0, 40);
    if (items.length) return { items: items, source: 'live', asOf: Date.now() };
    return {
      items: DEMO_NEWS.map(function (n) {
        return { title: n.title, link: n.link, pubDate: n.pubDate, ts: null, feed: 'Bundled sample', source: 'demo', asOf: Date.now() };
      }),
      source: 'demo', asOf: Date.now()
    };
  }

  /* ---------------- US rates panel (FRED) ----------------
   * Primary: FRED daily series via the public fredgraph CSV (no key) —
   * 3M bill, 2Y/5Y/10Y/30Y constant-maturity yields and the 10Y-2Y spread.
   * FRED values are DAILY and publish with a lag: the panel stamps each
   * row with its observation date and the feed footer says "daily".
   * Fallback: the Yahoo yield indices (^IRX ^FVX ^TNX ^TYX) relabelled
   * 3M/5Y/10Y/30Y. Cache: last-good in localStorage (stamped CACHED).
   * If neither answers and no cache exists the panel reports
   * source:'unavailable' — rates are never demo-fabricated. */
  var FRED_SERIES = [
    { id: 'DTB3', label: 'US 3M Bill' },
    { id: 'DGS2', label: 'US 2Y Note' },
    { id: 'DGS5', label: 'US 5Y Note' },
    { id: 'DGS10', label: 'US 10Y Note' },
    { id: 'DGS30', label: 'US 30Y Bond' },
    { id: 'T10Y2Y', label: '10Y-2Y Spread' }
  ];
  var FRED_CACHE_KEY = 'ilmt_fred_rates';
  function parseFredCsv(csv) {
    var rows = [];
    String(csv || '').split(/\r?\n/).forEach(function (line) {
      var parts = line.split(',');
      if (parts.length < 2) return;
      var v = parseFloat(parts[1]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(parts[0].trim()) && isFinite(v)) {
        rows.push({ date: parts[0].trim(), value: v });
      }
    });
    return rows;
  }
  async function getRates() {
    /* Bound the CSV to ~the last 400 days (full history is ~300KB/series). */
    var cosd = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    var fredRows = await Promise.all(FRED_SERIES.map(async function (s) {
      try {
        var rows = parseFredCsv(await httpGet('https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + s.id + '&cosd=' + cosd, 8000));
        if (rows.length < 2) return null;
        var last = rows[rows.length - 1], prev = rows[rows.length - 2];
        return {
          label: s.label, id: s.id, value: last.value,
          changeBp: Math.round((last.value - prev.value) * 100),
          date: last.date
        };
      } catch (e) { return null; }
    }));
    var ok = fredRows.filter(Boolean);
    if (ok.length >= 3) {
      var out = { rows: ok, source: 'live', feed: 'FRED · Federal Reserve daily series', asOf: Date.now() };
      writeCache(FRED_CACHE_KEY, { payload: out, cachedAt: out.asOf });
      return out;
    }
    /* Yahoo yield-index fallback (live quotes; yields in %). */
    try {
      var map = [['^IRX', 'US 3M Bill'], ['^FVX', 'US 5Y Note'], ['^TNX', 'US 10Y Note'], ['^TYX', 'US 30Y Bond']];
      var qs = await Promise.all(map.map(async function (m) {
        try {
          var j = await httpGetJson(yahooUrl(m[0], '1D'), 6000);
          var p = parseYahooChart(m[0], j);
          return {
            label: m[1], id: m[0], value: p.quote.price,
            changeBp: typeof p.quote.change === 'number' ? Math.round(p.quote.change * 100) : null,
            date: null
          };
        } catch (e) { return null; }
      }));
      var okY = qs.filter(Boolean);
      if (okY.length >= 2) {
        return { rows: okY, source: 'live', feed: 'Yahoo yield indices', asOf: Date.now() };
      }
    } catch (e) { /* fall through to cache */ }
    var cached = readCache(FRED_CACHE_KEY);
    if (cached && cached.payload && Array.isArray(cached.payload.rows) && cached.payload.rows.length) {
      return Object.assign({}, cached.payload, { source: 'cache', asOf: cached.cachedAt || Date.now() });
    }
    return { rows: [], source: 'unavailable', feed: null, asOf: Date.now() };
  }

  window.MarketData = {
    getQuote: getQuote,
    getSeries: getSeries,
    getNews: getNews,
    getRates: getRates,
    getCryptoMarkets: getCryptoMarkets,
    getLedgerStats: getLedgerStats,
    SYMBOL_DIRECTORY: SYMBOL_DIRECTORY,
    CLASSES: CLASSES,
    directoryName: directoryName,
    directoryByClass: directoryByClass,
    searchDirectory: searchDirectory
  };
  window.SYMBOL_DIRECTORY = SYMBOL_DIRECTORY;
})();
