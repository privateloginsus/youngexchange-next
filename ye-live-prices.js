// Prezzi indicativi per l'interfaccia: Kraken ticker, con ripiego su YEPrices.
(function (root) {
  'use strict';

  const LIVE_MS = 10000, THROTTLE_MS = 1000, WATCHDOG_MS = 12000, CACHE_MS = 300000;
  const CACHE_KEY = 'ye-market-prices-v1';
  const BACKOFF = [1000, 2000, 5000, 10000];
  const listeners = new Set(), live = new Map(), pending = new Map(), publishedAt = new Map(), cache = new Map();
  let server = null, symbols = new Map(), socket = null, running = false, connected = false;
  let retry = 0, retryTimer = 0, watchdog = 0, lastMessage = 0, lastTick = null, offServer = null;

  const codeOf = code => String(code || '').toUpperCase();
  function readCache() {
    try {
      const raw = root.localStorage.getItem(CACHE_KEY);
      if (!raw) return;
      const rows = JSON.parse(raw);
      if (!Array.isArray(rows)) throw new Error('Cache non valida');
      for (const row of rows) {
        const code = codeOf(row && row.currency).trim(), rate = Number(row && row.eur_rate), at = Date.parse(row && row.updated_at);
        if (code && rate > 0 && Number.isFinite(rate) && Number.isFinite(at)) cache.set(code, { rate, at });
      }
    } catch (e) { console.warn('[YELivePrices] Cache prezzi non disponibile'); }
  }
  function saveCache() {
    try {
      const rows = [...cache].map(([currency, r]) => ({ currency, eur_rate: r.rate, updated_at: new Date(r.at).toISOString() }));
      root.localStorage.setItem(CACHE_KEY, JSON.stringify(rows));
    } catch (e) { console.warn('[YELivePrices] Salvataggio cache prezzi non disponibile'); }
  }
  function current(code) {
    const r = live.get(codeOf(code));
    return connected && r && Date.now() - r.seen < LIVE_MS ? r : null;
  }
  function rate(code) {
    const r = current(code);
    if (r) return r.rate;
    const value = server ? server.rate(code) : null, saved = cache.get(codeOf(code));
    return value > 0 ? value : saved ? saved.rate : null;
  }
  function at(code) {
    const r = current(code);
    if (r) return r.at;
    const value = server ? server.rate(code) : null, saved = cache.get(codeOf(code));
    return value > 0 ? server.at(code) : saved ? saved.at : null;
  }
  function state() {
    const s = server ? server.state() : { live: false, loaded: false, text: 'Caricamento mercati' };
    const tickLive = connected && lastTick != null && Date.now() - lastTick < LIVE_MS;
    let oldest = null, latest = null, missing = false;
    for (const code of codes()) {
      if (code === 'EUR') continue;
      const t = at(code);
      if (t == null) { missing = true; break; }
      if (oldest == null || t < oldest) oldest = t;
      if (latest == null || t > latest) latest = t;
    }
    const cachedLive = oldest != null && !missing && oldest <= Date.now() + 60000 && Date.now() - oldest < CACHE_MS;
    const active = tickLive || (cache.size ? cachedLive : s.live);
    const newest = tickLive ? Math.max(lastTick, latest || 0) : latest;
    const waiting = cache.size && !s.loaded;
    return { ...s, live: active, tickLive, oldest, oldestLocal: oldest, newest, newestLocal: newest, text: active ? 'Dati di mercato in tempo reale' :
      waiting ? 'Dati di mercato in aggiornamento' : s.text === 'Caricamento mercati' ? s.text : 'Dati di mercato in ritardo' };
  }
  function emit(changes) {
    listeners.forEach(fn => {
      try { fn(changes); } catch (e) { console.warn('[YELivePrices] Aggiornamento interfaccia non riuscito'); }
    });
  }
  function fallback(codes) {
    const now = Date.now();
    return codes.map(code => ({ code, rate: rate(code), at: now, source: 'server' }));
  }
  function clearLive() {
    const codes = [...live.keys()];
    for (const p of pending.values()) clearTimeout(p.timer);
    pending.clear(); live.clear(); publishedAt.clear(); lastTick = null;
    if (codes.length) emit(fallback(codes));
    else emit([]);
  }
  function publish(code) {
    const p = pending.get(code);
    if (!p || !connected) return;
    pending.delete(code);
    const last = p.samples[p.samples.length - 1];
    live.set(code, { rate: last.rate, at: last.at, seen: p.seen });
    publishedAt.set(code, Date.now());
    emit([{ code, rate: last.rate, at: last.at, pct: last.pct, samples: p.samples, source: 'kraken' }]);
  }
  function accept(tick) {
    if (!tick || typeof tick !== 'object') return;
    const code = symbols.get(tick.symbol), value = Number(tick.last);
    if (!code || !(value > 0) || !Number.isFinite(value)) return;
    const now = Date.now(), old = live.get(code);
    const pct = tick.change_pct == null ? null : Number(tick.change_pct);
    const sample = { rate: value, at: now, pct: Number.isFinite(pct) ? pct : null };
    lastTick = now;
    retry = 0;
    if (old) old.seen = now;
    let p = pending.get(code);
    if (!p) {
      p = { samples: [], seen: now, timer: 0 };
      pending.set(code, p);
    }
    p.samples.push(sample); p.seen = now;
    const last = publishedAt.get(code);
    const wait = last == null ? 0 : Math.max(0, THROTTLE_MS - (now - last));
    if (!wait) {
      clearTimeout(p.timer);
      publish(code);
    } else if (!p.timer) p.timer = setTimeout(() => publish(code), wait);
  }
  function reconnect() {
    if (!running || retryTimer) return;
    const delay = BACKOFF[Math.min(retry++, BACKOFF.length - 1)];
    retryTimer = setTimeout(() => { retryTimer = 0; connect(); }, delay);
  }
  function drop(ws) {
    if (socket !== ws) return;
    socket = null; connected = false; lastMessage = 0;
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    try { ws.close(); } catch (e) { /* già chiuso */ }
    clearLive();
    reconnect();
  }
  function connect() {
    if (!running || socket || !symbols.size || typeof root.WebSocket !== 'function') return;
    let ws;
    try { ws = new root.WebSocket('wss://ws.kraken.com/v2'); }
    catch (e) { reconnect(); return; }
    socket = ws; lastMessage = Date.now();
    ws.onopen = () => {
      if (socket !== ws) return;
      connected = true; lastMessage = Date.now();
      try { ws.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: [...symbols.keys()], snapshot: true } })); }
      catch (e) { drop(ws); }
    };
    ws.onmessage = event => {
      if (socket !== ws) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch (e) { return; }
      lastMessage = Date.now();
      if (msg && msg.channel === 'ticker' && Array.isArray(msg.data)) msg.data.forEach(accept);
    };
    ws.onerror = () => drop(ws);
    ws.onclose = () => drop(ws);
  }
  function check() {
    const now = Date.now();
    if (socket && now - lastMessage >= WATCHDOG_MS) { drop(socket); return; }
    const expired = [];
    for (const [code, row] of live) if (now - row.seen >= LIVE_MS) {
      live.delete(code); publishedAt.delete(code); expired.push(code);
      const p = pending.get(code); if (p) { clearTimeout(p.timer); pending.delete(code); }
    }
    if (expired.length) emit(fallback(expired));
  }
  function init(cfg) {
    if (offServer) offServer();
    server = cfg.server;
    cache.clear();
    readCache();
    setAssets(cfg.assets);
    offServer = server.onChange(changes => {
      const before = new Map(cache);
      if (server.loaded()) {
        cache.clear();
        for (const code of server.codes()) {
          const value = server.rate(code), time = server.at(code);
          if (value > 0 && Number.isFinite(time)) cache.set(codeOf(code), { rate: value, at: time });
        }
        saveCache();
      } else if (changes.length) {
        for (const change of changes) {
          const code = codeOf(change.code), value = server.rate(code), time = server.at(code);
          if (value > 0 && Number.isFinite(time)) cache.set(code, { rate: value, at: time });
          else cache.delete(code);
        }
        saveCache();
      }
      const changed = new Set(changes.map(c => codeOf(c.code)));
      for (const [code, row] of before) {
        const next = cache.get(code);
        if (!next || next.rate !== row.rate || next.at !== row.at) changed.add(code);
      }
      const visible = [...changed].filter(code => !current(code))
        .map(code => ({ code, rate: rate(code), at: Date.now(), source: 'server' }));
      emit(visible);
    });
  }
  function setAssets(assets) {
    const next = new Map((assets || []).filter(a => a.kraken && a.kraken.endsWith('/EUR'))
      .map(a => [a.kraken, codeOf(a.symbol)]));
    if (next.size === symbols.size && [...next].every(([pair, code]) => symbols.get(pair) === code)) return;
    symbols = next;
    if (socket) {
      const ws = socket;
      socket = null; connected = false; lastMessage = 0;
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch (e) { /* già chiuso */ }
    }
    clearLive();
    if (running) connect();
  }
  function start() {
    if (running) return;
    running = true;
    watchdog = setInterval(check, 1000);
    connect();
  }
  function stop() {
    running = false; connected = false;
    clearTimeout(retryTimer); retryTimer = 0; retry = 0;
    clearInterval(watchdog); watchdog = 0;
    const ws = socket; socket = null; lastMessage = 0;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch (e) { /* già chiuso */ }
    }
    clearLive();
  }
  function codes() {
    return [...new Set([...(server ? server.codes() : []), ...cache.keys(), ...[...live.keys()].filter(current)])];
  }
  root.YELivePrices = {
    init, setAssets, start, stop, rate, at, state,
    codes,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
})(window);
