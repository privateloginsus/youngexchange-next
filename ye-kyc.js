// Verifica dell'identità (KYC) di prova: pagina a 5 passi, blocco delle funzioni operative e scheda admin "Verifiche KYC".
// Foto del documento e selfie restano SOLO in memoria nel browser (canvas svuotato subito, stream fermato):
// le immagini non vengono inviate; la richiesta contiene i dati testuali e i booleani p_doc_front / p_doc_back / p_selfie.
// Il numero del documento non viene mai loggato.
// Le funzioni pure sono testate in tests/ye-kyc.test.js.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEKyc = api;
})(globalThis, function (root) {
  'use strict';

  // ---------- Funzioni pure ----------
  const DOC_TYPES = { id_card: 'Carta d\'identità', passport: 'Passaporto', driving_license: 'Patente di guida' };
  const STATUSES = ['none', 'pending', 'approved', 'rejected'];
  const COUNTRY_CODES = ('AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ ' +
    'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE ' +
    'GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY ' +
    'KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL ' +
    'NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ' +
    'ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');
  const TIMEOUT = 15000;

  // Risposta RPC (oggetto, riga di tabella o JSON) → oggetto o null.
  function one(d) {
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return null; } }
    if (Array.isArray(d)) d = d[0];
    return d && typeof d === 'object' ? d : null;
  }
  const truthy = v => v === true || v === 'true' || v === 't' || v === 1;
  function normStatus(d) {
    const o = one(d);
    if (!o) return null;
    const st = String(o.status || 'none').toLowerCase();
    return {
      required: truthy(o.required), status: STATUSES.includes(st) ? st : 'none',
      reject_reason: o.reject_reason ? String(o.reject_reason) : '', submitted_at: o.submitted_at || null, reviewed_at: o.reviewed_at || null,
      full_name: o.full_name ? String(o.full_name) : '', country: o.country ? String(o.country) : '',
      doc_type: DOC_TYPES[o.doc_type] ? o.doc_type : '', doc_last4: o.doc_last4 ? String(o.doc_last4) : ''
    };
  }
  // Blocco delle funzioni operative: KYC obbligatorio e non approvato (mai per gli amministratori).
  const isBlocked = (s, admin) => !!s && !admin && s.required && s.status !== 'approved';
  const errText0 = e => String(e && typeof e === 'object' ? (e.message || e.error_description || '') : (e ?? ''));
  const isKycError = e => /verifica kyc richiesta/i.test(errText0(e));
  const needsBack = t => t !== 'passport';
  const cleanName = v => String(v || '').replace(/\s+/g, ' ').trim();
  const cleanDocNumber = v => String(v || '').toUpperCase().replace(/[\s.\-/]/g, '');
  function parseDay(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
  }
  const isoDay = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function ageOn(birth, today) {
    const b = parseDay(birth), t = parseDay(today);
    if (!b || !t) return NaN;
    let a = t.getUTCFullYear() - b.getUTCFullYear();
    if (t.getUTCMonth() < b.getUTCMonth() || (t.getUTCMonth() === b.getUTCMonth() && t.getUTCDate() < b.getUTCDate())) a--;
    return a;
  }
  // Controlli dei passi 1 (dati) e 2 (documento): '' = valido, altrimenti il messaggio da mostrare.
  function validateStep(step, d, today) {
    today = today || isoDay(new Date());
    if (step === 1) {
      const n = cleanName(d.full_name);
      if (n.length < 3 || n.length > 120 || n.split(' ').length < 2 || !/^\p{L}[\p{L}'’.\- ]*$/u.test(n)) return 'Inserisci nome e cognome come riportati sul documento.';
      if (!parseDay(d.birth_date) || d.birth_date > today) return 'Inserisci una data di nascita valida.';
      const a = ageOn(d.birth_date, today);
      if (a < 18) return 'Per usare il servizio devi avere almeno 18 anni.';
      if (a > 120) return 'Controlla la data di nascita.';
      if (!COUNTRY_CODES.includes(d.country)) return 'Seleziona il paese.';
      return '';
    }
    if (step === 2) {
      if (!DOC_TYPES[d.doc_type]) return 'Seleziona il tipo di documento.';
      if (!/^[A-Z0-9]{5,20}$/.test(cleanDocNumber(d.doc_number))) return 'Inserisci il numero del documento (da 5 a 20 lettere o cifre).';
      if (!parseDay(d.doc_expiry)) return 'Inserisci la data di scadenza del documento.';
      if (d.doc_expiry <= today) return 'Il documento è scaduto: usa un documento in corso di validità.';
      return '';
    }
    return '';
  }
  const validReason = r => { const s = String(r || '').trim(); return s.length >= 5 && s.length <= 300; };
  // Parametri di ye_kyc_submit: solo dati testuali e booleani, nessuna immagine.
  function submitArgs(d, shots) {
    return {
      p_full_name: cleanName(d.full_name), p_birth_date: d.birth_date, p_country: d.country, p_doc_type: d.doc_type,
      p_doc_number: cleanDocNumber(d.doc_number), p_doc_expiry: d.doc_expiry,
      p_selfie: !!shots.selfie, p_doc_front: !!shots.front, p_doc_back: needsBack(d.doc_type) ? !!shots.back : false
    };
  }
  // Errori della fotocamera → messaggio chiaro in italiano.
  function camError(e) {
    const n = (e && (e.name || e.code)) || '';
    if (n === 'insecure') return 'La fotocamera funziona solo con una connessione sicura (HTTPS). Apri il sito da https://youngexchange.eu e premi Riprova.';
    if (n === 'unsupported') return 'Questo browser non permette di usare la fotocamera. Aggiorna il browser o usa un altro dispositivo, poi premi Riprova.';
    if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') return 'Permesso per la fotocamera negato. Consenti l\'accesso alla fotocamera nelle impostazioni del browser e premi Riprova.';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'Nessuna fotocamera trovata su questo dispositivo. Collega o attiva una fotocamera e premi Riprova.';
    if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'La fotocamera è già in uso da un\'altra applicazione. Chiudila e premi Riprova.';
    if (n === 'notready') return 'La fotocamera non è ancora pronta: attendi un istante e premi Riprova.';
    return 'Fotocamera non disponibile. Premi Riprova.';
  }
  // Errori del server: i messaggi delle RPC sono già in italiano; si toglie solo l'eventuale prefisso tecnico.
  function errText(e) {
    if (e && e.code === 'TIMEOUT') return 'Il server non ha risposto entro 15 secondi. Controlla la connessione e premi Riprova.';
    const m = errText0(e).replace(/^[A-Z0-9_]+:\s*/, '').trim();
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Connessione non disponibile. Controlla la rete e premi Riprova.';
    const message = m || 'Operazione non riuscita. Riprova.';
    return root.YEI18N && typeof root.YEI18N.error === 'function' ? root.YEI18N.error(message) : message;
  }
  function withTimeout(p, ms) {
    let t;
    const timer = new Promise((_, reject) => { t = setTimeout(() => { const e = new Error('Timeout'); e.code = 'TIMEOUT'; reject(e); }, ms || TIMEOUT); });
    return Promise.race([Promise.resolve(p), timer]).finally(() => clearTimeout(t));
  }
  // Colonna admin "Foto doc ✓ · Selfie ✓": il retro non serve per il passaporto.
  function checksLabel(r) {
    const doc = truthy(r.doc_front_done) && (truthy(r.doc_back_done) || r.doc_type === 'passport');
    return 'Foto doc ' + (doc ? '✓' : '✗') + ' · Selfie ' + (truthy(r.selfie_done) ? '✓' : '✗');
  }
  const maskLast4 = v => v ? '····' + String(v).slice(-4) : '—';

  const pure = { DOC_TYPES, COUNTRY_CODES, normStatus, isBlocked, isKycError, needsBack, cleanName, cleanDocNumber, ageOn, validateStep, validReason, submitArgs, camError, errText, withTimeout, checksLabel, maskLast4 };
  if (!root.document) return pure;

  // ---------- Interfaccia (browser) ----------
  // ctx = {sb, toast(msg), isAdmin(), page(), rerender(), dialog({title,html,ok,danger,onOk,opener})}
  let ctx = null, status = null, loaded = false, loadErr = '', chan = null, uidCur = null, obs = null, obsRaf = 0;
  let wiz = null, cam = null, camSeq = 0, lastNotifAt = 0, kycErrAt = 0, refreshJob = null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const locale = () => root.YEI18N?.locale?.() || 'it-IT';
  const day = v => { const d = v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? parseDay(v) : new Date(v); return !v || isNaN(d) ? '—' : d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'UTC' : root.YEI18N?.timeZone?.() }); };
  const dayTime = v => { const d = new Date(v); return !v || isNaN(d) ? '—' : d.toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: root.YEI18N?.timeZone?.() }); };
  let regionNames = null, countryLocale = '', countryOpts = null;
  const countryName = c => {
    try {
      if (countryLocale !== locale()) { countryLocale = locale(); regionNames = new Intl.DisplayNames([countryLocale], { type: 'region' }); countryOpts = null; }
      return regionNames.of(c) || c;
    } catch (e) { return c; }
  };
  const countries = () => {
    if (countryLocale !== locale()) countryName('IT');
    return countryOpts || (countryOpts = COUNTRY_CODES.map(c => [c, countryName(c)])
      .sort((a, b) => (a[0] === 'IT' ? -1 : b[0] === 'IT' ? 1 : a[1].localeCompare(b[1], locale()))));
  };
  root.addEventListener('ye:languagechange', () => {
    const select = $('ykcCountry');
    if (select) for (const option of select.options) option.textContent = countryName(option.value);
  });
  const ICON = {
    lock: '<svg class="ykc-lk" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2h6l2 2h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>'
  };
  const STEPS = ['Dati', 'Documento', 'Foto documento', 'Selfie', 'Riepilogo'];

  async function rpc(name, args) {
    if (!ctx || !ctx.sb) throw new Error('Sessione non disponibile: accedi di nuovo.');
    const r = await withTimeout(ctx.sb.rpc(name, args), TIMEOUT);
    if (r && r.error) throw r.error;
    return r ? r.data : null;
  }
  const admin = () => !!(ctx && ctx.isAdmin && ctx.isAdmin());
  const blocked = () => isBlocked(status, admin());
  const mounted = () => !!$('ykcRoot');

  function refresh() {
    if (refreshJob) return refreshJob;
    refreshJob = (async () => {
      try {
        const s = normStatus(await rpc('ye_kyc_status'));
        if (!s) throw new Error('Risposta non valida.');
        status = s; loadErr = '';
      } catch (e) {
        loadErr = errText(e);
        console.warn('[YEKyc] Stato della verifica non disponibile:', loadErr);
      }
      loaded = true;
    })().finally(() => { refreshJob = null; });
    return refreshJob;
  }

  // ---- Avvio dopo l'accesso, Realtime, uscita ----
  async function start(uid) {
    stop();
    uidCur = uid || null;
    if (!uidCur) return;
    await refresh();
    if (uidCur !== uid) return;
    applyLock();
    if (ctx.sb && typeof ctx.sb.channel === 'function') {
      try {
        chan = ctx.sb.channel('kyc-' + uid)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'ye_kyc_profiles', filter: 'user_id=eq.' + uid }, () => onRemoteChange())
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ye_notifications', filter: 'user_id=eq.' + uid }, p => onNotification(p && p.new))
          .subscribe();
      } catch (e) { chan = null; }
    }
  }
  function stop() {
    if (chan && ctx && ctx.sb) { try { ctx.sb.removeChannel(chan); } catch (e) { /* già chiuso */ } }
    chan = null; uidCur = null; status = null; loaded = false; loadErr = ''; wiz = null;
    stopCam();
    applyLock();
  }
  function onNotification(n) {
    if (!n || !ctx) return;
    lastNotifAt = Date.now();
    const t = String(n.title || '').trim(), b = String(n.body || '').trim();
    if (t || b) ctx.toast(t && b ? t + ': ' + b : t || b);
  }
  async function onRemoteChange() {
    if (!uidCur) return;
    const prev = status, wasBlocked = blocked();
    await refresh();
    if (!uidCur || !status) return;
    const changed = !prev || prev.status !== status.status || prev.required !== status.required || prev.reject_reason !== status.reject_reason;
    if (!changed) return;
    root.dispatchEvent(new CustomEvent('ye:kycstatuschange', { detail: status }));
    applyLock();
    if (prev && prev.status !== status.status && (status.status === 'approved' || status.status === 'rejected')) {
      const s = status.status;
      // Toast solo se nel frattempo non è arrivata la notifica del database.
      setTimeout(() => { if (uidCur && Date.now() - lastNotifAt > 4000) ctx.toast(s === 'approved' ? 'Identità verificata: ora puoi operare.' : 'Verifica dell\'identità non superata: apri la verifica per i dettagli.'); }, 1500);
    }
    if (mounted()) {
      // Un aggiornamento senza cambio di esito non interrompe la compilazione in corso.
      if (!(wiz && (status.status === 'none' || status.status === 'rejected') && prev && prev.status === status.status)) render();
    } else if (wasBlocked !== blocked() && ctx.page && ctx.page() === 'dashboard') ctx.rerender();
  }

  // ---- Blocco visivo dei pulsanti operativi e banner ----
  const OPS = '[data-action="deposit"],[data-action="withdraw"],[data-action="transfer"],[data-action="swap"],[data-op],[data-cta],[data-yc-coin-op],[data-ye-convert]';
  const LOCK_TITLE = 'Verifica la tua identità per operare';
  function applyLock() {
    const on = blocked();
    if (document.body) document.body.classList.toggle('ykc-locked-ui', on);
    if (on) {
      const app = $('appScreen');
      if (!obs && app && typeof MutationObserver === 'function') {
        obs = new MutationObserver(() => { if (!obsRaf) obsRaf = (root.requestAnimationFrame || setTimeout)(decorate); });
        obs.observe(app, { childList: true, subtree: true });
      }
      decorate();
    } else {
      if (obs) { obs.disconnect(); obs = null; }
      undecorate();
    }
  }
  function decorate() {
    obsRaf = 0;
    if (!blocked()) return;
    const app = $('appScreen');
    if (!app) return;
    app.querySelectorAll(OPS).forEach(b => {
      if (b.hasAttribute('data-ykc-lock')) return;
      b.setAttribute('data-ykc-lock', b.disabled ? '1' : '0');
      if (b.hasAttribute('title')) b.setAttribute('data-ykc-title', b.getAttribute('title'));
      b.disabled = true;
      b.setAttribute('aria-disabled', 'true');
      b.setAttribute('title', LOCK_TITLE);
      b.classList.add('ykc-off');
      b.insertAdjacentHTML('beforeend', ICON.lock);
    });
    banner();
  }
  function undecorate() {
    document.querySelectorAll('[data-ykc-lock]').forEach(b => {
      b.disabled = b.getAttribute('data-ykc-lock') === '1';
      b.removeAttribute('data-ykc-lock');
      b.removeAttribute('aria-disabled');
      if (b.hasAttribute('data-ykc-title')) { b.setAttribute('title', b.getAttribute('data-ykc-title')); b.removeAttribute('data-ykc-title'); } else b.removeAttribute('title');
      b.classList.remove('ykc-off');
      b.querySelectorAll(':scope > .ykc-lk').forEach(i => i.remove());
    });
    const bn = $('ykcBanner');
    if (bn) bn.remove();
  }
  function banner() {
    const pc = $('pageContent');
    let bn = $('ykcBanner');
    if (!pc || pc.querySelector('.ykc')) { if (bn) bn.remove(); return; }
    const pending = status && status.status === 'pending';
    const key = pending ? 'pending' : 'todo';
    if (bn && bn.parentNode === pc && pc.firstElementChild === bn && bn.dataset.k === key) return;
    if (bn) bn.remove();
    bn = document.createElement('div');
    bn.id = 'ykcBanner';
    bn.className = 'ykc-banner';
    bn.dataset.k = key;
    bn.setAttribute('role', 'status');
    bn.innerHTML = '<span class="ykc-banner-ic">' + ICON.lock + '</span><div><b>Verifica la tua identità per operare</b><small>' +
      (pending ? 'Verifica in corso: potrai convertire, prelevare, trasferire e depositare appena sarà approvata.' : 'Puoi consultare saldo e portafoglio; Converti, Preleva, Trasferisci e Deposita si sbloccano dopo la verifica.') +
      '</small></div><button type="button" class="ykc-btn pr">' + (pending ? 'Vedi stato' : 'Verifica ora') + '</button>';
    bn.querySelector('button').onclick = openPage;
    pc.prepend(bn);
  }

  function openPage() {
    if (ctx && ctx.page && ctx.page() === 'kyc' && mounted()) { $('ykcRoot').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    if (location.hash === '#kyc' && ctx) ctx.rerender(); else location.hash = 'kyc';
  }
  // Il database ha rifiutato un'operazione con "Verifica KYC richiesta": chiude la finestra dell'operazione e apre la verifica.
  function onKycError() {
    if (!ctx || Date.now() - kycErrAt < 2000) return;
    kycErrAt = Date.now();
    setTimeout(() => {
      document.querySelectorAll('.yeop-ov [data-x]').forEach(x => { if (!x.disabled) x.click(); });
      document.querySelectorAll('.modal-overlay .ye-operation').forEach(m => m.parentNode.remove());
      ctx.toast('Verifica KYC richiesta: completa la verifica dell\'identità per operare.');
      refresh().then(() => { applyLock(); openPage(); });
    }, 80);
  }
  // Guardia per app.js: true = operazione bloccata e pagina di verifica aperta.
  function guard() {
    if (!blocked()) return false;
    if (ctx) ctx.toast('Verifica la tua identità per operare.');
    openPage();
    return true;
  }

  // ---- Pagina "Verifica la tua identità" ----
  const html = () => '<div class="ykc" id="ykcRoot" aria-live="polite"><section class="ykc-card ykc-center"><span class="ykc-spin" aria-hidden="true"></span><p class="ykc-m">Caricamento dello stato della verifica…</p></section></div>';
  function mount() {
    if (!mounted()) return;
    if (!loaded || !status) refresh().then(() => { applyLock(); render(); }); else render();
  }
  function unmount() {
    stopCam();
    if (wiz) wiz.err = '';
  }
  const head = (title, sub) => '<header class="ykc-head"><div class="ykc-crumb">YoungExchange / Verifica identità</div><h2 id="ykcTitle" tabindex="-1">' + esc(title) + '</h2>' + (sub ? '<p class="ykc-m">' + sub + '</p>' : '') + '</header>';
  function goAccount() {
    if (!location.hash || location.hash === '#dashboard') ctx.rerender(); else location.hash = 'dashboard';
  }
  function newWiz() {
    return {
      step: 1, err: '', side: 'front',
      d: { full_name: status && status.full_name || '', birth_date: '', country: 'IT', doc_type: status && status.doc_type || 'id_card', doc_number: '', doc_expiry: '' },
      shots: { front: false, back: false, selfie: false }
    };
  }
  function render() {
    const r = $('ykcRoot');
    if (!r) return;
    stopCam();
    if (!status) {
      r.innerHTML = '<section class="ykc-card ykc-center">' + head('Verifica la tua identità') + '<div class="ykc-err" role="alert">Stato della verifica non disponibile' + (loadErr ? ': ' + esc(loadErr) : '.') + '</div><button type="button" class="ykc-btn pr" data-k="retry">Riprova</button></section>';
      const b = r.querySelector('[data-k="retry"]');
      b.onclick = () => { b.disabled = true; b.textContent = 'Caricamento…'; refresh().then(() => { applyLock(); render(); }); };
      return;
    }
    const s = status.status;
    if (s === 'pending' || s === 'approved') wiz = null;
    if (wiz) { renderWizard(); return; }
    if (s === 'pending') {
      r.innerHTML = '<section class="ykc-card ykc-center ykc-state">' + '<span class="ykc-big wa">' + ICON.clock + '</span>' +
        head('Verifica in corso', 'Abbiamo ricevuto i tuoi dati. Ti avviseremo appena la verifica sarà completata: questa pagina si aggiorna da sola.') +
        summaryDl([['Nome e cognome', status.full_name || '—'], ['Documento', (DOC_TYPES[status.doc_type] || '—') + (status.doc_last4 ? ' ' + maskLast4(status.doc_last4) : '')], ['Inviata il', dayTime(status.submitted_at)]]) +
        '<p class="ykc-m">Nel frattempo puoi consultare saldo e portafoglio.</p><div class="ykc-acts ykc-acts-c"><a class="ykc-btn" href="#wallet">Vai al portafoglio</a></div></section>';
      return;
    }
    if (s === 'approved') {
      r.innerHTML = '<section class="ykc-card ykc-center ykc-state"><span class="ykc-big ok">' + ICON.check + '</span>' +
        head('Identità verificata', 'La verifica è stata approvata: ora puoi usare tutte le funzioni del conto.') +
        (status.reviewed_at ? summaryDl([['Approvata il', dayTime(status.reviewed_at)]]) : '') +
        '<div class="ykc-acts ykc-acts-c"><button type="button" class="ykc-btn pr" data-k="go">Vai al conto</button></div></section>';
      r.querySelector('[data-k="go"]').onclick = goAccount;
      return;
    }
    if (s === 'rejected') {
      r.innerHTML = '<section class="ykc-card ykc-center ykc-state"><span class="ykc-big er">' + ICON.x + '</span>' +
        head('Verifica non superata', 'Puoi ripetere la verifica correggendo i dati indicati.') +
        '<div class="ykc-reason"><small>Motivo</small><p>' + esc(status.reject_reason || 'Non indicato.') + '</p></div>' +
        '<div class="ykc-acts ykc-acts-c"><button type="button" class="ykc-btn pr" data-k="again">Riprova</button></div></section>';
      r.querySelector('[data-k="again"]').onclick = () => { wiz = newWiz(); render(); };
      return;
    }
    wiz = newWiz();
    renderWizard();
  }
  const summaryDl = rows => '<dl class="ykc-dl">' + rows.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>';

  function renderWizard(focusTitle) {
    const r = $('ykcRoot');
    if (!r || !wiz) return;
    stopCam();
    const w = wiz, n = w.step;
    const bar = '<div class="ykc-prog" aria-label="Passo ' + n + ' di 5"><div class="ykc-prog-top"><span>Passo ' + n + ' di 5</span><b>' + esc(STEPS[n - 1]) + '</b></div>' +
      '<div class="ykc-bar"><i style="width:' + (n * 20) + '%"></i></div><ol class="ykc-steps">' +
      STEPS.map((l, i) => '<li class="' + (i + 1 < n ? 'done' : i + 1 === n ? 'on' : '') + '"' + (i + 1 === n ? ' aria-current="step"' : '') + '><span>' + (i + 1 < n ? '✓' : i + 1) + '</span><em>' + esc(l) + '</em></li>').join('') + '</ol></div>';
    const notes = (status && status.status === 'rejected' && n === 1 ? '<div class="ykc-note er"><b>Verifica precedente non superata.</b> ' + esc(status.reject_reason || '') + '</div>' : '') +
      (status && !status.required && n === 1 ? '<div class="ykc-note">La verifica non è al momento obbligatoria per il tuo conto, ma puoi completarla ora.</div>' : '');
    r.innerHTML = '<section class="ykc-card ykc-wiz">' + head('Verifica la tua identità', 'Completa i 5 passaggi per sbloccare le operazioni. Ti servono un documento valido e la fotocamera del dispositivo.') +
      bar + notes + '<div class="ykc-body">' + stepBody(n) + '</div></section>';
    bindStep(r, n);
    if (focusTitle) { const t = r.querySelector('.ykc-body h3'); if (t) t.focus({ preventScroll: true }); r.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }
  const field = (id, label, input, help) => '<div class="ykc-fld"><label for="' + id + '">' + esc(label) + '</label>' + input + (help ? '<small>' + esc(help) + '</small>' : '') + '</div>';
  const nav = (backOk, next) => '<p class="ykc-err" id="ykcErr" role="alert">' + esc(wiz.err || '') + '</p><div class="ykc-acts">' + (backOk ? '<button type="button" class="ykc-btn" data-k="back">Indietro</button>' : '<span></span>') + next + '</div>';
  function stepBody(n) {
    const d = wiz.d, today = isoDay(new Date()), tomorrow = isoDay(new Date(Date.now() + 864e5));
    if (n === 1) {
      return '<h3 tabindex="-1">I tuoi dati</h3><p class="ykc-m">Inserisci i dati esattamente come compaiono sul documento.</p><div class="ykc-grid">' +
        field('ykcName', 'Nome e cognome', '<input id="ykcName" data-f="full_name" autocomplete="name" maxlength="120" value="' + esc(d.full_name) + '">') +
        field('ykcBirth', 'Data di nascita', '<input id="ykcBirth" data-f="birth_date" type="date" autocomplete="bday" max="' + today + '" value="' + esc(d.birth_date) + '">') +
        field('ykcCountry', 'Paese', '<select id="ykcCountry" data-f="country" data-ye-i18n-manual autocomplete="country">' + countries().map(([c, l]) => '<option value="' + c + '"' + (c === d.country ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>', 'Paese di cittadinanza indicato sul documento.') +
        '</div>' + nav(false, '<button type="button" class="ykc-btn pr" data-k="next">Continua</button>');
    }
    if (n === 2) {
      return '<h3 tabindex="-1">Documento</h3><p class="ykc-m">Scegli il documento che userai per le foto del passo successivo.</p>' +
        '<div class="ykc-seg" role="radiogroup" aria-label="Tipo di documento">' + Object.entries(DOC_TYPES).map(([k, l]) => '<label class="' + (d.doc_type === k ? 'on' : '') + '"><input type="radio" name="ykcDocType" value="' + k + '"' + (d.doc_type === k ? ' checked' : '') + '>' + esc(l) + '</label>').join('') + '</div>' +
        '<div class="ykc-grid">' +
        field('ykcDocNum', 'Numero del documento', '<input id="ykcDocNum" data-f="doc_number" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="30" value="' + esc(d.doc_number) + '">', 'Conserviamo solo le ultime 4 cifre visibili nel conto.') +
        field('ykcDocExp', 'Data di scadenza', '<input id="ykcDocExp" data-f="doc_expiry" type="date" min="' + tomorrow + '" value="' + esc(d.doc_expiry) + '">') +
        '</div>' + nav(true, '<button type="button" class="ykc-btn pr" data-k="next">Continua</button>');
    }
    if (n === 3) {
      const back = needsBack(d.doc_type), done = wiz.shots.front && (!back || wiz.shots.back);
      if (done) return doneBox('Foto del documento acquisite', back ? 'Fronte e retro ✓' : 'Pagina con la foto ✓', 'Rifai le foto');
      const side = wiz.shots.front ? 'back' : 'front';
      wiz.side = side;
      return '<h3 tabindex="-1">Foto del documento</h3><p class="ykc-m">' + (side === 'front' ? 'Inquadra il <b>fronte</b> ' : 'Ora gira il documento e inquadra il <b>retro</b> ') + 'del documento (' + esc(DOC_TYPES[d.doc_type]) + ') dentro il riquadro, con buona luce e senza riflessi.' + (back ? ' Scatto ' + (side === 'front' ? '1' : '2') + ' di 2.' : '') + '</p>' +
        camBox('doc') + privacyNote() + nav(true, '');
    }
    if (n === 4) {
      if (wiz.shots.selfie) return doneBox('Selfie eseguito', 'Selfie ✓', 'Rifai il selfie');
      return '<h3 tabindex="-1">Selfie</h3><p class="ykc-m">Posiziona il viso dentro l\'ovale, guarda la fotocamera e togli occhiali da sole o cappello.</p>' +
        camBox('face') + privacyNote() + nav(true, '');
    }
    const back = needsBack(d.doc_type);
    return '<h3 tabindex="-1">Riepilogo</h3><p class="ykc-m">Controlla i dati prima di inviare la verifica.</p>' +
      summaryDl([['Nome e cognome', cleanName(d.full_name)], ['Data di nascita', day(d.birth_date)], ['Paese', countryName(d.country)],
        ['Documento', DOC_TYPES[d.doc_type]], ['Numero', maskLast4(cleanDocNumber(d.doc_number))], ['Scadenza', day(d.doc_expiry)],
        ['Foto documento', back ? 'fronte e retro ✓' : 'pagina con la foto ✓'], ['Selfie', 'eseguito ✓']]) +
      '<label class="ykc-chk"><input type="checkbox" id="ykcTrue"><span>Dichiaro che i dati inseriti sono veritieri e che il documento è mio e in corso di validità.</span></label>' +
      '<label class="ykc-chk"><input type="checkbox" id="ykcPriv"><span>Ho letto l\'<a href="privacy.html" target="_blank" rel="noopener">informativa privacy</a> e acconsento al trattamento dei dati per la verifica dell\'identità.</span></label>' +
      nav(true, '<button type="button" class="ykc-btn pr" data-k="send">Invia verifica</button>');
  }
  const privacyNote = () => '<p class="ykc-priv">' + ICON.shield + '<span>Le immagini restano solo sul tuo dispositivo durante la verifica: non vengono inviate né salvate.</span></p>';
  const doneBox = (title, line, redo) => '<h3 tabindex="-1">' + esc(title) + '</h3><div class="ykc-done"><span class="ykc-big ok">' + ICON.check + '</span><b>' + esc(line) + '</b><small>Le immagini sono state eliminate dal dispositivo.</small></div>' +
    nav(true, '<span class="ykc-acts-r"><button type="button" class="ykc-btn" data-k="redo">' + esc(redo) + '</button><button type="button" class="ykc-btn pr" data-k="next">Continua</button></span>');
  const camBox = kind => '<div class="ykc-cam ykc-cam-' + kind + '" id="ykcCam" data-state="starting"><video id="ykcVideo" playsinline muted autoplay></video><canvas id="ykcShot" hidden></canvas>' +
    '<div class="ykc-mask" aria-hidden="true"><i></i></div><div class="ykc-cam-msg" id="ykcCamMsg"><span class="ykc-spin" aria-hidden="true"></span><span>Attivazione fotocamera…</span></div></div>' +
    '<div class="ykc-cam-acts" id="ykcCamActs"></div>';

  function bindStep(r, n) {
    r.querySelectorAll('[data-f]').forEach(inp => {
      const set = () => { wiz.d[inp.dataset.f] = inp.value; };
      inp.addEventListener('input', set);
      inp.addEventListener('change', set);
    });
    r.querySelectorAll('input[name="ykcDocType"]').forEach(inp => inp.addEventListener('change', () => {
      if (wiz.d.doc_type !== inp.value) { wiz.d.doc_type = inp.value; wiz.shots.front = false; wiz.shots.back = false; }
      r.querySelectorAll('.ykc-seg label').forEach(l => l.classList.toggle('on', l.contains(inp)));
    }));
    const err = m => { wiz.err = m; const e = $('ykcErr'); if (e) e.textContent = m; };
    const go = step => { wiz.step = step; wiz.err = ''; renderWizard(true); };
    const on = (k, fn) => { const b = r.querySelector('[data-k="' + k + '"]'); if (b) b.onclick = fn; };
    on('back', () => go(n - 1));
    on('next', () => {
      if (n <= 2) { const m = validateStep(n, wiz.d); if (m) { err(m); return; } }
      if (n === 3 && !(wiz.shots.front && (!needsBack(wiz.d.doc_type) || wiz.shots.back))) { err('Scatta le foto del documento per continuare.'); return; }
      if (n === 4 && !wiz.shots.selfie) { err('Scatta il selfie per continuare.'); return; }
      go(n + 1);
    });
    on('redo', () => { if (n === 3) { wiz.shots.front = false; wiz.shots.back = false; } else wiz.shots.selfie = false; renderWizard(true); });
    on('send', () => send(r));
    if ((n === 3 || n === 4) && $('ykcCam')) startCam(n === 4 ? 'face' : 'doc');
  }

  async function send(r) {
    const b = r.querySelector('[data-k="send"]'), e = $('ykcErr');
    const setErr = m => { wiz.err = m; if (e) e.textContent = m; };
    for (let s = 1; s <= 2; s++) { const m = validateStep(s, wiz.d); if (m) { setErr(m + ' Torna al passo ' + s + ' per correggere.'); return; } }
    if (!wiz.shots.front || (needsBack(wiz.d.doc_type) && !wiz.shots.back)) { setErr('Foto del documento mancanti: torna al passo 3.'); return; }
    if (!wiz.shots.selfie) { setErr('Selfie mancante: torna al passo 4.'); return; }
    if (!$('ykcTrue').checked) { setErr('Conferma che i dati inseriti sono veritieri.'); return; }
    if (!$('ykcPriv').checked) { setErr('Per continuare accetta l\'informativa privacy.'); return; }
    setErr('');
    b.disabled = true; b.textContent = 'Invio in corso…';
    r.querySelectorAll('[data-k="back"]').forEach(x => { x.disabled = true; });
    try {
      await rpc('ye_kyc_submit', submitArgs(wiz.d, wiz.shots));
    } catch (ex) {
      if (!b.isConnected) return;
      setErr(errText(ex));
      b.disabled = false; b.textContent = 'Riprova';
      r.querySelectorAll('[data-k="back"]').forEach(x => { x.disabled = false; });
      return;
    }
    const d = wiz.d, l4 = cleanDocNumber(d.doc_number).slice(-4);
    status = Object.assign({}, status || {}, { status: 'pending', reject_reason: '', submitted_at: new Date().toISOString(), full_name: cleanName(d.full_name), doc_type: d.doc_type, doc_last4: l4 });
    d.doc_number = '';
    wiz = null;
    ctx.toast('Verifica inviata: ti avviseremo appena sarà completata.');
    applyLock();
    render();
    refresh().then(() => { applyLock(); if (mounted() && !wiz) render(); });
  }

  // ---- Fotocamera: lo scatto resta in un canvas in memoria, svuotato appena confermato ----
  function wipeCanvas(c) {
    if (!c) return;
    try { const g = c.getContext('2d'); if (g) g.clearRect(0, 0, c.width, c.height); } catch (e) { /* canvas già vuoto */ }
    c.width = 0; c.height = 0;
  }
  function stopCam() {
    camSeq++;
    if (cam) {
      if (cam.stream) cam.stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { /* già fermato */ } });
      if (cam.video) { try { cam.video.pause(); } catch (e) { /* nessun video */ } cam.video.srcObject = null; }
      wipeCanvas(cam.canvas);
      cam = null;
    }
    const c = $('ykcShot');
    if (c) wipeCanvas(c);
  }
  function camUi(state, msg) {
    const box = $('ykcCam'), acts = $('ykcCamActs'), m = $('ykcCamMsg');
    if (!box || !acts) return;
    box.dataset.state = state;
    const kind = cam && cam.kind;
    if (m) {
      m.hidden = state === 'live' || state === 'preview';
      m.innerHTML = state === 'starting' ? '<span class="ykc-spin" aria-hidden="true"></span><span>Attivazione fotocamera…</span>' : state === 'error' ? ICON.cam + '<span>' + esc(msg) + '</span>' : '';
      if (state === 'error') m.setAttribute('role', 'alert'); else m.removeAttribute('role');
    }
    acts.innerHTML = state === 'live' ? '<button type="button" class="ykc-btn pr ykc-shoot" data-c="shoot">' + ICON.cam + 'Scatta</button>'
      : state === 'preview' ? '<button type="button" class="ykc-btn" data-c="redo">Ripeti</button><button type="button" class="ykc-btn pr" data-c="use">Usa questo scatto</button>'
        : state === 'error' ? '<button type="button" class="ykc-btn pr" data-c="retry">Riprova</button>' : '';
    const b = k => acts.querySelector('[data-c="' + k + '"]');
    if (b('shoot')) b('shoot').onclick = shoot;
    if (b('redo')) b('redo').onclick = () => { if (cam) wipeCanvas(cam.canvas); $('ykcShot').hidden = true; camUi('live'); };
    if (b('use')) b('use').onclick = useShot;
    if (b('retry')) b('retry').onclick = () => startCam(kind || (wiz && wiz.step === 4 ? 'face' : 'doc'));
  }
  async function startCam(kind) {
    stopCam();
    const seq = camSeq, video = $('ykcVideo'), canvas = $('ykcShot');
    if (!video || !canvas) return;
    cam = { kind, video, canvas, stream: null };
    camUi('starting');
    const md = root.navigator && root.navigator.mediaDevices;
    if (root.isSecureContext === false) { camUi('error', camError({ name: 'insecure' })); return; }
    if (!md || typeof md.getUserMedia !== 'function') { camUi('error', camError({ name: root.isSecureContext ? 'unsupported' : 'insecure' })); return; }
    let stream;
    try {
      stream = await md.getUserMedia({ audio: false, video: kind === 'face' ? { facingMode: 'user' } : { facingMode: { ideal: 'environment' } } });
    } catch (e) {
      if (seq === camSeq && cam) camUi('error', camError(e));
      return;
    }
    // Pagina cambiata durante la richiesta del permesso: lo stream viene chiuso subito.
    if (seq !== camSeq || !cam || !video.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
    cam.stream = stream;
    video.srcObject = stream;
    try { await video.play(); } catch (e) { /* autoplay: il video parte comunque con muted/playsinline */ }
    if (seq === camSeq && cam) camUi('live');
  }
  function shoot() {
    if (!cam || !cam.stream) return;
    const v = cam.video, c = cam.canvas, vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) { camUi('error', camError({ name: 'notready' })); return; }
    // Ritaglio centrale con le proporzioni del riquadro: 3:2 per il documento, 3:4 per il selfie.
    const ratio = cam.kind === 'face' ? 3 / 4 : 3 / 2;
    let sw = vw, sh = Math.round(vw / ratio);
    if (sh > vh) { sh = vh; sw = Math.round(vh * ratio); }
    const scale = Math.min(1, 1280 / sw);
    c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
    const g = c.getContext('2d');
    g.save();
    if (cam.kind === 'face') { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    g.restore();
    c.hidden = false;
    camUi('preview');
  }
  function useShot() {
    if (!cam || !wiz) return;
    const kind = cam.kind;
    wipeCanvas(cam.canvas);
    cam.canvas.hidden = true;
    if (kind === 'face') wiz.shots.selfie = true;
    else wiz.shots[wiz.side === 'back' ? 'back' : 'front'] = true;
    if (kind === 'doc' && wiz.shots.front && needsBack(wiz.d.doc_type) && !wiz.shots.back) {
      // Stesso stream per il retro: si aggiornano solo le istruzioni.
      wiz.side = 'back';
      const p = $('ykcRoot').querySelector('.ykc-body > p.ykc-m');
      if (p) p.innerHTML = 'Ora gira il documento e inquadra il <b>retro</b> del documento (' + esc(DOC_TYPES[wiz.d.doc_type]) + ') dentro il riquadro, con buona luce e senza riflessi. Scatto 2 di 2.';
      ctx.toast('Fronte acquisito. Ora inquadra il retro.');
      camUi('live');
      return;
    }
    stopCam();
    renderWizard(true);
  }
  if (root.addEventListener) root.addEventListener('pagehide', stopCam);

  // ---- Amministrazione: scheda "Verifiche KYC" ----
  let admFilter = 'pending';
  const ADM_FILTERS = [['pending', 'In attesa'], ['approved', 'Approvate'], ['rejected', 'Rifiutate']];
  async function adminSection(host, alive) {
    alive = alive || (() => host.isConnected);
    host.innerHTML = '<div id="ykcAdmSwitch" class="ykc-adm-sw-host"></div><section class="card ykc-adm"><div class="yeadm-card-head"><h3>Verifiche KYC</h3><button type="button" class="secondary-btn" data-ykc-reload>Aggiorna</button></div>' +
      '<div class="tabs" role="tablist" aria-label="Filtro verifiche">' + ADM_FILTERS.map(([k, l]) => '<button type="button" role="tab" data-ykc-f="' + k + '" aria-selected="' + (admFilter === k) + '" class="' + (admFilter === k ? 'active' : '') + '">' + l + ' <span class="ykc-cnt" data-ykc-cnt="' + k + '"></span></button>').join('') + '</div>' +
      '<div id="ykcAdmList"><p class="yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento verifiche…</p></div>' +
      '<p class="small">Le foto del documento e il selfie vengono eseguiti nel browser del cliente e non sono conservati: la colonna Verifiche indica solo che sono stati effettuati.</p></section>';
    const list = host.querySelector('#ykcAdmList');
    let rows = null;
    const draw = () => {
      if (!alive() || !rows) return;
      ADM_FILTERS.forEach(([k]) => { const c = host.querySelector('[data-ykc-cnt="' + k + '"]'); if (c) c.textContent = '(' + rows.filter(x => x.status === k).length + ')'; });
      const view = rows.filter(x => x.status === admFilter).sort((a, b) => (Date.parse(b.submitted_at) || 0) - (Date.parse(a.submitted_at) || 0));
      if (!view.length) { list.innerHTML = '<p class="yeadm-empty">Nessuna verifica ' + esc(ADM_FILTERS.find(f => f[0] === admFilter)[1].toLowerCase()) + '.</p>'; return; }
      list.innerHTML = '<div class="table-wrap"><table class="ykc-adm-table"><thead><tr>' + ['Email', 'Nome', 'Nascita', 'Paese', 'Tipo documento', 'Numero', 'Verifiche', 'Scadenza', 'Inviata', admFilter === 'pending' ? 'Azioni' : admFilter === 'rejected' ? 'Motivo' : ''].map(h => '<th scope="col">' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
        view.map(x => '<tr><td class="yeadm-wrap">' + esc(x.email || '—') + '</td><td>' + esc(x.full_name || '—') + '</td><td class="yeadm-nw">' + esc(day(x.birth_date)) + '</td><td>' + esc(x.country ? countryName(String(x.country).toUpperCase()) : '—') + '</td><td>' + esc(DOC_TYPES[x.doc_type] || x.doc_type || '—') + '</td>' +
          '<td class="yeadm-mono yeadm-nw">' + esc(maskLast4(x.doc_last4)) + '</td><td>' + esc(checksLabel(x)) + '</td><td class="yeadm-nw">' + esc(day(x.doc_expiry)) + '</td><td>' + esc(dayTime(x.submitted_at)) + '</td>' +
          '<td>' + (x.status === 'pending' ? '<div class="ykc-adm-acts"><button type="button" class="primary" data-ykc-ok="' + esc(x.user_id) + '">Approva</button><button type="button" class="secondary-btn yeadm-no" data-ykc-no="' + esc(x.user_id) + '">Rifiuta</button></div>' : x.status === 'rejected' ? '<span class="small yeadm-wrap">' + esc(x.reject_reason || '—') + '</span>' : '<span class="tag yeadm-b-ok">Approvata</span>') + '</td></tr>').join('') +
        '</tbody></table></div>';
      list.querySelectorAll('[data-ykc-ok]').forEach(b => b.onclick = () => review(rows.find(x => x.user_id === b.dataset.ykcOk), true, b));
      list.querySelectorAll('[data-ykc-no]').forEach(b => b.onclick = () => review(rows.find(x => x.user_id === b.dataset.ykcNo), false, b));
    };
    const load = async () => {
      list.innerHTML = '<p class="yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Caricamento verifiche…</p>';
      try {
        const d = await rpc('ye_admin_kyc_queue');
        rows = (Array.isArray(d) ? d : d ? [d] : []).map(x => Object.assign({}, x, { status: String(x.status || '').toLowerCase() }));
      } catch (e) {
        if (!alive()) return;
        list.innerHTML = '<div class="yeadm-alert" role="alert"><strong>Verifiche non disponibili.</strong><br><span class="small">' + esc(errText(e)) + '</span></div><button type="button" class="secondary-btn" data-ykc-retry>Riprova</button>';
        list.querySelector('[data-ykc-retry]').onclick = load;
        return;
      }
      draw();
    };
    const review = (x, approve, opener) => {
      if (!x) return;
      const who = esc(x.full_name || '—') + ' (' + esc(x.email || x.user_id) + ')';
      const exec = async reason => {
        try { await rpc('ye_admin_kyc_review', { p_user: x.user_id, p_approve: approve, p_reason: approve ? null : reason }); }
        catch (e) { ctx.toast((approve ? 'Approvazione' : 'Rifiuto') + ' non riuscito: ' + errText(e)); return false; }
        ctx.toast(approve ? 'Verifica approvata.' : 'Verifica rifiutata.');
        if (alive()) load();
        return true;
      };
      if (!ctx.dialog) {
        if (approve) { if (root.confirm('Approvare la verifica di ' + (x.email || x.user_id) + '?')) exec(null); return; }
        const reason = root.prompt('Motivo del rifiuto (5-300 caratteri):') || '';
        if (!validReason(reason)) { ctx.toast('Il motivo deve avere tra 5 e 300 caratteri.'); return; }
        if (root.confirm('Rifiutare la verifica di ' + (x.email || x.user_id) + '?')) exec(reason.trim());
        return;
      }
      if (approve) {
        ctx.dialog({ opener, title: 'Approva verifica', ok: 'Approva', html: '<p class="small">Confermi l\'approvazione della verifica di ' + who + '? Il cliente potrà usare subito le funzioni operative.</p>', onOk: () => exec(null) });
        return;
      }
      const dlg = ctx.dialog({
        opener, danger: true, title: 'Rifiuta verifica', ok: 'Rifiuta verifica',
        html: '<p class="small">Verifica di ' + who + '. Il motivo sarà mostrato al cliente.</p><label for="ykcRejReason">Motivo del rifiuto (obbligatorio, 5-300 caratteri)</label><textarea id="ykcRejReason" name="reason" maxlength="300" aria-describedby="ykcRejErr" placeholder="Es. foto del documento non leggibile, dati non corrispondenti"></textarea><p class="small" id="ykcRejCount">0/300</p><p class="small ykc-adm-err" id="ykcRejErr" role="alert"></p>',
        onOk: form => {
          const reason = form.elements.reason.value.trim();
          if (!validReason(reason)) { form.querySelector('#ykcRejErr').textContent = 'Il motivo deve avere tra 5 e 300 caratteri.'; return false; }
          return exec(reason);
        }
      });
      if (dlg && dlg.form) { const t = dlg.form.elements.reason, c = dlg.form.querySelector('#ykcRejCount'); t.oninput = () => { c.textContent = t.value.trim().length + '/300'; }; }
    };
    host.querySelector('[data-ykc-reload]').onclick = load;
    host.querySelectorAll('[data-ykc-f]').forEach(b => b.onclick = () => {
      admFilter = b.dataset.ykcF;
      host.querySelectorAll('[data-ykc-f]').forEach(t => { const on = t === b; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
      draw();
    });
    adminSwitch(host.querySelector('#ykcAdmSwitch'), alive);
    await load();
  }
  // Interruttore "KYC obbligatorio": stato da ye_get_settings (kyc_required); se assente, due pulsanti Attiva/Disattiva.
  async function adminSwitch(box, alive) {
    if (!box) return;
    box.innerHTML = '<section class="card"><p class="yeadm-loading"><span class="yeadm-spin" aria-hidden="true"></span>Lettura impostazione KYC…</p></section>';
    let on = null;
    try { const o = one(await rpc('ye_get_settings')); if (o && o.kyc_required != null) on = truthy(o.kyc_required); } catch (e) { on = null; }
    if (!alive() || !box.isConnected) return;
    const known = on !== null;
    box.innerHTML = '<section class="card"><div class="yeadm-card-head"><div><h3>KYC obbligatorio</h3><p class="small">Se attivo, i clienti devono completare la verifica dell\'identità prima di convertire, prelevare, trasferire o depositare.</p></div>' +
      (known ? '<label class="ykc-sw"><input type="checkbox" role="switch" id="ykcSw"' + (on ? ' checked' : '') + '><i aria-hidden="true"></i><span>' + (on ? 'Attivo' : 'Disattivo') + '</span></label>'
        : '<div class="ykc-adm-acts"><button type="button" class="primary" data-ykc-set="1">Attiva</button><button type="button" class="secondary-btn" data-ykc-set="0">Disattiva</button></div>') +
      '</div>' + (known ? '' : '<p class="small">Stato attuale non disponibile: usa Attiva o Disattiva; l\'esito viene confermato da un messaggio.</p>') + '</section>';
    const set = (next, opener, revert) => {
      const run = async () => {
        try { await rpc('ye_admin_set_kyc_required', { p_on: next }); }
        catch (e) { ctx.toast('Modifica non riuscita: ' + errText(e)); if (revert) revert(); return false; }
        ctx.toast(next ? 'KYC obbligatorio attivato.' : 'KYC obbligatorio disattivato.');
        if (alive()) adminSwitch(box, alive);
        return true;
      };
      const title = next ? 'Attivare il KYC obbligatorio?' : 'Disattivare il KYC obbligatorio?';
      const text = next ? 'I clienti non verificati non potranno operare finché la verifica non sarà approvata.' : 'Tutti i clienti potranno operare senza verifica dell\'identità.';
      if (ctx.dialog) {
        let done = false;
        const d = ctx.dialog({ opener, title, ok: next ? 'Attiva' : 'Disattiva', danger: !next, html: '<p class="small">' + esc(text) + '</p>', onOk: async () => { done = true; return run(); } });
        // Annullato: l'interruttore torna allo stato precedente.
        if (d && d.form && revert) new MutationObserver((_, o) => { if (!d.form.isConnected) { o.disconnect(); if (!done) revert(); } }).observe(document.body, { childList: true, subtree: true });
      } else if (root.confirm(title + ' ' + text)) run(); else if (revert) revert();
    };
    const sw = box.querySelector('#ykcSw');
    if (sw) sw.onchange = () => { const next = sw.checked; set(next, sw, () => { if (sw.isConnected) sw.checked = !next; }); };
    box.querySelectorAll('[data-ykc-set]').forEach(b => b.onclick = () => set(b.dataset.ykcSet === '1', b));
  }

  return Object.assign({}, pure, {
    init(c) { ctx = c; },
    start, stop, refresh, blocked, guard, onKycError, applyLock, html, mount, unmount, adminSection,
    status: () => status
  });
});
