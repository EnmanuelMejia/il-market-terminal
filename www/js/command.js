'use strict';
/* IL Market Terminal — command-line resolver (Bloomberg-style paradigm,
 * original implementation). Pure logic, no DOM: the UI passes the raw
 * command line plus a directory probe and gets back {view, symbol}.
 *
 * Grammar:  <TICKER> [ASSET KEYWORD] [FUNCTION] <GO>
 *   AAPL            -> DES AAPL          AAPL GP        -> chart
 *   EURUSD CURNCY   -> DES EURUSD=X      GC COMDTY      -> DES GC=F
 *   BTC CRYPTO DES  -> DES BTC-USD       SPX INDEX      -> DES ^GSPC
 *   MOV / TOP / WEI / FXC / CMD / CRY / W / MON / HELP  -> function screens
 * Asset keywords: EQUITY|EQ, CURNCY|CURRENCY|FX, COMDTY|FUT|FUTURES,
 * CRYPTO, INDEX|IND. A bare function code with no ticker opens that
 * function (DES/GP fall back to the last-viewed symbol in the UI).
 */
(function () {
  var FUNCTIONS = [
    { code: 'MON', name: 'Monitor', desc: 'Tiled market overview — indices, rates, FX, commodities, crypto, movers, wire' },
    { code: 'W', name: 'Watchlist', desc: 'Your watchlist as a live quote grid — last, change, open/high/low, volume' },
    { code: 'DES', name: 'Description', desc: 'Snapshot for one security — stats, 52-week range, company basics' },
    { code: 'GP', name: 'Graph', desc: 'Price chart — intraday line, daily candlesticks, range switches' },
    { code: 'MOV', name: 'Movers', desc: 'Top gainers and losers across the equity directory and crypto top 100' },
    { code: 'TOP', name: 'Top News', desc: 'Timestamped headline wire — MarketWatch, CNBC, CoinDesk' },
    { code: 'WEI', name: 'World Equity Indices', desc: 'Global index board — US, Europe, Asia' },
    { code: 'FXC', name: 'Currencies', desc: 'FX majors and the US Dollar Index' },
    { code: 'CMD', name: 'Commodities', desc: 'Metals, energy and agriculture futures board' },
    { code: 'CRY', name: 'Crypto', desc: 'Top 100 crypto by market cap, plus BTC/ETH on-chain ledger stats' },
    { code: 'LEDG', name: 'Ledgers', desc: 'Bitcoin and Ethereum on-chain stats (inside CRY)' },
    { code: 'HELP', name: 'Help / Menu', desc: 'Function menu, data sources and the honesty rules' }
  ];
  var FUNC_SET = {};
  FUNCTIONS.forEach(function (f) { FUNC_SET[f.code] = true; });
  var VIEW_OF = {
    MON: 'monitor', W: 'watchlist', DES: 'des', GP: 'chart', MOV: 'movers',
    TOP: 'news', WEI: 'wei', FXC: 'fxc', CMD: 'cmd', CRY: 'crypto',
    LEDG: 'crypto', HELP: 'help'
  };

  var INDEX_ALIASES = {
    SPX: '^GSPC', SP500: '^GSPC', 'S&P': '^GSPC', DJI: '^DJI', INDU: '^DJI',
    DOW: '^DJI', NASDAQ: '^IXIC', COMP: '^IXIC', RUT: '^RUT', RUSSELL: '^RUT',
    VIX: '^VIX', FTSE: '^FTSE', DAX: '^GDAXI', CAC: '^FCHI', NIKKEI: '^N225',
    NKY: '^N225', HSI: '^HSI', SSE: '000001.SS', ASX: '^AXJO', DXY: 'DX-Y.NYB'
  };
  var FUT_ALIASES = {
    GOLD: 'GC=F', SILVER: 'SI=F', PLATINUM: 'PL=F', PALLADIUM: 'PA=F',
    COPPER: 'HG=F', WTI: 'CL=F', OIL: 'CL=F', CRUDE: 'CL=F', BRENT: 'BZ=F',
    NATGAS: 'NG=F', GAS: 'NG=F', HEATINGOIL: 'HO=F', GASOLINE: 'RB=F',
    CORN: 'ZC=F', WHEAT: 'ZW=F', SOYBEANS: 'ZS=F', SOY: 'ZS=F', COFFEE: 'KC=F',
    SUGAR: 'SB=F', COCOA: 'CC=F', COTTON: 'CT=F', CATTLE: 'LE=F', HOGS: 'HE=F'
  };
  var FUT_CODES = { GC: 1, SI: 1, PL: 1, PA: 1, HG: 1, CL: 1, BZ: 1, NG: 1, HO: 1, RB: 1, ZC: 1, ZW: 1, ZS: 1, KC: 1, SB: 1, CC: 1, CT: 1, LE: 1, HE: 1 };
  var CRYPTO_TICKERS = { BTC: 1, ETH: 1, SOL: 1, XRP: 1, DOGE: 1, ADA: 1, AVAX: 1, LINK: 1, DOT: 1, LTC: 1, BCH: 1, XLM: 1, ATOM: 1, NEAR: 1, UNI: 1, TRX: 1, SHIB: 1, PEPE: 1 };
  var CCYS = { USD: 1, EUR: 1, GBP: 1, JPY: 1, CHF: 1, CAD: 1, AUD: 1, NZD: 1, CNY: 1, MXN: 1 };

  function looksLikeFxPair(t) {
    return /^[A-Z]{6}$/.test(t) && (CCYS[t.slice(0, 3)] && CCYS[t.slice(3, 6)]);
  }
  function resolveTicker(t, hint, dir) {
    if (!t) return null;
    if (t.charAt(0) === '^' || t.indexOf('=') !== -1 || t.indexOf('-') !== -1 || t.indexOf('.') !== -1) {
      return t.replace('/', '-');
    }
    if (INDEX_ALIASES[t]) return INDEX_ALIASES[t];
    if (hint === 'INDEX') return t;
    if (hint === 'FX' || hint === 'CURNCY') {
      if (t === 'DXY') return 'DX-Y.NYB';
      if (/^[A-Z]{3}$/.test(t) && CCYS[t]) return t + 'USD=X';
      return t + '=X';
    }
    if (hint === 'COMDTY') {
      if (FUT_ALIASES[t]) return FUT_ALIASES[t];
      if (FUT_CODES[t]) return t + '=F';
      return t;
    }
    if (hint === 'CRYPTO') return t.indexOf('-USD') !== -1 ? t : t + '-USD';
    if (hint === 'EQUITY') return t.replace('/', '-');
    /* no hint: best-effort resolution */
    if (FUT_ALIASES[t] && !(dir && dir.has(t))) return FUT_ALIASES[t];
    if (dir && dir.has(t)) return t;
    if (looksLikeFxPair(t)) return t + '=X';
    if (dir && dir.has(t + '-USD')) return t + '-USD';
    if (CRYPTO_TICKERS[t]) return t + '-USD';
    return t.replace('/', '-');
  }

  function resolve(raw, dir) {
    var text = String(raw || '').trim().toUpperCase();
    if (!text) return null;
    var tokens = text.split(/\s+/).filter(function (t) {
      return t !== '<GO>' && t !== 'GO' && t !== 'US';
    });
    if (!tokens.length) return null;
    var func = null, hint = null, ticker = null;
    tokens.forEach(function (t) {
      if (FUNC_SET[t] && !func) { func = t; return; }
      if (t === 'EQUITY' || t === 'EQ') { hint = 'EQUITY'; return; }
      if (t === 'CURNCY' || t === 'CURRENCY' || t === 'FX') { hint = 'FX'; return; }
      if (t === 'COMDTY' || t === 'CMDTY' || t === 'FUT' || t === 'FUTURES' || t === 'FUTURE') { hint = 'COMDTY'; return; }
      if (t === 'CRYPTO') { hint = 'CRYPTO'; return; }
      if (t === 'INDEX' || t === 'IND') { hint = 'INDEX'; return; }
      if (!ticker) ticker = t;
    });
    if (!func && hint === 'FX') func = 'DES';
    if (!func && hint === 'COMDTY') func = 'DES';
    if (!func) func = ticker ? 'DES' : 'MON';
    var symbol = ticker ? resolveTicker(ticker, hint, dir) : null;
    return {
      code: func,
      view: VIEW_OF[func] || 'monitor',
      symbol: symbol,
      raw: text
    };
  }

  window.ILCommand = { resolve: resolve, FUNCTIONS: FUNCTIONS, VIEW_OF: VIEW_OF };
})();
