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
  const dt = (v, time) => { const d = new Date(v); return isNaN(d) ? null : d.toLocaleString(root.YEI18N?.locale?.()||'it-IT', time ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }); };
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

  function panePre() {
    if (st.userState === 'loading') return '<div class="yse-card" role="status">' + text('Caricamento preferenze…') + '</div>';
    if (st.userState === 'err') return '<div class="yse-card" role="alert">' + text('Impossibile caricare le preferenze.') + ' <button type="button" class="yse-btn" data-a="reload-preferences">' + text('Riprova') + '</button></div>';
    const timeZone = st.prefsDraft.timeZone ?? st.preferences.timeZone;
    const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    const zoneList = zones.map(zone => '<option value="' + esc(zone) + '"></option>').join('');
    const changed = st.prefsDirty;
    const disabled = st.prefsSaving ? ' disabled' : '';
    const notifications = NOTIFICATIONS.map(([key, label]) => {
      const on = st.prefsDraft.notify[key];
      return '<div class="yse-row yse-notification"><div class="yse-tx"><b>' + text(label) + '</b></div><button type="button" class="yse-switch" role="switch" aria-label="' + esc(text(label)) + '" aria-checked="' + on + '" data-notify="' + key + '"' + disabled + '><span aria-hidden="true"></span></button></div>';
    }).join('');
    return '<div class="yse-grid"><div class="yse-col"><div class="yse-card"><h3>' + text('Preferenze') + '</h3><div class="yse-sub">' + text('Lingua, fuso orario e valuta di visualizzazione') + '</div>' +
      '<div class="yse-f2"><div class="yse-field"><label for="yseLanguage">' + text('Lingua') + '</label><select id="yseLanguage" aria-label="' + esc(text('Lingua')) + '"' + disabled + '>' + [['it', 'Italiano'], ['en', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español']].map(([code, label]) => '<option value="' + code + '"' + ((root.YEI18N?.language || 'it') === code ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div>' +
      '<div class="yse-field"><label for="yseTimezone">' + text('Fuso orario') + '</label><input id="yseTimezone" list="yseTimezones" value="' + esc(timeZone) + '" autocomplete="off" aria-describedby="yseTimezoneErr"' + disabled + '><datalist id="yseTimezones">' + zoneList + '</datalist><small class="yse-err" id="yseTimezoneErr" role="alert"></small></div>' +
      '<div class="yse-field"><label for="yseCurrency">' + text('Valuta di visualizzazione') + '</label><select id="yseCurrency" disabled aria-label="' + esc(text('Valuta di visualizzazione')) + '"><option value="EUR" selected>EUR – Euro</option></select></div></div>' +
      '<div class="yse-save-state" id="ysePrefsState" role="status" aria-live="polite">' + text(changed ? 'Modifiche non salvate' : 'Nessuna modifica') + '</div><div class="yse-acts yse-mt"><button type="button" class="yse-btn pr" data-a="save-preferences"' + (changed && !st.prefsSaving ? '' : ' disabled') + '>' + text('Salva modifiche') + '</button><button type="button" class="yse-btn" data-a="cancel-preferences"' + (changed && !st.prefsSaving ? '' : ' disabled') + '>' + text('Annulla') + '</button></div></div>' +
      '<div class="yse-card"><h3>' + text('Notifiche email') + '</h3><div class="yse-sub">' + text('Scegli quali email vuoi ricevere. Le email verranno inviate appena il servizio di posta sarà attivo.') + '</div>' + notifications + '</div></div>' +
      '<div class="yse-col"><div class="yse-card"><h3>' + text('Impostazioni locali') + '</h3><div class="yse-sub">' + text('La lingua segue il selettore del sito; il fuso orario viene salvato nel tuo account.') + '</div><p class="yse-m">' + text('La valuta EUR è l’unica valuta di visualizzazione disponibile.') + '</p></div></div></div>';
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
    const keepForm = ((st.tab === 'pro' && st.profileDirty) || (st.tab === 'pre' && st.prefsDirty)) &&
      box.dataset.tab === st.tab && st.userState !== 'loading' && box.dataset.loaded === '1';
    if (keepForm) return;
    box.dataset.tab = st.tab; box.dataset.loaded = st.userState === 'loading' ? '0' : '1';
    box.innerHTML = '<div class="yse-pane">' + (st.tab === 'pro' ? panePro() : st.tab === 'pre' ? panePre() : st.tab === 'pri' ? panePri() : paneSec()) + '</div>';
    document.querySelectorAll('#yseNav [data-tab]').forEach(b => { const on = b.dataset.tab === st.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    if (st.tab === 'pro') bindProfileForm();
    if (st.tab === 'pre') bindPreferencesForm();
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
      st.preferences = { timeZone: r.data.user?.user_metadata?.ye_preferences?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', notify: notificationPrefs(r.data.user?.user_metadata?.notify_prefs) };
      st.prefsDraft = { timeZone: st.preferences.timeZone, notify: { ...st.preferences.notify } };
      st.profileDirty = false;
      st.prefsDirty = false;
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
    if (!await confirmModal('Esci da tutti gli altri dispositivi', 'Dove il tuo conto è attualmente aperto', 'Conferma', 'dg')) return;
    btn.disabled = true;
    try {
      const r = await ctx.sb.auth.signOut({ scope: 'others' });
      if (r && r.error) throw r.error;
      toast('Disconnesso da tutti gli altri dispositivi');
    } catch (e) { toast('Operazione non riuscita: ' + (e.message || 'riprova più tardi')); }
    finally { btn.disabled = false; }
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
    st.prefsDirty = st.prefsDraft.timeZone !== st.preferences.timeZone ||
      NOTIFICATIONS.some(([key]) => st.prefsDraft.notify[key] !== st.preferences.notify[key]);
    const state = $('ysePrefsState'), save = document.querySelector('[data-a="save-preferences"]'), cancel = document.querySelector('[data-a="cancel-preferences"]');
    if (state) state.textContent = text(st.prefsDirty ? 'Modifiche non salvate' : 'Nessuna modifica');
    if (save) save.disabled = !st.prefsDirty || st.prefsSaving;
    if (cancel) cancel.disabled = !st.prefsDirty || st.prefsSaving;
  }
  function bindPreferencesForm() {
    const timezone = $('yseTimezone');
    if (!timezone) return;
    timezone.addEventListener('input', () => {
      st.prefsDraft.timeZone = timezone.value.trim();
      updatePreferencesState();
    });
    $('yseLanguage')?.addEventListener('change', event => root.YEI18N?.setLanguage(event.target.value));
  }
  async function savePreferences() {
    const timezone = $('yseTimezone')?.value.trim();
    const err = $('yseTimezoneErr');
    try { new Intl.DateTimeFormat(undefined, { timeZone: timezone }); }
    catch (e) { if (err) err.textContent = text('Inserisci un fuso orario valido.'); $('yseTimezone')?.focus(); return; }
    const my = st;
    const notify = { ...st.prefsDraft.notify };
    st.prefsSaving = true;
    const box = $('ysePanes'); if (box) box.dataset.loaded = '0';
    render();
    try {
      const updated = ctx.updatePreferences
        ? await ctx.updatePreferences({ timeZone: timezone, currency: 'EUR' }, { notify_prefs: { ...user().user_metadata?.notify_prefs, ...notify } })
        : await ctx.sb.auth.updateUser({ data: {
          ye_preferences: { ...user().user_metadata?.ye_preferences, timeZone: timezone, currency: 'EUR' },
          notify_prefs: { ...user().user_metadata?.notify_prefs, ...notify }
        } }).then(r => { if (r.error) throw r.error; return r.data?.user; });
      if (my !== st) return;
      if (!updated) throw new Error('Utente non disponibile');
      st.user = updated; ctx.setUser(updated);
      st.preferences = { timeZone: timezone, notify }; st.prefsDraft = { timeZone: timezone, notify: { ...notify } };
      st.prefsSaving = false; st.prefsDirty = false;
      toast(text('Preferenze salvate')); render();
    } catch (e) {
      if (my !== st) return;
      st.prefsSaving = false; st.prefsDirty = true;
      toast(text('Preferenze non salvate:') + ' ' + (e.message || text('riprova più tardi')));
      const box = $('ysePanes'); if (box) box.dataset.loaded = '0';
      render();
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
      if (st.prefsSaving) return;
      if (t.dataset.tab) {
        if (st.tab === t.dataset.tab) return;
        if ((st.profileDirty || st.prefsDirty) && !await confirmModal('Modifiche non salvate', 'Vuoi abbandonare le modifiche non salvate?', 'Abbandona', 'dg')) return;
        st.profileDirty = false; st.prefsDirty = false;
        if (st.preferences.notify) st.prefsDraft = { timeZone: st.preferences.timeZone, notify: { ...st.preferences.notify } };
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
      else if (a === 'cancel-preferences') { st.prefsDirty = false; st.prefsDraft = { timeZone: st.preferences.timeZone, notify: { ...st.preferences.notify } }; render(); }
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
    if (!st || (!st.profileDirty && !st.prefsDirty)) return;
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
    const prefsDirty = st.prefsDirty;
    st.profileDirty = false; st.prefsDirty = false;
    render();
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
    if (prefsDirty && st.tab === 'pre') updatePreferencesState();
  };

  function mount() {
    unmount();
    const host = $('yse');
    if (!host || !ctx || !ctx.sb) return;
    st = { tab: 'sec', user: null, userState: 'loading', userLoadSeq: 0, kyc: null, preferences: {}, prefsDraft: {}, profileDirty: false, prefsDirty: false, prefsSaving: false, factors: { state: 'loading', verified: [], pending: [] } };
    bind(host);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('ye:kycstatuschange', kycChanged);
    window.addEventListener('ye:languagechange', languageChanged);
    render();
    loadUser(); loadFactors();
  }
  function unmount() {
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('ye:kycstatuschange', kycChanged);
    window.removeEventListener('ye:languagechange', languageChanged);
    st = null;
  }

  return Object.assign({}, pure, { init(c) { ctx = c; }, html, mount, unmount, gate, toast });
});
