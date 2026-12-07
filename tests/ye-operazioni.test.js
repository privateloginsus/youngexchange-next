// Test delle funzioni pure di Converti / Preleva / Deposita (node tests/ye-operazioni.test.js).
const O = require('../ye-operazioni.js');
let failed = 0;
const eq = (actual, expected, label) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (ok ? '' : ' → ' + JSON.stringify(actual) + ' (atteso ' + JSON.stringify(expected) + ')'));
};

// IBAN mod-97 e indirizzi (stesse regole delle anteprime)
eq(O.ibanOk('IT60 X054 2811 1010 0000 0123 456'), true, 'IBAN italiano valido con spazi');
eq(O.ibanOk('IT61X0542811101000000123456'), false, 'IBAN con cifre di controllo errate');
eq(O.ibanOk('IT60X054281110100000012345'), false, 'IBAN italiano di 26 caratteri');
eq(O.ibanOk('DE89370400440532013000'), true, 'IBAN tedesco valido');
eq(O.addressOk('BTC', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'), true, 'BTC bech32');
eq(O.addressOk('BTC', '0x52908400098527886E0F7030069857D2E4169EE7'), false, 'indirizzo ETH sulla rete BTC');
eq(O.addressOk('ERC20', '0x52908400098527886E0F7030069857D2E4169EE7'), true, 'ERC20');
eq(O.addressOk('BEP20', '0x5290840009852'), false, 'BEP20 troppo corto');
eq(O.addressOk('TRC20', 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7'), true, 'TRC20');
eq(O.addressOk('TRC20', '0x52908400098527886E0F7030069857D2E4169EE7'), false, 'indirizzo 0x sulla rete TRC20');

// Importi
eq(O.parseAmount('0,0185'), 0.0185, 'importo con virgola');
eq(O.parseAmount('abc'), 0, 'importo non numerico');
eq(O.amountToInput(0.123456789, 8), '0,12345678', 'Max arrotondato per difetto');
eq(O.amountToInput(1e-9, 8), '', 'importo sotto la precisione');

// Preventivo: solo valori del server
eq(O.normQuote({ rate: 43760.7, out: 437.6, fee_pct: 0, ttl: 15 }), { rate: 43760.7, out: 437.6, fee_pct: 0, ttl: 15 }, 'preventivo oggetto');
eq(O.normQuote([{ rate: '2', out: '4', fee_pct: '0.5', ttl: null }]), { rate: 2, out: 4, fee_pct: 0.5, ttl: 15 }, 'preventivo in array, ttl mancante → 15 s');
eq(O.normQuote({ rate: 0, out: 1 }), null, 'preventivo senza prezzo scartato');
eq(O.isPriceChanged({ message: 'Prezzo cambiato: richiedi un nuovo preventivo' }), true, 'errore "Prezzo cambiato" riconosciuto');
eq(O.isPriceChanged({ message: 'Saldo insufficiente' }), false, 'altri errori non sono cambio prezzo');

// Prelievo
eq(O.withdrawMode({ withdraw_mode: 'simulated' }), 'simulated', 'modalità simulata');
eq(O.withdrawMode([{ withdraw_mode: 'confirm' }]), 'confirm', 'modalità con conferma');
eq(O.withdrawMode(null), 'confirm', 'impostazione assente → con conferma');
eq(O.withdrawArgs({ currency: 'EUR', amount: 10, key: 'k', network: 'SEPA', destination: 'it60 x054 2811 1010 0000 0123 456', beneficiary: ' Marco Bianchi ' }),
  { p_currency: 'EUR', p_amount: 10, p_key: 'k', p_beneficiary: 'Marco Bianchi', p_iban: 'IT60X0542811101000000123456', p_network: null, p_address: null }, 'argomenti prelievo EUR');
eq(O.withdrawArgs({ currency: 'USDT', amount: 5, key: 'k', network: 'TRC20', destination: ' TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7 ', beneficiary: 'x' }),
  { p_currency: 'USDT', p_amount: 5, p_key: 'k', p_beneficiary: null, p_iban: null, p_network: 'TRC20', p_address: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7' }, 'argomenti prelievo crypto');

// Deposito
eq(O.normDeposit({ state: 'pending' }), { state: 'pending', data: null }, 'deposito in attesa');
eq(O.normDeposit({ state: 'ready', data: { network: 'BTC', address: 'bc1q', memo: null } }).state, 'ready', 'deposito pronto');
eq(O.normDeposit({ state: 'ready', data: null }).state, 'pending', 'pronto senza dati → resta in caricamento');
eq(O.normDeposit([{ iban: 'IT60X0542811101000000123456', holder: 'YE' }]).state, 'ready', 'dettagli restituiti direttamente');
eq(O.normDeposit({ state: 'ready', data: '{"network":"TRC20","address":"T1"}' }).data, { network: 'TRC20', address: 'T1' }, 'dati in JSON testuale');
eq(O.depositRows('EUR', { iban: 'IT60X0542811101000000123456', holder: 'YoungExchange', bank: 'Banca', bic: '', reference: 'DEP-1' }),
  [['IBAN', 'IT60 X054 2811 1010 0000 0123 456', 'IT60X0542811101000000123456'], ['Intestatario', 'YoungExchange', 'YoungExchange'], ['Banca', 'Banca', 'Banca'], ['Causale', 'DEP-1', 'DEP-1']], 'righe IBAN (BIC vuoto omesso)');
eq(O.depositRows('USDT', { network: 'TRC20', address: 'T1', memo: null }), [['Valuta', 'USDT', 'USDT'], ['Rete', 'Tron (TRC-20)', 'Tron (TRC-20)'], ['Indirizzo', 'T1', 'T1']], 'righe wallet');
eq(O.depositOptions('USDT', [{ network: 'TRC20', address: 'T1' }, { network: 'ERC20', address: '' }]).length, 1, 'reti senza indirizzo escluse');

eq(O.shortRef('3f2a9c1e-1111-2222-3333-444455556666'), '3F2A9C1E', 'riferimento breve da UUID');
eq(/^[0-9a-f-]{36}$/.test(O.uuid()), true, 'chiave idempotenza UUID');

if (failed) { console.error(failed + ' test falliti'); process.exit(1); }
console.log('Tutti i test superati.');
