// Test della verifica del dispositivo (node tests/ye-dispositivo.test.js).
const assert = require('node:assert/strict');
const D = require('../ye-dispositivo.js');
const S = require('../ye-sicurezza.js');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// Timer finti: il conto alla rovescia avanza solo con tick().
function fakeTimers() {
  let seq = 0;
  const active = new Map();
  return {
    setInterval(fn) { active.set(++seq, fn); return seq; },
    clearInterval(id) { active.delete(id); },
    tick(n = 1) { for (let i = 0; i < n; i++) for (const fn of [...active.values()]) fn(); },
    get count() { return active.size; }
  };
}
const status = over => Object.assign({ mode: 'email_sms', trusted: false, email_ok: false, sms_ok: false, has_phone: false, phone_masked: '', trust_days: 30 }, over);
// Server finto: risposte di ye_device_status in coda e risposte della funzione per azione.
function harness({ statuses, replies = {} }) {
  const calls = { rpc: [], invoke: [] };
  const queue = statuses.slice();
  const timers = fakeTimers();
  const events = { done: 0, unauthorized: 0 };
  const flow = D.createFlow({
    token: 'T'.repeat(43), lang: () => 'it', timers,
    rpc: async (name, args) => { calls.rpc.push([name, args]); return queue.length > 1 ? queue.shift() : queue[0]; },
    invoke: async body => {
      calls.invoke.push(body);
      const r = replies[body.action];
      return typeof r === 'function' ? r(body) : r || { ok: true };
    },
    onChange() {}, onDone: () => { events.done++; }, onUnauthorized: () => { events.unauthorized++; }
  });
  return { flow, calls, timers, events, s: flow.state };
}

test('identificativo: 43 caratteri base64url, salvato in ye_device', () => {
  const store = {};
  const storage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const a = D.loadToken(storage, globalThis.crypto);
  assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.persisted, true);
  assert.deepEqual(Object.keys(store), ['ye_device']);
  assert.equal(D.loadToken(storage, globalThis.crypto).token, a.token, 'lo stesso codice al ricaricamento');
  store.ye_device = 'corto';
  assert.notEqual(D.loadToken(storage, globalThis.crypto).token, 'corto', 'un valore non valido viene sostituito');
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const b = D.loadToken(broken, globalThis.crypto);
  assert.match(b.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(b.persisted, false, 'senza storage vale solo per la sessione');
});

test('intestazione tolta solo verso le funzioni Edge', () => {
  const init = { headers: { 'x-ye-device': 'abc', apikey: 'k' } };
  assert.equal(D.stripFunctionHeader('https://x.supabase.co/rest/v1/rpc/ye_device_status', init), init);
  const h = D.stripFunctionHeader('https://x.supabase.co/functions/v1/ye-device-2fa', { headers: new Headers(init.headers) }).headers;
  assert.equal(h.get('x-ye-device'), null);
  assert.equal(h.get('apikey'), 'k');
});

test('stato del dispositivo e passaggi', () => {
  assert.equal(D.needsVerification(D.normStatus({ mode: 'email_sms', trusted: true })), false, 'dispositivo già fidato');
  assert.equal(D.needsVerification(D.normStatus([{ mode: 'off', trusted: false }])), false, 'modalità spenta');
  assert.equal(D.needsVerification(D.normStatus({ mode: 'email', trusted: false })), true, 'dispositivo nuovo');
  assert.deepEqual(D.stepList({ mode: 'email' }), ['email'], 'solo email: nessun passaggio SMS');
  assert.equal(D.firstStep({ mode: 'email_sms', email_ok: true }), 'sms', 'email già confermata: si salta all’SMS');
  assert.throws(() => D.normStatus({ mode: 'boh' }));
});

test('dispositivo già fidato: nessuna schermata, nessun codice', async () => {
  const h = harness({ statuses: [status({ trusted: true })] });
  await h.flow.start();
  assert.equal(h.events.done, 1);
  assert.equal(h.calls.invoke.length, 0);
});

test('modalità off: nulla cambia', async () => {
  const h = harness({ statuses: [status({ mode: 'off' })] });
  await h.flow.start();
  assert.equal(h.events.done, 1);
  assert.equal(h.calls.invoke.length, 0);
});

test('dispositivo nuovo: codice email inviato da solo e conto alla rovescia di 45 secondi', async () => {
  const h = harness({ statuses: [status()] });
  await h.flow.start();
  assert.equal(h.s.step, 'email');
  assert.equal(h.events.done, 0);
  assert.deepEqual(h.calls.invoke[0], { action: 'send_email', device_token: 'T'.repeat(43), lang: 'it' });
  assert.equal(h.s.resend.email, 45);
  h.timers.tick(44);
  assert.equal(h.s.resend.email, 1);
  h.timers.tick();
  assert.equal(h.s.resend.email, 0);
  assert.equal(h.timers.count, 0, 'il timer si ferma a zero');
});

test('codice sbagliato e scaduto: messaggi chiari, caselle svuotate', async () => {
  let reply = { ok: false, error: 'invalid_code', attempts_left: 3 };
  const h = harness({ statuses: [status()], replies: { verify_email: () => reply } });
  await h.flow.start();
  const nonce = h.s.codeNonce;
  await h.flow.verifyEmail('000000');
  assert.deepEqual(h.s.error, { key: 'dvErrInvalidCode', vars: { n: 3 }, code: 'invalid_code' });
  assert.ok(h.s.codeNonce > nonce);
  assert.equal(h.s.step, 'email');
  reply = { ok: false, error: 'expired' };
  await h.flow.verifyEmail('111111');
  assert.deepEqual(h.s.error, { key: 'dvErrExpired', code: 'expired' });
  assert.equal(h.s.resend.email, 0, 'si può chiedere subito un nuovo codice');
  await h.flow.verifyEmail('12');
  assert.deepEqual(h.s.error, { key: 'dvErrCodeIncomplete' });
  assert.deepEqual(D.errorInfo({ error: 'invalid_code', attempts_left: 1 }), { key: 'dvErrInvalidCodeLast', code: 'invalid_code' });
  assert.deepEqual(D.errorInfo({ error: 'phone_in_use' }), { key: 'dvErrPhoneInUse', code: 'phone_in_use' });
  assert.deepEqual(D.errorInfo({ error: 'boom', message: 'stack trace' }), { key: 'dvErrGeneric', code: 'boom' }, 'codice ricevuto, nessun altro dettaglio');
});

test('email poi cellulare nuovo, poi SMS: dispositivo verificato', async () => {
  const h = harness({ statuses: [status(), status({ email_ok: true }), status({ trusted: true, email_ok: true, sms_ok: true, has_phone: true })] });
  await h.flow.start();
  await h.flow.verifyEmail('123456');
  assert.equal(h.s.step, 'phone');
  assert.equal(h.s.registering, true);
  await h.flow.submitPhone('+39', '12');
  assert.deepEqual(h.s.error, { key: 'dvErrInvalidPhone' });
  await h.flow.submitPhone('+39', '333 123 4567');
  assert.equal(h.s.step, 'sms');
  assert.equal(h.s.phoneMasked, '+39 ••• •••567');
  assert.deepEqual(h.calls.invoke.at(-1), { action: 'send_sms', device_token: 'T'.repeat(43), lang: 'it', phone: '+393331234567' });
  assert.equal(h.s.resend.sms, 45);
  h.flow.changeNumber();
  assert.equal(h.s.step, 'phone', 'Cambia numero durante la prima registrazione');
  await h.flow.submitPhone('+39', '3331234567');
  await h.flow.sendSms();
  assert.equal(h.calls.invoke.at(-1).phone, undefined, 'Invia di nuovo senza numero');
  await h.flow.verifySms('654321');
  assert.equal(h.calls.invoke.at(-1).remember, true, 'Ricorda questo dispositivo selezionato di default');
  assert.equal(h.s.step, 'done');
  h.flow.finish();
  assert.equal(h.events.done, 1);
});

test('email già confermata e numero presente: si parte dall’SMS', async () => {
  const h = harness({ statuses: [status({ email_ok: true, has_phone: true, phone_masked: '+39 ••• •••567' })] });
  await h.flow.start();
  assert.equal(h.s.step, 'sms');
  assert.equal(h.s.registering, false);
  assert.deepEqual(h.calls.invoke, [{ action: 'send_sms', device_token: 'T'.repeat(43), lang: 'it' }]);
  h.flow.changeNumber();
  assert.equal(h.s.step, 'sms', 'numero già registrato: non si cambia');
});

test('modalità solo email: dopo l’email il dispositivo è fidato', async () => {
  const h = harness({ statuses: [status({ mode: 'email' }), status({ mode: 'email', trusted: true })], replies: { verify_email: { ok: true, trusted: true } } });
  await h.flow.start();
  assert.deepEqual(h.s.steps, ['email']);
  await h.flow.verifyEmail('123456');
  assert.equal(h.s.step, 'done');
  assert.equal(h.calls.rpc.length, 2, 'ye_device_status richiamata dopo la verifica');
});

test('attesa tra gli invii e sessione scaduta', async () => {
  const h = harness({ statuses: [status()], replies: { send_email: { ok: false, error: 'cooldown', retry_after: 30 } } });
  await h.flow.start();
  assert.equal(h.s.error, null);
  assert.deepEqual(h.s.info, { key: 'dvErrCooldown', vars: { s: 30 }, code: 'cooldown' });
  assert.equal(h.s.resend.email, 30);
  const u = harness({ statuses: [status()], replies: { send_email: { ok: false, error: 'unauthorized' } } });
  await u.flow.start();
  assert.equal(u.events.unauthorized, 0, 'nessuna uscita silenziosa');
  assert.deepEqual(u.s.error, { key: 'dvErrUnauthorized', code: 'unauthorized' }, 'errore mostrato con il codice ricevuto');
});

test('errore sempre mostrato con il campo error e scritto nel log', async () => {
  const logs = [];
  const f = D.createFlow({ token: 'T'.repeat(43), lang: () => 'it', timers: fakeTimers(), rpc: async () => status(),
    invoke: async () => ({ ok: false, error: 'boom_interno' }), onChange() {}, onDone() {}, log: (lvl, msg, data) => logs.push([lvl, msg, data]) });
  await f.start();
  assert.deepEqual(f.state.error, { key: 'dvErrGeneric', code: 'boom_interno' }, 'codice sconosciuto comunque visibile');
  assert.ok(logs.some(([lvl, msg]) => lvl === 'error' && msg.includes('boom_interno')));
  assert.ok(logs.some(([, msg]) => msg.includes('send_email')));
  assert.equal(JSON.stringify(D.safeForLog({ ok: false, error: 'x', device_token: 'abc', code: '123456', phone: '+39333' })), JSON.stringify({ ok: false, error: 'x', device_token: '[nascosto]', code: '[nascosto]', phone: '[nascosto]' }));
});

test('motivo dello stato in console', () => {
  assert.match(D.statusReason(D.normStatus({ mode: 'off' })), /spenta/);
  assert.match(D.statusReason(D.normStatus({ mode: 'email', trusted: true })), /già fidato/);
  assert.match(D.statusReason(D.normStatus({ mode: 'email_sms', email_ok: true })), /senza send_email/);
  assert.match(D.statusReason(D.normStatus({ mode: 'email_sms' })), /send_email/);
});

test('incolla del codice nelle 6 caselle', () => {
  assert.deepEqual(D.fillDigits(['', '', '', '', '', ''], 3, ' 123-456 '), { values: ['1', '2', '3', '4', '5', '6'], next: 5 }, 'codice intero da qualsiasi casella');
  assert.deepEqual(D.fillDigits(['1', '', '', '', '', ''], 1, '23'), { values: ['1', '2', '3', '', '', ''], next: 3 }, 'cifre parziali dalla casella corrente');
  assert.deepEqual(D.fillDigits(['', '', '', '', '', ''], 0, 'abc').values, ['', '', '', '', '', ''], 'testo senza cifre ignorato');
});

test('cellulare: formati per prefisso', () => {
  assert.equal(D.normalizePhone('+44', '07700 900123'), '+447700900123');
  assert.equal(D.normalizePhone('+1', '(415) 555-0123'), '+14155550123');
  assert.equal(D.normalizePhone('+39', '+39 333 1234567'), '+393331234567');
  assert.equal(D.normalizePhone('+39', '+41 79 123 45 67'), null, 'prefisso diverso da quello scelto');
  assert.equal(D.normalizePhone('+33', '01 23 45 67 89'), null, 'numero fisso');
  assert.equal(D.normalizePhone('+49', 'abc'), null);
});

test('elenco dei dispositivi fidati', () => {
  const rows = D.normDevices([{ id: 7, user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', last_seen_at: '2026-12-20T10:00:00Z', expires_at: '2027-01-19T10:00:00Z', is_current: true }]);
  assert.deepEqual(rows[0], { id: '7', user_agent: rows[0].user_agent, label: '', last_seen: '2026-12-20T10:00:00Z', expires: '2027-01-19T10:00:00Z', current: true });
  assert.deepEqual(D.deviceName(rows[0], S.parseUA), { browser: 'Chrome', os: 'Windows' });
  assert.deepEqual(D.deviceName({ label: 'iPad di casa' }, S.parseUA), { label: 'iPad di casa' });
  assert.equal(D.maskEmail('anna.rossi@esempio.it'), 'a***@esempio.it');
});

test('operazione rifiutata: si riapre la verifica', () => {
  let opened = 0;
  globalThis.YEDevice = { onDeviceError: () => { opened++; } };
  try {
    const O = require('../ye-operazioni.js');
    O.errorMessage({ message: 'Verifica del dispositivo richiesta' });
    assert.equal(opened, 1);
    O.errorMessage({ message: 'Saldo insufficiente' });
    assert.equal(opened, 1);
  } finally { delete globalThis.YEDevice; }
  assert.equal(D.isDeviceError({ message: 'P0001: Verifica del dispositivo richiesta' }), true);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('PASS ' + name); }
    catch (e) { console.log('FAIL ' + name + '\n  ' + (e && e.message)); process.exitCode = 1; }
  }
  console.log(passed + '/' + tests.length + ' test superati');
})();
