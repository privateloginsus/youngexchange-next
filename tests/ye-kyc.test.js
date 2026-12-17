// Test delle funzioni pure della verifica dell'identità (node tests/ye-kyc.test.js).
const K = require('../ye-kyc.js');
let failed = 0;
const eq = (actual, expected, label) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (ok ? '' : ' → ' + JSON.stringify(actual) + ' (atteso ' + JSON.stringify(expected) + ')'));
};

// Stato da ye_kyc_status (oggetto, riga o JSON) e blocco
eq(K.normStatus([{ required: true, status: 'PENDING', doc_type: 'passport', doc_last4: '1234' }]).status, 'pending', 'stato normalizzato da riga');
eq(K.normStatus('{"required":"true","status":"boh"}'), { required: true, status: 'none', reject_reason: '', submitted_at: null, reviewed_at: null, full_name: '', country: '', doc_type: '', doc_last4: '' }, 'stato sconosciuto → none');
eq(K.normStatus({ status: 'approved', country: 'IT' }).country, 'IT', 'paese KYC mantenuto per il profilo verificato');
eq(K.normStatus(null), null, 'risposta vuota');
eq(K.isBlocked({ required: true, status: 'none' }, false), true, 'obbligatorio e non verificato → bloccato');
eq(K.isBlocked({ required: true, status: 'pending' }, false), true, 'in attesa → bloccato');
eq(K.isBlocked({ required: true, status: 'approved' }, false), false, 'approvato → libero');
eq(K.isBlocked({ required: false, status: 'rejected' }, false), false, 'non obbligatorio → libero');
eq(K.isBlocked({ required: true, status: 'none' }, true), false, 'amministratore mai bloccato');
eq(K.isBlocked(null, false), false, 'stato non disponibile → nessun blocco nel browser');
eq([K.isKycError({ message: 'Verifica KYC richiesta' }), K.isKycError('P0001: verifica kyc richiesta'), K.isKycError({ message: 'Saldo insufficiente' })], [true, true, false], 'errore KYC del database');

// Passo 1: dati personali
const today = '2026-12-10';
const p1 = { full_name: 'Mario Rossi', birth_date: '1990-05-01', country: 'IT' };
eq(K.validateStep(1, p1, today), '', 'dati validi');
eq(K.validateStep(1, { ...p1, full_name: 'Mario' }, today) !== '', true, 'serve nome e cognome');
eq(K.validateStep(1, { ...p1, birth_date: '2008-12-11' }, today), 'Per usare il servizio devi avere almeno 18 anni.', 'minorenne (18 anni domani)');
eq(K.validateStep(1, { ...p1, birth_date: '2008-12-10' }, today), '', '18 anni oggi');
eq(K.validateStep(1, { ...p1, birth_date: '1990-02-30' }, today), 'Inserisci una data di nascita valida.', 'data inesistente');
eq(K.validateStep(1, { ...p1, country: 'ZZ' }, today), 'Seleziona il paese.', 'paese non ISO');

// Passo 2: documento
const p2 = { doc_type: 'id_card', doc_number: 'ca 12345 ab', doc_expiry: '2030-01-01' };
eq(K.validateStep(2, p2, today), '', 'documento valido (spazi ignorati)');
eq(K.validateStep(2, { ...p2, doc_type: 'tessera' }, today), 'Seleziona il tipo di documento.', 'tipo non ammesso');
eq(K.validateStep(2, { ...p2, doc_number: 'AB1' }, today) !== '', true, 'numero troppo corto');
eq(K.validateStep(2, { ...p2, doc_expiry: today }, today), 'Il documento è scaduto: usa un documento in corso di validità.', 'documento scaduto oggi');

// Parametri inviati: solo testo e booleani; retro non richiesto per il passaporto
const d = { full_name: '  Mario   Rossi ', birth_date: '1990-05-01', country: 'IT', doc_type: 'id_card', doc_number: 'ca-123.45 ab', doc_expiry: '2030-01-01' };
eq(K.submitArgs(d, { front: true, back: true, selfie: true }), { p_full_name: 'Mario Rossi', p_birth_date: '1990-05-01', p_country: 'IT', p_doc_type: 'id_card', p_doc_number: 'CA12345AB', p_doc_expiry: '2030-01-01', p_selfie: true, p_doc_front: true, p_doc_back: true }, 'parametri carta d\'identità');
eq(K.submitArgs({ ...d, doc_type: 'passport' }, { front: true, back: true, selfie: true }).p_doc_back, false, 'passaporto senza retro');
eq([K.needsBack('id_card'), K.needsBack('driving_license'), K.needsBack('passport')], [true, true, false], 'retro necessario');

// Motivo del rifiuto, colonne admin, messaggi
eq([K.validReason('abcd'), K.validReason('  abcde '), K.validReason('x'.repeat(301))], [false, true, false], 'motivo 5-300 caratteri');
eq(K.checksLabel({ doc_type: 'passport', doc_front_done: true, doc_back_done: false, selfie_done: true }), 'Foto doc ✓ · Selfie ✓', 'passaporto completo');
eq(K.checksLabel({ doc_type: 'id_card', doc_front_done: true, doc_back_done: false, selfie_done: true }), 'Foto doc ✗ · Selfie ✓', 'retro mancante');
eq(K.maskLast4('1234'), '····1234', 'ultime 4 cifre');
eq(K.camError({ name: 'NotAllowedError' }).startsWith('Permesso per la fotocamera negato'), true, 'permesso negato');
eq(K.camError({ name: 'NotFoundError' }).startsWith('Nessuna fotocamera'), true, 'fotocamera assente');
eq(K.camError({ name: 'insecure' }).includes('HTTPS'), true, 'connessione non sicura');
eq(K.errText({ message: 'Selfie richiesto' }), 'Selfie richiesto', 'errore del server mostrato com\'è');
eq(K.errText({ code: 'TIMEOUT' }).includes('15 secondi'), true, 'timeout');

K.withTimeout(new Promise(() => {}), 20).then(() => eq('risolta', 'TIMEOUT', 'timeout chiamata'), e => eq(e.code, 'TIMEOUT', 'chiamata senza risposta → TIMEOUT'))
  .then(() => { if (failed) { console.log(failed + ' test falliti'); process.exit(1); } console.log('Tutti i test superati'); });
