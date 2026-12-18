# IL Market Terminal

**Package:** `dev.interstitiumlabs.terminal` · **Version:** 2.0.0 · **targetSdk:** 36 · **Pipeline:** Capacitor 7

An Interstitium Labs market terminal in the Bloomberg Terminal paradigm — original code, no Bloomberg code, branding, or data. A command line takes a ticker + function code (`AAPL`, `AAPL GP`, `EURUSD CURNCY`, `GC COMDTY`, `SPX INDEX`) and drives function screens in the signature terminal look: near-black background, amber accents, dense monospace grids, tiled panels. Everything unlocked — no accounts, no tiers, no ads. A data viewer only, not financial advice.

**Functions:** MON monitor tiles · W watchlist quote grid · DES snapshot · GP chart (line + OHLC candlesticks) · MOV movers · TOP news wire · WEI world indices · FXC currencies · CMD commodities · CRY crypto top-100 + BTC/ETH ledgers · HELP menu.

**Data:** free public endpoints only, no API keys, queried at runtime on-device — Yahoo Finance chart JSON, Stooq CSV fallback, CoinGecko free API, FRED daily series via fredgraph CSV, MarketWatch/CNBC/CoinDesk public RSS, mempool.space / Blockchair on-chain stats. Every result carries `{source: 'live'|'cache'|'demo', asOf}` provenance, stamped in the UI; cached or demo values are never presented as live.

This repository holds the app source of record: web application (`www/`), native shell (`native/`), and build staging configuration (`stage/`).

## License

MIT — see [LICENSE](LICENSE).
