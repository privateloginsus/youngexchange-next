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
  const nf = (v, d) => Number(v || 0).toLocaleString('it-IT', { minimumFractionDigits: d === 2 ? 2 : 0, maximumFractionDigits: d });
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
    return m.replace(/^[a-z_]+:\s*/i, '').trim() || 'Operazione non riuscita.';
  }
  const isPriceChanged = e => /prezzo[\s\S]{0,20}cambiat/i.test(errorMessage(e));

  function normQuote(d) {
    const o = one(d);
    if (!o || typeof o !== 'object') return null;
    const rate = num(o.rate), out = num(o.out), fee = num(o.fee_pct), ttl = Math.round(num(o.ttl));
    if (!(rate > 0) || !(out >= 0)) return null;
    return { rate, out, fee_pct: fee > 0 ? fee : 0, ttl: ttl >= 3 && ttl <= 300 ? ttl : DEFAULT_TTL };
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

  const pure = { CONVERT_ASSETS, WITHDRAW_ASSETS, DEPOSIT_ASSETS, NETWORKS, parseAmount, cleanAmountInput, amountToInput, normIban, ibanGroups, ibanOk, addressOk, errorMessage, isPriceChanged, normQuote, withdrawMode, withdrawRule, withdrawArgs, normDeposit, depositOptions, depositRows, shortRef, netLabel, uuid };
  if (!root.document) return pure;

  // ---------- Interfaccia (browser) ----------
  // ctx = {sb, uid(), balance(sym), available(sym), locked(sym), refresh(), toast(msg), goActivity(), profileName(), depositAssets()}
  let ctx = null, depositView = null, clientChannel = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const chip = s => '<i style="background:' + (META[s] ? META[s][1] : '#1c8f66') + '">' + esc(s.slice(0, 3)) + '</i>';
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
    const onKey = e => { if (e.key === 'Escape' && !m.querySelector('[data-busy]')) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', e => { if (e.target === ov && !m.querySelector('[data-busy]')) close(); });
    m.addEventListener('click', e => { if (e.target.closest('[data-x]')) close(); });
    document.body.append(ov);
    return { m, close, isClosed: () => closed, onClose: fn => hooks.push(fn) };
  }
  const focusFirst = (m, sel) => { const el = m.querySelector(sel || 'input:not([readonly]),button'); if (el) setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) { /* focus facoltativo */ } }, 30); };
  async function copyText(btn, text) {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copiato ✓'; setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copia'; }, 1400); }
    catch (e) { ctx.toast('Copia non riuscita: copia il dato manualmente.'); }
  }

  // ===== Converti =====
  function openConvert(preset) {
    const w = modal('Converti'), m = w.m, avail = s => Math.max(0, ctx.available(s));
    const fromList = () => { const l = CONVERT_ASSETS.filter(s => avail(s) > 0); return l.length ? l : CONVERT_ASSETS.slice(); };
    let f = CONVERT_ASSETS.includes(preset) && avail(preset) > 0 ? preset : (avail('BTC') > 0 ? 'BTC' : fromList()[0]);
    const st = { f, t: f === 'EUR' ? 'BTC' : 'EUR', a: '', ttl: DEFAULT_TTL, left: DEFAULT_TTL, phase: 'form', q: null, qErr: '', seq: 0, msg: '', key: null, keySig: '', rcp: null };
    let deb = null;
    const amt = () => parseAmount(st.a);
    const sig = () => st.f + '|' + st.t + '|' + amt();
    const pair = () => st.f + '|' + st.t;
    const localErr = () => { const a = amt(); if (!a) return ''; if (a > avail(st.f) + 1e-12) return 'Saldo insufficiente: disponibile ' + nf(avail(st.f), decOf(st.f)) + ' ' + st.f + '.'; return ''; };
    const quoteOk = () => st.q && st.q.sig === sig();
    const canConfirm = () => st.phase === 'form' && amt() > 0 && !localErr() && !st.qErr && quoteOk();

    async function fetchQuote() {
      const my = ++st.seq, a = amt(), p = pair(), s = sig();
      if (a && localErr()) { st.qErr = ''; upd(); return; }
      const probe = a || avail(st.f) || 1;
      const { data, error } = await rpc('ye_convert_quote', { p_from: st.f, p_to: st.t, p_amount: probe });
      if (my !== st.seq || w.isClosed()) return;
      const q = error ? null : normQuote(data);
      if (q) {
        st.q = { ...q, pair: p, sig: a ? s : '' };
        st.qErr = '';
        st.ttl = q.ttl;
        st.left = q.ttl;
      } else {
        if (!st.q || st.q.pair !== p) st.q = null;
        else st.q = { ...st.q, sig: '' };
        st.qErr = a ? (error ? errorMessage(error) : 'Preventivo non disponibile. Riprova tra poco.') : '';
      }
      upd();
    }
    const requote = (delay) => { clearTimeout(deb); st.left = st.ttl; deb = setTimeout(fetchQuote, delay); };

    function ring() {
      const c = 2 * Math.PI * 7, p = Math.max(0, Math.min(1, st.left / (st.ttl || DEFAULT_TTL)));
      return '<svg class="ring" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" stroke="rgba(70,255,170,.2)"/><circle cx="9" cy="9" r="7" stroke="#19e68c" stroke-dasharray="' + c + '" stroke-dashoffset="' + (c * (1 - p)) + '"/></svg>';
    }
    const opts = (sel, list) => list.map(k => '<option' + (k === sel ? ' selected' : '') + '>' + k + '</option>').join('');
    const pick = (id, sym, list, label) => chip(sym) + '<b>' + sym + '</b> ▾<select id="' + id + '" aria-label="' + label + '">' + opts(sym, list) + '</select>';

    function renderForm() {
      st.phase = 'form';
      m.innerHTML = HEAD('yeopCvT', 'Converti') +
        '<div class="box" id="yeopBf"><div class="tp"><span>Da</span><span>Disponibile: <button id="yeopMx" type="button"></button></span></div><div class="rw"><input id="yeopAm" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Importo da convertire"><label class="as" id="yeopCf"></label></div><div class="pc">' + [25, 50, 75, 100].map(p => '<button type="button" data-p="' + p + '">' + (p === 100 ? 'Max' : p + '%') + '</button>').join('') + '</div></div>' +
        '<div class="sw"><button id="yeopSp" type="button" aria-label="Inverti">⇅</button></div>' +
        '<div class="box"><div class="tp"><span>A (stimato)</span><span id="yeopBt"></span></div><div class="rw"><input id="yeopOut" readonly placeholder="0" aria-label="Importo stimato" tabindex="-1"><label class="as" id="yeopCt"></label></div></div>' +
        '<div class="er-t" role="alert" id="yeopEr"></div>' +
        '<div class="info"><div>Prezzo<b id="yeopPr">—</b></div><div>Commissione<b id="yeopFe">—</b></div><div>Prezzo valido per<span class="cd"><span id="yeopRg"></span><b id="yeopLf"></b></span></div></div>' +
        '<button type="button" class="btn" id="yeopGo">Converti ora</button><div class="pill">Il saldo si aggiorna subito. Il prezzo è quello di mercato al momento della conferma.</div>';
      const am = m.querySelector('#yeopAm');
      am.value = st.a;
      am.oninput = () => {
        const v = cleanAmountInput(am.value);
        if (v !== am.value) { const p = Math.max(0, am.selectionStart - (am.value.length - v.length)); am.value = v; am.setSelectionRange(p, p); }
        st.a = v; st.msg = '';
        upd(); requote(350);
      };
      const setAmount = v => { st.a = amountToInput(v, decOf(st.f)); am.value = st.a; st.msg = ''; upd(); requote(0); };
      m.querySelector('#yeopMx').onclick = () => setAmount(avail(st.f));
      m.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => setAmount(avail(st.f) * Number(b.dataset.p) / 100); });
      m.querySelector('#yeopSp').onclick = () => {
        if (!(avail(st.t) > 0)) return;
        const x = st.f; st.f = st.t; st.t = x; st.a = ''; am.value = ''; st.q = null; st.qErr = ''; st.msg = '';
        upd(true); requote(0);
      };
      m.querySelector('#yeopGo').onclick = confirm;
      upd(true);
      focusFirst(m, '#yeopAm');
    }
    function bindSelects() {
      const sf = m.querySelector('#yeopSf'), stt = m.querySelector('#yeopSt');
      if (sf) sf.onchange = () => { st.f = sf.value; if (st.t === st.f) st.t = st.f === 'EUR' ? 'BTC' : 'EUR'; st.a = ''; m.querySelector('#yeopAm').value = ''; st.q = null; st.qErr = ''; st.msg = ''; upd(true); requote(0); };
      if (stt) stt.onchange = () => { st.t = stt.value; if (st.t === st.f) st.f = st.t === 'EUR' ? 'BTC' : 'EUR'; st.q = null; st.qErr = ''; st.msg = ''; upd(true); requote(0); };
    }
    function upd(rebuildPickers) {
      if (w.isClosed() || st.phase === 'ok') return;
      const $ = id => m.querySelector('#' + id);
      if (!$('yeopAm')) return;
      const busy = st.phase === 'busy';
      if (rebuildPickers) {
        $('yeopCf').innerHTML = pick('yeopSf', st.f, fromList().includes(st.f) ? fromList() : [st.f, ...fromList()], 'Valuta da convertire');
        $('yeopCt').innerHTML = pick('yeopSt', st.t, CONVERT_ASSETS, 'Asset desiderato');
        bindSelects();
      }
      $('yeopMx').textContent = nf(avail(st.f), decOf(st.f)) + ' ' + st.f;
      $('yeopBt').textContent = 'Saldo: ' + nf(ctx.balance(st.t), decOf(st.t)) + ' ' + st.t;
      const e = localErr() || st.qErr;
      $('yeopBf').classList.toggle('er', !!e);
      $('yeopEr').textContent = e || st.msg;
      $('yeopOut').value = !e && quoteOk() ? nf(st.q.out, decOf(st.t)) : '';
      const q = st.q && st.q.pair === pair() ? st.q : null;
      $('yeopPr').textContent = q ? '1 ' + st.f + ' = ' + nf(q.rate, decOf(st.t)) + ' ' + st.t : '—';
      $('yeopFe').textContent = q ? (q.fee_pct ? nf(q.fee_pct, 2) + '%' : 'Nessuna') : '—';
      $('yeopRg').innerHTML = ring();
      $('yeopLf').textContent = st.left + ' s';
      $('yeopAm').disabled = busy;
      m.querySelectorAll('.pc button,#yeopSp,#yeopMx,#yeopSf,#yeopSt').forEach(b => { b.disabled = busy; });
      const go = $('yeopGo');
      go.disabled = busy || !canConfirm();
      if (busy) go.setAttribute('data-busy', ''); else go.removeAttribute('data-busy');
      go.innerHTML = busy ? '<span class="sp"></span>Conversione in corso…' : 'Converti ora';
    }

    async function confirm() {
      if (!canConfirm()) return;
      const a = amt(), s = sig(), from = st.f, to = st.t, q = st.q;
      // Stessa chiave per i tentativi ripetuti della stessa conversione: il server non la esegue due volte.
      if (!st.key || st.keySig !== s) { st.key = uuid(); st.keySig = s; }
      st.phase = 'busy'; st.msg = ''; upd();
      const { data, error } = await rpc('ye_convert', { p_from: from, p_to: to, p_amount: a, p_key: st.key, p_expected_rate: q.rate });
      if (error) {
        if (w.isClosed()) return;
        st.phase = 'form';
        if (isPriceChanged(error)) { st.msg = errorMessage(error); st.q = null; upd(); await fetchQuote(); if (!st.qErr) { st.msg = errorMessage(error) + ' Controlla il nuovo preventivo e conferma.'; upd(); } }
        else { st.msg = errorMessage(error) + ' Puoi riprovare.'; upd(); }
        return;
      }
      const d = one(data) || {};
      st.key = null;
      await ctx.refresh();
      if (w.isClosed()) return;
      st.rcp = { f: from, t: to, a, out: num(d.out) >= 0 ? num(d.out) : q.out, rate: num(d.rate) > 0 ? num(d.rate) : q.rate, fee: q.fee_pct, id: d.id };
      renderOk();
    }
    function renderOk() {
      st.phase = 'ok';
      const r = st.rcp;
      m.innerHTML = '<div class="ok">' + CHECK + '<h3 id="yeopCvT">Conversione completata</h3><p>' + esc(nf(r.a, decOf(r.f))) + ' ' + r.f + ' → <b style="color:#fff">' + esc(nf(r.out, decOf(r.t))) + ' ' + r.t + '</b></p><div class="rc"><div class="info"><div>Prezzo applicato<b>1 ' + r.f + ' = ' + esc(nf(r.rate, decOf(r.t))) + ' ' + r.t + '</b></div><div>Commissione<b>' + (r.fee ? esc(nf(r.fee, 2)) + '%' : 'Nessuna') + '</b></div><div>Nuovo saldo ' + r.f + '<b>' + esc(nf(ctx.balance(r.f), decOf(r.f))) + '</b></div><div>Nuovo saldo ' + r.t + '<b>' + esc(nf(ctx.balance(r.t), decOf(r.t))) + '</b></div><div>Riferimento<b>CV-' + esc(shortRef(r.id)) + '</b></div></div></div><button type="button" class="btn" id="yeopAct">Vai ad Attività</button><button type="button" class="btn sec" id="yeopNew">Nuova conversione</button></div>';
      m.querySelector('#yeopAct').onclick = () => { w.close(); ctx.goActivity(); };
      m.querySelector('#yeopNew').onclick = () => { st.a = ''; st.q = null; st.qErr = ''; st.msg = ''; if (!(avail(st.f) > 0)) st.f = fromList()[0]; if (st.t === st.f) st.t = st.f === 'EUR' ? 'BTC' : 'EUR'; renderForm(); requote(0); };
      focusFirst(m, '#yeopAct');
    }

    const tick = setInterval(() => {
      if (st.phase !== 'form' || document.hidden) return;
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
    const dc = () => WDEC[st.c];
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
        '<div class="box" id="yeopBa"><div class="tp"><span>Importo</span><span>Disponibile: <button id="yeopMx" type="button"></button></span></div><div class="rw"><input id="yeopAm" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Importo da prelevare"><label class="as">' + chip(c) + '<b>' + c + '</b> ▾<select id="yeopSc" aria-label="Valuta">' + WITHDRAW_ASSETS.map(k => '<option' + (k === c ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></label></div><div class="pc">' + [25, 50, 75, 100].map(p => '<button type="button" data-p="' + p + '">' + (p === 100 ? 'Max' : p + '%') + '</button>').join('') + '</div></div><div class="er-t" role="alert" id="yeopE1"></div>' +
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
      m.innerHTML = head(null) + '<p class="mut" style="margin:0 0 14px">Scegli cosa vuoi depositare.</p><div class="dgrid">' + list.map(k => '<button type="button" class="ab" data-a="' + esc(k) + '">' + chip(k) + '<span><b>' + esc(k) + '</b><small>' + esc(META[k] ? META[k][0] : k) + '</small></span></button>').join('') + '</div>';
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
    openConvert, openWithdraw, openDeposit, startClientRealtime, stopClientRealtime
  });
});
