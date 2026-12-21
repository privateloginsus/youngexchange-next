// Pagina "Sicurezza e impostazioni" (grafica: anteprima-sicurezza.html).
// Solo dati reali dell'account Supabase: utente (auth.getUser), fattori MFA (auth.mfa), metadati (auth.updateUser).
// Le funzioni pure sono testate in tests/ye-sicurezza.test.js.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YESec = api;
})(globalThis, function (root) {
  'use strict';

  // ---------- Funzioni pure ----------
  // Base 40 (email verificata e password fanno parte della base); +20 passkey, +25 due passaggi, +15 telefono.
  // passkey/phone: null = funzione non disponibile nel sito (nessun punto, voce passkey "non disponibile").
  function securityScore(s) {
    const items = [
      { k: 'email', label: 'Email verificata', ok: !!s.email, pts: 0 },
      { k: 'password', label: 'Password impostata', ok: !!s.password, pts: 0 },
      { k: 'passkey', label: 'Passkey registrata', ok: !!s.passkey, pts: s.passkey == null ? 0 : 20, na: s.passkey == null },
      { k: 'totp', label: 'Verifica in due passaggi', ok: !!s.totp, pts: 25 }
    ];
    if (s.phone != null) items.push({ k: 'phone', label: 'Telefono verificato', ok: !!s.phone, pts: 15 });
    const score = 40 + items.reduce((a, i) => a + (i.ok ? i.pts : 0), 0);
    return { score, level: score >= 85 ? 'Alto' : score >= 60 ? 'Buono' : 'Da migliorare', items };
  }

  // Browser e sistema dallo user agent (null se non riconosciuti).
  function parseUA(ua) {
    ua = String(ua || '');
    const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
      : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
    const os = /Windows/.test(ua) ? 'Windows' : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
      : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
    return { browser, os };
  }

  // ID cliente mascherato: ultimi 4 caratteri.
  const maskId = id => { const s = String(id || '').replace(/-/g, ''); return s ? '•••• ' + s.slice(-4).toUpperCase() : '—'; };

  // Password presente: identità email/password dell'account.
  const hasPassword = u => !!u && ((u.identities || []).some(i => i && i.provider === 'email') || (u.app_metadata && u.app_metadata.provider === 'email'));

  // Fattori TOTP: verificati (attivi) e non verificati (iscrizioni lasciate a metà).
  function totpFactors(data) {
    const all = (data && (data.all || [...(data.totp || [])])) || [];
    const totp = all.filter(f => f && f.factor_type === 'totp');
    return { verified: totp.filter(f => f.status === 'verified'), pending: totp.filter(f => f.status !== 'verified') };
  }

  // Messaggio chiaro per gli errori della verifica in due passaggi.
  function mfaError(e) {
    const m = String((e && (e.message || e.code)) || '');
    if (/invalid.*(totp|code)|mfa_verification_failed|code.*(invalid|incorrect)/i.test(m)) return 'Codice errato: controlla l\'app e riprova.';
    if (/expired|mfa_challenge_expired/i.test(m)) return 'Codice scaduto: inserisci il nuovo codice mostrato dall\'app.';
    if (/aal2|insufficient_aal/i.test(m)) return 'Per questa operazione esci e accedi di nuovo con il codice a 6 cifre.';
    if (/too many|rate/i.test(m)) return 'Troppi tentativi: attendi qualche minuto e riprova.';
    return 'Operazione non riuscita' + (m ? ': ' + m : '.');
  }

  const COUNTRY_CODES = root.YEKyc?.COUNTRY_CODES || ['IT', 'GB', 'DE', 'FR', 'ES', 'CH', 'US', 'CA'];
  const PHONE_PREFIXES = ['+39', '+44', '+49', '+33', '+34', '+41', '+1', '+7', '+31', '+32', '+43', '+45', '+46', '+47', '+48', '+351', '+352', '+353', '+354', '+358', '+30', '+20', '+27', '+52', '+54', '+55', '+56', '+57', '+60', '+61', '+62', '+63', '+64', '+65', '+66', '+81', '+82', '+84', '+86', '+90', '+91', '+966', '+971', '+972'];
  const countryName = code => {
    try { return new Intl.DisplayNames(['it-IT'], { type: 'region' }).of(code) || code; }
    catch (e) { return code; }
  };
  const displayCountryName = code => {
    try { return new Intl.DisplayNames([root.YEI18N?.locale?.() || 'it-IT'], { type: 'region' }).of(code) || code; }
    catch (e) { return countryName(code); }
  };
  const countries = () => COUNTRY_CODES.map(code => [code, displayCountryName(code)])
  .sort((a, b) => a[0] === 'IT' ? -1 : b[0] === 'IT' ? 1 : a[1].localeCompare(b[1]));
  const countryCode = value => {
    const raw = String(value || '').trim();
    const regionNames = ['it-IT', 'en-GB', 'fr-FR', 'de-DE', 'es-ES'].map(locale => {
      try { return new Intl.DisplayNames([locale], { type: 'region' }); } catch (e) { return null; }
    });
    const found = countries().find(([code, name]) => code.toLowerCase() === raw.toLowerCase() ||
      name.toLowerCase() === raw.toLowerCase() || regionNames.some(names => names?.of(code)?.toLowerCase() === raw.toLowerCase()));
    return found ? found[0] : '';
  };
  const phoneParts = value => {
    const phone = String(value || '').replace(/\D/g, '');
    const prefix = PHONE_PREFIXES.find(item => phone.startsWith(item.slice(1))) || '+39';
    return { prefix, number: phone.startsWith(prefix.slice(1)) ? phone.slice(prefix.length - 1) : phone };
  };
  const phoneIsValid = value => !String(value || '').trim() || /^\d{6,12}$/.test(String(value));
  const completeness = items => Math.round(items.filter(Boolean).length * 100 / items.length);
  // notify_prefs uses these boolean keys; absent keys must use the defaults below, including in future email delivery.
  const NOTIFICATIONS = [
    ['operations_completed', 'Operazioni completate', true],
    ['deposit_details_ready', 'Dati di deposito pronti', true],
    ['identity_verification_result', 'Esito verifica identità', true],
    ['new_device_sign_in', 'Nuovo accesso da dispositivo mai usato', true],
    ['news', 'Novità', false]
  ];
  const notificationPrefs = saved => Object.fromEntries(NOTIFICATIONS.map(([key, , fallback]) =>
    [key, typeof saved?.[key] === 'boolean' ? saved[key] : fallback]));
  const pure = { securityScore, parseUA, maskId, hasPassword, totpFactors, mfaError, countryCode, phoneParts, phoneIsValid, completeness, notificationPrefs };
  if (!root.document) return pure;

  // ---------- Interfaccia (browser) ----------
  // ctx = {sb, user(), setUser(u), toast(msg), passwordReset(), phoneVerification(), openSupport(), profileName()}
  let ctx = null, st = null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sk = (w, h) => '<span class="yse-sk" style="width:' + w + ';height:' + h + '"></span>';
  const dt = (v, time) => { const d = new Date(v); return isNaN(d) ? null : d.toLocaleString(root.YEI18N?.locale?.()||'it-IT', { ...(time ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }), timeZone: root.YEI18N?.timeZone?.() }); };
  const TOTP_HELP = 'Codice a 6 cifre da Google Authenticator, Authy o simili';
  const PHONE = () => typeof (ctx && ctx.phoneVerification) === 'function';
  const text = value => root.YEI18N?.translateSource?.(value) || (root.YEI18N?.language === 'en'
    ? (root.YE_TRANSLATIONS_IT?.sourceMap?.[value] || value) : value);
  // ---- Toast e modal (stile anteprima) ----
  function toast(m) {
    if (root.YEI18N && /(?:non riuscit|non disponibile|errore|error|failed|:)/i.test(String(m))) m = root.YEI18N.error(m);
    let t = $('yseToast');
    if (!t) { t = document.createElement('div'); t.id = 'yseToast'; t.className = 'yse-toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.append(t); }
    t.textContent = m; t.classList.add('on');
    clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600);
  }
  // Modal generico: restituisce {el, close}; onClose chiamato una volta sola.
  function modal(inner, onClose) {
    const el = document.createElement('div');
    el.className = 'yse-modal on';
    el.innerHTML = '<div class="yse-mb" role="dialog" aria-modal="true">' + inner + '</div>';
    document.body.append(el);
    const opener = document.activeElement, dialog = el.querySelector('[role="dialog"]'), title = dialog.querySelector('h3');
    if (title) { title.id = 'yseDialogTitle'; dialog.setAttribute('aria-labelledby', title.id); }
    else dialog.setAttribute('aria-label', text('Finestra di dialogo'));
    let done = false;
    const close = () => {
      if (done) return;
      done = true; el.remove(); document.removeEventListener('keydown', key);
      if (onClose) onClose();
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
    const key = e => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') {
        const focusable = [...dialog.querySelectorAll('input:not([disabled]),button:not([disabled]),a[href],select:not([disabled])')];
        if (!focusable.length) return;
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', key);
    el.addEventListener('click', e => { if (e.target === el) close(); });
    const f = el.querySelector('input,button.pr'); if (f) setTimeout(() => f.focus(), 30);
    return { el, close };
  }
  function confirmModal(title, sub, okText, okClass) {
    return new Promise(res => {
      let ok = false;
      const m = modal('<h3>' + esc(title) + '</h3>' + (sub ? '<div class="yse-sub">' + esc(sub) + '</div>' : '') +
        '<div class="yse-mact"><button type="button" class="yse-btn" data-m="no">Annulla</button><button type="button" class="yse-btn ' + (okClass || 'pr') + '" data-m="ok">' + esc(okText || 'Conferma') + '</button></div>', () => res(ok));
      m.el.querySelector('[data-m="no"]').onclick = m.close;
      m.el.querySelector('[data-m="ok"]').onclick = () => { ok = true; m.close(); };
    });
  }
  // Campo codice a 6 cifre: solo cifre.
  const codeInput = id => '<input class="yse-code" id="' + id + '" maxlength="6" placeholder="••••••" inputmode="numeric" autocomplete="one-time-code" aria-label="Codice a 6 cifre">';
  const digitsOnly = inp => inp.addEventListener('input', () => { const v = inp.value.replace(/\D/g, '').slice(0, 6); if (v !== inp.value) inp.value = v; });

  // ---- Verifica a ogni accesso (aal1 → aal2) ----
  // true = si può entrare; false = l'utente ha annullato o la verifica non è possibile (viene disconnesso).
  async function gate(sb) {
    if (!sb || !sb.auth || !sb.auth.mfa) return true;
    let aal;
    try {
      const r = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (r.error) throw r.error;
      aal = r.data;
    } catch (e) {
      console.warn('Livello di verifica non disponibile', e);
      toast(mfaError(e));
      try { await sb.auth.signOut({ scope: 'local' }); } catch (x) { /* già disconnesso */ }
      return false;
    }
    if (!aal || aal.nextLevel !== 'aal2' || aal.currentLevel === 'aal2') return true;
    let factor = null;
    try { const r = await sb.auth.mfa.listFactors(); if (r.error) throw r.error; factor = totpFactors(r.data).verified[0] || null; } catch (e) { console.warn('Fattori non disponibili', e); }
    if (!factor) {
      toast('Verifica in due passaggi non disponibile al momento. Riprova.');
      try { await sb.auth.signOut({ scope: 'local' }); } catch (x) { /* già disconnesso */ }
      return false;
    }
    return new Promise(res => {
      let ok = false;
      const m = modal('<h3>Verifica in due passaggi</h3><div class="yse-sub">Inserisci il codice a 6 cifre della tua app.</div>' + codeInput('yseGateCode') +
        '<p class="yse-err" id="yseGateErr" role="alert"></p><div class="yse-mact"><button type="button" class="yse-btn" data-m="no">Annulla</button><button type="button" class="yse-btn pr" data-m="ok">Conferma</button></div>',
        async () => { if (!ok) { try { await sb.auth.signOut({ scope: 'local' }); } catch (x) { /* già disconnesso */ } } res(ok); });
      const inp = m.el.querySelector('#yseGateCode'), err = m.el.querySelector('#yseGateErr'), btn = m.el.querySelector('[data-m="ok"]');
      digitsOnly(inp);
      const go = async () => {
        err.textContent = '';
        if (!/^\d{6}$/.test(inp.value)) { err.textContent = 'Inserisci il codice a 6 cifre'; inp.focus(); return; }
        btn.disabled = true;
        try {
          const r = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: inp.value });
          if (r.error) throw r.error;
          ok = true; m.close();
        } catch (e) { err.textContent = mfaError(e); inp.select(); }
        finally { btn.disabled = false; }
      };
      btn.onclick = go;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      m.el.querySelector('[data-m="no"]').onclick = m.close;
    });
  }

  // ---- Pagina ----
  function html() {
    return '<div class="yse" id="yse">' +
      '<div class="yse-nav" id="yseNav" role="tablist">' +
      [['sec', 'Sicurezza'], ['pro', 'Profilo'], ['pre', 'Preferenze e notifiche'], ['pri', 'Privacy e dati']].map(([k, l], i) => '<button type="button" role="tab" data-tab="' + k + '" class="' + (i ? '' : 'on') + '" aria-selected="' + !i + '">' + text(l) + '</button>').join('') +
      '</div><div id="ysePanes"></div></div>';
  }
  const user = () => (st && st.user) || ctx.user() || {};

  function paneSec() {
    const u = user(), f = st.factors, ua = parseUA(navigator.userAgent), dev = [ua.browser, ua.os].filter(Boolean).join(' · ');
    const phoneOk = !!u.phone_confirmed_at;
    const ready = st.userState !== 'loading' && f.state !== 'loading';
    const sc = securityScore({ email: !!u.email_confirmed_at, password: hasPassword(u), passkey: null, totp: f.verified.length > 0, phone: PHONE() ? phoneOk : null });
    const last = dt(u.last_sign_in_at, true);
    const ring = ready
      ? '<div class="yse-ring"><svg width="128" height="128" viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="16" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="4"/><circle cx="21" cy="21" r="16" fill="none" stroke="#27e59a" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + (sc.score * 1.005).toFixed(2) + ' 100.5"/></svg><div class="yse-n"><div><span>' + sc.score + '</span><small>su 100</small></div></div></div>' +
        '<div class="yse-tips"><h3>Livello di sicurezza: <span class="' + (sc.score >= 60 ? 'g' : 'y') + '">' + sc.level + '</span></h3>' +
        sc.items.map(i => '<div class="yse-tip ' + (i.ok ? 'd' : 't') + '"><i aria-hidden="true">' + (i.ok ? '✓' : '!') + '</i>' + esc(i.label) +
          (i.ok ? '' : i.na ? ' <small>Non ancora disponibile per il tuo conto</small>' : i.pts ? ' <small>+' + i.pts + ' punti</small>' : '') + '</div>').join('') + '</div>'
      : '<span class="yse-sk yse-skr"></span><div class="yse-tips">' + sk('220px', '18px') + sk('160px', '14px') + sk('180px', '14px') + sk('150px', '14px') + sk('190px', '14px') + '</div>';
    let tf;
    if (f.state === 'loading') tf = ['<small>' + sk('200px', '12px') + '</small>', ''];
    else if (f.state === 'err') tf = ['<small>' + TOTP_HELP + '</small>', '<button type="button" class="yse-btn" data-a="mfa-reload">Riprova</button>'];
    else if (f.verified.length) tf = ['<small>Attiva · ti verrà chiesto un codice a ogni accesso</small>', '<button type="button" class="yse-btn dg" data-a="mfa-off">Disattiva</button>'];
    else tf = ['<small>' + TOTP_HELP + '</small>', '<button type="button" class="yse-btn pr" data-a="mfa-on">Attiva</button>'];
    const em = st.userState === 'loading' ? sk('70px', '20px') : u.email_confirmed_at ? '<span class="yse-pill ok">Verificata</span>' : '<span class="yse-pill wa">Da verificare</span>';
    const ph = !PHONE() ? '' : '<div class="yse-row"><div class="yse-ic' + (phoneOk ? '' : ' w') + '" aria-hidden="true">☎</div><div class="yse-tx"><b>Telefono</b><small>' + (u.phone ? esc(String(u.phone).replace(/.(?=.{3})/g, '•')) : 'Non collegato') + '</small></div>' +
      (st.userState === 'loading' ? sk('90px', '20px') : phoneOk ? '<span class="yse-pill ok">Verificato</span>' : '<span class="yse-pill wa">Non verificato</span><button type="button" class="yse-btn" data-a="phone">Verifica</button>') + '</div>';
    return '<div class="yse-grid"><div class="yse-col">' +
      '<div class="yse-card"><div class="yse-score">' + ring + '</div></div>' +
      '<div class="yse-card"><h3>Accesso</h3><div class="yse-sub">Come entri nel tuo conto</div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">🔒</div><div class="yse-tx"><b>Password</b><small>Ti invieremo un link via email.</small></div><button type="button" class="yse-btn" data-a="password">Cambia password</button></div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">🗝</div><div class="yse-tx"><b>Passkey</b><small>Non ancora disponibile per il tuo conto</small></div></div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">📱</div><div class="yse-tx"><b>Verifica in due passaggi (app)</b>' + tf[0] + '</div>' + tf[1] + '</div></div>' +
      '<div class="yse-card"><h3>Verifica del conto</h3><div class="yse-sub">Necessaria per depositi, prelievi e conversioni</div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">✉</div><div class="yse-tx"><b>Email</b><small>' + esc(u.email || '—') + '</small></div>' + em + '</div>' + ph + '</div>' +
      '</div><div class="yse-col">' +
      '<div class="yse-card"><h3>Dispositivi e sessioni</h3><div class="yse-sub">Dove il tuo conto è attualmente aperto</div>' +
      '<div class="yse-ev"><span class="yse-dot"></span><div class="yse-tx"><b>Questo dispositivo</b><small>' + esc(dev ? dev + ' · adesso' : 'adesso') + '</small></div><span class="yse-pill ok">Attuale</span></div>' +
      (root.YEDevice ? '<h4 class="yse-h4">' + esc(root.YEI18N ? root.YEI18N.t('dvTrustedTitle') : 'Dispositivi fidati') + '</h4><div id="yseDevices" data-ye-i18n-manual></div>' : '') +
      '<div class="yse-mt"><button type="button" class="yse-btn dg" data-a="others">Esci da tutti gli altri dispositivi</button></div></div>' +
      (st.userState === 'loading' ? '<div class="yse-card">' + sk('140px', '18px') + '<div class="yse-ev">' + sk('100%', '30px') + '</div></div>'
        : last ? '<div class="yse-card"><h3>Accessi recenti</h3><div class="yse-sub">Controlla che li riconosci tutti</div><div class="yse-ev"><div class="yse-ic sm" aria-hidden="true">✓</div><div class="yse-tx"><b>Accesso riuscito</b></div><small class="yse-m">' + esc(last) + '</small></div></div>' : '') +
      '</div></div>';
  }

  function panePro() {
    st.kyc = root.YEKyc?.status?.() || st.kyc;
    const u = user(), md = u.user_metadata || {}, loading = st.userState === 'loading';
    const name = md.display_name != null ? md.display_name : (ctx.profileName && ctx.profileName()) || '';
    const verified = st.kyc?.status === 'approved';
    const legalName = verified && st.kyc.full_name ? st.kyc.full_name : name;
    const mdCountry = String((verified && st.kyc.country) || md.country || '');
    const country = countryCode(mdCountry) ? displayCountryName(countryCode(mdCountry)) : mdCountry;
    const phone = phoneParts(u.phone || '');
    const reg = dt(u.created_at);
    const last = dt(u.last_sign_in_at, true);
    const ua = parseUA(navigator.userAgent);
    const device = [ua.browser, ua.os].filter(Boolean).join(' · ');
    const status = st.kyc?.status === 'approved' ? ['Verificato', 'ok'] : st.kyc?.status === 'pending' ? ['In revisione', 'wa'] : ['Da completare', 'wa'];
    const countryList = countries().map(([, label]) => '<option value="' + esc(label) + '"></option>').join('');
    const done = [!!String(legalName).trim(), !!u.email_confirmed_at, !!u.phone_confirmed_at, !!countryCode(mdCountry), verified];
    const percent = completeness(done);
    const checklist = [
      ['Nome', done[0]], ['Email verificata', done[1]], ['Telefono', done[2]], ['Paese', done[3]], ['Verifica identità', done[4]]
    ].map(([label, complete]) => '<li class="' + (complete ? 'done' : '') + '"><span aria-hidden="true">' + (complete ? '✓' : '○') + '</span>' + text(label) + '</li>').join('');
    const field = (id, lbl, inner, errorId) => '<div class="yse-field"><label for="' + id + '">' + text(lbl) + '</label>' + inner + '<small class="yse-err" id="' + errorId + '" role="alert"></small></div>';
    const lock = '<span class="yse-lock" aria-label="' + esc(text('Bloccato dopo la verifica identità')) + '" title="' + esc(text('Bloccato dopo la verifica identità')) + '">🔒</span>';
    const personalFields = loading ? '<div class="yse-f2">' + [0, 1, 2, 3].map(() => '<div>' + sk('40%', '12px') + sk('100%', '40px') + '</div>').join('') + '</div>' :
      '<form id="yseProfile" class="yse-f2" autocomplete="on" novalidate>' +
      field('yseName', 'Nome visualizzato', '<div class="yse-lockfield"><input id="yseName" name="display_name" maxlength="80" autocomplete="name" value="' + esc(legalName) + '"' + (verified ? ' disabled aria-describedby="yseNameLock"' : '') + '>' + (verified ? lock : '') + '</div>' + (verified ? '<small class="yse-hint" id="yseNameLock">' + text('Il nome verificato non può essere modificato.') + '</small>' : ''), 'yseNameErr') +
      field('yseEmail', 'Email di accesso', '<div class="yse-emailfield"><input id="yseEmail" value="' + esc(u.email || '') + '" disabled aria-label="' + esc(text('Email di accesso')) + '"><button type="button" class="yse-btn" data-a="change-email">' + text('Cambia') + '</button></div>', 'yseEmailErr') +
      (PHONE() ? field('ysePhone', 'Telefono', '<div class="yse-phonefield"><select id="ysePhonePrefix" name="phone_prefix" aria-label="' + esc(text('Prefisso telefonico')) + '">' + PHONE_PREFIXES.map(p => '<option value="' + p + '"' + (p === phone.prefix ? ' selected' : '') + '>' + p + '</option>').join('') + '</select><input id="ysePhone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="12" value="' + esc(phone.number) + '" aria-describedby="ysePhoneErr" aria-label="' + esc(text('Numero di telefono, da 6 a 12 cifre')) + '"></div>', 'ysePhoneErr') : '') +
      field('yseCountry', 'Paese', '<input id="yseCountry" name="country" list="yseCountries" autocomplete="country-name" value="' + esc(country) + '" aria-describedby="yseCountryErr"' + (verified ? ' disabled' : '') + '><datalist id="yseCountries">' + countryList + '</datalist>' + (verified ? lock + '<small class="yse-hint">' + text('Il paese verificato non può essere modificato.') + '</small>' : ''), 'yseCountryErr') +
      '</form><div class="yse-save-state" id="yseProfileState" role="status" aria-live="polite">' + text('Nessuna modifica') + '</div><div class="yse-acts yse-mt"><button type="button" class="yse-btn pr" data-a="save-profile" disabled>' + text('Salva modifiche') + '</button><button type="button" class="yse-btn" data-a="cancel-profile" disabled>' + text('Annulla') + '</button></div>';
    return '<div class="yse-grid"><div class="yse-col">' +
      '<div class="yse-card yse-identity"><div><h3>' + text('Verifica dell’identità') + '</h3><div class="yse-sub">' + text('Stato aggiornato della verifica del conto') + '</div></div><span class="yse-pill ' + status[1] + '">' + text(status[0]) + '</span><button type="button" class="yse-btn pr" data-a="kyc">' + text('Continua la verifica') + '</button></div>' +
      '<div class="yse-card"><h3>' + text('Dati personali') + '</h3><div class="yse-sub">' + text('Questi dati compaiono nel tuo profilo') + '</div>' + personalFields + '</div>' +
      '<div class="yse-card"><h3>' + text('Profilo completo al') + ' ' + percent + '%</h3><ul class="yse-checklist">' + checklist + '</ul></div>' +
      '</div><div class="yse-col"><div class="yse-card"><h3>' + text('Il tuo conto') + '</h3>' +
      (reg ? '<div class="yse-row"><div class="yse-tx"><b>' + text('Registrato dal') + '</b><small>' + esc(reg) + '</small></div></div>' : '') +
      '<div class="yse-row"><div class="yse-tx"><b>' + text('Livello di verifica') + '</b><small>' + text(status[0]) + '</small></div></div>' +
      '<div class="yse-row"><div class="yse-tx"><b>' + text('Ultimo accesso') + '</b><small>' + esc(last || '—') + '</small>' + (device ? '<small>' + text('Dispositivo attuale') + ': ' + esc(device) + '</small>' : '') + '</div></div>' +
      '<div class="yse-row"><div class="yse-tx"><b>ID cliente</b><small>' + esc(maskId(u.id)) + '</small></div>' + (u.id ? '<button type="button" class="yse-btn" data-a="copy-id">' + text('Copia') + '</button>' : '') + '</div></div></div></div>';
  }

  // ---- Preferenze di visualizzazione: lingua, valuta e fuso sono gli stessi di intestazione e sito (YEI18N / YECurrency) ----
  const LOCALES = { it: 'it-IT', en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };
  const CURRENCY_NAMES = [['EUR', 'EUR – Euro'], ['USD', 'USD – Dollaro USA'], ['CHF', 'CHF – Franco svizzero']];
  const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };
  const zoneList = () => {
    const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return list.includes('UTC') ? list : list.concat('UTC');
  };
  const appliedDisplay = () => ({
    language: root.YEI18N?.language || 'it',
    currency: root.YECurrency?.code?.() || 'EUR',
    timeZone: root.YEI18N?.timeZone?.() || browserZone()
  });
  const ratesAvailable = () => !!root.YECurrency?.snapshot?.().available;
  // Il fuso deve venire dall'elenco IANA (o essere quello rilevato/già salvato) ed essere accettato da Intl.
  function zoneValid(zone) {
    if (typeof zone !== 'string' || !zone.trim()) return false;
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch (e) { return false; }
    const list = zoneList();
    return list.length <= 1 || list.includes(zone) || zone === browserZone() || zone === st?.display?.timeZone;
  }
  function previewValues(d) {
    const locale = LOCALES[d.language] || 'it-IT', valid = zoneValid(d.timeZone), now = new Date();
    let amount;
    try { amount = root.YECurrency ? root.YECurrency.format(1234.56, { currency: d.currency, locale }) : new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(1234.56); }
    catch (e) { amount = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(1234.56); }
    return {
      amount,
      date: valid ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: d.timeZone }).format(now) : '—',
      now: valid ? new Intl.DateTimeFormat(locale, { timeStyle: 'medium', timeZone: d.timeZone }).format(now) : '—'
    };
  }
  function displayCard() {
    const d = st.displayDraft, saving = st.displaySaving ? ' disabled' : '', available = ratesAvailable(), pv = previewValues(d);
    const languages = (root.YEI18N?.availableLanguages?.() || [['it', 'Italiano'], ['en', 'English']]).map(([code, label]) => '<option value="' + code + '"' + (d.language === code ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
    const currencies = CURRENCY_NAMES.map(([code, label]) => '<option value="' + code + '"' + (d.currency === code ? ' selected' : '') + (code !== 'EUR' && !available ? ' disabled' : '') + '>' + esc(text(label)) + '</option>').join('');
    return '<div class="yse-card yse-display"><h3>' + text('Preferenze di visualizzazione') + '</h3><div class="yse-sub">' + text('Scegli come vuoi vedere il sito. Si applica subito a tutte le pagine.') + '</div>' +
      '<div class="yse-f2">' +
      '<div class="yse-field"><label for="yseLanguage">' + text('Lingua') + '</label><select id="yseLanguage" data-ye-i18n-manual' + saving + '>' + languages + '</select></div>' +
      '<div class="yse-field"><label for="yseCurrency">' + text('Valuta di visualizzazione') + '</label><select id="yseCurrency" aria-describedby="yseCurrencyHint"' + saving + '>' + currencies + '</select>' +
      '<small class="yse-hint" id="yseCurrencyHint">' + (available ? '' : text('Cambi BCE non disponibili: USD e CHF sono disattivati.')) + '</small></div>' +
      '<div class="yse-field yse-f1"><label for="yseTimezone">' + text('Fuso orario') + '</label><div class="yse-tz"><input id="yseTimezone" list="yseTimezones" value="' + esc(d.timeZone) + '" placeholder="' + esc(text('Cerca la città o il fuso…')) + '" autocomplete="off" spellcheck="false" aria-describedby="yseTimezoneErr"' + saving + '>' +
      '<datalist id="yseTimezones">' + zoneList().map(zone => '<option value="' + esc(zone) + '"></option>').join('') + '</datalist>' +
      '<button type="button" class="yse-btn" data-a="detect-timezone"' + saving + '>' + text('Rileva') + '</button></div><small class="yse-err" id="yseTimezoneErr" role="alert"></small></div>' +
      '</div>' +
      '<div class="yse-prev"><small>' + text('Anteprima') + '</small><div class="yse-pv">' +
      '<div><b id="ysePvAmount">' + esc(pv.amount) + '</b><span>' + text('Importo') + '</span></div>' +
      '<div><b id="ysePvDate">' + esc(pv.date) + '</b><span>' + text('Data e ora') + '</span></div>' +
      '<div><b id="ysePvNow">' + esc(pv.now) + '</b><span>' + text('Ora locale adesso') + '</span></div></div></div>' +
      '<p class="yse-note"><i aria-hidden="true">ⓘ</i><span>' + text('Gli importi sono convertiti a scopo indicativo con il cambio di riferimento BCE. Le operazioni restano in euro.') + '</span></p>' +
      '<div class="yse-save-state" id="yseDisplayState" role="status" aria-live="polite">' + text(st.displayDirty ? 'Modifiche non salvate' : 'Nessuna modifica') + '</div>' +
      '<div class="yse-acts yse-mt"><button type="button" class="yse-btn pr" data-a="save-display"' + (st.displayDirty && !st.displaySaving && zoneValid(d.timeZone) ? '' : ' disabled') + '>' + text('Salva modifiche') + '</button>' +
      '<button type="button" class="yse-btn" data-a="cancel-display"' + (st.displayDirty && !st.displaySaving ? '' : ' disabled') + '>' + text('Annulla') + '</button></div></div>';
  }

  function panePre() {
    if (st.userState === 'loading') return '<div class="yse-card" role="status">' + text('Caricamento preferenze…') + '</div>';
    if (st.userState === 'err') return '<div class="yse-card" role="alert">' + text('Impossibile caricare le preferenze.') + ' <button type="button" class="yse-btn" data-a="reload-preferences">' + text('Riprova') + '</button></div>';
    const changed = st.prefsDirty;
    const disabled = st.prefsSaving ? ' disabled' : '';
    const notifications = NOTIFICATIONS.map(([key, label]) => {
      const on = st.prefsDraft.notify[key];
      return '<div class="yse-row yse-notification"><div class="yse-tx"><b>' + text(label) + '</b></div><button type="button" class="yse-switch" role="switch" aria-label="' + esc(text(label)) + '" aria-checked="' + on + '" data-notify="' + key + '"' + disabled + '><span aria-hidden="true"></span></button></div>';
    }).join('');
    return '<div class="yse-grid yse-grid-pre"><div class="yse-col">' + displayCard() + '</div>' +
      '<div class="yse-col"><div class="yse-card"><h3>' + text('Notifiche email') + '</h3><div class="yse-sub">' + text('Scegli quali email vuoi ricevere. Le email verranno inviate appena il servizio di posta sarà attivo.') + '</div>' + notifications +
      '<div class="yse-save-state" id="ysePrefsState" role="status" aria-live="polite">' + text(changed ? 'Modifiche non salvate' : 'Nessuna modifica') + '</div><div class="yse-acts yse-mt"><button type="button" class="yse-btn pr" data-a="save-preferences"' + (changed && !st.prefsSaving ? '' : ' disabled') + '>' + text('Salva modifiche') + '</button><button type="button" class="yse-btn" data-a="cancel-preferences"' + (changed && !st.prefsSaving ? '' : ' disabled') + '>' + text('Annulla') + '</button></div></div></div></div>';
  }

  function panePri() {
    return '<div class="yse-grid"><div class="yse-col"><div class="yse-card"><h3>' + text('I tuoi dati') + '</h3><div class="yse-sub">' + text('Gestisci le informazioni che abbiamo su di te') + '</div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">⬇</div><div class="yse-tx"><b>' + text('Scarica i miei dati') + '</b><small>' + text('Scarica un file JSON con profilo, saldi, operazioni e movimenti accessibili al tuo account.') + '</small></div><button type="button" class="yse-btn" data-a="download-data">' + text('Scarica') + '</button></div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">📄</div><div class="yse-tx"><b>' + text('Termini e condizioni') + '</b><small>' + text('Consulta i documenti legali') + '</small></div><a class="yse-btn" href="termini.html" target="_blank" rel="noopener">' + text('Apri') + '</a></div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">🛡</div><div class="yse-tx"><b>' + text('Informativa privacy') + '</b><small>' + text('Come trattiamo i tuoi dati') + '</small></div><a class="yse-btn" href="privacy.html" target="_blank" rel="noopener">' + text('Apri') + '</a></div></div></div>' +
      '<div class="yse-col"><div class="yse-card"><h3>' + text('Zona sensibile') + '</h3><div class="yse-sub">' + text('La richiesta apre un’email precompilata e non elimina il conto.') + '</div>' +
      '<div class="yse-row"><div class="yse-tx"><b>' + text('Chiudi il conto') + '</b><small>' + text('La richiesta apre un’email precompilata; dovrai inviarla dal tuo programma di posta.') + '</small></div><button type="button" class="yse-btn dg" data-a="close-account">' + text('Richiedi chiusura') + '</button></div></div></div></div>';
  }

  function render() {
    const box = $('ysePanes');
    if (!box || !st) return;
    const keepForm = ((st.tab === 'pro' && st.profileDirty) || (st.tab === 'pre' && (st.prefsDirty || st.displayDirty))) &&
      box.dataset.tab === st.tab && st.userState !== 'loading' && box.dataset.loaded === '1';
    if (keepForm) return;
    box.dataset.tab = st.tab; box.dataset.loaded = st.userState === 'loading' ? '0' : '1';
    box.innerHTML = '<div class="yse-pane">' + (st.tab === 'pro' ? panePro() : st.tab === 'pre' ? panePre() : st.tab === 'pri' ? panePri() : paneSec()) + '</div>';
    document.querySelectorAll('#yseNav [data-tab]').forEach(b => { const on = b.dataset.tab === st.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    if (st.tab === 'pro') bindProfileForm();
    if (st.tab === 'pre') bindPreferencesForm(); else stopClock();
    if (st.tab === 'sec' && root.YEDevice) root.YEDevice.securityCard($('yseDevices'), { confirm: confirmModal, toast }).catch(() => {});
  }

  // ---- Dati ----
  async function loadUser() {
    const my = st, request = ++st.userLoadSeq;
    try {
      const r = await ctx.sb.auth.getUser();
      if (r.error) throw r.error;
      if (my !== st || request !== st.userLoadSeq) return;
      if (!r.data?.user) throw new Error('Utente non disponibile');
      st.user = r.data.user; ctx.setUser(r.data.user);
      st.kyc = root.YEKyc?.status?.() || null;
      st.preferences = { notify: notificationPrefs(r.data.user?.user_metadata?.notify_prefs) };
      st.prefsDraft = { notify: { ...st.preferences.notify } };
      st.display = appliedDisplay(); st.displayDraft = { ...st.display };
      st.profileDirty = false;
      st.prefsDirty = false; st.displayDirty = false;
      st.userState = 'ok';
    } catch (e) {
      if (my !== st || request !== st.userLoadSeq) return;
      console.warn('Dati utente non aggiornati', e);
      toast('Dati del conto non aggiornati: ' + (e.message || 'riprova più tardi'));
      st.userState = 'err';
    }
    if (st.tab === 'pro' || st.tab === 'pre') { const b = $('ysePanes'); if (b) b.dataset.loaded = '0'; }
    render();
  }
  async function loadFactors() {
    const my = st;
    st.factors = { state: 'loading', verified: [], pending: [] }; render();
    try {
      const r = await ctx.sb.auth.mfa.listFactors();
      if (r.error) throw r.error;
      if (my !== st) return;
      st.factors = Object.assign({ state: 'ok' }, totpFactors(r.data));
    } catch (e) {
      if (my !== st) return;
      console.warn('Fattori MFA non disponibili', e);
      st.factors = { state: 'err', verified: [], pending: [] };
      toast(mfaError(e));
    }
    render();
  }

  // ---- Verifica in due passaggi: attivazione ----
  async function mfaOn(btn) {
    const mfa = ctx.sb.auth.mfa;
    btn.disabled = true;
    let factor;
    try {
      // Le iscrizioni lasciate a metà vanno rimosse, altrimenti Supabase rifiuta la nuova.
      for (const f of st.factors.pending) { try { await mfa.unenroll({ factorId: f.id }); } catch (e) { /* già rimossa */ } }
      const r = await mfa.enroll({ factorType: 'totp' });
      if (r.error) throw r.error;
      factor = r.data;
    } catch (e) { toast(mfaError(e)); btn.disabled = false; return; }
    btn.disabled = false;
    const qr = String(factor.totp && factor.totp.qr_code || ''), secret = String(factor.totp && factor.totp.secret || '');
    // QR SVG di Supabase: il contenuto dopo la virgola può non essere codificato (es. "#"), quindi si ricodifica.
    const svgRaw = /^data:image\/svg\+xml(;[^,]*)?,/i.test(qr) && !/;base64,/i.test(qr) ? qr.slice(qr.indexOf(',') + 1) : qr.trim().startsWith('<svg') ? qr : null;
    let svgTxt = svgRaw;
    if (svgRaw != null) { try { svgTxt = /%3C/i.test(svgRaw) ? decodeURIComponent(svgRaw) : svgRaw; } catch (e) { svgTxt = svgRaw; } }
    const qrSrc = svgTxt != null ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgTxt) : /^data:image\//.test(qr) ? qr : '';
    let ok = false;
    const m = modal('<h3>Attiva la verifica in due passaggi</h3><div class="yse-sub">1. Scansiona il codice con la tua app. 2. Inserisci il codice a 6 cifre.</div>' +
      (qrSrc ? '<img class="yse-qr" alt="Codice QR" src="' + esc(qrSrc) + '">' : '') +
      (secret ? '<div class="yse-secret"><code>' + esc(secret.replace(/(.{4})/g, '$1 ').trim()) + '</code><button type="button" class="yse-btn sm" data-m="copy">Copia</button></div>' : '') +
      codeInput('yseCode') + '<p class="yse-err" id="yseErr" role="alert"></p>' +
      '<div class="yse-mact"><button type="button" class="yse-btn" data-m="no">Annulla</button><button type="button" class="yse-btn pr" data-m="ok">Conferma</button></div>',
      async () => {
        if (ok) return;
        try { await mfa.unenroll({ factorId: factor.id }); } catch (e) { /* rimossa al prossimo tentativo */ }
        if (st) loadFactors();
      });
    const inp = m.el.querySelector('#yseCode'), err = m.el.querySelector('#yseErr'), okb = m.el.querySelector('[data-m="ok"]');
    digitsOnly(inp);
    const cp = m.el.querySelector('[data-m="copy"]');
    if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(secret); cp.textContent = 'Copiato'; } catch (e) { toast('Copia non riuscita: copia il dato manualmente.'); } };
    const go = async () => {
      err.textContent = '';
      if (!/^\d{6}$/.test(inp.value)) { err.textContent = 'Inserisci il codice a 6 cifre'; inp.focus(); return; }
      okb.disabled = true;
      try {
        const c = await mfa.challenge({ factorId: factor.id });
        if (c.error) throw c.error;
        const v = await mfa.verify({ factorId: factor.id, challengeId: c.data.id, code: inp.value });
        if (v.error) throw v.error;
        ok = true; m.close();
        toast('Verifica in due passaggi attiva');
        if (st) loadFactors();
      } catch (e) { err.textContent = mfaError(e); inp.select(); }
      finally { okb.disabled = false; }
    };
    okb.onclick = go;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    m.el.querySelector('[data-m="no"]').onclick = m.close;
  }
  async function mfaOff(btn) {
    const f = st.factors.verified;
    if (!f.length) return;
    if (!await confirmModal('Disattiva', 'Verifica in due passaggi (app)', 'Disattiva', 'dg')) return;
    btn.disabled = true;
    try {
      for (const x of f) { const r = await ctx.sb.auth.mfa.unenroll({ factorId: x.id }); if (r.error) throw r.error; }
      toast('Verifica in due passaggi disattivata');
    } catch (e) { toast(mfaError(e)); }
    finally { btn.disabled = false; }
    if (st) loadFactors();
  }

  async function signOutOthers(btn) {
    const sub = root.YEDevice && root.YEI18N ? root.YEI18N.t('dvOthersConfirmSub') : 'Dove il tuo conto è attualmente aperto';
    if (!await confirmModal('Esci da tutti gli altri dispositivi', sub, 'Conferma', 'dg')) return;
    btn.disabled = true;
    try {
      // Gli altri dispositivi perdono anche la fiducia: al prossimo accesso servono di nuovo i codici.
      if (root.YEDevice) await root.YEDevice.revokeOthers();
      const r = await ctx.sb.auth.signOut({ scope: 'others' });
      if (r && r.error) throw r.error;
      toast('Disconnesso da tutti gli altri dispositivi');
    } catch (e) { toast('Operazione non riuscita: ' + (e.message || 'riprova più tardi')); }
    finally { btn.disabled = false; }
    if (st && st.tab === 'sec' && root.YEDevice) root.YEDevice.securityCard($('yseDevices'), { confirm: confirmModal, toast }).catch(() => {});
  }

  function profileValues(form) {
    return {
      display_name: form.elements.display_name.value.trim().slice(0, 80),
      country: form.elements.country.value.trim(),
      phone: form.elements.phone ? form.elements.phone.value.replace(/\D/g, '') : '',
      prefix: form.elements.phone_prefix ? form.elements.phone_prefix.value : '+39'
    };
  }
  function profileOriginal() {
    const u = user(), md = u.user_metadata || {};
    const kycApproved = st.kyc?.status === 'approved';
    const name = kycApproved && st.kyc.full_name ? st.kyc.full_name : md.display_name || (ctx.profileName && ctx.profileName()) || '';
    const savedCountry = kycApproved && st.kyc.country ? st.kyc.country : md.country;
    const parts = phoneParts(u.phone || '');
    return { display_name: name, country: countryCode(savedCountry) ? displayCountryName(countryCode(savedCountry)) : savedCountry || '', phone: parts.number, prefix: parts.prefix };
  }
  function profileDirty(form) {
    const v = profileValues(form), o = profileOriginal();
    return v.display_name !== o.display_name || v.country !== o.country || v.phone !== o.phone || (!!v.phone && v.prefix !== o.prefix);
  }
  function updateProfileState() {
    const form = $('yseProfile');
    if (!form || !st) return;
    const values = profileValues(form), country = countryCode(values.country);
    const phoneError = values.phone ? (!phoneIsValid(values.phone) ? 'Inserisci da 6 a 12 cifre.' : '') : user().phone ? 'Inserisci il numero di telefono.' : '';
    const countryError = st.kyc?.status !== 'approved' && !country ? 'Seleziona un paese dall’elenco.' : '';
    const nameError = st.kyc?.status !== 'approved' && !values.display_name ? 'Inserisci il nome.' : '';
    [['yseNameErr', nameError], ['ysePhoneErr', phoneError], ['yseCountryErr', countryError]].forEach(([id, message]) => { const el = $(id); if (el) el.textContent = text(message); });
    [['yseName', nameError], ['ysePhone', phoneError], ['yseCountry', countryError]].forEach(([id, message]) => { const el = $(id); if (el) el.setAttribute('aria-invalid', message ? 'true' : 'false'); });
    st.profileDirty = profileDirty(form);
    const state = $('yseProfileState'), save = document.querySelector('[data-a="save-profile"]'), cancel = document.querySelector('[data-a="cancel-profile"]');
    if (state) state.textContent = text(st.profileDirty ? 'Modifiche non salvate' : 'Nessuna modifica');
    if (save) save.disabled = !st.profileDirty || !!(nameError || phoneError || countryError);
    if (cancel) cancel.disabled = !st.profileDirty;
  }
  function bindProfileForm() {
    const form = $('yseProfile');
    if (!form) return;
    form.addEventListener('input', event => {
      if (event.target.name === 'phone') event.target.value = event.target.value.replace(/\D/g, '').slice(0, 12);
      updateProfileState();
    });
    form.addEventListener('change', updateProfileState);
    form.addEventListener('submit', event => event.preventDefault());
    updateProfileState();
  }
  async function saveProfile(btn) {
    const form = $('yseProfile');
    if (!form) return;
    const v = profileValues(form), original = profileOriginal(), country = countryCode(v.country);
    const verified = st.kyc?.status === 'approved';
    const phoneError = v.phone ? !phoneIsValid(v.phone) : !!user().phone;
    const countryError = !verified && !country;
    const nameError = !verified && !v.display_name;
    if (phoneError || countryError || nameError) { updateProfileState(); form.querySelector('[aria-invalid="true"]')?.focus(); return; }
    const lockedFieldsChanged = verified &&
      (v.display_name !== original.display_name || country !== countryCode(original.country));
    const changedPhone = PHONE() && !!v.phone && (v.phone !== original.phone || v.prefix !== original.prefix);
    if (lockedFieldsChanged && !changedPhone) {
      st.profileDirty = false;
      render();
      toast(text('Verifica approvata: nome e paese sono bloccati.'));
      return;
    }
    btn.disabled = true;
    try {
      const data = {};
      if (st.kyc?.status !== 'approved' && v.display_name !== original.display_name) data.display_name = v.display_name;
      if (st.kyc?.status !== 'approved' && country && country !== countryCode(original.country)) data.country = country;
      if (Object.keys(data).length) {
        const r = await ctx.sb.auth.updateUser({ data });
        if (r.error) throw r.error;
        if (r.data?.user) { st.user = r.data.user; ctx.setUser(r.data.user); }
      }
      st.profileDirty = false;
      toast(text(lockedFieldsChanged ? 'Verifica approvata: nome e paese sono bloccati; verifica il nuovo telefono.' : 'Modifiche salvate'));
      if (changedPhone && v.phone) ctx.phoneVerification(v.prefix + v.phone);
      render();
    } catch (e) {
      toast(text('Profilo non salvato:') + ' ' + (e.message || text('riprova più tardi')));
    } finally { btn.disabled = false; }
  }

  function updatePreferencesState() {
    st.prefsDirty = NOTIFICATIONS.some(([key]) => st.prefsDraft.notify[key] !== st.preferences.notify[key]);
    const state = $('ysePrefsState'), save = document.querySelector('[data-a="save-preferences"]'), cancel = document.querySelector('[data-a="cancel-preferences"]');
    if (state) state.textContent = text(st.prefsDirty ? 'Modifiche non salvate' : 'Nessuna modifica');
    if (save) save.disabled = !st.prefsDirty || st.prefsSaving;
    if (cancel) cancel.disabled = !st.prefsDirty || st.prefsSaving;
  }
  function renderPreview() {
    if (!st || !st.displayDraft) return;
    const pv = previewValues(st.displayDraft);
    for (const [id, value] of [['ysePvAmount', pv.amount], ['ysePvDate', pv.date], ['ysePvNow', pv.now]]) {
      const el = $(id); if (el && el.textContent !== value) el.textContent = value;
    }
  }
  function updateDisplayState(message) {
    const d = st.displayDraft, a = st.display;
    st.displayDirty = d.language !== a.language || d.currency !== a.currency || d.timeZone !== a.timeZone;
    const valid = zoneValid(d.timeZone);
    const tz = $('yseTimezone'), err = $('yseTimezoneErr');
    if (err) err.textContent = valid ? '' : text('Fuso non riconosciuto: scegli un valore dall’elenco.');
    if (tz) tz.setAttribute('aria-invalid', valid ? 'false' : 'true');
    const state = $('yseDisplayState'), save = document.querySelector('[data-a="save-display"]'), cancel = document.querySelector('[data-a="cancel-display"]');
    if (state) state.textContent = message || text(st.displayDirty ? 'Modifiche non salvate' : 'Nessuna modifica');
    if (save) save.disabled = !st.displayDirty || st.displaySaving || !valid;
    if (cancel) cancel.disabled = !st.displayDirty || st.displaySaving;
    renderPreview();
  }
  // Ora locale dell'anteprima: un aggiornamento al secondo, solo con la pagina visibile e la scheda aperta.
  function stopClock() { if (st && st.clock) { clearInterval(st.clock); st.clock = 0; } }
  function startClock() {
    stopClock();
    if (!st || typeof setInterval !== 'function') return;
    const my = st;
    st.clock = setInterval(() => {
      if (my !== st || st.tab !== 'pre' || !$('ysePvNow')) { if (my === st) stopClock(); else clearInterval(my.clock); return; }
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      renderPreview();
    }, 1000);
  }
  function bindPreferencesForm() {
    const timezone = $('yseTimezone');
    if (!timezone) { stopClock(); return; }
    const field = (id, key, events) => {
      const el = $(id);
      if (!el) return;
      for (const name of events) el.addEventListener(name, () => {
        st.displayDraft[key] = key === 'timeZone' ? el.value.trim() : el.value;
        updateDisplayState();
      });
    };
    field('yseLanguage', 'language', ['change']);
    field('yseCurrency', 'currency', ['change']);
    field('yseTimezone', 'timeZone', ['input', 'change']);
    updateDisplayState();
    startClock();
  }
  // Re-render della scheda mantenendo le bozze (usato per cambi esterni: lingua, valuta, fuso, cambi BCE).
  function rerenderPreferences() {
    if (!st || st.tab !== 'pre' || st.userState !== 'ok') return;
    const prefsDirty = st.prefsDirty, displayDirty = st.displayDirty;
    st.prefsDirty = false; st.displayDirty = false;
    const box = $('ysePanes'); if (box) box.dataset.loaded = '0';
    render();
    st.prefsDirty = prefsDirty; st.displayDirty = displayDirty;
    updatePreferencesState(); updateDisplayState();
  }
  // Una sola sorgente di verità: se lingua, valuta o fuso cambiano altrove (es. intestazione), la scheda si allinea.
  // I campi già modificati dall'utente restano come bozza.
  function syncApplied() {
    if (!st || !st.display) return;
    const next = appliedDisplay(), prev = st.display;
    for (const key of ['language', 'currency', 'timeZone']) if (st.displayDraft[key] === prev[key]) st.displayDraft[key] = next[key];
    st.display = next;
  }
  async function saveDisplay() {
    const d = { ...st.displayDraft };
    if (!zoneValid(d.timeZone)) { updateDisplayState(); $('yseTimezone')?.focus(); return; }
    if (d.currency !== 'EUR' && !ratesAvailable()) { toast(text('Cambi BCE non disponibili: USD e CHF sono disattivati.')); return; }
    const my = st;
    st.displaySaving = true; updateDisplayState();
    ['yseLanguage', 'yseCurrency', 'yseTimezone'].forEach(id => { const el = $(id); if (el) el.disabled = true; });
    try {
      const patch = { language: d.language, currency: d.currency, timeZone: d.timeZone };
      const updated = ctx.updatePreferences
        ? await ctx.updatePreferences(patch)
        : await ctx.sb.auth.updateUser({ data: { ye_preferences: { ...user().user_metadata?.ye_preferences, ...patch } } }).then(r => { if (r.error) throw r.error; return r.data?.user; });
      if (my !== st) return;
      if (!updated) throw new Error('Utente non disponibile');
      st.user = updated; ctx.setUser(updated);
      st.display = { ...d }; st.displayDraft = { ...d }; st.displayDirty = false; st.displaySaving = false;
      // Applicazione immediata a tutto il sito (salvano anche in localStorage); l'account è già aggiornato.
      root.YEI18N?.setTimeZone?.(d.timeZone, { saveAccount: false });
      root.YECurrency?.setCurrency?.(d.currency, { saveAccount: false });
      root.YEI18N?.setLanguage?.(d.language, { saveAccount: false });
      if (my !== st) return;
      st.display = appliedDisplay(); st.displayDraft = { ...st.display };
      rerenderPreferences();
      updateDisplayState(text('Preferenze salvate'));
      toast(text('Preferenze salvate'));
    } catch (e) {
      if (my !== st) return;
      st.displaySaving = false;
      toast(text('Preferenze non salvate:') + ' ' + (e.message || text('riprova più tardi')));
      rerenderPreferences();
    }
  }
  async function savePreferences() {
    const my = st;
    const notify = { ...st.prefsDraft.notify };
    st.prefsSaving = true;
    const box = $('ysePanes'); if (box) box.dataset.loaded = '0';
    const displayDirty = st.displayDirty; st.displayDirty = false;
    render(); st.displayDirty = displayDirty;
    try {
      const updated = ctx.updatePreferences
        ? await ctx.updatePreferences({}, { notify_prefs: { ...user().user_metadata?.notify_prefs, ...notify } })
        : await ctx.sb.auth.updateUser({ data: {
          notify_prefs: { ...user().user_metadata?.notify_prefs, ...notify }
        } }).then(r => { if (r.error) throw r.error; return r.data?.user; });
      if (my !== st) return;
      if (!updated) throw new Error('Utente non disponibile');
      st.user = updated; ctx.setUser(updated);
      st.preferences = { notify }; st.prefsDraft = { notify: { ...notify } };
      st.prefsSaving = false; st.prefsDirty = false;
      toast(text('Preferenze salvate')); rerenderPreferences();
    } catch (e) {
      if (my !== st) return;
      st.prefsSaving = false; st.prefsDirty = true;
      toast(text('Preferenze non salvate:') + ' ' + (e.message || text('riprova più tardi')));
      rerenderPreferences();
    }
  }
  async function downloadData(btn) {
    btn.disabled = true;
    try {
      const u = user(), uid = u.id;
      const readAll = async (table, columns, orderColumn) => {
        const rows = [];
        for (let from = 0; ; from += 1000) {
          const result = await ctx.sb.from(table).select(columns).eq('user_id', uid)
            .order(orderColumn, { ascending: false }).range(from, from + 999);
          if (result.error) throw result.error;
          rows.push(...(result.data || []));
          if (!result.data || result.data.length < 1000) return rows;
        }
      };
      const [profile, wallets, operations, ledger, clientRequests, internalDeposits, kyc] = await Promise.all([
        ctx.sb.from('profiles').select('id,display_name,phone_verified,created_at').eq('id', uid).maybeSingle(),
        ctx.sb.from('wallets').select('id,currency,balance,locked_balance').eq('user_id', uid),
        readAll('operation_requests', '*', 'created_at'),
        readAll('ledger_entries', 'id,wallet_id,amount,operation_type,reference_id,created_at', 'created_at'),
        ctx.sb.rpc('ye_my_client_requests'),
        ctx.sb.rpc('ye_my_internal_deposits'),
        Promise.resolve(root.YEKyc?.status?.() || null)
      ]);
      for (const result of [profile, wallets, clientRequests, internalDeposits]) if (result.error) throw result.error;
      const output = {
        exported_at: new Date().toISOString(),
        account: { id: uid, email: u.email || null, email_confirmed_at: u.email_confirmed_at || null, phone: u.phone || null, phone_confirmed_at: u.phone_confirmed_at || null, created_at: u.created_at || null, last_sign_in_at: u.last_sign_in_at || null, user_metadata: u.user_metadata || {} },
        profile: profile.data || null, wallets: wallets.data || [], operation_requests: operations, ledger_entries: ledger,
        client_requests: clientRequests.data || [], internal_deposits: internalDeposits.data || [], identity_verification_status: kyc
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = 'youngexchange-dati-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(text('File scaricato.'));
    } catch (e) {
      console.error('[YESec] Esportazione dati non riuscita:', e);
      toast(text('Esportazione non riuscita:') + ' ' + (e.message || text('riprova più tardi')));
    } finally { btn.disabled = false; }
  }
  function closeAccount() {
    const m = modal('<h3>' + text('Richiedi la chiusura del conto') + '</h3><div class="yse-sub">' + text('Non cancelleremo il conto. La richiesta sarà preparata per l’assistenza.') + '</div>' +
      '<label for="yseCloseConfirm">' + text('Scrivi CHIUDI per continuare') + '</label><input id="yseCloseConfirm" autocomplete="off" aria-label="' + esc(text('Scrivi CHIUDI per continuare')) + '">' +
      '<p class="yse-err" id="yseCloseErr" role="alert"></p><div class="yse-mact"><button type="button" class="yse-btn" data-m="no">' + text('Annulla') + '</button><button type="button" class="yse-btn dg" data-m="send" disabled>' + text('Prepara richiesta') + '</button></div>');
    const input = m.el.querySelector('#yseCloseConfirm'), send = m.el.querySelector('[data-m="send"]');
    input.addEventListener('input', () => { send.disabled = input.value !== 'CHIUDI'; });
    m.el.querySelector('[data-m="no"]').onclick = m.close;
    send.onclick = () => {
      if (input.value !== 'CHIUDI') return;
      const email = String(root.YE_CONTACTS?.email || '').trim();
      if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) { m.el.querySelector('#yseCloseErr').textContent = text('Email assistenza non disponibile.'); return; }
      const subject = text('Richiesta di chiusura conto YoungExchange');
      const body = text('Chiedo la chiusura del mio conto YoungExchange. Il mio ID cliente è:') + ' ' + user().id;
      location.href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      m.close();
    };
  }
  async function changeEmail() {
    const m = modal('<h3>' + text('Cambia email di accesso') + '</h3><div class="yse-sub">' + text('Inserisci la nuova email e la password attuale. L’email attuale resta valida fino alla conferma.') + '</div>' +
      '<label for="yseNewEmail">' + text('Nuova email') + '</label><input id="yseNewEmail" type="email" autocomplete="email" required>' +
      '<label for="yseCurrentPassword">' + text('Password attuale') + '</label><input id="yseCurrentPassword" type="password" autocomplete="current-password" required>' +
      '<p class="yse-err" id="yseEmailErr" role="alert"></p><div class="yse-mact"><button type="button" class="yse-btn" data-m="no">' + text('Annulla') + '</button><button type="button" class="yse-btn pr" data-m="send">' + text('Invia link di conferma') + '</button></div>');
    const email = m.el.querySelector('#yseNewEmail'), password = m.el.querySelector('#yseCurrentPassword'), error = m.el.querySelector('#yseEmailErr'), button = m.el.querySelector('[data-m="send"]');
    m.el.querySelector('[data-m="no"]').onclick = m.close;
    button.onclick = async () => {
      error.textContent = '';
      const next = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(next)) { error.textContent = text('Inserisci un indirizzo email valido.'); email.focus(); return; }
      if (!password.value) { error.textContent = text('Inserisci la password attuale.'); password.focus(); return; }
      button.disabled = true;
      try {
        const current = user().email;
        const verified = await ctx.sb.auth.signInWithPassword({ email: current, password: password.value });
        if (verified.error) throw verified.error;
        const updated = await ctx.sb.auth.updateUser({ email: next }, { emailRedirectTo: location.href });
        if (updated.error) throw updated.error;
        m.close(); toast(text('Link di conferma inviato alla nuova email.'));
      } catch (e) { error.textContent = text('Modifica non riuscita:') + ' ' + (e.message || text('riprova più tardi')); }
      finally { button.disabled = false; }
    };
  }

  function bind(host) {
    host.addEventListener('click', async e => {
      const t = e.target.closest('button');
      if (!t || !st) return;
      if (st.prefsSaving || st.displaySaving) return;
      if (t.dataset.tab) {
        if (st.tab === t.dataset.tab) return;
        if ((st.profileDirty || st.prefsDirty || st.displayDirty) && !await confirmModal(text('Modifiche non salvate'), text('Vuoi abbandonare le modifiche non salvate?'), text('Abbandona'), 'dg')) return;
        st.profileDirty = false; st.prefsDirty = false; st.displayDirty = false;
        if (st.preferences.notify) st.prefsDraft = { notify: { ...st.preferences.notify } };
        if (st.display) st.displayDraft = { ...st.display };
        st.tab = t.dataset.tab;
        if (st.tab === 'pre') { st.userState = 'loading'; render(); loadUser(); }
        else render();
        return;
      }
      if (t.dataset.notify && Object.hasOwn(st.prefsDraft.notify, t.dataset.notify)) {
        const key = t.dataset.notify;
        st.prefsDraft.notify[key] = !st.prefsDraft.notify[key];
        t.setAttribute('aria-checked', String(st.prefsDraft.notify[key]));
        updatePreferencesState();
        return;
      }
      const a = t.dataset.a;
      if (a === 'password') ctx.passwordReset();
      else if (a === 'phone') ctx.phoneVerification();
      else if (a === 'mfa-on') mfaOn(t);
      else if (a === 'mfa-off') mfaOff(t);
      else if (a === 'mfa-reload') loadFactors();
      else if (a === 'others') signOutOthers(t);
      else if (a === 'save-profile') saveProfile(t);
      else if (a === 'cancel-profile') { st.profileDirty = false; render(); }
      else if (a === 'change-email') changeEmail();
      else if (a === 'save-preferences') savePreferences();
      else if (a === 'cancel-preferences') { st.prefsDraft = { notify: { ...st.preferences.notify } }; st.prefsDirty = false; rerenderPreferences(); }
      else if (a === 'save-display') saveDisplay();
      else if (a === 'cancel-display') { st.displayDraft = { ...st.display }; st.displayDirty = false; rerenderPreferences(); }
      else if (a === 'detect-timezone') {
        const zone = browserZone(), input = $('yseTimezone');
        if (input) input.value = zone;
        st.displayDraft.timeZone = zone; updateDisplayState();
        toast(text('Fuso rilevato:') + ' ' + zone);
      }
      else if (a === 'reload-preferences') { st.userState = 'loading'; render(); loadUser(); }
      else if (a === 'kyc') { if (ctx.openKyc) ctx.openKyc(); }
      else if (a === 'download-data') downloadData(t);
      else if (a === 'close-account') closeAccount();
      else if (a === 'support') ctx.openSupport();
      else if (a === 'copy-id') {
        try { await navigator.clipboard.writeText(String(user().id || '')); toast(text('Copiato ✓')); } catch (x) { toast(text('Copia non riuscita: copia il dato manualmente.')); }
      }
    });
  }

  const beforeUnload = event => {
    if (!st || (!st.profileDirty && !st.prefsDirty && !st.displayDirty)) return;
    event.preventDefault();
    event.returnValue = '';
  };
  const kycChanged = () => {
    if (!st) return;
    st.kyc = root.YEKyc?.status?.() || null;
    if (st.tab === 'pro' && !st.profileDirty) render();
  };
  const languageChanged = () => {
    if (!st) return;
    const form = $('yseProfile'), values = st.profileDirty && form ? profileValues(form) : null;
    syncApplied();
    const prefsDirty = st.prefsDirty, displayDirty = st.displayDirty;
    st.profileDirty = false; st.prefsDirty = false; st.displayDirty = false;
    render();
    st.displayDirty = displayDirty;
    if (values) {
      const current = $('yseProfile');
      if (current) {
        current.elements.display_name.value = values.display_name;
        current.elements.country.value = values.country;
        if (current.elements.phone) current.elements.phone.value = values.phone;
        if (current.elements.phone_prefix) current.elements.phone_prefix.value = values.prefix;
        updateProfileState();
      }
    }
    if (st.tab === 'pre' && st.displayDraft) { st.prefsDirty = prefsDirty; updatePreferencesState(); updateDisplayState(); }
  };
  const displayChanged = () => {
    if (!st) return;
    syncApplied();
    rerenderPreferences();
  };

  function mount() {
    unmount();
    const host = $('yse');
    if (!host || !ctx || !ctx.sb) return;
    st = { tab: 'sec', user: null, userState: 'loading', userLoadSeq: 0, kyc: null, preferences: {}, prefsDraft: {}, profileDirty: false, prefsDirty: false, prefsSaving: false,
      display: appliedDisplay(), displayDraft: null, displayDirty: false, displaySaving: false, clock: 0, factors: { state: 'loading', verified: [], pending: [] } };
    st.displayDraft = { ...st.display };
    bind(host);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('ye:kycstatuschange', kycChanged);
    window.addEventListener('ye:languagechange', languageChanged);
    window.addEventListener('ye:currencychange', displayChanged);
    window.addEventListener('ye:timezonechange', displayChanged);
    render();
    loadUser(); loadFactors();
  }
  function unmount() {
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('ye:kycstatuschange', kycChanged);
    window.removeEventListener('ye:languagechange', languageChanged);
    window.removeEventListener('ye:currencychange', displayChanged);
    window.removeEventListener('ye:timezonechange', displayChanged);
    stopClock();
    st = null;
  }

  return Object.assign({}, pure, { init(c) { ctx = c; }, html, mount, unmount, gate, toast });
});
