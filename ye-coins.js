// ============================================================================
// CATALOGO UNICO DELLE MONETE — YoungExchange
// Unica fonte per Mercati, modale Deposito e ogni altra parte del sito.
//
// Campi per moneta:
//   id        identificativo sul fornitore dati (CoinGecko)
//   symbol    ticker mostrato
//   name      nome completo
//   color     colore ufficiale del marchio (sfondo icona / fallback)
//   color2    secondo colore per gradienti (solo SOL)
//   fg        colore del glifo/testo dentro il cerchio
//   glyph     glifo testuale riusato dalle icone già presenti nel sito
//   img       icona SVG open source (pacchetto cryptocurrency-icons, CC0-1.0,
//             uso commerciale consentito; file salvati in icons/)
//   kraken    simbolo ticker sul WebSocket pubblico Kraken v2 (null = non quotata)
//   ohlc      coppia REST Kraken per il grafico a candele (null = grafico non disponibile)
//   stable    true per le stablecoin (scheda "Stabili")
//   depositi  true solo per le monete già attive nel modale Deposito
//
// LEO non ha coppia EUR su Kraken: prezzo via polling CoinGecko. L'icona LEO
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
 {id:'monero',     symbol:'XMR', name:'Monero',       color:'#FF6600',fg:'#fff',    img:'icons/xmr.svg',   kraken:'XMR/EUR', ohlc:'XMREUR', stable:false,depositi:false}
];
