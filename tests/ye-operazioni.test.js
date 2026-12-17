// Test delle funzioni pure di Converti / Preleva / Deposita (node tests/ye-operazioni.test.js).
const O = require('../ye-operazioni.js');
let failed = 0;
const eq = (actual, expected, label) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (ok ? '' : ' → ' + JSON.stringify(actual) + ' (atteso ' + JSON.stringify(expected) + ')'));
};

// IBAN mod-97 e indirizzi (stesse regole delle anteprime)
eq(O.ibanOk('IT60 X054 2811 1010 0000 0123 456'), true, 'IBAN italiano valido con spazi');
eq(O.ibanOk('IT61X0542811101000000123456'), false, 'IBAN con cifre di controllo errate');
eq(O.ibanOk('IT60X054281110100000012345'), false, 'IBAN italiano di 26 caratteri');
eq(O.ibanOk('DE89370400440532013000'), true, 'IBAN tedesco valido');
eq(O.addressOk('BTC', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'), true, 'BTC bech32');
eq(O.addressOk('BTC', '0x52908400098527886E0F7030069857D2E4169EE7'), false, 'indirizzo ETH sulla rete BTC');
eq(O.addressOk('ERC20', '0x52908400098527886E0F7030069857D2E4169EE7'), true, 'ERC20');
eq(O.addressOk('BEP20', '0x5290840009852'), false, 'BEP20 troppo corto');
eq(O.addressOk('TRC20', 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7'), true, 'TRC20');
eq(O.addressOk('TRC20', '0x52908400098527886E0F7030069857D2E4169EE7'), false, 'indirizzo 0x sulla rete TRC20');

// Importi
eq(O.parseAmount('0,0185'), 0.0185, 'importo con virgola');
eq(O.parseAmount('abc'), 0, 'importo non numerico');
eq(O.amountToInput(0.123456789, 8), '0,12345678', 'Max arrotondato per difetto');
eq(O.amountToInput(1e-9, 8), '', 'importo sotto la precisione');

// Preventivo: solo valori del server
eq(O.normQuote({ rate: 43760.7, out: 437.6, fee_pct: 0, eur_value: 10.02, ttl: 15 }), { rate: 43760.7, out: 437.6, fee_pct: 0, ttl: 15, eur_value: 10.02 }, 'preventivo oggetto con controvalore');
eq(O.normQuote([{ rate: '2', out: '4', fee_pct: '0.5', ttl: null }]), { rate: 2, out: 4, fee_pct: 0.5, ttl: 15, eur_value: null }, 'preventivo in array, ttl e controvalore mancanti');
eq(O.normQuote({ rate: 0, out: 1 }), null, 'preventivo senza prezzo scartato');
eq(O.isPriceChanged({ message: 'Prezzo cambiato: richiedi un nuovo preventivo' }), true, 'errore "Prezzo cambiato" riconosciuto');
eq(O.isPriceChanged({ message: 'Saldo insufficiente' }), false, 'altri errori non sono cambio prezzo');

// Prelievo
eq(O.withdrawMode({ withdraw_mode: 'simulated' }), 'simulated', 'modalità simulata');
eq(O.withdrawMode([{ withdraw_mode: 'confirm' }]), 'confirm', 'modalità con conferma');
eq(O.withdrawMode(null), 'confirm', 'impostazione assente → con conferma');
eq(O.withdrawArgs({ currency: 'EUR', amount: 10, key: 'k', network: 'SEPA', destination: 'it60 x054 2811 1010 0000 0123 456', beneficiary: ' Marco Bianchi ' }),
  { p_currency: 'EUR', p_amount: 10, p_key: 'k', p_beneficiary: 'Marco Bianchi', p_iban: 'IT60X0542811101000000123456', p_network: null, p_address: null }, 'argomenti prelievo EUR');
eq(O.withdrawArgs({ currency: 'USDT', amount: 5, key: 'k', network: 'TRC20', destination: ' TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7 ', beneficiary: 'x' }),
  { p_currency: 'USDT', p_amount: 5, p_key: 'k', p_beneficiary: null, p_iban: null, p_network: 'TRC20', p_address: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7' }, 'argomenti prelievo crypto');

// Deposito
eq(O.normDeposit({ state: 'pending' }), { state: 'pending', data: null }, 'deposito in attesa');
eq(O.normDeposit({ state: 'ready', data: { network: 'BTC', address: 'bc1q', memo: null } }).state, 'ready', 'deposito pronto');
eq(O.normDeposit({ state: 'ready', data: null }).state, 'pending', 'pronto senza dati → resta in caricamento');
eq(O.normDeposit([{ iban: 'IT60X0542811101000000123456', holder: 'YE' }]).state, 'ready', 'dettagli restituiti direttamente');
eq(O.normDeposit({ state: 'ready', data: '{"network":"TRC20","address":"T1"}' }).data, { network: 'TRC20', address: 'T1' }, 'dati in JSON testuale');
eq(O.depositRows('EUR', { iban: 'IT60X0542811101000000123456', holder: 'YoungExchange', bank: 'Banca', bic: '', reference: 'DEP-1' }),
  [['IBAN', 'IT60 X054 2811 1010 0000 0123 456', 'IT60X0542811101000000123456'], ['Intestatario', 'YoungExchange', 'YoungExchange'], ['Banca', 'Banca', 'Banca'], ['Causale', 'DEP-1', 'DEP-1']], 'righe IBAN (BIC vuoto omesso)');
eq(O.depositRows('USDT', { network: 'TRC20', address: 'T1', memo: null }), [['Valuta', 'USDT', 'USDT'], ['Rete', 'Tron (TRC-20)', 'Tron (TRC-20)'], ['Indirizzo', 'T1', 'T1']], 'righe wallet');
eq(O.depositOptions('USDT', [{ network: 'TRC20', address: 'T1' }, { network: 'ERC20', address: '' }]).length, 1, 'reti senza indirizzo escluse');

eq(O.shortRef('3f2a9c1e-1111-2222-3333-444455556666'), '3F2A9C1E', 'riferimento breve da UUID');
eq(/^[0-9a-f-]{36}$/.test(O.uuid()), true, 'chiave idempotenza UUID');

// Asset convertibili (ye_list_assets)
const LA = O.normAssets([
  { code: 'EUR', name: 'Euro', kind: 'fiat', decimals: 2, eur_rate: 1, available: true },
  { code: 'SHIB', name: 'Shiba Inu', kind: 'crypto', decimals: 18, eur_rate: '0.00001', available: true },
  { code: 'BTC', name: 'Bitcoin', kind: 'crypto', decimals: 8, eur_rate: 60000, available: true },
  { code: 'OLD', name: 'Vecchio', kind: 'crypto', decimals: null, eur_rate: 0, available: false },
  { code: 'BTC', name: 'doppione' }, { name: 'senza codice' }
]);
eq(LA.map(a => [a.code, a.decimals, a.eur_rate, a.available]), [['EUR', 2, 1, true], ['SHIB', 8, 0.00001, true], ['BTC', 8, 60000, true], ['OLD', 8, null, false]], 'asset normalizzati: max 8 decimali, doppioni e righe senza codice scartati');
eq(O.normAssets('[{"code":"ETH","decimals":6,"available":"true"}]')[0].decimals, 6, 'elenco asset in JSON testuale');
{
  const vm = require('node:vm'), fs = require('node:fs');
  const sandbox = { YE_COINS: [{ symbol: 'DAI', name: 'Dai' }, { symbol: 'USDE', name: 'Ethena USDe' }] };
  vm.runInNewContext(fs.readFileSync(require.resolve('../ye-operazioni.js'), 'utf8'), sandbox);
  const list = sandbox.YEOps.normAssets([{ code: 'DAI', decimals: 0 }, { code: 'USDE', decimals: 6 }, { code: 'BTC', name: 'Nome server', decimals: 8 }]);
  eq(Array.from(list, a => [a.name, a.decimals]), [['Dai', 0], ['Ethena USDe', 6], ['Nome server', 8]], 'nomi dal catalogo se assenti e decimali dal server');
  sandbox.YE_COINS.push({ symbol: 'XRP', color: '#23292F' });
  eq(sandbox.YEOps.assetColor('XRP'), '#23292F', 'colore del catalogo prioritario sui metadati storici');
}
eq(O.fromOrder(LA, c => ({ BTC: 0.1, OLD: 5 })[c] || 0).map(a => a.code), ['BTC', 'EUR', 'SHIB', 'OLD'], '"Da": posseduti in cima, senza prezzo in fondo');
eq(O.toOrder(LA).map(a => a.code), ['EUR', 'SHIB', 'BTC', 'OLD'], '"A": disponibili, poi senza prezzo');
eq(O.searchAssets(LA, 'inu').map(a => a.code), ['SHIB'], 'ricerca per nome');
eq(O.searchAssets(LA, ' btc ').map(a => a.code), ['BTC'], 'ricerca per sigla');
eq(O.limitDecimals('12,345678912', 8), '12,34567891', 'importo limitato a 8 decimali');
eq(O.limitDecimals('1.2.3', 2), '1.23', 'un solo separatore decimale');
eq(O.limitDecimals('10,5', 0), '10', 'asset senza decimali');
eq(O.probeAmount(LA[2]), 0.00016667, 'importo per il prezzo indicativo (~10 €)');
eq(O.probeAmount(null), 1, 'importo indicativo senza tasso');

// Errori di conversione
eq(O.convertError({ message: 'Prezzo cambiato: richiedi un nuovo preventivo' }).kind, 'changed', 'errore prezzo cambiato');
eq(O.convertError({ message: 'Prezzo non aggiornato per SOL' }).kind, 'stale', 'errore prezzo non aggiornato');
eq(O.convertError({ message: 'Asset non disponibile' }).kind, 'unavailable', 'errore asset non disponibile');
eq(O.convertError({ message: 'Saldo disponibile insufficiente' }).kind, 'balance', 'errore saldo insufficiente');
eq(O.convertError({ message: 'Importo minimo: controvalore 1 €' }), { kind: 'min', text: 'Importo minimo: controvalore 1 €' }, 'minimo: testo del server');
eq(O.convertError(new Error('Failed to fetch')), { kind: 'other', text: 'Failed to fetch' }, 'altri errori: testo del server');
eq(O.assetColor('PEPE'), O.assetColor('PEPE'), 'colore lettera stabile');

async function priceRefreshTests() {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../ye-operazioni.js'), 'utf8');
  const flush = () => new Promise(resolve => setImmediate(resolve));
  function harness(setup, extra = {}) {
    let now = Date.parse('2026-12-08T12:00:00Z');
    const nodes = new Map(), intervals = [], timeouts = new Map();
    const PICKER = ['.pk-l', '.pk-ch', '.pk-q'];
    function element() {
      return {
        value: '', hidden: false, disabled: false, textContent: '', isConnected: true,
        classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
        append() {}, remove() {}, focus() {}, addEventListener() {},
        querySelector(selector) {
          if (!selector.startsWith('#') && !PICKER.includes(selector)) return null;
          if (!nodes.has(selector)) nodes.set(selector, element());
          return nodes.get(selector);
        },
        querySelectorAll() { return []; }
      };
    }
    const state = {
      invokes: 0, quotes: [], converts: [], reads: 0, authenticated: true,
      assets: [{ code: 'EUR', eur_rate: 1, available: true }, { code: 'BTC', eur_rate: 60000, price_updated_at: new Date(now).toISOString(), available: true }],
      quote: () => ({ data: { rate: 2, out: 2, ttl: 15 }, error: null }),
      convert: () => ({ error: { message: 'Prezzo cambiato' } }),
      invoke: () => ({ data: { updated: 1 }, error: null })
    };
    const sandbox = {
      document: { createElement: element, body: element(), addEventListener() {}, removeEventListener() {} },
      Date: class extends Date { static now() { return now; } },
      setInterval(fn) { intervals.push(fn); return fn; }, clearInterval() {},
      setTimeout(fn, delay) { timeouts.set(fn, delay); return fn; }, clearTimeout(fn) { timeouts.delete(fn); },
      ...extra
    };
    vm.runInNewContext(source, sandbox);
    const api = sandbox.YEOps;
    const ctx = {
      uid: () => state.authenticated ? 'test-user' : null, available: () => 100, balance: () => 100,
      sb: {
        async rpc(name, args) {
          if (name === 'ye_list_assets') { state.reads++; return { data: state.assets, error: null }; }
          if (name === 'ye_convert') { state.converts.push(args); return state.convert(args); }
          state.quotes.push(args);
          return state.quote(args);
        },
        functions: { invoke() { state.invokes++; return state.invoke(); } }
      }
    };
    if (setup) setup(ctx, state);
    api.init(ctx);
    return {
      api, state, nodes, timeouts,
      fire(delay) { for (const [fn, d] of timeouts) if (d === delay) { timeouts.delete(fn); fn(); } },
      advance(ms) { now += ms; },
      tick() { intervals.forEach(fn => fn()); },
      debounce() { for (const [fn, delay] of timeouts) if (delay === 300) { timeouts.delete(fn); fn(); } }
    };
  }

  // I prezzi li aggiorna il server ogni minuto (ye_prices): il browser non chiama mai ye-update-prices.
  const recovery = harness();
  recovery.state.quote = () => recovery.state.quotes.length === 1
    ? { error: { message: 'Prezzo non disponibile per BTC' } }
    : { data: { rate: 2, out: 2, ttl: 15 } };
  recovery.api.openConvert('EUR');
  await flush();
  eq(recovery.nodes.get('#yeopEr').textContent, 'Prezzo temporaneamente non disponibile. Riprova tra poco', 'prezzo mancante: messaggio temporaneo');
  eq(recovery.nodes.get('#yeopNq').textContent, 'Riprova', 'pulsante di nuovo tentativo');
  eq(recovery.nodes.get('#yeopNq').hidden, false, 'Riprova visibile');
  eq(recovery.state.quotes.length, 1, 'nessun nuovo preventivo automatico');
  recovery.nodes.get('#yeopNq').onclick(); await flush();
  eq(recovery.state.quotes.length, 2, 'Riprova richiede un nuovo preventivo al server');
  eq(recovery.nodes.get('#yeopEr').textContent, '', 'errore rimosso dopo il nuovo preventivo');
  eq(recovery.state.invokes, 0, 'Converti non chiama ye-update-prices');

  const portfolio = harness();
  portfolio.state.assets[1].price_updated_at = '2026-12-08T11:57:59Z';
  const results = await Promise.all([portfolio.api.listAssets(true), portfolio.api.listAssets(true)]);
  eq(results[0].list.length, 2, 'Portafoglio riceve gli asset anche con prezzi vecchi');
  eq(portfolio.state.reads, 1, 'letture simultanee condividono la stessa chiamata');
  eq(portfolio.state.invokes, 0, 'prezzi vecchi: nessun aggiornamento dal browser');

  const timer = harness();
  timer.api.openConvert('EUR'); await flush();
  timer.state.assets[1].price_updated_at = '2026-12-08T11:50:00Z';
  timer.advance(15000);
  for (let seconds = 0; seconds < 15; seconds++) timer.tick();
  await flush();
  eq(timer.state.quotes.length, 2, 'timer rinnova ye_convert_quote dopo 15 secondi');
  eq(timer.state.invokes, 0, 'il timer non aggiorna i prezzi dal browser');

  const conversion = harness((ctx) => { ctx.market = () => ({ price: 999999, pct: 1 }); });
  conversion.state.quote = () => ({ data: { rate: conversion.state.quotes.length >= 3 ? 3 : 2, out: 2, ttl: 15 }, error: null });
  conversion.api.openConvert('EUR'); await flush();
  conversion.nodes.get('#yeopMx').onclick();
  conversion.debounce(); await flush(); await flush();
  await conversion.nodes.get('#yeopGo').onclick(); await flush(); await flush();
  eq(conversion.state.converts[0].p_expected_rate, 2, 'conversione usa il preventivo server, non il prezzo live');
  eq(conversion.state.quotes.length, 3, 'prezzo cambiato richiede un nuovo preventivo');
  eq(conversion.state.converts.length, 1, 'prezzo cambiato non ripete la conversione automaticamente');
  await conversion.nodes.get('#yeopGo').onclick(); await flush();
  eq(conversion.state.converts[1].p_expected_rate, 3, 'nuova conferma usa il nuovo preventivo server');

  // Valuta di visualizzazione USD: la conversione invia solo dati del preventivo server in euro.
  const usd = require('../ye-currency.js').create({ storage: { getItem: k => k === 'yeExchangeRates' ? JSON.stringify({ timestamp: Date.now(), rates: { USD: 1.17, CHF: 0.93 } }) : null, setItem() {} } });
  usd.setCurrency('USD');
  const display = harness(null, { YECurrency: usd });
  display.state.quote = () => ({ data: { rate: 2, out: 2, ttl: 15, eur_value: 10 }, error: null });
  display.state.convert = () => ({ data: { ok: true }, error: null });
  display.api.openConvert('EUR'); await flush();
  display.nodes.get('#yeopMx').onclick();
  display.debounce(); await flush(); await flush();
  const shown = display.nodes.get('#yeopEv').textContent;
  eq(shown.startsWith('≈ € 10,00'), true, 'controvalore operativo in euro');
  eq(shown.includes('11,70'), true, 'controvalore in USD solo come indicazione aggiuntiva');
  await display.nodes.get('#yeopGo').onclick(); await flush(); await flush();
  eq(display.state.converts[0].p_expected_rate, 2, 'p_expected_rate = tasso del preventivo server anche con valuta USD');
  const sent = JSON.stringify([display.state.quotes, display.state.converts]);
  eq(/USD|CHF|1\.17|0\.93/.test(sent), false, 'nessun dato della valuta di visualizzazione inviato al server');

  const missing = harness();
  missing.state.assets[1].eur_rate = null;
  await missing.api.listAssets();
  eq(missing.state.invokes, 0, 'prezzo assente: nessun aggiornamento dal browser');

  // ctx reale di app.js: nessun uid, sessione letta da sb.auth.getSession.
  const session = (state, uid) => ({ async getSession() { state.sessionReads = (state.sessionReads || 0) + 1; return { data: { session: uid ? { user: { id: uid } } : null }, error: null }; }, async signOut() { state.signedOut = true; return { error: null }; } });
  const appCtx = (ctx, state) => { delete ctx.uid; ctx.sb.auth = session(state, 'u1'); };
  const openPicker = async h => { h.api.openConvert('EUR'); await flush(); h.nodes.get('#yeopCt').onclick(); await flush(); return h.nodes.get('.pk-l').innerHTML; };

  const stale = harness(appCtx);
  stale.state.assets[1].eur_rate = null;
  let html = await openPicker(stale);
  eq(/data-pick="BTC"/.test(html) && /Prezzo non disponibile/.test(html), true, 'senza ctx.uid la lista appare subito con prezzo mancante');
  eq(stale.state.invokes, 0, 'senza ctx.uid nessun aggiornamento prezzi dal browser');

  const broken = harness(appCtx);
  broken.api.init({ available: () => 0, balance: c => c === 'ETH' ? 2 : 0, wallets: () => [], sb: {
    auth: session(broken.state, 'u1'), functions: { invoke() { broken.state.invokes++; return {}; } },
    async rpc(name) { if (name === 'ye_list_assets') return { data: null, error: { code: '42883', message: 'function ye_list_assets() does not exist' } }; return { error: { message: 'x' } }; }
  } });
  html = await openPicker(broken);
  eq(/Non riesco a caricare gli asset/.test(html) && /data-pkr/.test(html), true, 'errore con Riprova');
  eq(/42883 · function ye_list_assets\(\) does not exist/.test(html), true, 'motivo tecnico visibile');
  eq(['EUR', 'BTC', 'ETH', 'USDT'].every(c => html.includes('data-pick="' + c + '"')), true, 'ripiego sugli asset base');
  eq(/2 ETH/.test(html), true, 'saldo del ripiego dai wallets');

  const hung = harness(appCtx);
  hung.api.init({ available: () => 0, balance: () => 0, sb: { auth: session(hung.state, 'u1'), functions: { invoke() { return {}; } },
    rpc(name) { if (name === 'ye_list_assets') { hung.state.reads++; return new Promise(() => {}); } return Promise.resolve({ error: { message: 'x' } }); } } });
  html = await openPicker(hung);
  eq(/Caricamento asset/.test(html), true, 'in attesa prima del timeout');
  hung.fire(8000); await flush(); await flush();
  html = hung.nodes.get('.pk-l').innerHTML;
  eq(/Non riesco a caricare gli asset/.test(html) && /Timeout: ye_list_assets non ha risposto entro 8 secondi/.test(html), true, 'timeout di 8 secondi su ye_list_assets');

  const expired = harness((ctx, state) => { appCtx(ctx, state); ctx.sb.auth = session(state, null); });
  html = await openPicker(expired);
  eq(expired.state.reads, 0, 'ye_list_assets non chiamata senza sessione');
  eq(/Sessione scaduta/.test(html) && /data-pklogin/.test(html), true, 'sessione scaduta: invito ad accedere di nuovo');
}

priceRefreshTests().then(() => {
  if (failed) { console.error(failed + ' test falliti'); process.exitCode = 1; }
  else console.log('Tutti i test superati.');
}).catch(error => { console.error(error); process.exitCode = 1; });
