// Pagina "Reimposta password": legge la sessione di recupero dal link dell'email Supabase Auth,
// ripulisce subito l'indirizzo e permette di scegliere una nuova password.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.YEResetPassword = api;
    if (root.document) {
      if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', () => api.start(), { once: true });
      else api.start();
    }
  }
})(globalThis, function (root) {
  'use strict';

  const MIN_LENGTH = 12;
  const WAIT_MS = 4000;
  const VERIFY_MS = 15000;
  const LOGIN_URL = 'index.html';
  const FORGOT_URL = 'index.html?ye=forgot';
  const LOGIN_NOTICE_URL = 'index.html?ye=password-updated';

  // Lettere ASCII: sono quelle verificate dalla policy password di Supabase Auth.
  function rules(password) {
    const p = String(password || '');
    return {
      length: p.length >= MIN_LENGTH,
      case: /[A-Z]/.test(p) && /[a-z]/.test(p),
      number: /[0-9]/.test(p),
      symbol: /[^\p{L}\p{N}\s]/u.test(p)
    };
  }
  const rulesMet = password => Object.values(rules(password)).filter(Boolean).length;
  // 0 = campo vuoto; 1-4 = livelli della barra (4 solo con tutte le regole soddisfatte).
  const strength = password => (password ? Math.max(1, rulesMet(password)) : 0);
  const passwordValid = password => rulesMet(password) === 4;
  const mismatch = (password, confirm) => !!confirm && password !== confirm;
  const canSubmit = (password, confirm) => passwordValid(password) && password === confirm;

  function readCallback(location) {
    const query = new URLSearchParams(String(location.search || '').replace(/^\?/, ''));
    const hash = new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
    const get = key => hash.get(key) ?? query.get(key);
    if (get('error') || get('error_code')) return { kind: 'error' };
    if (hash.get('access_token') || hash.get('refresh_token')) {
      return { kind: 'tokens', type: get('type'), accessToken: hash.get('access_token'), refreshToken: hash.get('refresh_token') };
    }
    if (query.get('code')) return { kind: 'code', code: query.get('code') };
    if (get('token_hash')) return { kind: 'token_hash', tokenHash: get('token_hash'), type: get('type') };
    return { kind: 'none' };
  }

  function hasCallbackData(location) {
    return !!(String(location.search || '').replace(/^\?/, '') || String(location.hash || '').replace(/^#/, ''));
  }

  function cleanUrl(win) {
    const { location, history, document } = win;
    if (!hasCallbackData(location)) return;
    history.replaceState(null, document?.title || '', location.pathname);
  }

  const isNetworkError = (err, win) =>
    win?.navigator?.onLine === false || err?.name === 'AuthRetryableFetchError' || err?.name === 'TypeError' ||
    err?.status === 0 || /failed to fetch|network|load failed/i.test(String(err?.message || ''));

  function errorKey(err, win) {
    const code = String(err?.code || ''), msg = String(err?.message || ''), status = Number(err?.status) || 0;
    if (isNetworkError(err, win)) return 'rpErrNetwork';
    if (code === 'same_password' || /should be different|same.*password/i.test(msg)) return 'rpErrSame';
    if (code === 'weak_password' || /weak|pwned|leaked|compromised|password should|at least/i.test(msg)) return 'rpErrWeak';
    if (code === 'over_request_rate_limit' || status === 429 || /rate limit|too many/i.test(msg)) return 'rpErrRateLimit';
    if (/session|jwt|expired|token|not authenticated|reauthentication/i.test(code + ' ' + msg) || status === 401 || status === 403) return 'rpErrExpired';
    return 'rpErrGeneric';
  }

  // Esito: { ok: true } con la sessione di recupero attiva nel client, altrimenti { ok: false, reason: 'invalid' | 'network' }.
  async function recover({ sb, win, timeout = WAIT_MS, verifyTimeout = VERIFY_MS }) {
    if (!sb) return { ok: false, reason: 'unavailable' };
    const callback = readCallback(win.location);
    cleanUrl(win);
    let settle, timer, sub;
    const fromEvent = new Promise(resolve => { settle = resolve; });
    try {
      sub = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY' && session) settle({ ok: true });
      })?.data?.subscription;
    } catch (e) { sub = null; }
    const fail = err => ({ ok: false, reason: isNetworkError(err, win) ? 'network' : 'invalid' });
    const explicit = (async () => {
      try {
        if (callback.kind === 'error') return { ok: false, reason: 'invalid' };
        if (callback.kind === 'tokens') {
          if (callback.type !== 'recovery' || !callback.accessToken || !callback.refreshToken) return { ok: false, reason: 'invalid' };
          const { data, error } = await sb.auth.setSession({ access_token: callback.accessToken, refresh_token: callback.refreshToken });
          return error || !data?.session ? fail(error) : { ok: true };
        }
        if (callback.kind === 'code') {
          const { data, error } = await sb.auth.exchangeCodeForSession(callback.code);
          return error || !data?.session ? fail(error) : { ok: true };
        }
        if (callback.kind === 'token_hash') {
          if (callback.type !== 'recovery') return { ok: false, reason: 'invalid' };
          const { data, error } = await sb.auth.verifyOtp({ token_hash: callback.tokenHash, type: 'recovery' });
          return error || !data?.session ? fail(error) : { ok: true };
        }
        return null;
      } catch (err) { return fail(err); }
    })();
    // Senza dati nel link si attende solo l'evento PASSWORD_RECOVERY, al massimo `timeout` ms;
    // con i dati, la verifica sul server ha un limite più ampio prima di segnalare un problema di rete.
    const none = callback.kind === 'none';
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => resolve({ ok: false, reason: none ? 'invalid' : 'network' }), none ? timeout : verifyTimeout);
    });
    const result = await Promise.race([fromEvent, deadline, explicit.then(r => r || new Promise(() => {}))]);
    clearTimeout(timer);
    try { sub?.unsubscribe(); } catch (e) { /* già chiusa */ }
    return result;
  }

  async function save({ sb, password, win }) {
    try {
      const { error } = await sb.auth.updateUser({ password });
      if (error) return { ok: false, key: errorKey(error, win) };
    } catch (err) {
      return { ok: false, key: errorKey(err, win) };
    }
    try { await sb.auth.signOut({ scope: 'global' }); } catch (e) { /* password già aggiornata */ }
    return { ok: true };
  }

  function createClient(win) {
    const cfg = win.YEX_CONFIG;
    if (!cfg || !win.supabase?.createClient) return null;
    // Sessione solo in memoria: il recupero non lascia token nel browser né apre la sessione del sito.
    return win.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: { detectSessionInUrl: false, persistSession: false, autoRefreshToken: false }
    });
  }

  function start(win = root) {
    const doc = win.document;
    const $ = id => doc.getElementById(id);
    const t = (key, values) => (win.YEI18N ? win.YEI18N.t(key, values) : key);
    const els = {
      title: $('rpTitle'), sub: $('rpSub'), form: $('rpForm'), pwd: $('rpPassword'), confirm: $('rpConfirm'),
      error: $('rpError'), mismatch: $('rpMismatch'), meter: $('rpMeter'), meterLabel: $('rpMeterLabel'),
      submit: $('rpSubmit'), expired: $('rpExpired'), done: $('rpDone'), checking: $('rpChecking'), newLink: $('rpErrNewLink')
    };
    const sb = createClient(win);
    let state = 'checking', reason = '', errKey = '', busy = false;

    const text = (el, key, values) => { if (el) el.textContent = t(key, values); };
    function renderTexts() {
      doc.title = t('rpPageTitle');
      doc.querySelectorAll('[data-rp-t]').forEach(el => text(el, el.dataset.rpT));
      doc.querySelectorAll('[data-rp-toggle]').forEach(btn => {
        const shown = $(btn.dataset.rpToggle).type === 'text';
        btn.setAttribute('aria-label', t(shown ? 'hidePassword' : 'showPassword'));
        btn.setAttribute('aria-pressed', String(shown));
      });
      const heading = { checking: 'rpTitle', form: 'rpTitle', expired: 'rpExpiredTitle', done: 'rpDoneTitle' }[state];
      text(els.title, heading);
      const subKey = { checking: '', form: 'rpSubtitle', done: 'rpDoneText',
        expired: reason === 'network' ? 'rpExpiredNetwork' : reason === 'unavailable' ? 'rpServiceUnavailable' : 'rpExpiredText' }[state];
      els.sub.textContent = subKey ? t(subKey) : '';
      els.error.textContent = errKey ? t(errKey) : '';
      renderLive();
    }
    function renderLive() {
      const p = els.pwd.value, c = els.confirm.value, r = rules(p), level = strength(p);
      for (const [key, ok] of Object.entries(r)) {
        const li = doc.querySelector('[data-rule="' + key + '"]');
        if (!li) continue;
        li.classList.toggle('ok', ok);
        const sr = li.querySelector('.rp-sr');
        if (sr) sr.textContent = t(ok ? 'rpRuleMet' : 'rpRuleUnmet');
      }
      els.meter.dataset.level = String(level);
      els.meterLabel.textContent = level ? t('rpStrength', { level: t('rpStrength' + level) }) : '';
      const bad = mismatch(p, c);
      els.mismatch.textContent = bad ? t('rpMismatch') : '';
      els.confirm.setAttribute('aria-invalid', String(bad));
      els.submit.disabled = busy || !canSubmit(p, c);
    }
    function show(next, focus = true) {
      state = next;
      els.checking.hidden = next !== 'checking';
      els.form.hidden = next !== 'form';
      els.expired.hidden = next !== 'expired';
      els.done.hidden = next !== 'done';
      renderTexts();
      if (focus && next !== 'checking') (next === 'form' ? els.pwd : els.title).focus();
    }

    doc.querySelectorAll('[data-rp-toggle]').forEach(btn => btn.addEventListener('click', () => {
      const input = $(btn.dataset.rpToggle);
      input.type = input.type === 'password' ? 'text' : 'password';
      renderTexts();
    }));
    els.pwd.addEventListener('input', () => { errKey = ''; els.error.textContent = ''; els.newLink.hidden = true; renderLive(); });
    els.confirm.addEventListener('input', () => { errKey = ''; els.error.textContent = ''; renderLive(); });
    els.form.addEventListener('submit', async event => {
      event.preventDefault();
      const password = els.pwd.value;
      if (busy || state !== 'form' || !canSubmit(password, els.confirm.value)) return;
      busy = true; errKey = '';
      els.submit.classList.add('load'); els.submit.setAttribute('aria-busy', 'true'); renderTexts();
      const res = await save({ sb, password, win });
      busy = false;
      els.submit.classList.remove('load'); els.submit.removeAttribute('aria-busy');
      if (res.ok) {
        els.pwd.value = ''; els.confirm.value = '';
        show('done');
        return;
      }
      errKey = res.key;
      els.newLink.hidden = res.key !== 'rpErrExpired';
      renderTexts();
    });
    doc.querySelectorAll('[data-rp-go]').forEach(btn => btn.addEventListener('click', () => {
      win.location.assign({ forgot: FORGOT_URL, login: LOGIN_URL, notice: LOGIN_NOTICE_URL }[btn.dataset.rpGo]);
    }));
    win.addEventListener('ye:languagechange', renderTexts);

    show('checking', false);
    recover({ sb, win }).then(res => {
      reason = res.reason || '';
      show(res.ok ? 'form' : 'expired');
    });
  }

  return { MIN_LENGTH, rules, strength, passwordValid, mismatch, canSubmit, readCallback, cleanUrl, errorKey, recover, save, createClient, start };
});
