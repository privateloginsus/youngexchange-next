const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const fnSource = app.slice(app.indexOf('function yeAdmWalletErrorMessage('), app.indexOf('async function yeAdmAssignWallet('));
assert.ok(fnSource.length > 100, 'yeAdmWalletErrorMessage found in app.js');
// Il toast di app.js sostituisce con il messaggio generico i testi che contengono queste parole.
const toastGeneric = /(?:non riuscit|non disponibile|non aggiornat|non salv|errore|error|failed)/i;

const dicts = {};
for (const lang of ['it', 'en', 'fr', 'de', 'es']) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'i18n', lang + '.js'), 'utf8'), ctx);
  dicts[lang] = ctx.window['YE_TRANSLATIONS_' + lang.toUpperCase()];
}

function load(lang) {
  const t = (k, v) => {
    const s = dicts[lang][k];
    assert.equal(typeof s, 'string', `${lang}: missing ${k}`);
    return v ? s.replace(/\{(\w+)\}/g, (m, n) => n in v ? v[n] : m) : s;
  };
  const ctx = { YEI18N: { t } };
  ctx.window = ctx;
  vm.runInNewContext(fnSource + ';this.fn=yeAdmWalletErrorMessage;', ctx);
  return ctx.fn;
}

const cases = [
  [{ code: 'P0001', message: 'Questo indirizzo è già assegnato a un altro cliente.' }, 'TRC20', 'adminWalletAddressTaken'],
  [{ code: '23514', message: 'new row for relation "client_crypto_wallets" violates check constraint "ccw_formato_indirizzo"' }, 'TRC20', 'adminWalletAddressInvalid'],
  [{ code: '23514', message: 'new row for relation "client_crypto_wallets" violates check constraint "ccw_asset_rete"' }, 'BTC', 'adminWalletNetworkInvalid'],
  [{ code: '42501', message: 'new row violates row-level security policy for table "client_crypto_wallets"' }, 'ETH', 'adminPermissionDenied'],
  [{ code: 'P0001', message: 'Amministratore non riconosciuto' }, 'ETH', 'adminPermissionDenied'],
  [{ code: '08006', message: 'connection reset' }, 'ETH', 'genericDatabaseError']
];

for (const lang of Object.keys(dicts)) {
  const fn = load(lang);
  for (const [err, network, key] of cases) {
    const r = fn(err, network);
    assert.equal(r.known, key !== 'genericDatabaseError', `${lang} ${key} known flag`);
    if (key !== 'adminWalletAddressInvalid') assert.equal(r.text, dicts[lang][key], `${lang} ${key}`);
    if (r.known) assert.doesNotMatch(r.text, toastGeneric, `${lang} ${key} survives toast()`);
  }
  assert.match(fn({ message: 'violates check constraint "ccw_formato_indirizzo"' }, 'TRC20').text, /T, 34/);
  assert.match(fn({ message: 'violates check constraint "ccw_formato_indirizzo"' }, 'BEP20').text, /BEP20.*0x \+ 40/);
  assert.match(fn({ message: 'violates check constraint "ccw_formato_indirizzo"' }, 'BTC').text, /bc1….*1…\/3…/);
}

console.log('ye-admin-wallet-errors: ok');
