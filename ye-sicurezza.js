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

  const pure = { securityScore, parseUA, maskId, hasPassword, totpFactors, mfaError };
  if (!root.document) return pure;

  // ---------- Interfaccia (browser) ----------
  // ctx = {sb, user(), setUser(u), toast(msg), passwordReset(), phoneVerification(), openSupport(), profileName()}
  let ctx = null, st = null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sk = (w, h) => '<span class="yse-sk" style="width:' + w + ';height:' + h + '"></span>';
  const dt = (v, time) => { const d = new Date(v); return isNaN(d) ? null : d.toLocaleString(root.YEI18N?.locale?.()||'it-IT', time ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  const COUNTRIES = ['Italia', 'Austria', 'Belgio', 'Bulgaria', 'Cipro', 'Croazia', 'Danimarca', 'Estonia', 'Finlandia', 'Francia', 'Germania', 'Grecia', 'Irlanda', 'Lettonia', 'Lituania', 'Lussemburgo', 'Malta', 'Paesi Bassi', 'Polonia', 'Portogallo', 'Repubblica Ceca', 'Romania', 'San Marino', 'Slovacchia', 'Slovenia', 'Spagna', 'Svezia', 'Svizzera', 'Ungheria', 'Regno Unito'];
  const TOTP_HELP = 'Codice a 6 cifre da Google Authenticator, Authy o simili';
  const PHONE = () => typeof (ctx && ctx.phoneVerification) === 'function';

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
    let done = false;
    const close = () => { if (done) return; done = true; el.remove(); document.removeEventListener('keydown', key); if (onClose) onClose(); };
    const key = e => { if (e.key === 'Escape') close(); };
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
      [['sec', 'Sicurezza'], ['pro', 'Profilo'], ['pri', 'Privacy e dati']].map(([k, l], i) => '<button type="button" role="tab" data-tab="' + k + '" class="' + (i ? '' : 'on') + '" aria-selected="' + !i + '">' + l + '</button>').join('') +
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
    const u = user(), md = u.user_metadata || {}, loading = st.userState === 'loading';
    const name = md.display_name != null ? md.display_name : (ctx.profileName && ctx.profileName()) || '';
    const country = String(md.country || '');
    const opts = [''].concat(country && !COUNTRIES.includes(country) ? [country] : [], COUNTRIES);
    const field = (lbl, inner) => '<div><label>' + lbl + '</label>' + inner + '</div>';
    const reg = dt(u.created_at);
    return '<div class="yse-grid"><div class="yse-col"><div class="yse-card"><h3>Dati personali</h3><div class="yse-sub">Questi dati compaiono nel tuo profilo</div>' +
      (loading ? '<div class="yse-f2">' + [0, 1, 2, 3].map(() => '<div>' + sk('40%', '12px') + sk('100%', '40px') + '</div>').join('') + '</div>' :
        '<form id="yseProfile" class="yse-f2" autocomplete="on">' +
        field('Nome visualizzato', '<input name="display_name" maxlength="80" autocomplete="name" value="' + esc(name) + '">') +
        field('Email di accesso', '<input value="' + esc(u.email || '') + '" disabled>') +
        (PHONE() ? field('Telefono', '<input value="' + esc(u.phone ? '+' + String(u.phone).replace(/^\+/, '') : '') + '" placeholder="+39 ..." disabled>') : '') +
        field('Paese', '<select name="country" autocomplete="country-name">' + opts.map(c => '<option value="' + esc(c) + '"' + (c === country ? ' selected' : '') + '>' + (c ? esc(c) : '—') + '</option>').join('') + '</select>') +
        '</form><div class="yse-mt"><button type="button" class="yse-btn pr" data-a="save-profile">Salva modifiche</button></div>') +
      '</div></div><div class="yse-col"><div class="yse-card"><h3>Il tuo conto</h3>' +
      (reg ? '<div class="yse-row"><div class="yse-tx"><b>Registrato dal</b><small>' + esc(reg) + '</small></div></div>' : '') +
      '<div class="yse-row"><div class="yse-tx"><b>ID cliente</b><small>' + esc(maskId(u.id)) + '</small></div>' + (u.id ? '<button type="button" class="yse-btn" data-a="copy-id">Copia</button>' : '') + '</div></div></div></div>';
  }

  function panePri() {
    return '<div class="yse-grid"><div class="yse-col"><div class="yse-card"><h3>I tuoi dati</h3><div class="yse-sub">Gestisci le informazioni che abbiamo su di te</div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">⬇</div><div class="yse-tx"><b>Scarica i tuoi dati</b><small>Profilo, saldi e operazioni in un file</small></div><button type="button" class="yse-btn" data-a="support">Contatta l\'assistenza</button></div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">📄</div><div class="yse-tx"><b>Termini e condizioni</b><small>Consulta i documenti legali</small></div><a class="yse-btn" href="termini.html" target="_blank" rel="noopener">Apri</a></div>' +
      '<div class="yse-row"><div class="yse-ic" aria-hidden="true">🛡</div><div class="yse-tx"><b>Informativa privacy</b><small>Come trattiamo i tuoi dati</small></div><a class="yse-btn" href="privacy.html" target="_blank" rel="noopener">Apri</a></div></div></div>' +
      '<div class="yse-col"><div class="yse-card"><h3>Zona sensibile</h3><div class="yse-sub">Azioni che non si possono annullare</div>' +
      '<div class="yse-row"><div class="yse-tx"><b>Chiudi il conto</b><small>Richiede saldo a zero e verifica dell\'identità</small></div><button type="button" class="yse-btn dg" data-a="support">Contatta l\'assistenza</button></div></div></div></div>';
  }

  function render() {
    const box = $('ysePanes');
    if (!box || !st) return;
    // Il modulo del profilo non viene ridisegnato mentre l'utente scrive.
    const keepForm = st.tab === 'pro' && box.dataset.tab === 'pro' && st.userState !== 'loading' && box.dataset.loaded === '1';
    if (keepForm) return;
    box.dataset.tab = st.tab; box.dataset.loaded = st.userState === 'loading' ? '0' : '1';
    box.innerHTML = '<div class="yse-pane">' + (st.tab === 'pro' ? panePro() : st.tab === 'pri' ? panePri() : paneSec()) + '</div>';
    document.querySelectorAll('#yseNav [data-tab]').forEach(b => { const on = b.dataset.tab === st.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  }

  // ---- Dati ----
  async function loadUser() {
    const my = st;
    try {
      const r = await ctx.sb.auth.getUser();
      if (r.error) throw r.error;
      if (my !== st) return;
      st.user = r.data.user; ctx.setUser(r.data.user);
    } catch (e) {
      if (my !== st) return;
      console.warn('Dati utente non aggiornati', e);
      toast('Dati del conto non aggiornati: ' + (e.message || 'riprova più tardi'));
    }
    st.userState = 'ok';
    if (st.tab === 'pro') { const b = $('ysePanes'); if (b) b.dataset.loaded = '0'; }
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

  async function saveProfile(btn) {
    const f = $('yseProfile');
    if (!f) return;
    const display_name = f.elements.display_name.value.trim().slice(0, 80), country = f.elements.country.value;
    btn.disabled = true;
    try {
      const r = await ctx.sb.auth.updateUser({ data: { display_name, country } });
      if (r.error) throw r.error;
      if (st && r.data && r.data.user) { st.user = r.data.user; ctx.setUser(r.data.user); }
      toast('Profilo salvato');
    } catch (e) { toast('Profilo non salvato: ' + (e.message || 'riprova più tardi')); }
    finally { btn.disabled = false; }
  }

  function bind(host) {
    host.addEventListener('click', async e => {
      const t = e.target.closest('button');
      if (!t || !st) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; render(); return; }
      const a = t.dataset.a;
      if (a === 'password') ctx.passwordReset();
      else if (a === 'phone') ctx.phoneVerification();
      else if (a === 'mfa-on') mfaOn(t);
      else if (a === 'mfa-off') mfaOff(t);
      else if (a === 'mfa-reload') loadFactors();
      else if (a === 'others') signOutOthers(t);
      else if (a === 'save-profile') saveProfile(t);
      else if (a === 'support') ctx.openSupport();
      else if (a === 'copy-id') {
        try { await navigator.clipboard.writeText(String(user().id || '')); toast('ID copiato'); } catch (x) { toast('Copia non riuscita: copia il dato manualmente.'); }
      }
    });
  }

  function mount() {
    unmount();
    const host = $('yse');
    if (!host || !ctx || !ctx.sb) return;
    st = { tab: 'sec', user: null, userState: 'loading', factors: { state: 'loading', verified: [], pending: [] } };
    bind(host);
    render();
    loadUser(); loadFactors();
  }
  function unmount() { st = null; }

  return Object.assign({}, pure, { init(c) { ctx = c; }, html, mount, unmount, gate, toast });
});
