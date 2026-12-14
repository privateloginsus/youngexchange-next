// Store dei prezzi server in € per operazioni e ripiego delle quotazioni indicative.
// Fonte: tabella public.ye_prices (currency, eur_rate, updated_at), aggiornata dal server ogni minuto.
// Lettura iniziale + Realtime (INSERT/UPDATE) + rilettura di sicurezza ogni 60 s. Il browser non scrive prezzi.
// Le funzioni pure sono testate in tests/ye-prices.test.js.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEPrices = api;
})(globalThis, function (root) {
  'use strict';

  const STALE_MS = 5 * 60 * 1000;   // oltre 5 minuti: "Dati di mercato in ritardo"
  const SKEW_MS = 60 * 1000;        // differenza oltre la quale l'orologio del dispositivo è considerato sbagliato
  const POLL_MS = 60 * 1000;        // rilettura di sicurezza

  // ---------- Funzioni pure ----------
  // Riga di ye_prices → {code, rate, at (ms, ora del server)} o null se non valida.
  function normRow(r) {
    if (!r || typeof r !== 'object') return null;
    const code = String(r.currency ?? '').trim().toUpperCase(), rate = Number(r.eur_rate), at = Date.parse(r.updated_at);
    if (!code || !(rate > 0) || !Number.isFinite(rate)) return null;
    return { code, rate, at: Number.isFinite(at) ? at : null };
  }
  // Calcolo dello scostamento, disponibile ai chiamanti che dispongono di un orario server affidabile.
  function nextOffset(cur, serverMs, deviceMs, fresh) {
    if (!Number.isFinite(serverMs) || !Number.isFinite(deviceMs)) return cur;
    const d = serverMs - deviceMs;
    if (d > SKEW_MS) return Math.max(cur, d);                 // dispositivo indietro
    if (fresh && d < -(POLL_MS + SKEW_MS)) return d;          // dispositivo avanti: una scrittura recente sembra vecchia
    if (fresh && Math.abs(d) <= SKEW_MS) return 0;            // orologi allineati
    return cur;
  }
  // Freschezza: prezzo più vecchio (EUR esclusa) rispetto all'ora stimata del server.
  // enabled = elenco dei codici abilitati o null (tutti quelli presenti in ye_prices).
  function freshness(rows, enabled, serverNow) {
    const set = enabled && enabled.length ? new Set(enabled.map(c => String(c).toUpperCase())) : null;
    let oldest = null, newest = null;
    for (const r of rows) {
      if (!r || r.code === 'EUR' || (set && !set.has(r.code))) continue;
      if (r.at == null) return { oldest: null, newest: null, age: null, live: false };
      if (oldest == null || r.at < oldest) oldest = r.at;
      if (newest == null || r.at > newest) newest = r.at;
    }
    const age = oldest == null ? null : Math.max(0, serverNow - oldest);
    return { oldest, newest, age, live: age != null && age < STALE_MS };
  }
  const direction = (prev, next) => !(prev > 0) || !(next > 0) || prev === next ? 0 : next > prev ? 1 : -1;
  const statusText = live => live ? 'Dati di mercato in tempo reale' : 'Dati di mercato in ritardo';

  const pure = { STALE_MS, SKEW_MS, POLL_MS, normRow, nextOffset, freshness, direction, statusText };
  if (!root.document) return pure;

  // ---------- Store (browser) ----------
  // cfg = {sb}
  let cfg = null, running = false, loaded = false, chan = null, chanSeq = 0, retry = 0, retryTimer = 0, poll = 0, loadJob = null, generation = 0;
  const rows = new Map();
  const historyRows = new Map();
  const listeners = new Set();
  function remember(r) {
    if (r.at == null) return;
    const list = historyRows.get(r.code) || [];
    const last = list[list.length - 1];
    if (last && last.at === r.at) list[list.length - 1] = { rate: r.rate, at: r.at };
    else list.push({ rate: r.rate, at: r.at });
    if (list.length > 1500) list.splice(0, list.length - 1500);
    historyRows.set(r.code, list);
  }

  const serverNow = () => Date.now();
  // updated_at è un istante UTC confrontabile direttamente con Date.now().
  const toLocal = t => t == null ? null : t;
  function emit(changes) {
    listeners.forEach(fn => { try { fn(changes); } catch (e) { console.warn('[YEPrices] aggiornamento schermata non riuscito', e); } });
  }
  // Applica righe nuove: aggiorna solo se il dato è più recente; restituisce le variazioni.
  function apply(list) {
    const changes = [];
    for (const raw of list) {
      const r = normRow(raw);
      if (!r) {
        const code = String(raw && raw.currency || '').trim().toUpperCase();
        const prev = rows.get(code), at = Date.parse(raw && raw.updated_at);
        if (prev && (!Number.isFinite(at) || prev.at == null || at >= prev.at)) {
          rows.delete(code);
          changes.push({ code, rate: null, prev: prev.rate, dir: 0, at: Number.isFinite(at) ? at : null });
        }
        continue;
      }
      const prev = rows.get(r.code);
      if (prev && prev.at != null && r.at != null && r.at < prev.at) continue;
      rows.set(r.code, r);
      remember(r);
      if (!prev || prev.rate !== r.rate || prev.at !== r.at) changes.push({ code: r.code, rate: r.rate, prev: prev ? prev.rate : null, dir: direction(prev && prev.rate, r.rate), at: r.at });
    }
    return changes;
  }

  function load() {
    if (!running || !cfg || !cfg.sb) return Promise.resolve(false);
    if (loadJob) return loadJob;
    const my = generation, before = new Map(rows);
    const job = (async () => {
      let res;
      try { res = await cfg.sb.from('ye_prices').select('currency, eur_rate, updated_at'); }
      catch (e) { res = { data: null, error: e }; }
      if (!running || my !== generation) return false;
      if (res && res.error) { console.warn('[YEPrices] prezzi non disponibili:', res.error.message || res.error); return false; }
      if (!res || !Array.isArray(res.data)) { console.warn('[YEPrices] risposta prezzi non valida'); return false; }
      const unchanged = res.data.filter(r => {
        const code = String(r && r.currency || '').trim().toUpperCase();
        return rows.get(code) === before.get(code);
      });
      const changes = apply(unchanged);
      const present = new Set(res.data.map(r => String(r && r.currency || '').trim().toUpperCase()));
      for (const [code, previous] of before) {
        if (!present.has(code) && rows.get(code) === previous) {
          rows.delete(code);
          changes.push({ code, rate: null, prev: previous.rate, dir: 0, at: null });
        }
      }
      const first = !loaded;
      loaded = true;
      if (changes.length || first) emit(changes);
      return true;
    })().finally(() => { if (loadJob === job) loadJob = null; });
    loadJob = job;
    return job;
  }

  function subscribe() {
    if (!running || !cfg || !cfg.sb || typeof cfg.sb.channel !== 'function') return;
    const my = ++chanSeq;
    const onRow = p => {
      if (my !== chanSeq || !p || !p.new) return;
      const changes = apply([p.new]);
      if (changes.length) emit(changes);
    };
    const onDelete = p => {
      if (my !== chanSeq) return;
      const code = String(p && p.old && p.old.currency || '').trim().toUpperCase(), prev = rows.get(code);
      if (prev) {
        rows.delete(code);
        emit([{ code, rate: null, prev: prev.rate, dir: 0, at: null }]);
      }
      if (loadJob) loadJob.then(() => { if (my === chanSeq) load(); });
      else load();
    };
    try {
      chan = cfg.sb.channel('ye-prices-' + my)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ye_prices' }, onRow)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ye_prices' }, onRow)
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'ye_prices' }, onDelete)
        .subscribe(status => {
          if (my !== chanSeq) return;
          if (status === 'SUBSCRIBED') {
            // Connessione (ri)stabilita: si rileggono i prezzi persi nel frattempo.
            if (retry) load();
            retry = 0;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') reconnect();
        });
    } catch (e) { reconnect(); }
  }
  function dropChannel() {
    chanSeq++;
    if (chan && cfg && cfg.sb) { try { cfg.sb.removeChannel(chan); } catch (e) { /* già chiuso */ } }
    chan = null;
  }
  // Canale caduto: nuovo canale con attesa crescente (2 s, 4 s… max 30 s) e rilettura dei prezzi.
  function reconnect() {
    if (!running || retryTimer) return;
    dropChannel();
    retry++;
    const wait = Math.min(30000, 1000 * Math.pow(2, Math.min(retry, 5)));
    retryTimer = setTimeout(() => { retryTimer = 0; if (!running) return; subscribe(); load(); }, wait);
  }
  const onVisible = () => { if (running && !document.hidden) load(); };
  const onOnline = () => { if (!running) return; clearTimeout(retryTimer); retryTimer = 0; retry = Math.max(retry, 1); dropChannel(); subscribe(); load(); };

  function start(c) {
    if (c) cfg = c;
    if (running || !cfg || !cfg.sb) return Promise.resolve(false);
    running = true; generation++;
    subscribe();
    poll = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    root.addEventListener('online', onOnline);
    return load();
  }
  function stop() {
    running = false; generation++; loadJob = null;
    clearInterval(poll); poll = 0;
    clearTimeout(retryTimer); retryTimer = 0; retry = 0;
    dropChannel();
    document.removeEventListener('visibilitychange', onVisible);
    root.removeEventListener('online', onOnline);
    rows.clear(); historyRows.clear(); loaded = false;
    emit([]);
  }

  function rate(code) { const r = rows.get(String(code || '').toUpperCase()); return code === 'EUR' && !r ? 1 : r ? r.rate : null; }
  function at(code) { const r = rows.get(String(code || '').toUpperCase()); return r ? r.at : null; }
  function history(code) { return (historyRows.get(String(code || '').toUpperCase()) || []).map(r => ({ ...r })); }
  function state(enabled) {
    const f = freshness([...rows.values()], enabled, serverNow());
    return Object.assign(f, { loaded, offset: 0, text: loaded || rows.size ? statusText(f.live) : 'Caricamento mercati', newestLocal: toLocal(f.newest), oldestLocal: toLocal(f.oldest) });
  }
  function marketState(enabled) {
    const set = enabled && enabled.length ? new Set(enabled.map(c => String(c).toUpperCase())) : null;
    const eligible = [...rows.values()].filter(r => r.code !== 'EUR' && (!set || set.has(r.code)) && r.at != null);
    const newest = eligible.length ? Math.max(...eligible.map(r => r.at)) : null;
    const age = newest == null ? null : Math.max(0, serverNow() - newest), live = age != null && age < STALE_MS;
    return { ...state(enabled), newest, newestLocal: newest, age, live,
      text: loaded || rows.size ? statusText(live) : 'Caricamento mercati' };
  }
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  // Lampeggio di 600 ms: verde se il prezzo sale, rosso se scende.
  function flash(el, dir) {
    if (!el || !dir) return;
    el.classList.remove('ye-flash-up', 'ye-flash-down');
    void el.offsetWidth;
    el.classList.add(dir > 0 ? 'ye-flash-up' : 'ye-flash-down');
    clearTimeout(el._yePxFlash);
    el._yePxFlash = setTimeout(() => el.classList.remove('ye-flash-up', 'ye-flash-down'), 600);
  }

  return Object.assign({}, pure, {
    init(c) { cfg = c; },
    start, stop, load, rate, at, history, state, marketState, onChange, flash, serverNow, toLocal,
    loaded: () => loaded,
    codes: () => [...rows.keys()]
  });
});
