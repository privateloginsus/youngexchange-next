// Test delle funzioni pure della pagina Sicurezza e impostazioni (node tests/ye-sicurezza.test.js).
const S = require('../ye-sicurezza.js');
let failed = 0;
const eq = (actual, expected, label) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (ok ? '' : ' → ' + JSON.stringify(actual) + ' (atteso ' + JSON.stringify(expected) + ')'));
};

// Punteggio: base 40, passkey non disponibile senza punti, +25 due passaggi, +15 telefono
const base = { email: true, password: true, passkey: null, totp: false, phone: false };
eq([S.securityScore(base).score, S.securityScore(base).level], [40, 'Da migliorare'], 'solo base');
eq([S.securityScore({ ...base, totp: true }).score, S.securityScore({ ...base, totp: true }).level], [65, 'Buono'], 'due passaggi attiva');
eq(S.securityScore({ ...base, totp: true, phone: true }).score, 80, 'due passaggi e telefono');
eq([S.securityScore({ ...base, passkey: true, totp: true, phone: true }).score, S.securityScore({ ...base, passkey: true, totp: true, phone: true }).level], [100, 'Alto'], 'tutto attivo con passkey disponibile');
eq(S.securityScore({ ...base, passkey: false }).items.find(i => i.k === 'passkey').na, false, 'passkey disponibile ma non registrata');
eq(S.securityScore({ ...base, phone: null }).items.some(i => i.k === 'phone'), false, 'telefono omesso se la verifica non esiste');
eq(S.securityScore({ ...base, email: false, password: false }).score, 40, 'email e password non cambiano la base');

// Questo dispositivo
eq(S.parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), { browser: 'Chrome', os: 'Windows' }, 'Chrome su Windows');
eq(S.parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), { browser: 'Safari', os: 'iPhone' }, 'Safari su iPhone');
eq(S.parseUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'), { browser: 'Edge', os: 'macOS' }, 'Edge su macOS');
eq(S.parseUA('Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0'), { browser: 'Firefox', os: 'Android' }, 'Firefox su Android');
eq(S.parseUA(''), { browser: null, os: null }, 'user agent sconosciuto');

// ID cliente e password
eq(S.maskId('3f1c9a2e-0000-4000-8000-00000000f4a2'), '•••• F4A2', 'ID mascherato');
eq(S.maskId(null), '—', 'ID assente');
eq(S.hasPassword({ identities: [{ provider: 'email' }] }), true, 'identità email');
eq(S.hasPassword({ identities: [{ provider: 'google' }], app_metadata: { provider: 'google' } }), false, 'solo accesso esterno');

// Fattori TOTP
const f = S.totpFactors({ all: [{ id: 'a', factor_type: 'totp', status: 'verified' }, { id: 'b', factor_type: 'totp', status: 'unverified' }, { id: 'c', factor_type: 'phone', status: 'verified' }], totp: [] });
eq([f.verified.map(x => x.id), f.pending.map(x => x.id)], [['a'], ['b']], 'fattori verificati e iscrizioni a metà');
eq(S.totpFactors(null), { verified: [], pending: [] }, 'nessun fattore');

// Messaggi di errore
eq(S.mfaError({ message: 'Invalid TOTP code entered' }), 'Codice errato: controlla l\'app e riprova.', 'codice errato');
eq(S.mfaError({ code: 'mfa_challenge_expired', message: 'MFA challenge has expired' }), 'Codice scaduto: inserisci il nuovo codice mostrato dall\'app.', 'codice scaduto');
eq(S.mfaError({ message: 'AAL2 required' }), 'Per questa operazione esci e accedi di nuovo con il codice a 6 cifre.', 'sessione non verificata');
eq(S.countryCode('IT'), 'IT', 'codice paese');
eq(S.countryCode('Italia'), 'IT', 'nome paese italiano');
eq([S.countryCode('Germany'), S.countryCode('Allemagne'), S.countryCode('Deutschland'), S.countryCode('Alemania')], ['DE', 'DE', 'DE', 'DE'], 'paese riconosciuto dopo un cambio lingua');
eq(S.phoneParts('+447911123456'), { prefix: '+44', number: '7911123456' }, 'prefisso e numero');
eq([S.phoneIsValid('123456'), S.phoneIsValid('123456789012'), S.phoneIsValid('12345'), S.phoneIsValid('1234567890123'), S.phoneIsValid('123-456')], [true, true, false, false, false], 'validazione telefono solo cifre');
eq(S.completeness([true, true, false, false, false]), 40, 'percentuale profilo');

eq(S.notificationPrefs(), {
  operations_completed: true, deposit_details_ready: true, identity_verification_result: true,
  new_device_sign_in: true, news: false
}, 'preferenze email predefinite');
eq(S.notificationPrefs({ operations_completed: false, news: true, deposit_details_ready: 'false' }), {
  operations_completed: false, deposit_details_ready: true, identity_verification_result: true,
  new_device_sign_in: true, news: true
}, 'preferenze salvate e valori parziali o non validi');

console.log(failed ? failed + ' test falliti' : 'Tutti i test superati');
process.exit(failed ? 1 : 0);
