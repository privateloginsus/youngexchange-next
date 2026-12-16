// ============================================================================
// CATALOGO DEI METADATI DELLE MONETE — YoungExchange
// Solo metadati (colori, icone, coppie Kraken): l'elenco degli asset mostrati
// arriva SEMPRE da ye_list_assets() (app.js yeApplyAssetList).
//
// Campi per moneta:
//   id        identificativo sul fornitore dati (CoinGecko)
//   symbol    ticker mostrato
//   name      nome completo
//   color     colore ufficiale del marchio (sfondo icona / fallback)
//   color2    secondo colore per gradienti (solo SOL)
//   fg        colore del glifo/testo dentro il cerchio
//   glyph     glifo testuale riusato dalle icone già presenti nel sito
//   img       icona SVG open source salvata in icons/ (vedi icons/LICENSE.txt)
//   kraken    simbolo ticker sul WebSocket pubblico Kraken v2 (null = non quotata)
//   ohlc      coppia REST Kraken per il grafico a candele (null = grafico non disponibile)
//   stable    true per le stablecoin (scheda "Stabili")
//   depositi  true solo per le monete già attive nel modale Deposito
//
// LEO non ha coppia EUR su Kraken: prezzo dalla tabella ye_prices. L'icona LEO
// del pacchetto è il vecchio LEOcoin, quindi si usa il cerchio col simbolo
// (oro su nero, colori del marchio UNUS SED LEO). HYPE non è nel pacchetto:
// cerchio verde menta chiaro con simbolo scritto. Nessun logo disegnato a mano.
// ============================================================================
window.YE_COINS=[
 {id:'bitcoin',    symbol:'BTC', name:'Bitcoin',      color:'#F7931A',fg:'#fff',    glyph:'₿',             kraken:'BTC/EUR', ohlc:'XBTEUR', stable:false,depositi:true },
 {id:'ethereum',   symbol:'ETH', name:'Ethereum',     color:'#627EEA',fg:'#fff',    glyph:'Ξ',             kraken:'ETH/EUR', ohlc:'ETHEUR', stable:false,depositi:true },
 {id:'tether',     symbol:'USDT',name:'Tether',       color:'#26A17B',fg:'#fff',    glyph:'₮',             kraken:'USDT/EUR',ohlc:'USDTEUR',stable:true, depositi:true },
 {id:'binancecoin',symbol:'BNB', name:'BNB',          color:'#F3BA2F',fg:'#1a1a1a', glyph:'◇',             kraken:'BNB/EUR', ohlc:'BNBEUR', stable:false,depositi:false},
 {id:'usd-coin',   symbol:'USDC',name:'USDC',         color:'#2775CA',fg:'#fff',    img:'icons/usdc.svg',  kraken:'USDC/EUR',ohlc:'USDCEUR',stable:true, depositi:false},
 {id:'ripple',     symbol:'XRP', name:'XRP',          color:'#23292F',fg:'#fff',    glyph:'✕',             kraken:'XRP/EUR', ohlc:'XRPEUR', stable:false,depositi:false},
 {id:'solana',     symbol:'SOL', name:'Solana',       color:'#9945FF',color2:'#14F195',fg:'#fff',glyph:'◎',kraken:'SOL/EUR', ohlc:'SOLEUR', stable:false,depositi:false},
 {id:'tron',       symbol:'TRX', name:'TRON',         color:'#EB0029',fg:'#fff',    img:'icons/trx.svg',   kraken:'TRX/EUR', ohlc:'TRXEUR', stable:false,depositi:false},
 {id:'hyperliquid',symbol:'HYPE',name:'Hyperliquid',  color:'#97FCE4',fg:'#072723', glyph:'HYPE',          kraken:'HYPE/EUR',ohlc:'HYPEEUR',stable:false,depositi:false},
 {id:'zcash',      symbol:'ZEC', name:'Zcash',        color:'#F4B728',fg:'#fff',    img:'icons/zec.svg',   kraken:'ZEC/EUR', ohlc:'ZECEUR', stable:false,depositi:false},
 {id:'dogecoin',   symbol:'DOGE',name:'Dogecoin',     color:'#C2A633',fg:'#fff',    img:'icons/doge.svg',  kraken:'DOGE/EUR',ohlc:'XDGEUR', stable:false,depositi:false},
 {id:'leo-token',  symbol:'LEO', name:'UNUS SED LEO', color:'#17130B',fg:'#F4B63F', glyph:'LEO',           kraken:null,      ohlc:null,     stable:false,depositi:false},
 {id:'monero',      symbol:'XMR', name:'Monero',       color:'#FF6600',fg:'#fff',    img:'icons/xmr.svg',   kraken:'XMR/EUR', ohlc:'XMREUR', stable:false,depositi:false},
 // --- Monete aggiunte dopo le prime 13 (solo Mercati e Strumenti: depositi false) ---
 // ADA: l'icona del pacchetto è un cerchio quasi nero, illeggibile sul tema scuro →
 // cerchio di contrasto nel blu ufficiale Cardano. NEAR manca dal pacchetto;
 // CC (Canton, 2025) non c'è nel pacchetto del 2021: cerchi con il simbolo scritto,
 // nei colori dei marchi (NEAR: simbolo bianco su nero; Canton: giallo con testo scuro).
 {id:'chainlink',   symbol:'LINK',name:'Chainlink',    color:'#2A5ADA',fg:'#fff',    img:'icons/link.svg',  kraken:'LINK/EUR',ohlc:'LINKEUR',stable:false,depositi:false},
 {id:'cardano',     symbol:'ADA', name:'Cardano',      color:'#0033AD',fg:'#fff',    glyph:'₳',             kraken:'ADA/EUR', ohlc:'ADAEUR', stable:false,depositi:false},
 {id:'ethena-usde', symbol:'USDE',name:'Ethena USDe',  color:'#17191d',fg:'#fff',    img:'icons/usde.svg',  kraken:'USDE/EUR',ohlc:'USDEEUR',stable:true, depositi:false},
 {id:'stellar',     symbol:'XLM', name:'Stellar',      color:'#000',   fg:'#fff',    img:'icons/xlm.svg',   kraken:'XLM/EUR', ohlc:'XLMEUR', stable:false,depositi:false},
 {id:'bitcoin-cash',symbol:'BCH', name:'Bitcoin Cash', color:'#8DC351',fg:'#fff',    img:'icons/bch.svg',   kraken:'BCH/EUR', ohlc:'BCHEUR', stable:false,depositi:false},
 {id:'dai',         symbol:'DAI', name:'Dai',          color:'#F5AC37',fg:'#fff',    img:'icons/dai.svg',   kraken:'DAI/EUR', ohlc:'DAIEUR', stable:true, depositi:false},
 {id:'near',        symbol:'NEAR',name:'NEAR Protocol',color:'#000000',fg:'#FFFFFF', glyph:'NEAR',          kraken:'NEAR/EUR',ohlc:'NEAREUR',stable:false,depositi:false,accent:'#FFFFFF'},
 {id:'litecoin',    symbol:'LTC', name:'Litecoin',     color:'#BFBBBB',fg:'#fff',    img:'icons/ltc.svg',   kraken:'LTC/EUR', ohlc:'LTCEUR', stable:false,depositi:false},
 {id:'canton-network',symbol:'CC',name:'Canton',       color:'#F5C400',fg:'#1B1B1B', glyph:'CC',            kraken:'CC/EUR',  ohlc:'CCEUR',  stable:false,depositi:false},
 {id:'uniswap',     symbol:'UNI', name:'Uniswap',      color:'#FF007A',fg:'#fff',    img:'icons/uni.svg',   kraken:'UNI/EUR', ohlc:'UNIEUR', stable:false,depositi:false},
 // Nuovi asset: icone non presenti in icons/, quindi cerchio brand + iniziali del ticker.
 {id:'hedera-hashgraph',symbol:'HBAR',name:'Hedera',color:'#222222',fg:'#FFFFFF',glyph:'HB',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'usd1',        symbol:'USD1',name:'World Liberty Financial USD',color:'#D4A017',fg:'#17130B',glyph:'US',kraken:null,ohlc:null,stable:true,depositi:false},
 {id:'shiba-inu',   symbol:'SHIB',name:'Shiba Inu',color:'#F9A603',fg:'#211604',glyph:'SH',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'crypto-com-chain',symbol:'CRO',name:'Cronos',color:'#103F68',fg:'#FFFFFF',glyph:'CR',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'okb',         symbol:'OKB', name:'OKB',color:'#000000',fg:'#FFFFFF',glyph:'OK',kraken:null,ohlc:null,stable:false,depositi:false,accent:'#FFFFFF'},
 {id:'bittensor',   symbol:'TAO', name:'Bittensor',color:'#000000',fg:'#FFFFFF',glyph:'TA',kraken:null,ohlc:null,stable:false,depositi:false,accent:'#FFFFFF'},
 {id:'pax-gold',    symbol:'PAXG',name:'PAX Gold',color:'#E8B923',fg:'#211B09',glyph:'PA',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'pepe',        symbol:'PEPE',name:'Pepe',color:'#4C8D2F',fg:'#FFFFFF',glyph:'PE',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'usdd',        symbol:'USDD',name:'USDD',color:'#2A9D4E',fg:'#FFFFFF',glyph:'US',kraken:null,ohlc:null,stable:true,depositi:false},
 {id:'quant-network',symbol:'QNT',name:'Quant',color:'#000000',fg:'#FFFFFF',glyph:'QN',kraken:null,ohlc:null,stable:false,depositi:false,accent:'#FFFFFF'},
 {id:'pieverse',    symbol:'PIEVERSE',name:'Pieverse',color:'#6D5DFC',fg:'#FFFFFF',glyph:'PI',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'aave',        symbol:'AAVE',name:'Aave',color:'#B6509E',fg:'#FFFFFF',glyph:'AA',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'ethena',      symbol:'ENA', name:'Ethena',color:'#A5A5A5',fg:'#171717',glyph:'EN',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'polkadot',    symbol:'DOT', name:'Polkadot',color:'#E6007A',fg:'#FFFFFF',glyph:'DOT',kraken:'DOT/EUR',ohlc:'DOTEUR',stable:false,depositi:false},
 {id:'cosmos',      symbol:'ATOM',name:'Cosmos',color:'#2E3148',fg:'#FFFFFF',glyph:'ATOM',kraken:'ATOM/EUR',ohlc:'ATOMEUR',stable:false,depositi:false},
 {id:'avalanche-2', symbol:'AVAX',name:'Avalanche',color:'#E84142',fg:'#FFFFFF',glyph:'AVAX',kraken:'AVAX/EUR',ohlc:'AVAXEUR',stable:false,depositi:false},
 // Asset della classifica aggiunti nel database (HYPE, ZEC, NEAR, CC e UNI sono già sopra).
 // Nessuna icona nel pacchetto: cerchio brand + iniziali. Senza coppia EUR su Kraken
 // (XAUT, USDG, PYUSD, GRAM) prezzi da ye_prices e candele da ye_price_candles.
 {id:'ripple-usd',  symbol:'RLUSD',name:'Ripple USD',color:'#1E5BFF',fg:'#FFFFFF',glyph:'RL',kraken:'RLUSD/EUR',ohlc:'RLUSDEUR',stable:true,depositi:false},
 {id:'tether-gold', symbol:'XAUT',name:'Tether Gold',color:'#D9A441',fg:'#1F1606',glyph:'XA',kraken:null,ohlc:null,stable:false,depositi:false},
 {id:'global-dollar',symbol:'USDG',name:'Global Dollar',color:'#1FA37A',fg:'#FFFFFF',glyph:'US',kraken:null,ohlc:null,stable:true,depositi:false},
 {id:'paypal-usd',  symbol:'PYUSD',name:'PayPal USD',color:'#0070E0',fg:'#FFFFFF',glyph:'PY',kraken:null,ohlc:null,stable:true,depositi:false},
 {id:'sui',         symbol:'SUI', name:'Sui',color:'#4DA2FF',fg:'#FFFFFF',glyph:'SU',kraken:'SUI/EUR',ohlc:'SUIEUR',stable:false,depositi:false},
 {id:'the-open-network',symbol:'GRAM',name:'Gram',color:'#0098EA',fg:'#FFFFFF',glyph:'GR',kraken:null,ohlc:null,stable:false,depositi:false}
];
