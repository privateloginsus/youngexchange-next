// Converti / Preleva / Deposita (anteprime: anteprima-conversione/prelievo/deposito.html).
// Prezzi, saldi, regole e stati arrivano SOLO dalle funzioni del database (supabase.rpc):
// il browser non calcola né invia prezzi. Le funzioni pure sono testate in tests/ye-operazioni.test.js.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEOps = api;
})(globalThis, function (root) {
  'use strict';

  // ---------- Dati statici e funzioni pure ----------
  const CONVERT_ASSETS = ['EUR', 'BTC', 'ETH', 'USDT', 'BNB', 'SOL', 'XRP', 'DOGE'];
  const WITHDRAW_ASSETS = ['EUR', 'BTC', 'ETH', 'USDT'];
  const DEPOSIT_ASSETS = ['EUR', 'BTC', 'ETH', 'USDT'];
  const META = { EUR: ['Euro', '#1c8f66'], BTC: ['Bitcoin', '#F7931A'], ETH: ['Ethereum', '#627EEA'], USDT: ['Tether', '#26A17B'], BNB: ['BNB', '#F3BA2F'], SOL: ['Solana', '#9945FF'], XRP: ['XRP', '#3b4048'], DOGE: ['Dogecoin', '#C2A633'] };
  const DEC = { EUR: 2, BTC: 8, ETH: 8, BNB: 8, SOL: 6, USDT: 4, XRP: 4, DOGE: 4 };
  const WDEC = { EUR: 2, BTC: 8, ETH: 6, USDT: 2 };
  // Codici rete accettati da ye_withdraw: BTC / ETH / ERC20 / BEP20 / TRC20.
  const NETWORKS = { EUR: [['SEPA', 'SEPA']], BTC: [['BTC', 'Bitcoin']], ETH: [['ETH', 'Ethereum (ERC-20)']], USDT: [['TRC20', 'Tron (TRC-20)'], ['ERC20', 'Ethereum (ERC-20)'], ['BEP20', 'BNB Chain (BEP-20)']] };
  const NETWORK_LABEL = { BTC: 'Bitcoin', ETH: 'Ethereum (ERC-20)', ERC20: 'Ethereum (ERC-20)', TRC20: 'Tron (TRC-20)', BEP20: 'BNB Chain (BEP-20)', SEPA: 'SEPA' };
  const DEFAULT_TTL = 15;

  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  const one = d => (Array.isArray(d) ? d[0] : d) ?? null;
  const decOf = s => DEC[s] ?? 8;
  const nf = (v, d) => Number(v || 0).toLocaleString(root.YEI18N?.locale?.()||'it-IT', { minimumFractionDigits: d === 2 ? 2 : 0, maximumFractionDigits: d });
  const netLabel = code => NETWORK_LABEL[String(code || '').toUpperCase()] || String(code || '');

  function parseAmount(raw) {
    const n = parseFloat(String(raw ?? '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function cleanAmountInput(raw) { return String(raw ?? '').replace(/[^0-9.,]/g, ''); }
  // Valore per i campi importo: niente notazione esponenziale e massimo "d" decimali, sempre per difetto.
  function amountToInput(v, d) {
    const f = Math.pow(10, d), n = Math.floor(Math.max(0, Number(v) || 0) * f + 1e-9) / f;
    return n ? n.toFixed(d).replace(/\.?0+$/, '').replace('.', ',') : '';
  }

  const normIban = raw => String(raw || '').replace(/\s+/g, '').toUpperCase();
  const ibanGroups = raw => normIban(raw).replace(/(.{4})/g, '$1 ').trim();
  function ibanOk(raw) {
    const s = normIban(raw);
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
    if (s.slice(0, 2) === 'IT' && s.length !== 27) return false;
    const r = s.slice(4) + s.slice(0, 4);
    let rem = 0;
    for (let i = 0; i < r.length; i++) {
      const c = r.charCodeAt(i), v = c >= 65 ? String(c - 55) : r[i];
      for (let j = 0; j < v.length; j++) rem = (rem * 10 + Number(v[j])) % 97;
    }
    return rem === 1;
  }
  function addressOk(network, raw) {
    const d = String(raw || '').trim(), n = String(network || '').toUpperCase();
    if (n === 'BTC') return /^(bc1[a-z0-9]{25,60}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(d);
    if (n === 'TRC20') return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(d);
    if (n === 'ETH' || n === 'ERC20' || n === 'BEP20') return /^0x[0-9a-fA-F]{40}$/.test(d);
    return false;
  }

  function errorMessage(e) {
    const m = e && typeof e.message === 'string' ? e.message : String(e ?? '');
    // Il database blocca l'operazione per verifica KYC mancante: si apre la pagina di verifica (ye-kyc.js).
    if (root.YEKyc && typeof root.YEKyc.onKycError === 'function' && /verifica kyc richiesta/i.test(m)) root.YEKyc.onKycError();
    // Dispositivo non verificato: si riapre la verifica sopra la finestra, che resta aperta con i dati (ye-dispositivo.js).
    if (root.YEDevice && typeof root.YEDevice.onDeviceError === 'function' && /verifica del dispositivo richiesta/i.test(m)) root.YEDevice.onDeviceError();
    const message = m.replace(/^[a-z_]+:\s*/i, '').trim() || 'Operazione non riuscita.';
    return root.YEI18N && typeof root.YEI18N.error === 'function' ? root.YEI18N.error(message) : message;
  }
  const isPriceChanged = e => /prezzo[\s\S]{0,20}cambiat/i.test(errorMessage(e));

  function normQuote(d) {
    const o = one(d);
    if (!o || typeof o !== 'object') return null;
    const rate = num(o.rate), out = num(o.out), fee = num(o.fee_pct), ttl = Math.round(num(o.ttl)), ev = o.eur_value == null ? NaN : num(o.eur_value);
    if (!(rate > 0) || !(out >= 0)) return null;
    return { rate, out, fee_pct: fee > 0 ? fee : 0, ttl: ttl >= 3 && ttl <= 300 ? ttl : DEFAULT_TTL, eur_value: ev >= 0 ? ev : null };
  }

  // ---- Asset convertibili (ye_list_assets) ----
  const QUICK = ['EUR', 'BTC', 'ETH', 'USDT'];
  const MAX_DEC = 8;
  // Risposta di ye_list_assets → [{code, name, kind, decimals (0..8), eur_rate, price_updated_at, available}]
  function normAssets(d) {
    let a = parseMaybeJson(d);
    if (a && !Array.isArray(a) && Array.isArray(a.assets)) a = a.assets;
    if (!Array.isArray(a)) return [];
    const seen = new Set(), out = [];
    for (const r of a) {
      const code = r && typeof r === 'object' ? String(r.code ?? '').trim() : '';
      if (!code || seen.has(code)) continue;
      seen.add(code);
      const dc = r.decimals == null || r.decimals === '' ? NaN : Math.round(num(r.decimals)), rate = num(r.eur_rate);
      const coin = root.YE_COINS && root.YE_COINS.find(c => c.symbol.toUpperCase() === code.toUpperCase());
      out.push({
        code, name: String(r.name || (coin && coin.name) || code), kind: String(r.kind || ''),
        decimals: dc >= 0 ? Math.min(dc, MAX_DEC) : Math.min(DEC[code] ?? MAX_DEC, MAX_DEC),
        eur_rate: rate > 0 ? rate : null, price_updated_at: r.price_updated_at || null,
        available: r.available === true || r.available === 'true'
      });
    }
    return out;
  }
  // Ripiego se ye_list_assets non risponde: asset base, saldi dai wallets, prezzo assente (lo decide il preventivo del server).
  const fallbackAssets = () => QUICK.map(code => ({
    code, name: META[code] ? META[code][0] : code, kind: '', decimals: Math.min(DEC[code] ?? MAX_DEC, MAX_DEC),
    eur_rate: null, price_updated_at: null, available: true, fallback: true
  }));
  // Motivo tecnico completo (codice, messaggio, dettagli) da mostrare in piccolo sotto l'errore.
  function techReason(e) {
    if (e == null) return '';
    if (typeof e !== 'object') return String(e);
    const parts = [e.code, e.status, e.message || (e.name !== 'Error' ? e.name : ''), e.details, e.hint]
      .filter(x => x != null && x !== '').map(String);
    return [...new Set(parts)].join(' · ') || String(e);
  }
  const isAuthError = e => !!e && (e.status === 401 || e.code === 'PGRST301' || e.code === 'PGRST303' ||
    /jwt (expired|malformed)|invalid jwt|session (expired|missing|not found)|refresh token/i.test(String(e.message || '')));
  // Campo importo: solo cifre, un solo separatore decimale e al massimo d decimali.
  function limitDecimals(raw, d) {
    const s = cleanAmountInput(raw), i = s.search(/[.,]/);
    if (i < 0) return s;
    return d > 0 ? s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, '').slice(0, d) : s.slice(0, i);
  }
  // "Da": prima gli asset posseduti (saldo > 0), poi gli altri disponibili, infine quelli senza prezzo.
  function fromOrder(list, balanceOf) {
    const rank = a => a.available ? (balanceOf(a.code) > 0 ? 0 : 1) : 2;
    return list.map((a, i) => [a, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map(x => x[0]);
  }
  // "A": tutti gli asset disponibili, poi quelli senza prezzo (disattivati).
  const toOrder = list => list.filter(a => a.available).concat(list.filter(a => !a.available));
  function searchAssets(list, q) {
    const s = String(q || '').trim().toLocaleLowerCase();
    return s ? list.filter(a => a.code.toLocaleLowerCase().includes(s) || a.name.toLocaleLowerCase().includes(s)) : list;
  }
  // Importo per il prezzo indicativo quando il campo è vuoto (~10 € al tasso del server): non viene mai inviato come prezzo.
  function probeAmount(a) {
    if (!a || !(a.eur_rate > 0)) return 1;
    const f = Math.pow(10, a.decimals);
    return Math.ceil(10 / a.eur_rate * f) / f;
  }
  const CONVERT_ERRORS = {
    changed: 'Prezzo cambiato: il prezzo di mercato si è mosso. Controlla il nuovo preventivo e conferma di nuovo.',
    stale: 'Prezzo non aggiornato: il prezzo di questo asset non è recente. Riprova con un nuovo preventivo tra qualche istante.',
    unavailable: 'Asset non disponibile: al momento questo asset non si può convertire. Scegline un altro o riprova più tardi.',
    balance: 'Saldo disponibile insufficiente: riduci l\'importo (gli importi riservati ai prelievi in attesa non sono disponibili).'
  };
  // Errori di ye_convert_quote / ye_convert → {kind, text} leggibile; minimi e altri errori mostrano il testo del server.
  function convertError(e) {
    const raw = errorMessage(e);
    const kind = /prezzo[\s\S]{0,20}cambiat|price[ _]changed/i.test(raw) ? 'changed'
      : /non (è )?aggiornat|stale|obsolet|scadut/i.test(raw) ? 'stale'
      : /insufficient/i.test(raw) ? 'balance'
      : /minim/i.test(raw) ? 'min'
      : /non disponibil|not available|unavailable|non abilitat|sconosciut|unknown/i.test(raw) ? 'unavailable'
      : 'other';
    return { kind, text: CONVERT_ERRORS[kind] || raw };
  }
  const PALETTE = ['#1c8f66', '#627EEA', '#F7931A', '#9945FF', '#26A17B', '#E84142', '#2A5ADA', '#C2A633', '#FF007A', '#00A3FF'];
  function assetColor(code) {
    const coin = root.YE_COINS && root.YE_COINS.find(a => a.symbol === code);
    if (coin) return coin.accent || coin.color;
    if (META[code]) return META[code][1];
    let h = 0;
    for (const ch of String(code)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function settingsOf(d) {
    const o = one(d);
    if (typeof o === 'string') { try { return JSON.parse(o) || {}; } catch (e) { return {}; } }
    return o && typeof o === 'object' ? o : {};
  }
  // In assenza di un valore leggibile si assume "confirm": la ricevuta usa comunque lo stato restituito dal server.
  const withdrawMode = d => settingsOf(d).withdraw_mode === 'simulated' ? 'simulated' : 'confirm';
  function withdrawRule(d, kind, currency) {
    const s = settingsOf(d), map = kind === 'fee' ? (s.withdraw_fees || s.withdraw_fee) : (s.withdraw_min || s.withdraw_mins);
    const v = map && typeof map === 'object' ? num(map[currency]) : NaN;
    return v > 0 ? v : 0;
  }

  function withdrawArgs({ currency, amount, key, network, destination, beneficiary }) {
    const eur = currency === 'EUR';
    return {
      p_currency: currency,
      p_amount: amount,
      p_key: key,
      p_beneficiary: eur ? String(beneficiary || '').trim() : null,
      p_iban: eur ? normIban(destination) : null,
      p_network: eur ? null : network,
      p_address: eur ? null : String(destination || '').trim()
    };
  }

  function parseMaybeJson(v) {
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch (e) { return v; }
  }
  const hasCoords = x => !!(x && typeof x === 'object' && (x.iban || x.address || (Array.isArray(x) && x.some(hasCoords))));
  // Risposta di ye_request_deposit / ye_my_deposit_details → {state:'ready'|'pending'|..., data}
  function normDeposit(d) {
    const o = parseMaybeJson(one(d));
    if (!o || typeof o !== 'object') return { state: 'pending', data: null };
    const data = parseMaybeJson(o.data !== undefined ? o.data : (hasCoords(o) ? o : null));
    let state = String(o.state || o.status || '').toLowerCase();
    if (!state) state = hasCoords(data) ? 'ready' : 'pending';
    if (state === 'ready' && !hasCoords(data)) state = 'pending';
    return { state, data: hasCoords(data) ? data : null };
  }
  function depositOptions(asset, data) {
    if (!data) return [];
    if (asset === 'EUR') return [Array.isArray(data) ? data.find(x => x && x.iban) : data].filter(x => x && x.iban);
    return (Array.isArray(data) ? data : [data]).filter(x => x && x.address);
  }
  // Righe [etichetta, valore mostrato, valore da copiare]
  function depositRows(asset, d) {
    if (!d) return [];
    const rows = asset === 'EUR'
      ? [['IBAN', ibanGroups(d.iban), normIban(d.iban)], ['Intestatario', d.holder], ['Banca', d.bank], ['BIC', d.bic], ['Causale', d.reference]]
      : [['Valuta', asset], ['Rete', netLabel(d.network)], ['Indirizzo', d.address], ['Memo / tag', d.memo]];
    return rows.filter(r => r[1] != null && String(r[1]).trim() !== '').map(r => [r[0], String(r[1]), String(r[2] ?? r[1])]);
  }

  function shortRef(id) {
    const s = String(id ?? '').trim();
    if (!s) return '—';
    return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s) ? s.slice(0, 8).toUpperCase() : s;
  }
  function uuid() {
    const c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    const b = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  const pure = { CONVERT_ASSETS, QUICK, normAssets, fallbackAssets, techReason, isAuthError, limitDecimals, fromOrder, toOrder, searchAssets, probeAmount, convertError, assetColor, WITHDRAW_ASSETS, DEPOSIT_ASSETS, NETWORKS, parseAmount, cleanAmountInput, amountToInput, normIban, ibanGroups, ibanOk, addressOk, errorMessage, isPriceChanged, normQuote, withdrawMode, withdrawRule, withdrawArgs, normDeposit, depositOptions, depositRows, shortRef, netLabel, uuid };
  if (!root.document) return pure;

  // ---------- Interfaccia (browser) ----------
  // ctx = {sb, uid(), balance(sym), available(sym), locked(sym), refresh(), toast(msg), goActivity(), profileName(), depositAssets()}
  let ctx = null, depositView = null, clientChannel = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const assetMeta = code => (assetCache && assetCache.list || []).find(a => a.code === code) || null;
  const assetName = code => {
    const a = assetMeta(code), coin = ctx && ctx.coin && ctx.coin(code);
    return a ? a.name : coin ? coin.name : META[code] ? META[code][0] : code;
  };
  const chip = s => {
    const coin = ctx && ctx.coin && ctx.coin(s);
    if (coin && ctx.coinIcon) return ctx.coinIcon(coin, 24);
    return '<i style="background:' + (META[s] ? META[s][1] : assetColor(s)) + '">' + esc(s.slice(0, 3)) + '</i>';
  };
  const CHECK = '<div class="ck"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#19e68c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div>';
  const HEAD = (tid, title) => '<div class="hd"><div><div class="cr">YoungExchange / Operazioni</div><h2 id="' + tid + '">' + esc(title) + '</h2></div><button type="button" class="x" data-x aria-label="Chiudi">×</button></div>';
  const rpc = async (name, args) => {
    try { return await ctx.sb.rpc(name, args); } catch (e) { return { data: null, error: e }; }
  };

  function modal(label) {
    const ov = document.createElement('div');
    ov.className = 'yeop-ov';
    const m = document.createElement('div');
    m.className = 'yeop';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', label);
    ov.append(m);
    const opener = document.activeElement;
    let closed = false;
    const hooks = [];
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      hooks.forEach(fn => { try { fn(); } catch (e) { /* chiusura sempre completata */ } });
      ov.remove();
      if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
    };
    const onKey = e => { if (e.key === 'Escape' && !m.querySelector('[data-busy]')) { e.stopPropagation(); if (!(m._esc && m._esc())) close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', e => { if (e.target === ov && !m.querySelector('[data-busy]')) close(); });
    m.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (x && !x.disabled) close(); });
    document.body.append(ov);
    return { m, close, isClosed: () => closed, onClose: fn => hooks.push(fn) };
  }
  const focusFirst = (m, sel) => { const el = m.querySelector(sel || 'input:not([readonly]),button'); if (el) setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) { /* focus facoltativo */ } }, 30); };
  async function copyText(btn, text) {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copiato ✓'; setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copia'; }, 1400); }
    catch (e) { ctx.toast('Copia non riuscita: copia il dato manualmente.'); }
  }

  // ===== Converti: tutti gli asset di ye_list_assets =====
  // Il browser non calcola né invia prezzi: solo p_expected_rate = rate dell'ultimo preventivo del server.
  const CALL_TIMEOUT = 8000;
  let assetCache = null, authUid = null;
  const logError = (fn, e) => { if (root.console && root.console.error) root.console.error('[YEOps] ' + fn + ' non riuscita:', e); };
  // Le chiamate Supabase senza risposta (rete, lock della sessione) falliscono dopo ms invece di bloccare la finestra.
  function withTimeout(p, fn, ms, onTimeout) {
    let t;
    const timer = new Promise((_, reject) => {
      t = setTimeout(() => {
        if (onTimeout) onTimeout();
        const e = new Error('Timeout: ' + fn + ' non ha risposto entro ' + Math.round(ms / 1000) + ' secondi');
        e.code = 'TIMEOUT';
        reject(e);
      }, ms);
    });
    return Promise.race([Promise.resolve(p), timer]).finally(() => clearTimeout(t));
  }
  // app.js non passa ctx.uid: in quel caso vale l'utente verificato dall'ultima lettura della sessione.
  const uidNow = () => (ctx && typeof ctx.uid === 'function' ? ctx.uid() : authUid) || null;
  async function sessionUid() {
    const auth = ctx.sb.auth;
    if (!auth || typeof auth.getSession !== 'function') return typeof ctx.uid === 'function' ? ctx.uid() || null : null;
    const { data, error } = await withTimeout(auth.getSession(), 'auth.getSession', CALL_TIMEOUT);
    if (error) throw error;
    const s = data && data.session, exp = s ? Number(s.expires_at) : NaN;
    return s && s.user && s.user.id && !(exp > 0 && exp * 1000 <= Date.now()) ? s.user.id : null;
  }
  const priceError = e => /prezzo non (disponibile|aggiornato)/i.test(errorMessage(e));
  // → {list, error, auth}: auth = sessione assente/scaduta (ye_list_assets non viene chiamata).
  function readAssets(force) {
    if (!ctx || !ctx.sb) return Promise.resolve({ list: [], error: new Error('Sessione non disponibile.'), auth: true });
    if (assetCache && assetCache.job) return assetCache.job;
    if (!force && assetCache && assetCache.list && Date.now() - assetCache.at < 30000) return Promise.resolve({ list: assetCache.list, error: null });
    const prev = assetCache;
    const done = (fn, error, auth) => {
      logError(fn, error);
      if (auth) authUid = null;
      assetCache = !auth && prev && prev.list ? Object.assign({}, prev, { job: null }) : null;
      return { list: assetCache ? assetCache.list : [], error, auth: !!auth };
    };
    const job = (async () => {
      let uid;
      try { uid = await sessionUid(); } catch (e) { return done('auth.getSession', e, isAuthError(e)); }
      authUid = uid;
      if (!uid) {
        const e = new Error('Nessuna sessione valida: accesso scaduto o assente.');
        e.code = 'NO_SESSION';
        return done('auth.getSession', e, true);
      }
      const ac = typeof root.AbortController === 'function' ? new root.AbortController() : null;
      let res;
      try {
        let q = ctx.sb.rpc('ye_list_assets');
        if (ac && q && typeof q.abortSignal === 'function') q = q.abortSignal(ac.signal);
        res = await withTimeout(q, 'ye_list_assets', CALL_TIMEOUT, () => ac && ac.abort());
      } catch (e) { res = { data: null, error: e }; }
      if (!res || res.error) return done('ye_list_assets', (res && res.error) || new Error('Risposta vuota'), isAuthError(res && res.error));
      assetCache = { at: Date.now(), list: normAssets(res.data), job: null };
      return { list: assetCache.list, error: null };
    })();
    assetCache = Object.assign({}, prev, { job });
    return job;
  }
  // I prezzi sono aggiornati dal server ogni minuto (ye_prices): il browser non li aggiorna mai.
  const listAssets = force => readAssets(force);
  const fmtEur = v => '€ ' + Number(v).toLocaleString(root.YEI18N?.locale?.()||'it-IT', { minimumFractionDigits: 2, maximumFractionDigits: v >= 1 ? 2 : v >= 0.01 ? 4 : 8 });
  // Le operazioni sono sempre in euro: la valuta di visualizzazione compare solo come controvalore indicativo
  // accanto all'importo in euro e non entra mai nei dati inviati al server.
  const fmtEurAlt = v => {
    const cur = root.YECurrency;
    if (!cur || cur.code() === 'EUR') return fmtEur(v);
    try { return fmtEur(v) + ' · ≈ ' + cur.format(Number(v)); } catch (e) { return fmtEur(v); }
  };
  // Tassi piccoli con cifre significative (es. 1 PEPE = 0,0000000667 SOL), altrimenti i decimali dell'asset.
  const fmtRate = (v, d) => v > 0 && v < 1 ? Number(v).toLocaleString(root.YEI18N?.locale?.()||'it-IT', { maximumSignificantDigits: 6 }) : nf(v, d);
  const pctHtml = v => v == null || !Number.isFinite(v) ? '' : ' <span class="' + (v >= 0 ? 'up' : 'dn') + '">' + (v >= 0 ? '▲' : '▼') + ' ' + nf(Math.abs(v), 2) + '%</span>';

  function openConvert(preset) {
    const w = modal('Converti'), m = w.m, avail = s => Math.max(0, ctx.available(s)), bal = s => Math.max(0, ctx.balance(s));
    const st = { list: null, listErr: null, loading: false, f: '', t: '', a: '', ttl: DEFAULT_TTL, left: DEFAULT_TTL, phase: 'form', q: null, qErr: null, pending: false, updating: false, seq: 0, msg: null, key: null, keySig: '', rcp: null, pk: null };
    let deb = null;
    const meta = c => (st.list || []).find(x => x.code === c) || null;
    const dec = c => { const a = meta(c); return a ? a.decimals : Math.min(DEC[c] ?? MAX_DEC, MAX_DEC); };
    // Con l'elenco di ye_list_assets caricato si propongono solo gli asset attivi.
    const listed = c => c === 'EUR' || !st.list || st.list.some(x => x.code === c);
    const owned = () => ((ctx.wallets && ctx.wallets()) || []).map(x => x.currency).filter(c => c && listed(c) && avail(c) > 0);
    st.f = preset || (avail('BTC') > 0 ? 'BTC' : owned()[0] || 'EUR');
    st.t = st.f === 'EUR' ? 'BTC' : 'EUR';

    const amt = () => parseAmount(st.a);
    const sig = () => st.f + '|' + st.t + '|' + amt();
    const pair = () => st.f + '|' + st.t;
    const localErr = () => { const a = amt(); if (!a || a <= avail(st.f) + 1e-12) return ''; return 'Saldo disponibile insufficiente: disponibile ' + nf(avail(st.f), dec(st.f)) + ' ' + st.f + '.'; };
    const quoteOk = () => st.q && st.q.sig === sig();
    const canConfirm = () => st.phase === 'form' && !st.pending && amt() > 0 && !localErr() && !st.qErr && quoteOk();

    function icon(code, size) {
      const c = ctx.coin && ctx.coin(code);
      if (c && ctx.coinIcon) return ctx.coinIcon(c, size);
      return '<i class="lt" style="background:' + assetColor(code) + ';width:' + size + 'px;height:' + size + 'px">' + esc(code === 'EUR' ? '€' : code.charAt(0).toUpperCase()) + '</i>';
    }
    // Prezzo dallo store dei prezzi del server (ye_prices, Realtime), ripiego eur_rate di ye_list_assets; variazione 24h dal feed mercati.
    function priceOf(a) {
      if (a.code === 'EUR') return { price: 1, pct: null };
      const sp = root.YEPrices ? root.YEPrices.rate(a.code) : null, mk = ctx.market ? ctx.market(a.code) : null;
      return { price: sp > 0 ? sp : a.eur_rate, pct: mk && Number.isFinite(mk.pct) ? mk.pct : null };
    }

    // Mostra subito la lista ricevuta (anche con prezzi mancanti); l'aggiornamento prezzi arriva dopo.
    async function loadList(force) {
      st.loading = true;
      if (st.pk) pkRender();
      try {
        const first = await readAssets(force);
        if (w.isClosed()) return;
        applyList(first);
      } catch (e) {
        logError('ye_list_assets', e);
        if (!w.isClosed()) applyList({ list: [], error: e });
      }
    }
    function applyList({ list, error, auth }) {
      st.loading = false;
      if (auth) {
        st.list = null;
        st.listErr = { auth: true, text: 'Sessione scaduta: accedi di nuovo per continuare.', reason: techReason(error) };
      } else if (error) {
        st.list = list.length ? list : fallbackAssets();
        st.listErr = { text: 'Non riesco a caricare gli asset', reason: techReason(error) };
      } else if (list.length) {
        st.list = list; st.listErr = null;
        if (!listed(st.f)) {
          st.f = owned().find(c => c !== st.t) || 'EUR'; st.a = ''; st.q = null;
          const am = m.querySelector('#yeopAm'); if (am) am.value = '';
        }
        if (!listed(st.t) || st.t === st.f) { st.t = st.f === 'EUR' ? 'BTC' : 'EUR'; st.q = null; }
      } else {
        st.list = null; st.listErr = { text: 'Nessun asset disponibile.', reason: '' };
      }
      if (st.phase === 'form') upd(true);
      if (st.pk) pkRender();
    }
    function relogin() {
      w.close();
      const auth = ctx.sb && ctx.sb.auth;
      Promise.resolve()
        .then(() => withTimeout(auth.signOut({ scope: 'local' }), 'auth.signOut', CALL_TIMEOUT))
        .then(r => { if (r && r.error) throw r.error; })
        .catch(e => { logError('auth.signOut', e); if (root.location) root.location.reload(); });
    }

    async function fetchQuote() {
      clearTimeout(deb);
      const my = ++st.seq, a = amt(), p = pair(), s = sig(), from = st.f, to = st.t;
      const obsolete = () => my !== st.seq || w.isClosed();
      st.left = st.ttl;
      if (a && localErr()) { st.pending = false; st.updating = false; st.qErr = null; upd(); return; }
      st.pending = true; st.qErr = null; upd();
      await loadList(true);
      if (obsolete()) return;
      const args = { p_from: from, p_to: to, p_amount: a || probeAmount(meta(from)) };
      const { data, error } = await rpc('ye_convert_quote', args);
      if (obsolete()) return;
      st.pending = false; st.updating = false;
      const q = error ? null : normQuote(data);
      if (q) {
        st.q = Object.assign({}, q, { pair: p, sig: a ? s : '' });
        st.qErr = null; st.ttl = q.ttl; st.left = q.ttl;
      } else {
        st.q = st.q && st.q.pair === p ? Object.assign({}, st.q, { sig: '' }) : null;
        const ce = error && priceError(error)
          ? { kind: 'price', text: 'Prezzo temporaneamente non disponibile. Riprova tra poco' }
          : error ? convertError(error) : { kind: 'other', text: 'Preventivo non disponibile. Riprova tra poco.' };
        // Senza importo si segnalano solo i problemi dell'asset (prezzo vecchio / asset non disponibile).
        st.qErr = a || ce.kind === 'price' || ce.kind === 'stale' || ce.kind === 'unavailable' ? ce : null;
      }
      upd();
      if (st.pk) pkRender();
    }
    const requote = delay => { clearTimeout(deb); st.left = st.ttl; deb = setTimeout(fetchQuote, delay); };
    const changed = () => { st.seq++; st.pending = true; st.updating = false; st.msg = null; st.qErr = null; upd(true); requote(300); };

    function ring() {
      const c = 2 * Math.PI * 7, p = Math.max(0, Math.min(1, st.left / (st.ttl || DEFAULT_TTL)));
      return '<svg class="ring" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" stroke="rgba(70,255,170,.2)"/><circle cx="9" cy="9" r="7" stroke="#19e68c" stroke-dasharray="' + c + '" stroke-dashoffset="' + (c * (1 - p)) + '"/></svg>';
    }
    const pickBtn = code => icon(code, 26) + '<b>' + esc(code) + '</b> ▾';

    function renderForm() {
      st.phase = 'form';
      m.innerHTML = HEAD('yeopCvT', 'Converti') +
        '<div class="box" id="yeopBf"><div class="tp"><span>Da</span><span>Disponibile: <button id="yeopMx" type="button"></button></span></div><div class="rw"><input id="yeopAm" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Importo da convertire"><button type="button" class="as" id="yeopCf" aria-haspopup="dialog" aria-label="Scegli l\'asset da convertire"></button></div><div class="pc">' + [25, 50, 75, 100].map(p => '<button type="button" data-p="' + p + '">' + (p === 100 ? 'MAX' : p + '%') + '</button>').join('') + '</div></div>' +
        '<div class="sw"><button id="yeopSp" type="button" aria-label="Inverti Da e A">⇄</button></div>' +
        '<div class="box"><div class="tp"><span>A (stimato)</span><span id="yeopBt"></span></div><div class="rw"><input id="yeopOut" readonly placeholder="0" aria-label="Importo stimato" tabindex="-1"><button type="button" class="as" id="yeopCt" aria-haspopup="dialog" aria-label="Scegli l\'asset da ricevere"></button></div></div>' +
        '<div class="er-w"><div class="er-t" role="alert" id="yeopEr"></div><button type="button" class="sbtn" id="yeopNq" hidden>Nuovo preventivo</button></div>' +
        '<div class="info"><div>Prezzo<b id="yeopPr">—</b></div><div>Controvalore<b id="yeopEv">—</b></div><div>Commissione<b id="yeopFe">—</b></div><div>Prezzo valido per<span class="cd"><span id="yeopRg"></span><b id="yeopLf"></b></span></div></div>' +
        '<button type="button" class="btn" id="yeopGo">Converti ora</button><div class="pill">Il saldo si aggiorna subito. Il prezzo è quello di mercato al momento della conferma.</div>';
      const am = m.querySelector('#yeopAm');
      am.value = st.a;
      am.oninput = () => {
        const v = limitDecimals(am.value, dec(st.f));
        if (v !== am.value) { const p = Math.max(0, am.selectionStart - (am.value.length - v.length)); am.value = v; am.setSelectionRange(p, p); }
        st.a = v; changed();
      };
      const setAmount = v => { st.a = amountToInput(v, dec(st.f)); am.value = st.a; changed(); };
      m.querySelector('#yeopMx').onclick = () => setAmount(avail(st.f));
      m.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => setAmount(Number(b.dataset.p) === 100 ? avail(st.f) : avail(st.f) * Number(b.dataset.p) / 100); });
      m.querySelector('#yeopSp').onclick = () => {
        // L'importo stimato dal server diventa il nuovo importo di partenza.
        const out = quoteOk() && !st.qErr ? st.q.out : 0;
        const x = st.f; st.f = st.t; st.t = x;
        st.a = out > 0 ? amountToInput(out, dec(st.f)) : ''; am.value = st.a; st.q = null;
        changed();
      };
      m.querySelector('#yeopCf').onclick = () => openPicker('f');
      m.querySelector('#yeopCt').onclick = () => openPicker('t');
      m.querySelector('#yeopNq').onclick = () => { st.msg = null; st.qErr = null; st.q = null; upd(); fetchQuote(); };
      m.querySelector('#yeopGo').onclick = confirm;
      upd(true);
      focusFirst(m, '#yeopAm');
    }

    function upd(rebuild) {
      if (w.isClosed() || st.phase === 'ok') return;
      const $ = id => m.querySelector('#' + id);
      if (!$('yeopAm')) return;
      const busy = st.phase === 'busy';
      if (rebuild) { $('yeopCf').innerHTML = pickBtn(st.f); $('yeopCt').innerHTML = pickBtn(st.t); }
      $('yeopMx').textContent = nf(avail(st.f), dec(st.f)) + ' ' + st.f;
      $('yeopBt').textContent = 'Saldo: ' + nf(bal(st.t), dec(st.t)) + ' ' + st.t;
      const le = localErr(), se = st.msg || st.qErr, e = le || (st.updating ? 'Aggiorno il prezzo…' : se ? se.text : '');
      $('yeopBf').classList.toggle('er', !!e);
      $('yeopEr').textContent = e;
      $('yeopNq').hidden = !!le || !se || busy || st.pending;
      $('yeopNq').textContent = se && se.kind === 'price' ? 'Riprova' : 'Nuovo preventivo';
      $('yeopOut').value = !e && quoteOk() ? nf(st.q.out, dec(st.t)) : '';
      const q = st.q && st.q.pair === pair() ? st.q : null;
      $('yeopPr').textContent = q ? '1 ' + st.f + ' = ' + fmtRate(q.rate, dec(st.t)) + ' ' + st.t : '—';
      $('yeopEv').textContent = quoteOk() && st.q.eur_value != null ? '≈ ' + fmtEurAlt(st.q.eur_value) : '—';
      $('yeopFe').textContent = q ? (q.fee_pct ? nf(q.fee_pct, 2) + '%' : 'Nessuna') : '—';
      $('yeopRg').innerHTML = ring();
      $('yeopLf').textContent = st.left + ' s';
      $('yeopAm').disabled = busy;
      m.querySelectorAll('.pc button,#yeopSp,#yeopMx,#yeopCf,#yeopCt,[data-x]').forEach(b => { b.disabled = busy; });
      const go = $('yeopGo');
      go.disabled = busy || !canConfirm();
      if (busy) go.setAttribute('data-busy', ''); else go.removeAttribute('data-busy');
      go.innerHTML = busy ? '<span class="sp"></span>Conversione in corso…' : 'Converti ora';
    }

    // ---- Selettore asset (ricerca, chip rapidi, saldo, prezzo e 24h) ----
    function openPicker(side) {
      if (st.phase !== 'form') return;
      closePicker(true);
      const el = document.createElement('div');
      el.className = 'pk';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', side === 'f' ? 'Scegli l\'asset da convertire' : 'Scegli l\'asset da ricevere');
      el.innerHTML = '<div class="hd"><h2>' + (side === 'f' ? 'Converti da' : 'Ricevi') + '</h2><button type="button" class="x" data-pkx aria-label="Chiudi la selezione">×</button></div>' +
        '<input class="in pk-q" type="search" placeholder="Cerca per nome o sigla" autocomplete="off" spellcheck="false" aria-label="Cerca asset per nome o sigla"><div class="pk-ch" role="group" aria-label="Asset più usati"></div><div class="pk-l" role="listbox"></div>';
      m.append(el);
      st.pk = { side, q: '', el };
      const qi = el.querySelector('.pk-q');
      qi.oninput = () => { st.pk.q = qi.value; pkRender(); };
      qi.onkeydown = e => { if (e.key === 'Enter') { const b = el.querySelector('.pk-l [data-pick]:not(:disabled)'); if (b) { e.preventDefault(); choose(b.dataset.pick); } } };
      el.addEventListener('click', e => {
        if (e.target.closest('[data-pkx]')) { closePicker(); return; }
        if (e.target.closest('[data-pkr]')) { loadList(true); return; }
        if (e.target.closest('[data-pklogin]')) { relogin(); return; }
        const b = e.target.closest('[data-pick]');
        if (b && !b.disabled) choose(b.dataset.pick);
      });
      pkRender();
      setTimeout(() => { try { qi.focus({ preventScroll: true }); } catch (e) { /* focus facoltativo */ } }, 30);
      if (!st.list) loadList();
    }
    function closePicker(silent) {
      if (!st.pk) return;
      const side = st.pk.side;
      st.pk.el.remove(); st.pk = null;
      if (!silent) { const b = m.querySelector(side === 'f' ? '#yeopCf' : '#yeopCt'); if (b) b.focus({ preventScroll: true }); }
    }
    m._esc = () => { if (!st.pk) return false; closePicker(); return true; };
    function pkRow(a, side) {
      const sel = a.code === (side === 'f' ? st.f : st.t), p = priceOf(a), b = bal(a.code);
      const right = (a.available || a.fallback) && p.price > 0
        ? '<span class="pk-p">' + esc(fmtEur(p.price)) + pctHtml(p.pct) + '</span>'
        : '<span class="pk-p pk-na">Prezzo non disponibile</span>';
      return '<button type="button" class="pk-r' + (sel ? ' on' : '') + '" role="option" aria-selected="' + sel + '"' + (!a.available ? ' disabled aria-disabled="true"' : '') + ' data-pick="' + esc(a.code) + '">' +
        icon(a.code, 30) + '<span class="pk-n"><b>' + esc(a.code) + '</b><small>' + esc(a.name) + '</small></span>' +
        '<span class="pk-v"><span class="pk-b">' + (b > 0 ? esc(nf(b, a.decimals)) + ' ' + esc(a.code) : '0') + '</span>' + right + '</span></button>';
    }
    // Store dei prezzi aggiornato (Realtime): solo i prezzi delle righe visibili, senza ridisegnare l'elenco.
    function pkPrices(changes) {
      if (!st.pk || !st.list) return;
      const dirs = new Map((changes || []).map(c => [c.code, c.dir]));
      st.pk.el.querySelectorAll('.pk-l [data-pick]').forEach(btn => {
        const a = meta(btn.dataset.pick), old = btn.querySelector('.pk-p');
        if (!a || !old) return;
        const tmp = document.createElement('span');
        tmp.innerHTML = pkRow(a, st.pk.side);
        const neu = tmp.querySelector('.pk-p');
        if (!neu || neu.outerHTML === old.outerHTML) return;
        old.replaceWith(neu);
        if (root.YEPrices && dirs.get(a.code)) root.YEPrices.flash(neu, dirs.get(a.code));
      });
    }
    const offPrices = root.YEPrices && root.YEPrices.onChange ? root.YEPrices.onChange(pkPrices) : null;
    if (offPrices) w.onClose(offPrices);
    const pkSpinner = '<div class="pk-e"><span class="sp sp-l"></span>Caricamento asset…</div>';
    function pkErr(e) {
      return '<div class="pk-e pk-err" role="alert"><b>' + esc(e.text) + '</b>' +
        (e.auth ? '<button type="button" class="sbtn" data-pklogin>Accedi di nuovo</button>' : '<button type="button" class="sbtn" data-pkr>Riprova</button>') +
        (e.reason ? '<small class="pk-why">Motivo: ' + esc(e.reason) + '</small>' : '') + '</div>';
    }
    function pkRender() {
      if (!st.pk) return;
      const { side, el } = st.pk, list = el.querySelector('.pk-l'), chips = el.querySelector('.pk-ch');
      if (!st.list) {
        chips.innerHTML = '';
        list.innerHTML = st.listErr && !st.loading ? pkErr(st.listErr) : pkSpinner;
        return;
      }
      const banner = st.listErr ? (st.loading ? pkSpinner : pkErr(st.listErr)) : '';
      chips.innerHTML = QUICK.map(c => meta(c)).filter(Boolean).map(a => '<button type="button" class="pk-c' + (a.code === (side === 'f' ? st.f : st.t) ? ' on' : '') + '" data-pick="' + esc(a.code) + '">' + icon(a.code, 18) + esc(a.code) + '</button>').join('');
      const rows = searchAssets(side === 'f' ? fromOrder(st.list, bal) : toOrder(st.list), st.pk.q);
      if (!rows.length) { list.innerHTML = banner + '<div class="pk-e">Nessun asset trovato.</div>'; return; }
      let h = banner, grp = '';
      for (const a of rows) {
        const g = side === 'f' && bal(a.code) > 0 ? 'I tuoi asset' : a.available ? (side === 'f' ? 'Altri asset' : 'Asset disponibili') : 'Non disponibili';
        if (g !== grp) { grp = g; h += '<div class="pk-g">' + g + '</div>'; }
        h += pkRow(a, side);
      }
      list.innerHTML = h;
    }
    function choose(code) {
      const side = st.pk ? st.pk.side : 'f';
      closePicker();
      if (side === 'f') {
        if (code === st.f) return;
        if (code === st.t) st.t = st.f;
        st.f = code; st.a = '';
        const am = m.querySelector('#yeopAm'); if (am) am.value = '';
      } else {
        if (code === st.t) return;
        if (code === st.f) { st.f = st.t; st.a = ''; const am = m.querySelector('#yeopAm'); if (am) am.value = ''; }
        st.t = code;
      }
      st.q = null;
      changed();
    }

    async function confirm() {
      if (!canConfirm()) return;
      const a = amt(), s = sig(), from = st.f, to = st.t, q = st.q;
      // Stessa chiave per i tentativi ripetuti della stessa conversione: il server non la esegue due volte.
      if (!st.key || st.keySig !== s) { st.key = uuid(); st.keySig = s; }
      clearTimeout(deb); st.seq++;
      st.phase = 'busy'; st.msg = null; upd();
      const { data, error } = await rpc('ye_convert', { p_from: from, p_to: to, p_amount: a, p_key: st.key, p_expected_rate: q.rate });
      if (error) {
        st.phase = 'form';
        const ce = convertError(error);
        st.msg = ce;
        // Rifiuto esplicito del server: il prossimo invio è un nuovo tentativo con un nuovo preventivo.
        if (ce.kind !== 'other') { st.key = null; st.q = Object.assign({}, st.q, { sig: '' }); }
        upd();
        if (ce.kind === 'changed') fetchQuote();
        return;
      }
      const d = one(data) || {};
      st.key = null;
      try { await ctx.refresh(); } catch (e) { /* la ricevuta resta valida */ }
      if (w.isClosed()) return;
      st.rcp = { f: from, t: to, a, out: num(d.out) >= 0 ? num(d.out) : q.out, rate: num(d.rate) > 0 ? num(d.rate) : q.rate, fee: q.fee_pct, eur: q.eur_value, id: d.id, dup: d.duplicate === true };
      renderOk();
    }
    function renderOk() {
      st.phase = 'ok';
      const r = st.rcp, code = 'CV-' + shortRef(r.id);
      m.innerHTML = '<div class="ok">' + CHECK + '<h3 id="yeopCvT">Conversione completata</h3><p>' + esc(nf(r.a, dec(r.f))) + ' ' + esc(r.f) + ' → <b style="color:#fff">' + esc(nf(r.out, dec(r.t))) + ' ' + esc(r.t) + '</b></p>' +
        '<div class="rc"><div class="info"><div>Hai convertito<b>' + esc(nf(r.a, dec(r.f))) + ' ' + esc(r.f) + '</b></div><div>Hai ricevuto<b>' + esc(nf(r.out, dec(r.t))) + ' ' + esc(r.t) + '</b></div>' +
        '<div>Tasso applicato<b>1 ' + esc(r.f) + ' = ' + esc(fmtRate(r.rate, dec(r.t))) + ' ' + esc(r.t) + '</b></div>' +
        (r.eur != null ? '<div>Controvalore<b>≈ ' + esc(fmtEurAlt(r.eur)) + '</b></div>' : '') +
        '<div>Commissione<b>' + (r.fee ? esc(nf(r.fee, 2)) + '%' : 'Nessuna') + '</b></div>' +
        '<div>Nuovo saldo ' + esc(r.f) + '<b>' + esc(nf(bal(r.f), dec(r.f))) + '</b></div><div>Nuovo saldo ' + esc(r.t) + '<b>' + esc(nf(bal(r.t), dec(r.t))) + '</b></div>' +
        '<div>Codice operazione<b title="' + esc(r.id) + '">' + esc(code) + '</b></div></div></div>' +
        (r.dup ? '<div class="warn">Questa conversione era già stata registrata: nessun nuovo addebito.</div>' : '') +
        '<button type="button" class="btn" id="yeopAct">Vai ad Attività</button><button type="button" class="btn sec" id="yeopNew">Nuova conversione</button></div>';
      m.querySelector('#yeopAct').onclick = () => { w.close(); ctx.goActivity(); };
      m.querySelector('#yeopNew').onclick = () => {
        st.a = ''; st.q = null; st.qErr = null; st.msg = null; st.key = null;
        if (!(avail(st.f) > 0)) { const o = owned().filter(c => c !== st.t); if (o.length) st.f = o[0]; }
        if (st.t === st.f) st.t = st.f === 'EUR' ? 'BTC' : 'EUR';
        renderForm(); requote(0);
      };
      focusFirst(m, '#yeopAct');
    }

    const tick = setInterval(() => {
      if (st.phase !== 'form' || st.pending || document.hidden) return;
      st.left = Math.max(0, st.left - 1);
      if (st.left <= 0) { st.left = st.ttl; fetchQuote(); }
      const rg = m.querySelector('#yeopRg'), lf = m.querySelector('#yeopLf');
      if (rg) rg.innerHTML = ring();
      if (lf) lf.textContent = st.left + ' s';
    }, 1000);
    w.onClose(() => { clearInterval(tick); clearTimeout(deb); st.seq++; });
    renderForm();
    fetchQuote();
  }

  // ===== Preleva =====
  function openWithdraw(preset) {
    const w = modal('Preleva'), m = w.m;
    const st = { c: WITHDRAW_ASSETS.includes(preset) ? preset : 'EUR', a: '', d: '', ben: '', n: 0, phase: 'form', key: null, keySig: '', msg: '', settings: null, rcp: null };
    const settingsReady = rpc('ye_get_settings').then(r => { st.settings = r.error ? null : r.data; if (!w.isClosed() && st.phase === 'form') upd(); });
    const dc = () => WDEC[st.c] ?? 8;
    const withdrawOptions = () => {
      const all = [...new Set(WITHDRAW_ASSETS.concat((assetCache && assetCache.list || []).map(a => a.code)))];
      return all.map(k => {
        const a = assetMeta(k), supported = WITHDRAW_ASSETS.includes(k), disabled = !supported || (a && !a.available);
        const label = a && !a.available ? ' — Prezzo non disponibile' : supported ? '' : ' — Prelievo non configurato';
        return '<option value="' + esc(k) + '"' + (k === st.c ? ' selected' : '') + (disabled ? ' disabled' : '') + '>' + esc(k + label) + '</option>';
      }).join('');
    };
    const fee = () => withdrawRule(st.settings, 'fee', st.c);
    const min = () => withdrawRule(st.settings, 'min', st.c);
    const avail = () => Math.max(0, ctx.available(st.c));
    const net = () => NETWORKS[st.c][st.n];
    const amt = () => parseAmount(st.a);
    const aerr = () => {
      const a = amt();
      if (!a) return '';
      if (min() && a < min()) return 'Importo minimo: ' + nf(min(), dc()) + ' ' + st.c + '.';
      if (a + fee() > avail() + 1e-12) return 'Saldo insufficiente: disponibile ' + nf(avail(), dc()) + ' ' + st.c + (fee() ? ' (commissione inclusa).' : '.');
      return '';
    };
    const destOk = () => st.c === 'EUR' ? ibanOk(st.d) : addressOk(net()[0], st.d);
    const derr = () => st.d.trim() && !destOk() ? (st.c === 'EUR' ? 'IBAN non valido: controlla le cifre.' : 'Indirizzo non valido per la rete scelta.') : '';
    const benOk = () => st.c !== 'EUR' || st.ben.trim().length >= 2;
    const ready = () => amt() > 0 && !aerr() && st.d.trim() && !derr() && benOk();
    const shownDest = () => st.c === 'EUR' ? ibanGroups(st.d) : st.d.trim();
    const sig = () => [st.c, amt(), net()[0], st.c === 'EUR' ? normIban(st.d) : st.d.trim(), st.ben.trim()].join('|');

    function renderForm() {
      st.phase = 'form';
      const c = st.c, nets = NETWORKS[c];
      m.innerHTML = HEAD('yeopWdT', 'Preleva') +
        '<div class="box" id="yeopBa"><div class="tp"><span>Importo</span><span>Disponibile: <button id="yeopMx" type="button"></button></span></div><div class="rw"><input id="yeopAm" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Importo da prelevare"><label class="as">' + chip(c) + '<b>' + c + '</b> ▾<select id="yeopSc" aria-label="Valuta">' + withdrawOptions() + '</select></label></div><div class="pc">' + [25, 50, 75, 100].map(p => '<button type="button" data-p="' + p + '">' + (p === 100 ? 'Max' : p + '%') + '</button>').join('') + '</div></div><div class="er-t" role="alert" id="yeopE1"></div>' +
        (nets.length > 1 ? '<div class="fld"><label>Rete</label><div class="nets">' + nets.map((n, i) => '<button type="button" data-n="' + i + '" class="' + (i === st.n ? 'on' : '') + '" aria-pressed="' + (i === st.n) + '">' + esc(n[1]) + '</button>').join('') + '</div></div>' : '') +
        (c === 'EUR' ? '<div class="fld"><label for="yeopBn">Intestatario del conto</label><input class="in" id="yeopBn" autocomplete="name" maxlength="140" placeholder="Nome e cognome"></div>' : '') +
        '<div class="fld"><label for="yeopDs">' + (c === 'EUR' ? 'IBAN di destinazione' : 'Indirizzo di destinazione (' + esc(net()[1]) + ')') + '</label><input class="in" id="yeopDs" placeholder="' + (c === 'EUR' ? 'IT00 X000 0000 0000 0000 0000 000' : 'Incolla l\'indirizzo') + '" autocomplete="off" spellcheck="false"><div class="er-t" role="alert" id="yeopE2"></div></div>' +
        (c !== 'EUR' ? '<div class="warn">Invia solo sulla rete «' + esc(net()[1]) + '»: un indirizzo di una rete diversa può far perdere i fondi.</div>' : '') +
        '<div class="info"><div>Commissione<b id="yeopFe"></b></div><div>Riceverai<b id="yeopRx"></b></div></div><button type="button" class="btn" id="yeopRv">Continua</button>';
      const $ = id => m.querySelector('#' + id);
      $('yeopAm').value = st.a;
      $('yeopDs').value = st.d;
      if ($('yeopBn')) { if (!st.ben) st.ben = ctx.profileName() || ''; $('yeopBn').value = st.ben; $('yeopBn').oninput = e => { st.ben = e.target.value; upd(); }; }
      $('yeopAm').oninput = e => {
        const el = e.target, v = cleanAmountInput(el.value);
        if (v !== el.value) { const p = Math.max(0, el.selectionStart - (el.value.length - v.length)); el.value = v; el.setSelectionRange(p, p); }
        st.a = v; upd();
      };
      $('yeopDs').oninput = e => { st.d = e.target.value; upd(); };
      $('yeopSc').onchange = e => { st.c = e.target.value; st.a = ''; st.d = ''; st.n = 0; renderForm(); };
      const setAmount = v => { st.a = amountToInput(v, dc()); $('yeopAm').value = st.a; upd(); };
      $('yeopMx').onclick = () => setAmount(Math.max(0, avail() - fee()));
      m.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => setAmount(Math.max(0, (avail() - fee()) * Number(b.dataset.p) / 100)); });
      m.querySelectorAll('[data-n]').forEach(b => { b.onclick = () => { st.n = Number(b.dataset.n); st.d = ''; renderForm(); }; });
      $('yeopRv').onclick = () => { if (ready()) renderReview(); };
      upd();
      focusFirst(m, '#yeopAm');
    }
    function upd() {
      const $ = id => m.querySelector('#' + id);
      if (w.isClosed() || st.phase !== 'form' || !$('yeopAm')) return;
      const e1 = aerr(), e2 = derr(), a = amt(), c = st.c;
      $('yeopMx').textContent = nf(avail(), dc()) + ' ' + c;
      $('yeopBa').classList.toggle('er', !!e1);
      $('yeopE1').textContent = e1;
      $('yeopE2').textContent = e2;
      $('yeopDs').classList.toggle('bad', !!e2);
      $('yeopFe').textContent = fee() ? nf(fee(), dc()) + ' ' + c : 'Nessuna';
      $('yeopRx').textContent = a && !e1 ? nf(a, dc()) + ' ' + c : '—';
      $('yeopRv').disabled = !ready();
    }
    function renderReview(busy) {
      st.phase = busy ? 'busy' : 'review';
      const a = amt(), c = st.c, d = dc();
      m.innerHTML = '<div class="hd"><div><div class="cr">YoungExchange / Operazioni</div><h2 id="yeopWdT">Controlla e conferma</h2></div></div><div class="rv"><div><span>Importo</span><b>' + esc(nf(a, d)) + ' ' + c + '</b></div><div><span>Commissione</span><b>' + (fee() ? esc(nf(fee(), d)) + ' ' + c : 'Nessuna') + '</b></div><div><span>Totale addebitato</span><b>' + esc(nf(a + fee(), d)) + ' ' + c + '</b></div><div><span>Rete</span><b>' + esc(net()[1]) + '</b></div>' + (c === 'EUR' ? '<div><span>Intestatario</span><b>' + esc(st.ben.trim()) + '</b></div>' : '') + '<div><span>Destinazione</span><b>' + esc(shownDest()) + '</b></div><div><span>Saldo dopo il prelievo</span><b>' + esc(nf(avail() - a - fee(), d)) + ' ' + c + '</b></div></div><div class="warn">I prelievi non si possono annullare. Controlla bene la destinazione.</div><div class="er-t" role="alert" id="yeopEr">' + esc(st.msg) + '</div>' +
        '<button type="button" class="btn" id="yeopCf" style="margin-top:8px"' + (busy ? ' disabled data-busy' : '') + '>' + (busy ? '<span class="sp"></span>Elaborazione in corso…' : 'Conferma prelievo') + '</button><button type="button" class="btn sec" id="yeopBk"' + (busy ? ' disabled' : '') + '>Indietro</button>';
      m.querySelector('#yeopBk').onclick = () => { st.msg = ''; renderForm(); };
      m.querySelector('#yeopCf').onclick = confirm;
      if (!busy) focusFirst(m, '#yeopCf');
    }
    async function confirm() {
      if (st.phase !== 'review' || !ready()) return;
      const s = sig();
      if (!st.key || st.keySig !== s) { st.key = uuid(); st.keySig = s; }
      st.msg = '';
      renderReview(true);
      await settingsReady;
      const args = withdrawArgs({ currency: st.c, amount: amt(), key: st.key, network: net()[0], destination: st.d, beneficiary: st.ben });
      const { data, error } = await rpc('ye_withdraw', args);
      if (error) { if (w.isClosed()) return; st.msg = errorMessage(error); renderReview(false); return; }
      const d = one(data) || {};
      st.key = null;
      await ctx.refresh();
      if (w.isClosed()) return;
      const status = String(d.status || (withdrawMode(st.settings) === 'confirm' ? 'pending' : 'completed')).toLowerCase();
      st.rcp = { c: st.c, a: amt(), dest: shownDest(), id: d.id ?? d.request_id ?? (typeof data === 'string' || typeof data === 'number' ? data : ''), pending: ['pending', 'requested', 'submitted', 'in_review', 'approved'].includes(status), status };
      renderOk();
    }
    function renderOk() {
      st.phase = 'ok';
      const r = st.rcp, d = WDEC[r.c];
      const badge = r.pending ? '<span class="badge wr">In attesa</span>' : '<span class="badge">' + esc(({ completed: 'Completato', posted: 'Completato', registered: 'Registrato' })[r.status] || 'Completato') + '</span>';
      m.innerHTML = '<div class="ok">' + CHECK + '<h3 id="yeopWdT">' + (r.pending ? 'In attesa di conferma' : 'Prelievo registrato') + '</h3><p>' + esc(nf(r.a, d)) + ' ' + r.c + ' ' + badge + '</p><div class="rv"><div><span>Destinazione</span><b>' + esc(r.dest) + '</b></div>' +
        (r.pending ? '<div><span>Saldo disponibile ' + r.c + '</span><b>' + esc(nf(ctx.available(r.c), d)) + '</b></div><div><span>Importo riservato</span><b>' + esc(nf(ctx.locked(r.c), d)) + ' ' + r.c + '</b></div>' : '<div><span>Nuovo saldo ' + r.c + '</span><b>' + esc(nf(ctx.balance(r.c), d)) + '</b></div>') +
        '<div><span>Riferimento</span><b>PR-' + esc(shortRef(r.id)) + '</b></div></div><button type="button" class="btn" id="yeopAct">Vai ad Attività</button><button type="button" class="btn sec" id="yeopNew">Nuovo prelievo</button></div>';
      m.querySelector('#yeopAct').onclick = () => { w.close(); ctx.goActivity(); };
      m.querySelector('#yeopNew').onclick = () => { Object.assign(st, { a: '', d: '', n: 0, msg: '' }); renderForm(); };
      focusFirst(m, '#yeopAct');
    }
    renderForm();
  }

  // ===== Deposita =====
  function openDeposit(preset) {
    if (depositView) depositView.close();
    const w = modal('Deposita'), m = w.m;
    const list = (ctx.depositAssets && ctx.depositAssets()) || DEPOSIT_ASSETS;
    const view = { asset: null, waiting: null, seq: 0, close: w.close, isClosed: w.isClosed };
    depositView = view;
    w.onClose(() => { view.seq++; if (depositView === view) depositView = null; });
    const head = a => '<div class="cr">YoungExchange / Operazioni</div><div class="hd" style="margin:0"><h2 id="yeopDpT" style="margin:2px 0 12px;font-size:21px">' + esc(a ? 'Deposita ' + a : 'Deposita') + '</h2><button type="button" class="x" data-x aria-label="Chiudi">×</button></div>';

    function renderPick() {
      view.asset = null; view.waiting = null;
      m.innerHTML = head(null) + '<p class="mut" style="margin:0 0 14px">Scegli cosa vuoi depositare.</p><div class="dgrid">' + list.map(k => '<button type="button" class="ab" data-a="' + esc(k) + '">' + chip(k) + '<span><b>' + esc(k) + '</b><small>' + esc(assetName(k)) + '</small></span></button>').join('') + '</div>';
      m.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => request(b.dataset.a); });
      focusFirst(m, '[data-a]');
    }
    function renderWait(a) {
      view.waiting = a;
      m.innerHTML = head(a) + '<div class="ld fade"><div class="big" role="status" aria-label="Caricamento"></div><h3>I tuoi dati sono in caricamento…</h3><p>Stiamo preparando le coordinate per il tuo deposito.<br>Di solito richiede pochi minuti.</p></div><div style="text-align:center"><button type="button" class="sbtn" id="yeopCx">Chiudi: ti avvisiamo quando sono pronte</button><br><button type="button" class="lnk" id="yeopAn">Annulla richiesta</button></div>';
      m.querySelector('#yeopCx').onclick = w.close;
      m.querySelector('#yeopAn').onclick = async e => {
        const b = e.currentTarget; b.disabled = true;
        const { error } = await rpc('ye_cancel_deposit_request', { p_asset: a });
        if (w.isClosed()) return;
        if (error) { b.disabled = false; ctx.toast('Annullamento non riuscito: ' + errorMessage(error)); return; }
        ctx.toast('Richiesta di deposito ' + a + ' annullata.');
        renderPick();
      };
    }
    function renderError(a, msg, retry) {
      view.waiting = null;
      m.innerHTML = head(a) + '<div class="ld fade"><h3>Dati non disponibili</h3><p>' + esc(msg) + '</p></div><button type="button" class="btn pri" id="yeopRt">Riprova</button><div style="text-align:center"><button type="button" class="lnk" id="yeopBk">Indietro</button></div>';
      m.querySelector('#yeopRt').onclick = retry;
      m.querySelector('#yeopBk').onclick = renderPick;
    }
    function renderData(a, data) {
      view.waiting = null;
      const options = depositOptions(a, data);
      if (!options.length) { renderWait(a); return; }
      let idx = 0;
      const draw = () => {
        const d = options[idx], rows = depositRows(a, d), isE = a === 'EUR';
        m.innerHTML = head(a) + '<div class="fade">' +
          (options.length > 1 ? '<div class="nets" style="margin:0 0 10px" role="group" aria-label="Rete">' + options.map((o, i) => '<button type="button" data-i="' + i + '" class="' + (i === idx ? 'on' : '') + '" aria-pressed="' + (i === idx) + '">' + esc(netLabel(o.network)) + '</button>').join('') + '</div>' : '') +
          '<div class="dt">' + rows.map((r, i) => '<div><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b><button type="button" class="sbtn" data-c="' + i + '">Copia</button></div>').join('') + '</div>' +
          (isE ? '<div class="warn">Effettua il bonifico solo da conti a te intestati e indica la causale.</div>' : '<div class="warn">Invia solo ' + esc(a) + ' sulla rete «' + esc(netLabel(d.network)) + '». Un invio sulla rete sbagliata può far perdere i fondi.</div>') +
          '<button type="button" class="btn" id="yeopOk" style="margin-top:12px">Fatto</button></div>';
        m.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => copyText(b, rows[Number(b.dataset.c)][2]); });
        m.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => { idx = Number(b.dataset.i); draw(); }; });
        m.querySelector('#yeopOk').onclick = renderPick;
      };
      draw();
    }
    async function request(a) {
      const my = ++view.seq;
      view.asset = a;
      renderWait(a);
      const { data, error } = await rpc('ye_request_deposit', { p_asset: a });
      if (my !== view.seq || w.isClosed()) return;
      if (error) { renderError(a, errorMessage(error), () => request(a)); return; }
      const r = normDeposit(data);
      if (r.state === 'ready') renderData(a, r.data); else if (view.waiting !== a) renderWait(a);
    }
    // Chiamata dal canale Realtime quando l'amministratore assegna i dati.
    view.refresh = async a => {
      const my = ++view.seq;
      const { data, error } = await rpc('ye_my_deposit_details', { p_asset: a });
      if (my !== view.seq || w.isClosed() || view.waiting !== a) return;
      if (error) { renderError(a, errorMessage(error), () => request(a)); return; }
      const r = normDeposit(data);
      if (r.state === 'ready') renderData(a, r.data);
    };
    if (list.includes(preset)) request(preset); else renderPick();
  }

  function onDepositReady(row) {
    const asset = row && row.asset ? String(row.asset).toUpperCase() : null;
    if (depositView && !depositView.isClosed() && depositView.waiting && (!asset || asset === depositView.waiting)) {
      depositView.refresh(depositView.waiting);
      return;
    }
    if (ctx) ctx.toast('I dati per il tuo deposito' + (asset ? ' ' + asset : '') + ' sono pronti: apri Deposita per vederli.');
  }
  function startClientRealtime(uid) {
    stopClientRealtime();
    if (!ctx || !ctx.sb || !uid || typeof ctx.sb.channel !== 'function') return;
    clientChannel = ctx.sb.channel('dep')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ye_deposit_requests', filter: 'user_id=eq.' + uid }, payload => {
        const r = payload && payload.new;
        if (r && String(r.status || '').toLowerCase() === 'ready') onDepositReady(r);
      })
      .subscribe();
  }
  function stopClientRealtime() {
    if (clientChannel && ctx && ctx.sb) { try { ctx.sb.removeChannel(clientChannel); } catch (e) { /* già chiuso */ } }
    clientChannel = null;
    if (depositView) depositView.close();
  }

  return Object.assign({}, pure, {
    init(c) { ctx = c; },
    listAssets, openConvert, openWithdraw, openDeposit, startClientRealtime, stopClientRealtime
  });
});
