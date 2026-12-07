// Pagina Portafoglio (grafica: anteprima-portafoglio.html).
// Solo dati reali: saldi (wallets), movimenti (ledger_entries), richieste (operation_requests),
// prezzi dal feed mercati di app.js e storico prezzi Kraken OHLC. Nessun valore simulato.
// Le funzioni pure sono testate in tests/ye-portafoglio.test.js.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEWallet = api;
})(globalThis, function (root) {
  'use strict';

  // ---------- Dati statici e funzioni pure ----------
  const DAY = 864e5;
  // Periodi accettati da ye_my_portfolio_history (p_range).
  const PERIODS = ['1G', '1S', '1M', '1A'];
  const SNAPSHOT_MS = 5 * 60000, HISTORY_TTL = 60000;
  const BASE = ['EUR', 'BTC', 'ETH', 'USDT'];
  const OUTFLOW = /withdraw|swap|convert|sell|buy|transfer|debit|fee/i;
  const EPS = 1e-7;

  const nf = (n, d = 2, max) => Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: max == null ? d : max, useGrouping: 'always' });

  // Variazione 24h come nel resto del sito: prezzo attuale contro prezzo di 24 ore fa.
  function pct24(qt) {
    if (!qt) return null;
    const p = Number(qt.current_price), b = Number(qt.yeBaseline24h);
    if (p > 0 && b > 0) return (p / b - 1) * 100;
    if (qt.price_change_percentage_24h == null) return null;
    const c = Number(qt.price_change_percentage_24h);
    return Number.isFinite(c) ? c : null;
  }

  // holdings: [{c, qty, price (1 per EUR, null se assente), pct}]
  // total null se manca il prezzo di un asset con saldo; prev null se manca una variazione 24h.
  function totals(holdings) {
    let total = 0, prev = 0, priced = true, changeOk = true;
    for (const h of holdings) {
      if (!(h.qty > 0)) continue;
      if (!(h.price > 0)) { priced = false; continue; }
      const v = h.qty * h.price;
      total += v;
      if (h.c === 'EUR') { prev += v; continue; }
      if (h.pct == null || !Number.isFinite(h.pct) || h.pct <= -100) { changeOk = false; continue; }
      prev += v / (1 + h.pct / 100);
    }
    return { total: priced ? total : null, prev: priced && changeOk && prev > 0 ? prev : null };
  }

  // Coerenza del registro con i saldi attuali (ricostruzione a ritroso): serve a sapere se gli
  // importi dei movimenti hanno già il segno. ok:false se portafoglio sconosciuto, uscite senza
  // segno o saldo storico negativo.
  function ledgerHistory(wallets, entries) {
    const cur = new Map((wallets || []).map(w => [w.id, w.currency]));
    const now = {};
    for (const w of wallets || []) now[w.currency] = (now[w.currency] || 0) + Number(w.balance || 0);
    const events = [];
    let neg = false, out = false;
    for (const e of entries || []) {
      const c = cur.get(e.wallet_id), a = Number(e.amount), t = Date.parse(e.created_at);
      if (!c || !Number.isFinite(a) || !Number.isFinite(t)) return { ok: false };
      if (a < 0) neg = true;
      if (OUTFLOW.test(String(e.operation_type || ''))) out = true;
      events.push({ c, a, t });
    }
    if (out && !neg) return { ok: false };
    events.sort((x, y) => y.t - x.t);
    const b = { ...now };
    for (const e of events) {
      b[e.c] = (b[e.c] || 0) - e.a;
      if (b[e.c] < -EPS * Math.max(1, Math.abs(e.a))) return { ok: false };
    }
    return { ok: true, now, events };
  }
  // Risposta di ye_my_portfolio_history → [{t (ms), v (€)}] in ordine di tempo, solo punti validi.
  function normHistory(d) {
    let a = d;
    if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = null; } }
    if (!Array.isArray(a)) return [];
    const out = [];
    for (const r of a) {
      if (!r || r.total_eur == null || r.total_eur === '') continue;
      const t = typeof r.t === 'number' ? (r.t < 1e12 ? r.t * 1000 : r.t) : Date.parse(r.t), v = Number(r.total_eur);
      if (Number.isFinite(t) && Number.isFinite(v)) out.push({ t, v });
    }
    out.sort((x, y) => x.t - y.t);
    return out.filter((q, i) => i === 0 || q.t !== out[i - 1].t);
  }
  // Il punto finale è il patrimonio attuale mostrato in alto (sostituisce eventuali punti non anteriori a "now").
  function withLive(pts, total, now) {
    if (total == null || !Number.isFinite(total)) return pts.slice();
    const out = pts.filter(q => q.t < now);
    out.push({ t: now, v: total });
    return out;
  }
  // Prezzi in euro dal feed per ye_snapshot_my_portfolio; null se nessun prezzo è disponibile.
  function snapshotPrices(holdings) {
    const o = {};
    for (const h of holdings) if (h.c !== 'EUR' && h.price > 0) o[h.c] = h.price;
    return Object.keys(o).length ? o : null;
  }
  // Indice del punto più vicino in orizzontale (xs crescenti).
  function nearestIndex(xs, x) {
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
    return best;
  }

  function topMovers(list, n = 4) {
    return list.filter(x => x && Number.isFinite(x.pct))
      .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || String(a.sym).localeCompare(String(b.sym)))
      .slice(0, n);
  }

  const kindOf = t => {
    t = String(t || '').toLowerCase();
    return /deposit|credit/.test(t) ? 'deposit' : /withdraw|debit/.test(t) ? 'withdraw' : /swap|convert|buy|sell/.test(t) ? 'swap' : /transfer/.test(t) ? 'transfer' : 'other';
  };
  // Ultime n operazioni: richieste + movimenti del registro (senza i movimenti legati a una richiesta già elencata).
  function recentActivity(ops, ledger, walletCur, n = 5) {
    const ids = new Set((ops || []).map(o => String(o.id)));
    const rows = [
      ...(ops || []).map(o => ({ src: 'op', type: o.operation_type, currency: o.currency || '', amount: Number(o.amount), status: o.status, at: o.created_at })),
      ...(ledger || []).filter(e => !(e.reference_id != null && ids.has(String(e.reference_id))))
        .map(e => ({ src: 'ledger', type: e.operation_type, currency: walletCur.get(e.wallet_id) || '', amount: Number(e.amount), at: e.created_at }))
    ];
    return rows.filter(r => Number.isFinite(Date.parse(r.at)) && Number.isFinite(r.amount))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, n);
  }
  // Importo con segno: i movimenti del registro sono già con segno se lo storico è coerente;
  // altrimenti il segno si deduce dal tipo (null = senza segno).
  function signedAmount(r, ledgerSigned) {
    if (r.src === 'ledger' && ledgerSigned) return r.amount;
    const k = kindOf(r.type), a = Math.abs(r.amount);
    return k === 'deposit' ? a : k === 'withdraw' ? -a : null;
  }

  // QR bonifico SEPA (standard EPC069-12); senza intestatario si usa il solo IBAN.
  function epcPayload(d) {
    const iban = String(d && d.iban || '').replace(/\s+/g, '').toUpperCase();
    if (!iban) return '';
    const name = String(d.holder || '').trim().slice(0, 70);
    if (!name) return iban;
    const lines = ['BCD', '002', '1', 'SCT', String(d.bic || '').trim(), name, iban];
    const ref = String(d.reference || '').trim().slice(0, 140);
    if (ref) lines.push('', '', '', ref);
    return lines.join('\n');
  }

  function shares(items) {
    const parts = items.filter(x => x.v > 0), tot = parts.reduce((s, x) => s + x.v, 0);
    return tot > 0 ? parts.map(x => ({ c: x.c, share: x.v / tot * 100 })) : [];
  }
  // Coordinate SVG di una linea in un riquadro w×h (margine verticale pad).
  function linePoints(pts, w, h, pad) {
    const vs = pts.map(p => p.v), mn = Math.min(...vs), mx = Math.max(...vs), span = mx - mn;
    const flat = !(span > Math.max(Math.abs(mx), 1) * 1e-9);
    const t0 = pts[0].t, tw = (pts[pts.length - 1].t - t0) || 1;
    return pts.map(p => [(p.t - t0) / tw * w, flat ? h / 2 : h - pad - (p.v - mn) / span * (h - 2 * pad)]);
  }

  const pure = { PERIODS, BASE, pct24, totals, ledgerHistory, normHistory, withLive, snapshotPrices, nearestIndex, topMovers, kindOf, recentActivity, signedAmount, epcPayload, shares, linePoints };
  if (!root.document) return pure;

  // ---------- Interfaccia (browser) ----------
  // ctx = {sb, uid(), wallets(), assets, quote(a), reloadWallets(), openOp(type,cur), typeLabel(t), status(s), date(v),
  //        coinIcon(a,size), createdAt(), depositAssets(), toast(msg)}
  let ctx = null, st = null, chSeq = 0;
  const pxCache = new Map();
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => '€ ' + nf(n);
  const eurPrice = v => '€ ' + nf(v, 2, v < 1 ? 4 : 2);
  const sk = (w, h) => '<span class="ywp-sk" style="width:' + w + ';height:' + h + '"></span>';
  const pctHtml = v => v == null ? '' : '<span class="' + (v >= 0 ? 'up' : 'dn') + '">' + (v >= 0 ? '▲ +' : '▼ ') + nf(v) + '%</span>';
  const ops = () => root.YEOps || null;
  const EUR_COLOR = '#2a9d6f';
  const SKEL_MS = 20000;

  function html() {
    const th = ['ASSET', 'PREZZO', 'QUANTITÀ', 'VALORE', 'QUOTA', '7G', ''].map(x => '<th>' + x + '</th>').join('');
    return '<div class="ywp" id="ywp">' +
      '<div class="ywp-grid"><div class="ywp-col">' +
      '<section class="ywp-card"><div class="ywp-top"><div><div class="ywp-lbl">Patrimonio totale stimato</div><div class="ywp-tot ywp-num" id="ywpTot" aria-live="polite">' + sk('210px', '40px') + '</div><span class="ywp-chg" id="ywpChg" hidden></span></div>' +
      '<div class="ywp-tabs" id="ywpTabs" role="group">' + PERIODS.map(k => '<button type="button" data-p="' + k + '">' + k + '</button>').join('') + '</div></div>' +
      '<div class="ywp-chartw" id="ywpChartW"><svg id="ywpChart" viewBox="0 0 600 190" preserveAspectRatio="none" aria-hidden="true"></svg><span class="ywp-cur" id="ywpCur" hidden></span><span class="ywp-pt" id="ywpPt" hidden></span><div class="ywp-tip ywp-num" id="ywpTip" hidden></div><div class="ywp-chartmsg" id="ywpChartMsg"></div></div>' +
      '<div class="ywp-acts"><button type="button" class="ywp-btn pr" data-action="deposit">Deposita</button><button type="button" class="ywp-btn" data-action="withdraw">Preleva</button><button type="button" class="ywp-btn" data-action="swap">Converti</button><button type="button" class="ywp-btn" data-action="transfer">Trasferisci</button></div></section>' +
      '<section class="ywp-card"><h3>I tuoi asset</h3><div class="ywp-tw"><table class="ywp-t"><thead><tr>' + th + '</tr></thead><tbody id="ywpRows"></tbody></table></div><div class="ywp-note">Prezzi di mercato indicativi.</div></section>' +
      '</div><div class="ywp-col">' +
      '<section class="ywp-card"><h3>Composizione</h3><div class="ywp-donutw" id="ywpDonut"></div></section>' +
      '<section class="ywp-card"><h3>Coordinate di deposito</h3><div class="ywp-dep"><div class="ywp-sel" id="ywpSel" role="group"></div><div class="ywp-box" id="ywpBox" hidden></div></div></section>' +
      '<section class="ywp-card"><div class="ywp-h"><h3>Attività recenti</h3><a href="#activity">Vedi tutte</a></div><div id="ywpActs"></div></section>' +
      '<section class="ywp-card"><h3>Mercati in movimento</h3><div id="ywpMv"></div></section>' +
      '</div></div></div>';
  }

  function holdings() {
    const ws = ctx.wallets() || [];
    const cs = [...new Set([...BASE, ...ws.map(w => w.currency).filter(Boolean)])];
    return cs.map(c => {
      const a = c === 'EUR' ? null : (ctx.assets || []).find(x => x.symbol === c) || null;
      const qt = a ? ctx.quote(a) : null;
      const qty = ws.filter(w => w.currency === c).reduce((s, w) => s + (Number(w.balance) || 0), 0);
      const price = c === 'EUR' ? 1 : (qt && Number(qt.current_price) > 0 ? Number(qt.current_price) : null);
      const pct = c === 'EUR' ? 0 : pct24(qt);
      return { c, a, qty, price, pct, v: qty === 0 ? 0 : price != null ? qty * price : null };
    });
  }
  const timedOut = () => st && Date.now() - st.t0 > SKEL_MS;
  const colorOf = h => h.c === 'EUR' ? EUR_COLOR : (h.a && h.a.color) || '#1c8f66';
  const icon = h => h.a && ctx.coinIcon ? ctx.coinIcon(h.a, 34) : '<span class="ywp-ic" style="background:' + colorOf(h) + '">' + (h.c === 'EUR' ? '€' : esc(h.c.charAt(0))) + '</span>';
  const setHtml = (el, h) => { if (el && el._h !== h) { el._h = h; el.innerHTML = h; } };

  // ---- Patrimonio totale ----
  function renderHead() {
    const tot = $('ywpTot'), chg = $('ywpChg');
    if (!tot) return;
    const t = totals(holdings());
    if (t.total == null) {
      setHtml(tot, timedOut() ? '—' : sk('210px', '40px'));
      chg.hidden = true; st.lastTot = null;
      return;
    }
    const txt = eur(t.total);
    if (tot._h !== txt) {
      const changed = st.lastTot != null;
      tot._h = txt; tot.textContent = txt; st.lastTot = txt;
      if (changed) { tot.classList.remove('ywp-flash'); void tot.offsetWidth; tot.classList.add('ywp-flash'); }
    }
    if (t.prev == null || !(t.total > 0)) { chg.hidden = true; return; }
    const pc = (t.total / t.prev - 1) * 100, d = t.total - t.prev;
    chg.hidden = false;
    chg.className = 'ywp-chg ' + (pc >= 0 ? 'up' : 'dn');
    chg.textContent = (pc >= 0 ? '▲ +' : '▼ ') + nf(pc) + '% · 24h (' + (d >= 0 ? '+' : '−') + eur(Math.abs(d)) + ')';
  }

  // ---- Tabella asset ----
  function renderRows() {
    const body = $('ywpRows');
    if (!body) return;
    const hs = holdings(), T = totals(hs).total, key = hs.map(h => h.c).join();
    const wd = (ops() && ops().WITHDRAW_ASSETS) || BASE;
    if (body._key !== key) {
      body._key = key;
      body.innerHTML = hs.map(h => {
        const name = h.c === 'EUR' ? 'Euro' : h.a ? h.a.name : h.c;
        const dep = h.c === 'EUR' || (h.a && h.a.depositi);
        return '<tr data-c="' + esc(h.c) + '"><td><div class="ywp-as">' + icon(h) + '<div><b>' + esc(h.c) + '</b><small>' + esc(name) + '</small></div></div></td>' +
          '<td class="ywp-num"><span data-f="price"></span><br><small class="ywp-pc" data-f="pct"></small></td>' +
          '<td class="ywp-num" data-f="qty"></td><td class="ywp-num"><b data-f="val"></b></td>' +
          '<td class="ywp-share"><span class="ywp-num" data-f="sh"></span><div class="ywp-bar"><i data-f="bar"></i></div></td>' +
          '<td data-f="spark"></td>' +
          '<td class="ywp-rb">' + (dep ? '<button type="button" class="ywp-btn sm" data-op="deposit" title="Deposita" aria-label="Deposita ' + esc(h.c) + '">＋</button> ' : '') + (wd.includes(h.c) ? '<button type="button" class="ywp-btn sm" data-op="withdraw" title="Preleva" aria-label="Preleva ' + esc(h.c) + '">−</button>' : '') + '</td></tr>';
      }).join('');
    }
    for (const h of hs) {
      const tr = body.querySelector('tr[data-c="' + h.c + '"]');
      if (!tr) continue;
      const f = n => tr.querySelector('[data-f="' + n + '"]');
      const wait = timedOut() ? '—' : sk('70px', '14px');
      setHtml(f('price'), h.c === 'EUR' ? '—' : h.price != null ? esc(eurPrice(h.price)) : wait);
      setHtml(f('pct'), h.c === 'EUR' ? '' : pctHtml(h.pct));
      setHtml(f('qty'), esc(nf(h.qty, h.c === 'EUR' ? 2 : 8)));
      setHtml(f('val'), h.v != null ? esc(eur(h.v)) : wait);
      const sh = T > 0 && h.v != null ? h.v / T * 100 : T === 0 ? 0 : null;
      setHtml(f('sh'), sh != null ? nf(sh, 1) + '%' : '—');
      const bar = f('bar'); if (bar) bar.style.width = Math.max(0, Math.min(100, sh || 0)) + '%';
      setHtml(f('spark'), h.c === 'EUR' ? '' : st.spark[h.c] != null ? st.spark[h.c] : (h.a && h.a.ohlc ? sk('86px', '30px') : ''));
    }
  }

  // ---- Composizione ----
  function renderDonut() {
    const box = $('ywpDonut');
    if (!box) return;
    const hs = holdings(), t = totals(hs);
    if (t.total == null) { setHtml(box, timedOut() ? '<p class="ywp-empty">—</p>' : '<span class="ywp-sk ywp-skc"></span><div class="ywp-leg">' + sk('100%', '14px') + sk('100%', '14px') + sk('100%', '14px') + '</div>'); return; }
    const parts = shares(hs);
    if (!parts.length) { setHtml(box, '<p class="ywp-empty">—</p>'); return; }
    const R = 15.9155, col = c => colorOf(hs.find(h => h.c === c));
    let off = 0, svg = '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="5"/>';
    for (const p of parts) {
      svg += '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="' + col(p.c) + '" stroke-width="5" stroke-dasharray="' + p.share.toFixed(3) + ' ' + (100 - p.share).toFixed(3) + '" stroke-dashoffset="' + (25 - off).toFixed(3) + '"/>';
      off += p.share;
    }
    setHtml(box, '<svg class="ywp-donut" width="150" height="150" viewBox="0 0 42 42" role="img" aria-label="Composizione">' + svg + '</svg><div class="ywp-leg">' +
      parts.map(p => '<div><span class="ywp-sw" style="background:' + col(p.c) + '"></span><span>' + esc(p.c) + '</span><span class="ywp-num">' + nf(p.share, 1) + '%</span></div>').join('') + '</div>');
  }

  // ---- Candele Kraken (mini-grafici 7 giorni) ----
  async function krakenOhlc(pair, iv) {
    const key = pair + ':' + iv, ttl = iv <= 15 ? 3e5 : 9e5, c = pxCache.get(key);
    if (c && c.pts && Date.now() - c.at < ttl) return c.pts;
    if (c && c.job) return c.job;
    const job = (async () => {
      const ctrl = new AbortController(), tm = setTimeout(() => ctrl.abort(), 10000);
      try {
        const r = await fetch('https://api.kraken.com/0/public/OHLC?pair=' + encodeURIComponent(pair) + '&interval=' + iv, { signal: ctrl.signal, cache: 'no-store' });
        if (!r.ok) throw Error('HTTP ' + r.status);
        const j = await r.json();
        if (j.error && j.error.length) throw Error(j.error.join('; '));
        const k = Object.keys(j.result || {}).find(x => x !== 'last');
        if (!k) throw Error('Serie OHLC assente');
        // Prezzo di chiusura reale di ogni candela, datato alla fine della candela.
        const pts = j.result[k].map(x => ({ t: (Number(x[0]) + iv * 60) * 1000, v: Number(x[4]) })).filter(p => Number.isFinite(p.t) && p.v > 0);
        pxCache.set(key, { at: Date.now(), pts });
        return pts;
      } catch (e) { pxCache.delete(key); throw e; }
      finally { clearTimeout(tm); }
    })();
    pxCache.set(key, Object.assign({}, c || {}, { job }));
    return job;
  }
  async function loadPeriod(k) {
    const my = st, prev = st.chart[k];
    st.chart[k] = Object.assign({}, prev, { state: prev && prev.pts ? 'ok' : 'loading', busy: true });
    renderChart();
    let res;
    try { res = await ctx.sb.rpc('ye_my_portfolio_history', { p_range: k }); } catch (e) { res = { error: e }; }
    if (my !== st) return;
    if (res.error) { console.warn('Storico del patrimonio non disponibile', res.error); st.chart[k] = { state: 'err' }; }
    else st.chart[k] = { state: 'ok', pts: normHistory(res.data), at: Date.now() };
    renderChart();
  }
  // Salva un punto del patrimonio (il database ne tiene al massimo uno ogni 30 minuti).
  async function snapshot() {
    const my = st, prices = snapshotPrices(holdings());
    let res;
    try { res = await ctx.sb.rpc('ye_snapshot_my_portfolio', prices ? { p_prices: prices } : {}); } catch (e) { res = { error: e }; }
    if (my !== st) return;
    if (res.error) { console.warn('Punto del patrimonio non salvato', res.error); return; }
    for (const k in st.chart) if (st.chart[k].at) st.chart[k].at = 0;
    renderChart();
  }
  function startSnapshots() {
    const my = st;
    // All'apertura si attendono i prezzi del feed (al massimo 15 s), poi un punto ogni 5 minuti.
    const first = () => {
      if (my !== st) return;
      if (totals(holdings()).total != null || Date.now() - st.t0 > 15000) snapshot();
      else st.snapWait = setTimeout(first, 1000);
    };
    first();
    st.snapTimer = setInterval(() => { if (my === st) snapshot(); }, SNAPSHOT_MS);
  }
  function hideTip() { ['ywpCur', 'ywpTip'].forEach(id => { const el = $(id); if (el) el.hidden = true; }); }
  function renderChart() {
    const svg = $('ywpChart'), msg = $('ywpChartMsg'), wrap = $('ywpChartW'), pt = $('ywpPt');
    if (!svg) return;
    const k = st.period;
    document.querySelectorAll('#ywpTabs [data-p]').forEach(b => { const on = b.dataset.p === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const c = st.chart[k];
    if (!c || (c.state === 'ok' && !c.busy && Date.now() - c.at > HISTORY_TTL)) { loadPeriod(k); return; }
    const total = totals(holdings()).total;
    wrap.classList.toggle('is-loading', c.state === 'loading');
    if (c.state !== 'ok' || c.pts.length < 2) {
      st.drawn = null; hideTip(); setHtml(svg, '');
      setHtml(msg, c.state === 'err' ? '— <button type="button" class="ywp-btn sm" data-retry="chart">Riprova</button>' : c.state === 'ok' ? 'Storico in raccolta: il grafico si riempie con il tempo' : '');
      pt.hidden = !(c.state === 'ok' && total != null);
      return;
    }
    pt.hidden = true;
    setHtml(msg, '');
    const pts = withLive(c.pts, total, Date.now()), xy = linePoints(pts, 600, 190, 15);
    st.drawn = { pts, xy };
    const d = xy.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
    setHtml(svg, '<defs><linearGradient id="ywpGf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27e59a" stop-opacity=".35"/><stop offset="1" stop-color="#27e59a" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + d + ' L600 190 L0 190Z" fill="url(#ywpGf)"/><path d="' + d + '" fill="none" stroke="#27e59a" stroke-width="2.2" vector-effect="non-scaling-stroke"/>');
    if (st.tipX != null) showTip(st.tipX);
  }
  // Tooltip: data/ora e importo del punto reale più vicino al puntatore.
  function showTip(clientX) {
    const wrap = $('ywpChartW'), cur = $('ywpCur'), tip = $('ywpTip');
    if (!wrap || !st.drawn) { hideTip(); return; }
    const r = wrap.getBoundingClientRect();
    if (!r.width) return;
    const i = nearestIndex(st.drawn.xy.map(q => q[0]), (clientX - r.left) / r.width * 600);
    const [x, y] = st.drawn.xy[i], q = st.drawn.pts[i], left = x / 600 * r.width, top = y / 190 * r.height;
    cur.style.left = left + 'px'; cur.style.setProperty('--y', top + 'px'); cur.hidden = false;
    tip.textContent = ctx.date(q.t) + ' · ' + eur(q.v);
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, left - tip.offsetWidth / 2)) + 'px';
    tip.style.top = Math.max(0, top - tip.offsetHeight - 12) + 'px';
  }

  // ---- Mini-grafici 7 giorni (candele orarie Kraken) ----
  function loadSparks() {
    const my = st;
    for (const h of holdings()) {
      if (h.c === 'EUR' || !h.a || !h.a.ohlc || st.spark[h.c] != null) continue;
      krakenOhlc(h.a.ohlc, 60).then(pts => {
        if (my !== st) return;
        const s = pts.filter(p => p.t >= Date.now() - 7 * DAY);
        if (s.length < 2) { st.spark[h.c] = ''; renderRows(); return; }
        const xy = linePoints(s, 86, 30, 2), up = s[s.length - 1].v >= s[0].v;
        st.spark[h.c] = '<svg class="ywp-mini" viewBox="0 0 86 30" aria-hidden="true"><polyline fill="none" stroke="' + (up ? '#27e59a' : '#ff6b6b') + '" stroke-width="1.6" points="' + xy.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '"/></svg>';
        renderRows();
      }).catch(() => { if (my === st) { st.spark[h.c] = ''; renderRows(); } });
    }
  }

  // ---- Registro movimenti e attività recenti ----
  async function fetchLedger() {
    const uid = ctx.uid(), all = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await ctx.sb.from('ledger_entries').select('id,wallet_id,amount,operation_type,reference_id,created_at')
        .eq('user_id', uid).order('created_at', { ascending: false }).range(from, from + 999);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return all;
  }
  async function loadLedger() {
    const my = st;
    try {
      const rows = await fetchLedger();
      if (my !== st) return;
      const h = ledgerHistory(ctx.wallets() || [], rows);
      st.ledger = rows; st.hist = h.ok ? h : null; st.histState = h.ok ? 'ok' : 'na';
    } catch (e) {
      if (my !== st) return;
      console.warn('Movimenti non disponibili', e);
      st.ledger = null; st.hist = null; st.histState = 'err';
    }
    renderActs();
  }
  async function loadOps() {
    const my = st;
    const { data, error } = await ctx.sb.from('operation_requests').select('id,operation_type,currency,amount,status,created_at')
      .eq('user_id', ctx.uid()).order('created_at', { ascending: false }).limit(5);
    if (my !== st) return;
    if (error) { console.warn('Richieste non disponibili', error); st.ops = null; st.opsState = 'err'; }
    else { st.ops = data || []; st.opsState = 'ok'; }
    renderActs();
  }
  const ACT_IC = { deposit: '↓', withdraw: '↑', swap: '⇄', transfer: '⇆', other: '•' };
  function fmtAmount(cur, n, sign) {
    const s = sign == null ? '' : sign < 0 ? '−' : '+', a = Math.abs(n);
    return cur === 'EUR' ? s + '€ ' + nf(a) : s + nf(a, 2, 8) + (cur ? ' ' + cur : '');
  }
  function renderActs() {
    const box = $('ywpActs');
    if (!box) return;
    if (st.opsState === 'loading' || st.histState === 'loading') {
      setHtml(box, [0, 1, 2].map(() => '<div class="ywp-act"><span class="ywp-sk" style="width:32px;height:32px;border-radius:10px"></span><div style="flex:1">' + sk('60%', '13px') + '<br>' + sk('40%', '11px') + '</div></div>').join(''));
      return;
    }
    if (st.opsState === 'err' && !st.ledger) { setHtml(box, '<p class="ywp-empty">— <button type="button" class="ywp-btn sm" data-retry="acts">Riprova</button></p>'); return; }
    const wc = new Map((ctx.wallets() || []).map(w => [w.id, w.currency]));
    const rows = recentActivity(st.ops || [], (st.ledger || []).slice(0, 10), wc, 5);
    if (!rows.length) { setHtml(box, '<p class="ywp-empty">—</p>'); return; }
    setHtml(box, rows.map(r => {
      const k = kindOf(r.type), n = signedAmount(r, st.histState === 'ok');
      const sign = n == null ? null : n < 0 ? -1 : 1;
      const detail = (r.src === 'op' ? ctx.status(r.status)[0] + ' · ' : '') + ctx.date(r.at);
      return '<div class="ywp-act"><div class="ywp-ai">' + ACT_IC[k] + '</div><div class="ywp-grow"><b>' + esc(ctx.typeLabel(r.type)) + '</b><small>' + esc(detail) + '</small></div><div class="ywp-v ywp-num' + (sign == null ? '' : sign < 0 ? ' dn' : ' up') + '">' + esc(fmtAmount(r.currency, n == null ? r.amount : n, sign)) + '</div></div>';
    }).join(''));
  }

  // ---- Mercati in movimento ----
  function renderMovers() {
    const box = $('ywpMv');
    if (!box) return;
    const top = topMovers((ctx.assets || []).map(a => ({ sym: a.symbol, pct: pct24(ctx.quote(a)) })), 4);
    if (!top.length) { setHtml(box, timedOut() ? '<p class="ywp-empty">—</p>' : [0, 1, 2, 3].map(() => '<div class="ywp-mv">' + sk('48px', '14px') + sk('64px', '14px') + '</div>').join('')); return; }
    setHtml(box, top.map(m => '<div class="ywp-mv"><b>' + esc(m.sym) + '</b>' + pctHtml(m.pct) + '</div>').join(''));
  }

  // ---- Coordinate di deposito ----
  function depList() { return ((ctx.depositAssets && ctx.depositAssets()) || BASE).filter(Boolean); }
  function renderDep() {
    const sel = $('ywpSel'), box = $('ywpBox');
    if (!sel) return;
    const d = st.dep;
    setHtml(sel, depList().map(k => '<button type="button" data-dep="' + esc(k) + '" class="' + (k === d.asset ? 'on' : '') + '" aria-pressed="' + (k === d.asset) + '">' + esc(k) + '</button>').join(''));
    box.hidden = !d.asset;
    if (!d.asset) return;
    const spin = '<div class="ywp-spin" aria-hidden="true"></div>';
    if (d.state === 'loading') { box.setAttribute('aria-busy', 'true'); setHtml(box, '<div class="ywp-pend">' + spin + '</div>'); return; }
    box.removeAttribute('aria-busy');
    if (d.state === 'pending') { setHtml(box, '<div class="ywp-pend" role="status">' + spin + '<div><b>I suoi dati sono in caricamento</b><br><small class="ywp-lbl">Richiesta inviata all\'amministrazione. Compariranno qui appena pronti.</small></div></div>'); return; }
    if (d.state === 'error') { setHtml(box, '<span class="ywp-lbl">' + esc(d.err || '—') + '</span><div class="ywp-row"><button type="button" class="ywp-btn sm" data-retry="dep">Riprova</button></div>'); return; }
    const O = ops(), opts = O ? O.depositOptions(d.asset, d.data) : [], cur = opts[d.opt] || opts[0];
    if (!cur) { d.state = 'pending'; renderDep(); return; }
    const rows = O.depositRows(d.asset, cur).filter(r => r[0] !== 'Valuta');
    const main = Math.max(0, rows.findIndex(r => r[0] === (d.asset === 'EUR' ? 'IBAN' : 'Indirizzo')));
    d.rows = rows;
    d.qrText = d.asset === 'EUR' ? epcPayload(cur) : String(cur.address || '');
    const nets = opts.length > 1 ? '<div class="ywp-sel ywp-nets" role="group">' + opts.map((o, i) => '<button type="button" data-net="' + i + '" class="' + (o === cur ? 'on' : '') + '" aria-pressed="' + (o === cur) + '">' + esc(O.netLabel(o.network)) + '</button>').join('') + '</div>' : '';
    setHtml(box, nets + rows.map((r, i) => '<div class="ywp-kv"><span class="ywp-lbl">' + esc(r[0]) + '</span><div class="ywp-kvv"><div class="ywp-addr">' + esc(r[1]) + '</div>' +
      (r[0] === 'Rete' ? '' : '<div class="ywp-row"><button type="button" class="ywp-btn sm" data-copy="' + i + '">Copia</button>' +
      (i === main && d.qrText ? '<button type="button" class="ywp-btn sm" data-qr aria-pressed="' + d.qr + '">Mostra QR</button>' : '') + '</div>') + '</div></div>').join('') +
      '<div class="ywp-qr" id="ywpQr"' + (d.qr ? '' : ' hidden') + '>' + (d.qr ? qrSvg(d.qrText) : '') + '</div>');
  }
  function qrSvg(text) {
    const Q = root.qrcode;
    if (!Q || !text) return '';
    try {
      if (Q.stringToBytesFuncs && Q.stringToBytesFuncs['UTF-8']) Q.stringToBytes = Q.stringToBytesFuncs['UTF-8'];
      const qr = Q(0, 'M');
      qr.addData(text, 'Byte');
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
    } catch (e) { console.warn('QR non generato', e); return ''; }
  }
  async function depRequest(a) {
    const my = st, d = st.dep, seq = ++d.seq;
    Object.assign(d, { asset: a, state: 'loading', data: null, opt: 0, qr: false, err: '' });
    renderDep();
    let res;
    try { res = await ctx.sb.rpc('ye_request_deposit', { p_asset: a }); } catch (e) { res = { error: e }; }
    if (my !== st || seq !== d.seq) return;
    applyDeposit(res);
  }
  function applyDeposit(res) {
    const d = st.dep, O = ops();
    if (res.error || !O) { d.state = 'error'; d.err = O ? O.errorMessage(res.error) : ''; }
    else { const r = O.normDeposit(res.data); if (r.state === 'ready') { d.state = 'ready'; d.data = r.data; } else d.state = 'pending'; }
    renderDep();
  }
  // Realtime: l'amministratore ha assegnato i dati per l'asset in attesa.
  async function onDepUpdate(row) {
    const d = st.dep;
    if (!row || d.state !== 'pending' || String(row.status || '').toLowerCase() !== 'ready' || String(row.asset || '').toUpperCase() !== d.asset) return;
    const my = st, seq = ++d.seq;
    let res;
    try { res = await ctx.sb.rpc('ye_my_deposit_details', { p_asset: d.asset }); } catch (e) { res = { error: e }; }
    if (my !== st || seq !== d.seq) return;
    if (!res.error && ops() && ops().normDeposit(res.data).state !== 'ready') return;
    applyDeposit(res);
  }
  async function copy(btn, text) {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copiato';
      setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copia'; }, 1500);
    } catch (e) { ctx.toast('Copia non riuscita: copia il dato manualmente.'); }
  }

  function bind(host) {
    const w = $('ywpChartW');
    if (w) {
      w.addEventListener('pointermove', e => { if (st) { st.tipX = e.clientX; showTip(e.clientX); } });
      w.addEventListener('pointerdown', e => { if (st) { st.tipX = e.clientX; showTip(e.clientX); } });
      w.addEventListener('pointerleave', () => { if (st) { st.tipX = null; hideTip(); } });
    }
    host.addEventListener('click', e => {
      const t = e.target.closest('button');
      if (!t || !st) return;
      if (t.dataset.p) { st.period = t.dataset.p; renderChart(); return; }
      if (t.dataset.op) { const tr = t.closest('tr'); if (tr) ctx.openOp(t.dataset.op, tr.dataset.c); return; }
      if (t.dataset.dep) { depRequest(t.dataset.dep); return; }
      if (t.dataset.net != null) { st.dep.opt = Number(t.dataset.net); st.dep.qr = false; renderDep(); return; }
      if (t.dataset.copy != null) { const r = st.dep.rows && st.dep.rows[Number(t.dataset.copy)]; if (r) copy(t, r[2]); return; }
      if (t.hasAttribute('data-qr')) {
        st.dep.qr = !st.dep.qr; renderDep();
        const qr = $('ywpQr');
        if (st.dep.qr && qr && qr.scrollIntoView) qr.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      const r = t.dataset.retry;
      if (r === 'chart') { delete st.chart[st.period]; renderChart(); }
      else if (r === 'acts') { st.opsState = st.histState = 'loading'; renderActs(); loadOps(); loadLedger(); }
      else if (r === 'dep' && st.dep.asset) depRequest(st.dep.asset);
    });
  }

  function subscribe() {
    const sb = ctx.sb, uid = ctx.uid(), my = st;
    if (!sb || !uid || typeof sb.channel !== 'function') return;
    st.ch = sb.channel('ye-portafoglio-' + (++chSeq))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets', filter: 'user_id=eq.' + uid }, () => {
        if (my !== st) return;
        clearTimeout(st.rtTimer);
        st.rtTimer = setTimeout(refreshWallets, 250);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ye_deposit_requests', filter: 'user_id=eq.' + uid }, p => { if (my === st) onDepUpdate(p && p.new); })
      .subscribe(s => { if (my === st) st.rt = s === 'SUBSCRIBED'; });
  }
  async function refreshWallets() {
    const my = st;
    try { await ctx.reloadWallets(); } catch (e) { console.warn('Saldi non aggiornati', e); }
    if (my !== st) return;
    onPrices(); loadSparks(); loadLedger(); loadOps();
  }

  function mount() {
    unmount();
    const host = $('ywp');
    if (!host || !ctx || !ctx.sb || !ctx.uid()) return;
    st = { t0: Date.now(), period: '1S', hist: null, histState: 'loading', ledger: null, ops: null, opsState: 'loading', chart: {}, drawn: null, tipX: null, snapWait: 0, snapTimer: 0, spark: {}, lastTot: null, late: false,
      dep: { asset: null, state: null, data: null, opt: 0, seq: 0, qr: false, rows: null, qrText: '', err: '' }, ch: null, rt: false, rtTimer: 0, poll: 0 };
    bind(host);
    onPrices(); renderDep(); renderActs();
    loadLedger(); loadOps(); loadSparks(); subscribe(); startSnapshots();
    // Riserva se Realtime non è attivo sui saldi: rilettura ogni 60 s a scheda visibile.
    const my = st;
    st.poll = setInterval(() => { if (my === st && !st.rt && !document.hidden) refreshWallets(); }, 60000);
  }
  function unmount() {
    if (!st) return;
    clearInterval(st.poll); clearTimeout(st.rtTimer); clearTimeout(st.snapWait); clearInterval(st.snapTimer);
    if (st.ch && ctx && ctx.sb) { try { ctx.sb.removeChannel(st.ch); } catch (e) { /* già chiuso */ } }
    st = null;
  }
  // Chiamata dal feed prezzi di app.js (al massimo una volta al secondo).
  function onPrices() {
    if (!st || !$('ywp')) return;
    renderHead(); renderRows(); renderDonut(); renderMovers(); renderChart();
  }
  // Ogni secondo: dopo l'attesa, gli scheletri senza dati lasciano il posto a "—".
  function onTick() {
    if (!st || !$('ywp')) return;
    if (!st.late && timedOut()) { st.late = true; onPrices(); }
  }

  return Object.assign({}, pure, { init(c) { ctx = c; }, html, mount, unmount, onPrices, onTick });
});
