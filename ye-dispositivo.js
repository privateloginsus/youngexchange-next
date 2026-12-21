// Verifica del dispositivo (grafica: anteprima-verifica-dispositivo.html).
// Il controllo vero è nel database e nella funzione ye-device-2fa: qui solo identificativo del dispositivo,
// schermata "Verifica di sicurezza", elenco dei dispositivi fidati e strumenti di amministrazione.
// Va caricato PRIMA di app.js: l'identificativo serve alla creazione del client Supabase.
// Le funzioni pure e il flusso sono testati in tests/ye-dispositivo.test.js.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEDevice = api;
})(globalThis, function (root) {
  'use strict';

  const STORAGE_KEY = 'ye_device';
  const HEADER = 'x-ye-device';
  const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
  const FUNCTION = 'ye-device-2fa';
  const RESEND_SECONDS = 45;
  const MODES = ['off', 'email', 'email_sms'];
  const LANGS = ['it', 'en', 'fr', 'de', 'es'];
  const REQUIRED_RE = /verifica del dispositivo richiesta/i;

  // ---------- Funzioni pure ----------
  // 32 byte casuali → base64url senza "=" (43 caratteri [A-Za-z0-9_-]).
  function newToken(cryptoObj) {
    const bytes = new Uint8Array(32);
    cryptoObj.getRandomValues(bytes);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Codice salvato se valido, altrimenti nuovo; senza storage resta solo per questa sessione.
  function loadToken(storage, cryptoObj) {
    let saved = null;
    try { saved = storage ? storage.getItem(STORAGE_KEY) : null; } catch (e) { saved = null; }
    if (typeof saved === 'string' && TOKEN_RE.test(saved)) return { token: saved, persisted: true };
    if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') return { token: null, persisted: false };
    const token = newToken(cryptoObj);
    let persisted = false;
    try { if (storage) { storage.setItem(STORAGE_KEY, token); persisted = storage.getItem(STORAGE_KEY) === token; } } catch (e) { persisted = false; }
    return { token, persisted };
  }

  const isFunctionUrl = url => /\/functions\/v1\//.test(String(url || ''));
  // Le funzioni Edge non accettano x-ye-device nel CORS: l'intestazione si toglie solo lì (il codice viaggia nel body).
  function stripFunctionHeader(input, init) {
    const url = typeof input === 'string' ? input : input && (input.url || input.href) || String(input || '');
    if (!isFunctionUrl(url) || !init || !init.headers) return init;
    const HeadersCtor = root.Headers;
    if (HeadersCtor && (init.headers instanceof HeadersCtor || !Array.isArray(init.headers))) {
      const h = new HeadersCtor(init.headers);
      h.delete(HEADER);
      return Object.assign({}, init, { headers: h });
    }
    return Object.assign({}, init, { headers: init.headers.filter(([k]) => String(k).toLowerCase() !== HEADER) });
  }

  const one = d => {
    let o = d;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
    return Array.isArray(o) ? o[0] : o;
  };
  const bool = v => v === true || v === 'true';
  // Risposta di ye_device_status → {mode, trusted, email_ok, sms_ok, has_phone, phone_masked, trust_days}.
  function normStatus(d) {
    const o = one(d);
    if (!o || typeof o !== 'object' || !MODES.includes(o.mode)) throw new Error('device_status_invalid');
    const days = Math.round(Number(o.trust_days));
    return {
      mode: o.mode, trusted: bool(o.trusted), email_ok: bool(o.email_ok), sms_ok: bool(o.sms_ok), has_phone: bool(o.has_phone),
      phone_masked: typeof o.phone_masked === 'string' ? o.phone_masked : '', trust_days: days > 0 && days <= 3650 ? days : 30
    };
  }
  const needsVerification = s => !!s && s.mode !== 'off' && !s.trusted;
  const stepList = s => s && s.mode === 'email' ? ['email'] : ['email', 'sms'];
  const firstStep = s => s && s.mode === 'email_sms' && s.email_ok ? 'sms' : 'email';

  function maskEmail(email) {
    const s = String(email || ''), at = s.lastIndexOf('@');
    if (at < 1) return '';
    return s.slice(0, 1) + '***' + s.slice(at);
  }
  function maskPhone(e164) {
    const s = String(e164 || '');
    const p = PREFIXES.find(x => s.startsWith(x.code));
    const digits = (p ? s.slice(p.code.length) : s).replace(/\D/g, '');
    return (p ? p.code + ' ' : '') + '••• •••' + digits.slice(-3);
  }

  // Prefissi ammessi per i cellulari: lunghezza del numero nazionale e cifre iniziali dei cellulari.
  const PREFIXES = [
    { code: '+39', label: '+39 IT', len: [9, 10], start: /^3/, trunk: false },
    { code: '+41', label: '+41 CH', len: [9, 9], start: /^7/, trunk: true },
    { code: '+33', label: '+33 FR', len: [9, 9], start: /^[67]/, trunk: true },
    { code: '+49', label: '+49 DE', len: [10, 11], start: /^1[5-7]/, trunk: true },
    { code: '+34', label: '+34 ES', len: [9, 9], start: /^[67]/, trunk: false },
    { code: '+44', label: '+44 UK', len: [10, 10], start: /^7/, trunk: true },
    { code: '+1', label: '+1 US/CA', len: [10, 10], start: /^[2-9]/, trunk: false }
  ];
  // Numero nazionale → formato internazionale (+39333…), oppure null se il formato non è valido.
  function normalizePhone(prefix, raw) {
    const p = PREFIXES.find(x => x.code === prefix);
    const s = String(raw || '').trim();
    if (!p || !s || /[^\d\s().+-]/.test(s)) return null;
    let d = s.replace(/[\s().-]/g, '');
    const cc = p.code.slice(1);
    if (d.startsWith('+')) { if (!d.startsWith('+' + cc)) return null; d = d.slice(1 + cc.length); }
    else if (d.startsWith('00' + cc)) d = d.slice(2 + cc.length);
    if (/\D/.test(d)) return null;
    if (p.trunk && d.startsWith('0')) d = d.slice(1);
    if (p.code === '+1' && d.length === 11 && d.startsWith('1')) d = d.slice(1);
    if (d.length < p.len[0] || d.length > p.len[1] || !p.start.test(d)) return null;
    return p.code + d;
  }

  // Esito della funzione → messaggio tradotto + codice ricevuto nel campo error (mostrato tra parentesi).
  const ERROR_KEYS = {
    unauthorized: 'dvErrUnauthorized', network: 'dvErrNetwork',
    expired: 'dvErrExpired', too_many_attempts: 'dvErrTooMany', no_code: 'dvErrNoCode', rate_limited: 'dvErrRateLimited',
    email_first: 'dvErrEmailFirst', invalid_phone: 'dvErrInvalidPhone', country_not_supported: 'dvErrCountry',
    phone_in_use: 'dvErrPhoneInUse', phone_locked: 'dvErrPhoneLocked', send_failed: 'dvErrSendFailed', disabled: 'dvErrDisabled'
  };
  function errorInfo(r) {
    const code = r && typeof r.error === 'string' ? r.error : '';
    const info = (() => {
      if (code === 'invalid_code') {
        const n = Math.round(Number(r.attempts_left));
        if (!(r.attempts_left != null && n >= 0)) return { key: 'dvErrInvalidCodeNoCount' };
        if (n === 0) return { key: 'dvErrTooMany' };
        return n === 1 ? { key: 'dvErrInvalidCodeLast' } : { key: 'dvErrInvalidCode', vars: { n } };
      }
      if (code === 'cooldown') {
        const sec = Math.round(Number(r.retry_after));
        return { key: 'dvErrCooldown', vars: { s: sec > 0 ? sec : RESEND_SECONDS } };
      }
      return { key: ERROR_KEYS[code] || 'dvErrGeneric' };
    })();
    if (code) info.code = code.slice(0, 80);
    return info;
  }
  // Copia della risposta senza dati sensibili, per la console.
  const SECRET_KEYS = /^(device_token|p_token|token|code|otp|phone|access_token|refresh_token|jwt|secret)$/i;
  function safeForLog(o) {
    if (!o || typeof o !== 'object') return o;
    if (Array.isArray(o)) return o.map(safeForLog);
    const out = {};
    for (const [k, v] of Object.entries(o)) out[k] = SECRET_KEYS.test(k) ? '[nascosto]' : v && typeof v === 'object' ? safeForLog(v) : v;
    return out;
  }
  function normResult(d) {
    const o = one(d);
    if (!o || typeof o !== 'object') return { ok: false, error: 'unknown' };
    return o.ok === true ? o : Object.assign({}, o, { ok: false, error: typeof o.error === 'string' ? o.error : 'unknown' });
  }

  // Inserimento nelle 6 caselle: un codice intero si distribuisce dall'inizio, cifre parziali dalla casella corrente.
  function fillDigits(values, index, text) {
    const out = Array.from({ length: 6 }, (_, i) => String(values && values[i] || '').replace(/\D/g, '').slice(0, 1));
    const d = String(text || '').replace(/\D/g, '');
    if (!d) return { values: out, next: index };
    const from = d.length >= 6 ? 0 : Math.max(0, Math.min(5, index));
    const chunk = d.slice(0, 6 - from).split('');
    chunk.forEach((c, k) => { out[from + k] = c; });
    return { values: out, next: Math.min(from + chunk.length, 5) };
  }

  // Dispositivo dell'elenco → nome leggibile ("Chrome su Windows").
  function deviceName(row, parseUA) {
    const ua = row && (row.user_agent || row.ua);
    const p = ua && typeof parseUA === 'function' ? parseUA(ua) : null;
    if (p && p.browser && p.os) return { browser: p.browser, os: p.os };
    const label = row && (row.label || row.device_name || row.name);
    if (label) return { label: String(label) };
    if (p && (p.browser || p.os)) return { label: p.browser || p.os };
    return { label: null };
  }
  function normDevices(d) {
    let list = d;
    if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = []; } }
    if (list && !Array.isArray(list) && Array.isArray(list.devices)) list = list.devices;
    if (!Array.isArray(list)) return [];
    return list.filter(r => r && typeof r === 'object').map(r => ({
      id: r.id != null ? String(r.id) : '', user_agent: r.user_agent || r.ua || '', label: r.label || r.device_name || r.name || '',
      last_seen: r.last_seen_at || r.last_used_at || r.last_seen || r.updated_at || r.created_at || null,
      expires: r.expires_at || r.trusted_until || r.expires || null,
      current: bool(r.current) || bool(r.is_current) || bool(r.this_device)
    }));
  }

  // ---------- Flusso della verifica (indipendente dal DOM) ----------
  // o = {rpc(name, args) → data, invoke(body) → risposta, token, lang(), timers?, onChange(state), onDone(), log?(level, msg, data)}
  function createFlow(o) {
    const T = o.timers || { setInterval: (f, ms) => setInterval(f, ms), clearInterval: id => clearInterval(id) };
    const s = { step: 'loading', status: null, steps: ['email', 'sms'], busy: false, error: null, info: null,
      resend: { email: 0, sms: 0 }, phoneMasked: '', registering: false, remember: true, codeNonce: 0, trustedByServer: false };
    const timers = { email: null, sms: null };
    let alive = true;
    const log = typeof o.log === 'function' ? o.log : () => {};
    const emit = () => { if (alive && o.onChange) o.onChange(s); };
    const stop = ch => { if (timers[ch] != null) T.clearInterval(timers[ch]); timers[ch] = null; };
    const countdown = (ch, sec) => {
      stop(ch);
      s.resend[ch] = Math.max(0, Math.ceil(Number(sec) || 0));
      if (!s.resend[ch]) return;
      timers[ch] = T.setInterval(() => {
        s.resend[ch] = Math.max(0, s.resend[ch] - 1);
        if (!s.resend[ch]) stop(ch);
        emit();
      }, 1000);
    };
    const call = async (action, extra) => {
      try { return normResult(await o.invoke(Object.assign({ action, device_token: o.token, lang: o.lang() }, extra || {}))); }
      catch (e) { return { ok: false, error: 'network' }; }
    };
    const setStatus = st => { s.status = st; s.steps = stepList(st); };
    async function loadStatus() { setStatus(normStatus(await o.rpc('ye_device_status', { p_token: o.token }))); return s.status; }

    async function handleError(r, ch) {
      const info = errorInfo(r);
      log('error', 'risposta non ok da ' + FUNCTION + ' (error = ' + (info.code || '—') + ')', safeForLog(r));
      // unauthorized: il messaggio resta visibile; l'utente può uscire con "Esci" e accedere di nuovo.
      if (r.error === 'cooldown') { countdown(ch, info.vars.s); s.info = info; s.error = null; return; }
      if (r.error === 'disabled') {
        try { if (!needsVerification(await loadStatus())) { finish(); return; } } catch (e) { /* messaggio sotto */ }
      }
      if (r.error === 'email_first' && s.status) { s.status.email_ok = false; s.step = 'email'; s.codeNonce++; }
      if (['invalid_code', 'expired', 'too_many_attempts', 'no_code'].includes(r.error)) s.codeNonce++;
      if (['expired', 'too_many_attempts', 'no_code'].includes(r.error) || info.key === 'dvErrTooMany') countdown(ch, 0);
      s.error = info; s.info = null;
    }
    async function send(ch, action, extra) {
      if (s.busy) return null;
      s.busy = true; s.error = null; s.info = { key: 'dvSending' }; emit();
      const r = await call(action, extra);
      s.busy = false; s.info = null;
      if (!alive) return r;
      if (r.ok) { log('info', action + ': ok', safeForLog(r)); s.info = { key: 'dvCodeSent' }; countdown(ch, RESEND_SECONDS); }
      else await handleError(r, ch);
      emit();
      return r;
    }
    async function verify(ch, action, code) {
      if (s.busy) return;
      if (!/^\d{6}$/.test(String(code || ''))) { s.error = { key: 'dvErrCodeIncomplete' }; emit(); return; }
      s.busy = true; s.error = null; s.info = null; emit();
      const r = await call(action, { code: String(code), remember: !!s.remember });
      if (!alive) return;
      if (!r.ok) { s.busy = false; await handleError(r, ch); emit(); return; }
      if (r.trusted === true) s.trustedByServer = true;
      let st = null;
      try { st = await loadStatus(); } catch (e) { st = null; }
      s.busy = false;
      if (!alive) return;
      if (s.trustedByServer || (st && !needsVerification(st))) { stop('email'); stop('sms'); s.step = 'done'; s.error = null; s.info = null; emit(); return; }
      if (!st) { s.error = { key: 'dvErrStatus', code: 'ye_device_status' }; emit(); return; }
      if (ch === 'email' && st.mode === 'email_sms') { st.email_ok = true; await enterSms(); return; }
      s.error = { key: 'dvErrGeneric' }; emit();
    }
    async function enterSms() {
      s.error = null; s.info = null;
      if (s.status && s.status.has_phone) {
        s.registering = false; s.phoneMasked = s.status.phone_masked || ''; s.step = 'sms'; s.codeNonce++; emit();
        await send('sms', 'send_sms');
        return;
      }
      s.registering = true; s.step = 'phone'; emit();
    }
    async function start(pre) {
      alive = true; s.error = null; s.info = null; s.step = 'loading'; s.trustedByServer = false; emit();
      try { if (pre) setStatus(pre); else await loadStatus(); }
      catch (e) {
        log('error', 'ye_device_status non riuscita', { code: e && e.code, message: e && e.message });
        s.step = 'error'; s.error = { key: 'dvErrStatus', code: String((e && (e.code || e.message)) || 'ye_device_status').slice(0, 80) }; emit(); return;
      }
      if (!needsVerification(s.status)) { log('info', 'verifica non necessaria: nessun codice inviato'); finish(); return; }
      if (firstStep(s.status) === 'sms') {
        log('info', 'email_ok = true: il passaggio email viene saltato (nessun send_email), si passa all’SMS');
        await enterSms(); return;
      }
      s.step = 'email'; s.codeNonce++; emit();
      log('info', 'passaggio email: chiamo ' + FUNCTION + ' con action send_email');
      await send('email', 'send_email');
    }
    async function submitPhone(prefix, raw) {
      if (s.busy) return;
      const phone = normalizePhone(prefix, raw);
      if (!phone) { s.error = { key: 'dvErrInvalidPhone' }; s.info = null; emit(); return; }
      s.busy = true; s.error = null; s.info = { key: 'dvSending' }; emit();
      const r = await call('send_sms', { phone });
      s.busy = false; s.info = null;
      if (!alive) return;
      if (r.ok) {
        s.phoneMasked = maskPhone(phone); s.step = 'sms'; s.codeNonce++; s.info = { key: 'dvCodeSent' };
        countdown('sms', RESEND_SECONDS); emit(); return;
      }
      await handleError(r, 'sms'); emit();
    }
    function changeNumber() {
      if (!s.registering || s.busy || s.step !== 'sms') return;
      stop('sms'); s.resend.sms = 0; s.step = 'phone'; s.error = null; s.info = null; emit();
    }
    function finish() { alive = false; stop('email'); stop('sms'); o.onDone(); }
    function destroy() { alive = false; stop('email'); stop('sms'); }
    return {
      state: s, start, retry: () => start(),
      sendEmail: () => send('email', 'send_email'), verifyEmail: code => verify('email', 'verify_email', code),
      sendSms: () => send('sms', 'send_sms'), verifySms: code => verify('sms', 'verify_sms', code),
      submitPhone, changeNumber, finish, destroy,
      setRemember: v => { s.remember = !!v; }
    };
  }

  // Perché la verifica serve o no, in parole semplici (per la console).
  function statusReason(st) {
    if (!st) return 'stato non disponibile';
    if (st.mode === 'off') return "verifica spenta (mode = 'off'): nessun codice viene inviato";
    if (st.trusted) return 'dispositivo già fidato (trusted = true) per questo identificativo: nessun codice viene inviato';
    if (firstStep(st) === 'sms') return 'verifica richiesta (mode = ' + st.mode + '), ma email_ok = true: si parte dall’SMS senza send_email';
    return 'verifica richiesta (mode = ' + st.mode + '): si parte dall’email con send_email';
  }
  const pure = { STORAGE_KEY, HEADER, RESEND_SECONDS, PREFIXES, newToken, loadToken, stripFunctionHeader, normStatus, needsVerification, stepList, firstStep,
    maskEmail, maskPhone, normalizePhone, errorInfo, normResult, safeForLog, statusReason, fillDigits, deviceName, normDevices, createFlow, isDeviceError: e => REQUIRED_RE.test(errText(e)) };
  function errText(e) {
    if (e == null) return '';
    if (typeof e === 'string') return e;
    return [e.message, e.details, e.hint, e.error_description].filter(v => typeof v === 'string').join(' ');
  }
  if (!root.document) return pure;

  // ---------- Browser ----------
  // Identificativo creato subito, prima del client Supabase (app.js). Mai scritto in console o nei messaggi.
  const TOKEN = loadToken((() => { try { return root.localStorage; } catch (e) { return null; } })(), root.crypto).token;

  let ctx = null, flow = null, view = null, pending = null, lastErrAt = 0, devCache = null, gateEmail = '';
  const t = (k, v) => root.YEI18N && typeof root.YEI18N.t === 'function' ? root.YEI18N.t(k, v) : k;
  const lang = () => { const l = root.YEI18N && root.YEI18N.language; return LANGS.includes(l) ? l : 'it'; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = v => {
    const d = new Date(v);
    if (!v || isNaN(d)) return '';
    return root.YEI18N && root.YEI18N.formatDate ? root.YEI18N.formatDate(d, { dateStyle: 'short', timeStyle: 'short' }) : d.toLocaleString();
  };

  async function rpc(name, args) {
    const r = await ctx.sb.rpc(name, args);
    if (r.error) throw r.error;
    return r.data;
  }
  // Diagnostica in console: mai token, codici o numero completo.
  function log(level, msg, data) {
    const c = root.console;
    if (!c) return;
    const f = level === 'error' ? c.error : level === 'warn' ? c.warn : c.info;
    if (data === undefined) f.call(c, '[YEDevice] ' + msg); else f.call(c, '[YEDevice] ' + msg, data);
  }
  async function invoke(body) {
    log('info', 'invoke ' + FUNCTION, { action: body.action, lang: body.lang, device_token: body.device_token ? 'presente (' + String(body.device_token).length + ' caratteri)' : 'ASSENTE',
      code: body.code ? 'presente' : undefined, phone: body.phone ? 'presente' : undefined, remember: body.remember });
    let r;
    try { r = await ctx.sb.functions.invoke(FUNCTION, { body }); }
    catch (e) { log('error', 'invoke non riuscita', { name: e && e.name, message: e && e.message }); return { ok: false, error: 'network' }; }
    const res = r.response || (r.error && r.error.context);
    const status = res && typeof res.status === 'number' ? res.status : null;
    if (r.data != null && !r.error) {
      log('info', 'risposta ' + FUNCTION + ' HTTP ' + status, safeForLog(one(r.data)));
      return r.data;
    }
    if (res && typeof res.json === 'function') {
      try {
        const data = await (typeof res.clone === 'function' ? res.clone() : res).json();
        log('warn', 'risposta ' + FUNCTION + ' HTTP ' + status, safeForLog(data));
        if (data && typeof data === 'object' && typeof data.error === 'string') return data;
        return Object.assign({}, data, { ok: false, error: data && (data.code || data.message) ? String(data.code || data.message) : 'http_' + status });
      } catch (e) { /* corpo non JSON */ }
      log('error', 'risposta ' + FUNCTION + ' HTTP ' + status + ' senza JSON');
      return { ok: false, error: 'http_' + status };
    }
    // Richiesta mai arrivata alla funzione (rete, CORS, funzione non raggiungibile).
    log('error', FUNCTION + ' non raggiungibile', { name: r.error && r.error.name, message: r.error && r.error.message });
    return { ok: false, error: 'network' };
  }
  // Riepilogo di Authorization senza il token: tipo, ruolo e scadenza del JWT.
  function authSummary(h) {
    const v = h && h.get ? h.get('Authorization') : null;
    if (!v) return 'ASSENTE';
    const tok = v.replace(/^Bearer\s+/i, '');
    if (/^sb_(publishable|secret)_/.test(tok)) return 'Bearer chiave API (NON è il JWT dell’utente)';
    const parts = tok.split('.');
    if (parts.length !== 3) return 'Bearer non JWT';
    try {
      const p = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      return 'Bearer JWT (role = ' + p.role + ', aal = ' + (p.aal || '—') + ', scade ' + new Date(p.exp * 1000).toISOString() + ')';
    } catch (e) { return 'Bearer JWT non leggibile'; }
  }
  const deviceFetch = (input, init) => {
    const next = stripFunctionHeader(input, init);
    const url = typeof input === 'string' ? input : input && (input.url || input.href) || '';
    if (isFunctionUrl(url) && root.Headers) {
      const h = new root.Headers(next && next.headers);
      log('info', 'richiesta ' + ((next && next.method) || 'GET') + ' ' + String(url).split('?')[0], {
        intestazioni: Array.from(h.keys()), Authorization: authSummary(h), 'x-ye-device': h.has(HEADER) ? 'presente' : 'tolta (il codice è nel corpo: device_token)' });
    }
    return root.fetch(input, next);
  };

  // ---- Schermata "Verifica di sicurezza" ----
  function createView(handlers) {
    const el = document.createElement('div');
    el.className = 'yedv';
    el.id = 'yeDeviceGate';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'yedvTitle');
    el.setAttribute('data-ye-i18n-manual', '');
    el.innerHTML = '<div class="yedv-box"><div class="yedv-brand"><div class="yedv-bl"><span class="yedv-logo" aria-hidden="true">Y</span>YoungExchange</div>' +
      '<button type="button" class="yedv-out" data-a="out"></button></div><div class="yedv-steps" aria-hidden="true"></div>' +
      '<div class="yedv-body" aria-live="polite"></div><p class="yedv-note"></p></div>';
    const inerted = [];
    for (const n of Array.from(document.body.children)) {
      if (n === el || n.id === 'toast' || n.tagName === 'SCRIPT' || n.hasAttribute('inert')) continue;
      n.setAttribute('inert', ''); inerted.push(n);
    }
    document.body.append(el);
    document.documentElement.classList.add('yedv-lock');
    const body = el.querySelector('.yedv-body'), bar = el.querySelector('.yedv-steps');
    let key = '', boxes = [], state = null;
    const q = sel => el.querySelector(sel);
    const code = () => boxes.map(b => b.value).join('');

    function codeBoxes(onComplete) {
      const wrap = q('.yedv-codes');
      boxes = [];
      for (let i = 0; i < 6; i++) {
        const x = document.createElement('input');
        x.type = 'text'; x.inputMode = 'numeric'; x.maxLength = i ? 1 : 6; x.autocomplete = i ? 'off' : 'one-time-code';
        x.setAttribute('pattern', '[0-9]*'); x.setAttribute('aria-label', t('dvDigit', { n: i + 1 }));
        wrap.append(x); boxes.push(x);
      }
      const apply = (i, text) => {
        const r = fillDigits(boxes.map(b => b.value), i, text);
        boxes.forEach((b, k) => { b.value = r.values[k]; });
        boxes[r.next].focus();
        changed();
        if (r.values.every(Boolean)) onComplete(code());
      };
      const changed = () => { wrap.classList.remove('bad'); if (state && state.error) { state.error = null; patch(state); } else syncButtons(); };
      boxes.forEach((x, i) => {
        x.addEventListener('input', () => {
          const d = x.value.replace(/\D/g, '');
          if (d.length > 1) { apply(i, d); return; }
          x.value = d;
          changed();
          if (d && boxes[i + 1]) boxes[i + 1].focus();
          if (boxes.every(b => b.value)) onComplete(code());
        });
        x.addEventListener('keydown', e => {
          if (e.key === 'Backspace' && !x.value && boxes[i - 1]) { e.preventDefault(); boxes[i - 1].value = ''; boxes[i - 1].focus(); changed(); }
          else if (e.key === 'ArrowLeft' && boxes[i - 1]) { e.preventDefault(); boxes[i - 1].focus(); }
          else if (e.key === 'ArrowRight' && boxes[i + 1]) { e.preventDefault(); boxes[i + 1].focus(); }
          else if (e.key === 'Enter') { e.preventDefault(); onComplete(code()); }
        });
        x.addEventListener('paste', e => {
          const text = (e.clipboardData || root.clipboardData)?.getData('text') || '';
          if (!/\d/.test(text)) return;
          e.preventDefault();
          apply(i, text);
        });
        x.addEventListener('focus', () => { try { x.select(); } catch (err) { /* campo non selezionabile */ } });
      });
    }

    function stepBar(s) {
      const n = s.steps.length + 1;
      const idx = s.step === 'done' ? n : s.step === 'email' ? 0 : s.step === 'phone' || s.step === 'sms' ? 1 : -1;
      bar.innerHTML = Array.from({ length: n }, (_, i) => '<i class="' + (idx === n || i < idx ? 'on' : i === idx ? 'cur' : '') + '"></i>').join('');
      bar.hidden = idx < 0;
    }
    const kicker = (s, ch) => '<div class="yedv-kick">' + esc(ch === 'email' ? t('dvStepEmail', { n: 1, total: s.steps.length }) : t('dvStepSms', { n: 2, total: s.steps.length })) + '</div>';
    const remember = s => '<label class="yedv-chk"><input type="checkbox" id="yedvRem"' + (s.remember ? ' checked' : '') + '> <span>' +
      esc(t('dvRemember', { days: s.status ? s.status.trust_days : 30 })) + '</span></label>';
    const msgs = '<p class="yedv-er" id="yedvErr" role="alert"></p><p class="yedv-info" id="yedvInfo" role="status"></p>';

    function render(s) {
      const prev = { px: q('#yedvPx')?.value, pn: q('#yedvPn')?.value, step: body.dataset.step };
      stepBar(s);
      body.dataset.step = s.step;
      q('[data-a="out"]').textContent = t('dvSignOut');
      q('.yedv-note').textContent = t('dvNote');
      const user = handlers.email ? maskEmail(handlers.email()) : '';
      if (s.step === 'loading') body.innerHTML = '<div class="yedv-c"><span class="yedv-spin" aria-hidden="true"></span><h1 id="yedvTitle">' + esc(t('dvTitle')) + '</h1><p class="yedv-sub">' + esc(t('dvLoading')) + '</p></div>';
      else if (s.step === 'error') body.innerHTML = '<div class="yedv-c"><div class="yedv-ic warn" aria-hidden="true">!</div><h1 id="yedvTitle">' + esc(t('dvTitle')) + '</h1>' + msgs +
        '<button type="button" class="yedv-btn" data-a="retry">' + esc(t('dvRetry')) + '</button></div>';
      else if (s.step === 'email') body.innerHTML = kicker(s, 'email') + '<h1 id="yedvTitle">' + esc(t('dvEmailTitle')) + '</h1><p class="yedv-sub">' +
        t('dvEmailSub', { email: '<b>' + esc(user || '—') + '</b>' }) + '</p><form class="yedv-form" data-f="code" novalidate><div class="yedv-codes" role="group" aria-label="' + esc(t('dvCodeGroup')) + '"></div>' + msgs + remember(s) +
        '<button type="submit" class="yedv-btn" id="yedvGo">' + esc(t('dvVerify')) + '</button></form><div class="yedv-row"><span>' + esc(t('dvNotReceived')) + '</span><button type="button" class="yedv-lnk" data-a="resend" id="yedvResend"></button></div>';
      else if (s.step === 'phone') body.innerHTML = kicker(s, 'sms') + '<h1 id="yedvTitle">' + esc(t('dvPhoneTitle')) + '</h1><p class="yedv-sub">' + esc(t('dvPhoneSub')) + '</p>' +
        '<form class="yedv-form" data-f="phone" novalidate><label for="yedvPn">' + esc(t('dvPhoneLabel')) + '</label><div class="yedv-ph"><select id="yedvPx" aria-label="' + esc(t('dvPrefixLabel')) + '">' +
        PREFIXES.map(p => '<option value="' + p.code + '">' + esc(p.label) + '</option>').join('') + '</select><input id="yedvPn" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="333 123 4567" maxlength="20" aria-describedby="yedvErr"></div>' +
        msgs + '<button type="submit" class="yedv-btn" id="yedvGo">' + esc(t('dvSendSms')) + '</button></form>';
      else if (s.step === 'sms') body.innerHTML = kicker(s, 'sms') + '<h1 id="yedvTitle">' + esc(t('dvSmsTitle')) + '</h1><p class="yedv-sub">' + t('dvSmsSub', { phone: '<b>' + esc(s.phoneMasked || '—') + '</b>' }) + '</p>' +
        '<form class="yedv-form" data-f="code" novalidate><div class="yedv-codes" role="group" aria-label="' + esc(t('dvCodeGroup')) + '"></div>' + msgs + remember(s) +
        '<button type="submit" class="yedv-btn" id="yedvGo">' + esc(t('dvConfirm')) + '</button></form><div class="yedv-row">' +
        (s.registering ? '<button type="button" class="yedv-lnk" data-a="change">' + esc(t('dvChangeNumber')) + '</button>' : '<span>' + esc(t('dvNotReceived')) + '</span>') +
        '<button type="button" class="yedv-lnk" data-a="resend" id="yedvResend"></button></div>';
      else if (s.step === 'done') body.innerHTML = '<div class="yedv-c"><div class="yedv-ic" aria-hidden="true">✓</div><h1 id="yedvTitle">' + esc(t('dvDoneTitle')) + '</h1><p class="yedv-sub">' +
        esc(s.remember ? t('dvDoneSub', { days: s.status ? s.status.trust_days : 30 }) : t('dvDoneSubSession')) + '</p><button type="button" class="yedv-btn" data-a="go">' + esc(t('dvGo')) + '</button></div>';
      boxes = [];
      if (q('.yedv-codes')) codeBoxes(c => { if (!state.busy) (state.step === 'sms' ? handlers.verifySms : handlers.verifyEmail)(c); });
      const rem = q('#yedvRem');
      if (rem) rem.addEventListener('change', () => handlers.setRemember(rem.checked));
      const pn = q('#yedvPn'), px = q('#yedvPx');
      if (px) {
        px.value = prev.step === 'phone' && prev.px ? prev.px : ({ fr: '+33', de: '+49', es: '+34' }[lang()] || '+39');
        if (prev.step === 'phone' && prev.pn) pn.value = prev.pn;
        pn.addEventListener('input', () => { if (state.error) { state.error = null; patch(state); } else syncButtons(); });
      }
      const form = q('form');
      if (form) form.addEventListener('submit', e => {
        e.preventDefault();
        if (state.busy) return;
        if (form.dataset.f === 'phone') handlers.submitPhone(px.value, pn.value);
        else (state.step === 'sms' ? handlers.verifySms : handlers.verifyEmail)(code());
      });
      const first = boxes[0] || pn || q('[data-a="go"]') || q('[data-a="retry"]');
      if (first) first.focus();
    }
    function syncButtons() {
      if (!state) return;
      const go = q('#yedvGo');
      if (go) go.disabled = state.busy || (boxes.length ? boxes.some(b => !b.value) : !(q('#yedvPn')?.value.replace(/\D/g, '').length >= 6));
    }
    function patch(s) {
      state = s;
      el.setAttribute('aria-busy', String(!!s.busy));
      const err = q('#yedvErr'), info = q('#yedvInfo');
      const withCode = m => t(m.key, m.vars) + (m.code ? ' (' + m.code + ')' : '');
      if (err) err.textContent = s.error ? withCode(s.error) : '';
      if (info) info.textContent = !s.error && s.info ? withCode(s.info) : '';
      const codes = q('.yedv-codes');
      if (codes) codes.classList.toggle('bad', !!s.error && /Code|Expired|TooMany|NoCode/.test(s.error.key));
      const rs = q('#yedvResend'), left = s.resend[s.step === 'sms' ? 'sms' : 'email'];
      if (rs) { rs.textContent = left > 0 ? t('dvResendIn', { s: left }) : t('dvResend'); rs.disabled = s.busy || left > 0; }
      const ch = q('[data-a="change"]');
      if (ch) ch.disabled = !!s.busy;
      syncButtons();
    }
    function update(s) {
      state = s;
      const k = s.step + '|' + lang() + '|' + s.codeNonce;
      if (k !== key) { key = k; render(s); }
      patch(s);
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (!b || b.disabled) return;
      const a = b.dataset.a;
      if (a === 'out') handlers.signOut();
      else if (a === 'resend') (state.step === 'sms' ? handlers.sendSms : handlers.sendEmail)();
      else if (a === 'change') handlers.changeNumber();
      else if (a === 'retry') handlers.retry();
      else if (a === 'go') handlers.finish();
    });
    // Tab resta dentro la schermata (il resto della pagina è inert).
    el.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('input:not([disabled]),button:not([disabled]),select:not([disabled])')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
    const onLang = () => { key = ''; if (state) update(state); };
    root.addEventListener('ye:languagechange', onLang);
    return {
      update,
      remove() {
        root.removeEventListener('ye:languagechange', onLang);
        inerted.forEach(n => n.removeAttribute('inert'));
        document.documentElement.classList.remove('yedv-lock');
        el.remove();
      }
    };
  }

  function close(ok) {
    const p = pending;
    if (!p) return;
    pending = null;
    if (flow) flow.destroy();
    if (view) view.remove();
    flow = null; view = null; devCache = null;
    p.resolve(ok);
    if (ok && p.reverify && ctx && typeof ctx.rerender === 'function' && location.hash !== p.hash) ctx.rerender();
  }
  async function signOut() {
    close(false);
    try { await ctx.sb.auth.signOut({ scope: 'local' }); } catch (e) { /* già disconnesso */ }
    if (ctx && typeof ctx.exit === 'function') ctx.exit();
  }
  function openGate(status, opts) {
    if (pending) return pending.promise;
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    pending = { promise, resolve, reverify: !!(opts && opts.reverify), hash: location.hash };
    flow = createFlow({
      rpc, invoke, token: TOKEN, lang, log,
      onChange: s => { if (view) view.update(s); },
      onDone: () => close(true)
    });
    view = createView({
      email: () => gateEmail || (ctx.email && ctx.email()) || '',
      verifyEmail: c => flow && flow.verifyEmail(c), verifySms: c => flow && flow.verifySms(c),
      sendEmail: () => flow && flow.sendEmail(), sendSms: () => flow && flow.sendSms(),
      submitPhone: (p, n) => flow && flow.submitPhone(p, n), changeNumber: () => flow && flow.changeNumber(),
      setRemember: v => flow && flow.setRemember(v), retry: () => flow && flow.retry(), finish: () => flow && flow.finish(), signOut
    });
    view.update(flow.state);
    flow.start(status || undefined);
    return promise;
  }

  // Dopo l'accesso (app.js enter): true = si può entrare; false = l'utente è uscito.
  async function ensure(opts) {
    if (!ctx || !ctx.sb) { log('warn', 'controllo saltato: client Supabase non disponibile'); return true; }
    if (!TOKEN) { log('warn', 'controllo saltato: identificativo del dispositivo non creato (crypto non disponibile)'); return true; }
    gateEmail = opts && opts.email ? String(opts.email) : '';
    if (pending) return pending.promise;
    let status = null, raw;
    try {
      raw = await rpc('ye_device_status', { p_token: TOKEN });
      status = normStatus(raw);
      log('info', 'ye_device_status', safeForLog(status));
      log('info', statusReason(status));
    } catch (e) {
      log('error', 'ye_device_status non valida o non riuscita', raw !== undefined ? { risposta: safeForLog(one(raw)) } : { code: e && e.code, message: e && e.message });
      status = null;
    }
    if (status && !needsVerification(status)) return true;
    return openGate(status);
  }
  // Il database ha rifiutato un'operazione con "Verifica del dispositivo richiesta": la verifica si riapre
  // sopra la finestra dell'operazione, che resta aperta con i dati inseriti.
  async function onDeviceError() {
    if (!ctx || pending || Date.now() - lastErrAt < 2000) return;
    lastErrAt = Date.now();
    let status = null;
    try { status = normStatus(await rpc('ye_device_status', { p_token: TOKEN })); log('info', 'operazione rifiutata dal server; ye_device_status', safeForLog(status)); log('info', statusReason(status)); }
    catch (e) { log('error', 'ye_device_status non riuscita', { code: e && e.code, message: e && e.message }); status = null; }
    if (pending) return;
    if (status && !needsVerification(status)) { if (ctx.toast) ctx.toast(t('dvRequired')); return; }
    openGate(status, { reverify: true });
  }
  function reset() { close(false); devCache = null; }

  // ---- Sicurezza e impostazioni → Dispositivi fidati ----
  async function loadDevices(force) {
    if (!force && devCache && Date.now() - devCache.at < 15000) return devCache;
    const [st, list] = await Promise.allSettled([rpc('ye_device_status', { p_token: TOKEN }), rpc('ye_my_devices', { p_token: TOKEN })]);
    let status = null;
    try { status = st.status === 'fulfilled' ? normStatus(st.value) : null; } catch (e) { status = null; }
    devCache = { at: Date.now(), status, devices: list.status === 'fulfilled' ? normDevices(list.value) : null };
    return devCache;
  }
  function devicesHtml(data) {
    const parse = root.YESec && root.YESec.parseUA;
    const st = data.status;
    let h = '';
    if (st && st.phone_masked) h += '<div class="yse-row"><div class="yse-ic" aria-hidden="true">☎</div><div class="yse-tx"><b>' + esc(t('dvPhoneLinked')) + '</b><small>' + esc(st.phone_masked) + '</small></div></div>';
    if (!st || st.mode === 'off') {
      if (!st && data.devices == null) return h + '<div class="yse-row" role="alert"><div class="yse-tx"><small>' + esc(t('dvListErr')) + '</small></div><button type="button" class="yse-btn" data-dv="reload">' + esc(t('dvRetry')) + '</button></div>';
      return h + '<div class="yse-row"><div class="yse-ic" aria-hidden="true">○</div><div class="yse-tx"><b>' + esc(t('dvOff')) + '</b><small>' + esc(t('dvOffSub')) + '</small></div></div>';
    }
    if (data.devices == null) return h + '<div class="yse-row" role="alert"><div class="yse-tx"><small>' + esc(t('dvListErr')) + '</small></div><button type="button" class="yse-btn" data-dv="reload">' + esc(t('dvRetry')) + '</button></div>';
    if (!data.devices.length) return h + '<div class="yse-row"><div class="yse-tx"><small>' + esc(t('dvNoDevices')) + '</small></div></div>';
    const list = data.devices.slice().sort((a, b) => (b.current - a.current) || (Date.parse(b.last_seen) || 0) - (Date.parse(a.last_seen) || 0));
    return h + '<ul class="yedv-devs">' + list.map(d => {
      const n = deviceName(d, parse);
      const name = n.browser ? t('dvOn', { browser: n.browser, os: n.os }) : n.label || t('dvUnknownDevice');
      const meta = [d.last_seen ? t('dvLastAccess', { date: fmtDate(d.last_seen) }) : '', d.expires ? t('dvExpires', { date: fmtDate(d.expires) }) : ''].filter(Boolean).join(' · ');
      return '<li class="yse-ev"><span class="yse-dot' + (d.current ? '' : ' off') + '" aria-hidden="true"></span><div class="yse-tx"><b>' + esc(name) + '</b><small>' + esc(meta) + '</small></div>' +
        (d.current ? '<span class="yse-pill ok">' + esc(t('dvThisDevice')) + '</span>' : d.id ? '<button type="button" class="yse-btn dg sm" data-dv="remove" data-id="' + esc(d.id) + '" aria-label="' + esc(t('dvRemove') + ': ' + name) + '">' + esc(t('dvRemove')) + '</button>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  // host: contenitore nella scheda Sicurezza; o = {confirm(title, sub, ok, cls) → Promise<boolean>, toast(msg)}
  async function securityCard(host, o) {
    if (!host || !ctx || !ctx.sb) return;
    const paint = data => { if (host.isConnected) host.innerHTML = devicesHtml(data); };
    if (devCache) paint(devCache); else host.innerHTML = '<div class="yse-ev"><span class="yse-sk" style="width:100%;height:30px"></span></div>';
    if (!host.dataset.dvBound) {
      host.dataset.dvBound = '1';
      host.addEventListener('click', async e => {
        const b = e.target.closest('[data-dv]');
        if (!b || b.disabled) return;
        if (b.dataset.dv === 'reload') { paint(await loadDevices(true)); return; }
        if (b.dataset.dv === 'remove') {
          if (!await o.confirm(t('dvRemoveConfirm'), t('dvRemoveConfirmSub'), t('dvRemove'), 'dg')) return;
          b.disabled = true;
          try { await rpc('ye_revoke_device', { p_id: b.dataset.id }); o.toast(t('dvRemoved')); }
          catch (err) { o.toast(t('dvActionFailed')); b.disabled = false; return; }
          paint(await loadDevices(true));
        }
      });
    }
    if (!devCache || Date.now() - devCache.at >= 15000) paint(await loadDevices(true));
  }
  async function revokeOthers() {
    await rpc('ye_revoke_other_devices', { p_token: TOKEN });
    devCache = null;
  }

  // ---- Amministrazione ----
  const MODE_KEYS = { off: ['dvAdmModeOff', 'dvAdmModeOffDesc'], email: ['dvAdmModeEmail', 'dvAdmModeEmailDesc'], email_sms: ['dvAdmModeSms', 'dvAdmModeSmsDesc'] };
  function statLabel(k) {
    const s = String(k).toLowerCase();
    if (/fail|wrong|invalid/.test(s)) return t('dvAdmStatFailed');
    if (/lock|block/.test(s)) return t('dvAdmStatLocked');
    if (/sms/.test(s)) return t('dvAdmStatSms');
    if (/email|mail/.test(s)) return t('dvAdmStatEmail');
    if (/phone/.test(s)) return t('dvAdmStatPhones');
    if (/device|trust/.test(s)) return t('dvAdmStatDevices');
    if (/user|client|account/.test(s)) return t('dvAdmStatUsers');
    return s.replace(/_/g, ' ');
  }
  // host: contenitore nella sezione Impostazioni; o = {dialog(opts) (yeAdmDialog), toast(msg)}
  async function adminCard(host, o) {
    if (!host || !ctx || !ctx.sb) return;
    const [ov, st] = await Promise.allSettled([rpc('ye_admin_2fa_overview', {}), rpc('ye_device_status', { p_token: TOKEN })]);
    if (!host.isConnected) return;
    const data = ov.status === 'fulfilled' ? one(ov.value) || {} : null;
    let mode = data && MODES.includes(data.mode) ? data.mode : null;
    if (!mode && st.status === 'fulfilled') { try { mode = normStatus(st.value).mode; } catch (e) { mode = null; } }
    const stats = data ? Object.entries(data).filter(([k, v]) => k !== 'mode' && v !== null && v !== '' && isFinite(Number(v)) && typeof v !== 'boolean') : [];
    host.innerHTML = '<section class="card" data-ye-i18n-manual><div class="yeadm-card-head"><h3>' + esc(t('dvAdmTitle')) + '</h3><span class="tag">' + esc(mode ? t(MODE_KEYS[mode][0]) : '—') + '</span></div>' +
      '<p class="small">' + esc(t('dvAdmSub')) + '</p>' +
      (!data ? '<div class="yeadm-alert" role="alert">' + esc(t('dvAdmUnavailable')) + '</div>' : '') +
      '<div class="tabs" role="group" aria-label="' + esc(t('dvAdmTitle')) + '" style="max-width:480px;margin:10px 0">' +
      MODES.map(k => '<button type="button" data-dv-mode="' + k + '" class="' + (mode === k ? 'active' : '') + '" aria-pressed="' + (mode === k) + '">' + esc(t(MODE_KEYS[k][0])) + '</button>').join('') + '</div>' +
      '<p class="small">' + esc(mode ? t(MODE_KEYS[mode][1]) : '') + '</p>' +
      (stats.length ? '<div class="yeadm-grid3">' + stats.map(([k, v]) => '<div class="yeadm-mini"><small>' + esc(statLabel(k)) + '</small><b>' + esc(root.YEI18N ? root.YEI18N.formatNumber(Number(v)) : v) + '</b></div>').join('') + '</div>' : '') + '</section>';
    host.querySelectorAll('[data-dv-mode]').forEach(b => b.addEventListener('click', () => {
      const next = b.dataset.dvMode;
      if (next === mode) return;
      o.dialog({ opener: b, title: t('dvAdmConfirmTitle', { mode: t(MODE_KEYS[next][0]) }), ok: t('dvConfirm'), html: '<p class="small">' + esc(t(MODE_KEYS[next][1])) + '</p>',
        onOk: async () => {
          try { await rpc('ye_admin_set_2fa_mode', { p_mode: next }); }
          catch (e) { o.toast(t('dvActionFailed')); return false; }
          o.toast(t('dvAdmSaved'));
          await adminCard(host, o);
        } });
    }));
  }
  // Scheda cliente: azzera telefono e dispositivi fidati del cliente (conferma obbligatoria).
  function adminReset(o) {
    return o.dialog({ opener: o.opener, danger: true, title: t('dvAdmReset') + ' · ' + (o.label || ''), ok: t('dvAdmResetOk'), html: '<p class="small">' + esc(t('dvAdmResetSub')) + '</p>',
      onOk: async () => {
        try { await rpc('ye_admin_2fa_reset', { p_user: o.userId }); }
        catch (e) { o.toast(t('dvActionFailed')); return false; }
        o.toast(t('dvAdmResetDone'));
      } });
  }

  return Object.assign({}, pure, {
    id: () => TOKEN,
    headers: () => (TOKEN ? { [HEADER]: TOKEN } : {}),
    fetch: deviceFetch,
    init(c) { ctx = c; },
    ensure, blocked: () => !!pending, onDeviceError, reset,
    securityCard, revokeOthers, adminCard, adminReset
  });
});
