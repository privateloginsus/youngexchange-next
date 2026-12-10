// Store unico dei prezzi in € per tutto il sito (Panoramica, Mercati, Portafoglio, Converti).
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
  // Scostamento stimato tra orologio del server e del dispositivo (server = dispositivo + offset).
  // serverMs: un istante sicuramente già raggiunto dal server; fresh = scrittura appena avvenuta (Realtime o nuovo updated_at).
  function nextOffset(cur, serverMs, deviceMs, fresh) {
    if (!Number.isFinite(serverMs) || !Number.isFinite(deviceMs)) return cur;
    const d = serverMs - deviceMs;
    if (d > SKEW_MS) return Math.max(cur, d);                 // dispositivo indietro
    if (fresh && d < -(POLL_MS + SKEW_MS)) return d;          // dispositivo avanti: una scrittura recente sembra vecchia
    if (fresh && Math.abs(d) <= SKEW_MS) return 0;            // orologi allineati
    return cur;
  }
  // Freschezza: prezzo più vecchio tra gli asset abilitati (EUR esclusa) rispetto all'ora stimata del server.
  // enabled = elenco dei codici abilitati o null (tutti quelli presenti in ye_prices).
  function freshness(rows, enabled, serverNow) {
    const set = enabled && enabled.length ? new Set(enabled.map(c => String(c).toUpperCase())) : null;
    let oldest = null, newest = null;
    for (const r of rows) {
      if (!r || r.code === 'EUR' || r.at == null || (set && !set.has(r.code))) continue;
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
  // cfg = {sb, enabledCodes: () => Promise<string[]>|string[]}
  let cfg = null, running = false, loaded = false, chan = null, chanSeq = 0, retry = 0, retryTimer = 0, poll = 0, loadJob = null;
  let offset = 0, enabled = null, enabledAt = 0;
  const rows = new Map();
  const listeners = new Set();

  const serverNow = () => Date.now() + offset;
  // Converte un istante del server nell'ora del dispositivo (per confronti con Date.now()).
  const toLocal = t => t == null ? null : t - offset;
  function emit(changes) {
    listeners.forEach(fn => { try { fn(changes); } catch (e) { console.warn('[YEPrices] aggiornamento schermata non riuscito', e); } });
  }
  // Applica righe nuove: aggiorna solo se il dato è più recente; restituisce le variazioni.
  function apply(list, fresh, exactServerMs) {
    const changes = [];
    let newest = null;
    for (const raw of list) {
      const r = normRow(raw);
      if (!r) continue;
      const prev = rows.get(r.code);
      if (prev && prev.at != null && r.at != null && r.at < prev.at) continue;
      if (r.at != null && (newest == null || r.at > newest) && (!prev || prev.at == null || r.at > prev.at)) newest = r.at;
      rows.set(r.code, r);
      if (!prev || prev.rate !== r.rate || prev.at !== r.at) changes.push({ code: r.code, rate: r.rate, prev: prev ? prev.rate : null, dir: direction(prev && prev.rate, r.rate), at: r.at });
    }
    const dev = Date.now();
    if (Number.isFinite(exactServerMs)) offset = nextOffset(offset, exactServerMs, dev, true);
    else if (newest != null) offset = nextOffset(offset, newest, dev, fresh && loaded);
    return changes;
  }

  async function refreshEnabled() {
    if (!cfg || !cfg.enabledCodes || Date.now() - enabledAt < POLL_MS) return;
    enabledAt = Date.now();
    try {
      const list = await cfg.enabledCodes();
      if (Array.isArray(list) && list.length) enabled = list.map(c => String(c).toUpperCase());
    } catch (e) { /* si usano tutti i prezzi presenti */ }
  }

  function load() {
    if (!running || !cfg || !cfg.sb) return Promise.resolve(false);
    if (loadJob) return loadJob;
    loadJob = (async () => {
      let res;
      try { res = await cfg.sb.from('ye_prices').select('currency, eur_rate, updated_at'); }
      catch (e) { res = { data: null, error: e }; }
      if (!running) return false;
      if (res && res.error) { console.warn('[YEPrices] prezzi non disponibili:', res.error.message || res.error); return false; }
      const changes = apply((res && res.data) || [], true);
      const first = !loaded;
      loaded = true;
      await refreshEnabled();
      if (changes.length || first) emit(changes);
      return true;
    })().finally(() => { loadJob = null; });
    return loadJob;
  }

  function subscribe() {
    if (!running || !cfg || !cfg.sb || typeof cfg.sb.channel !== 'function') return;
    const my = ++chanSeq;
    const onRow = p => {
      if (my !== chanSeq || !p || !p.new) return;
      const changes = apply([p.new], true, Date.parse(p.commit_timestamp));
      if (changes.length) emit(changes);
    };
    try {
      chan = cfg.sb.channel('ye-prices-' + my)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ye_prices' }, onRow)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ye_prices' }, onRow)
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
    running = true;
    subscribe();
    poll = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    root.addEventListener('online', onOnline);
    return load();
  }
  function stop() {
    running = false;
    clearInterval(poll); poll = 0;
    clearTimeout(retryTimer); retryTimer = 0; retry = 0;
    dropChannel();
    document.removeEventListener('visibilitychange', onVisible);
    root.removeEventListener('online', onOnline);
    rows.clear(); loaded = false; offset = 0; enabled = null; enabledAt = 0;
    emit([]);
  }

  function rate(code) { const r = rows.get(String(code || '').toUpperCase()); return code === 'EUR' && !r ? 1 : r ? r.rate : null; }
  function at(code) { const r = rows.get(String(code || '').toUpperCase()); return r ? r.at : null; }
  function state() {
    const f = freshness([...rows.values()], enabled, serverNow());
    return Object.assign(f, { loaded, offset, text: loaded && f.oldest != null ? statusText(f.live) : loaded ? statusText(false) : 'Caricamento mercati', newestLocal: toLocal(f.newest), oldestLocal: toLocal(f.oldest) });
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
    start, stop, load, rate, at, state, onChange, flash, serverNow, toLocal,
    loaded: () => loaded,
    codes: () => [...rows.keys()]
  });
});
