const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { create } = require('../ye-currency.js');

// Formattatori usati da Panoramica, Mercati, grafici e calcolatori (app.js).
const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const helpers = source.slice(source.indexOf('const yeCurCode='), source.indexOf('const assets=[];'));
const price = source.slice(source.indexOf('const eurPrice='), source.indexOf('const pctArrow='));
assert.ok(helpers.length > 100 && price.length > 50, 'helpers found in app.js');

function load(currency, locale = 'it-IT') {
  const ctx = { Intl, Number, Math, YEI18N: { locale: () => locale } };
  ctx.window = ctx;
  if (currency) ctx.YECurrency = currency;
  vm.createContext(ctx);
  vm.runInContext("const fmt=(n,d=2)=>Number(n||0).toLocaleString(window.YEI18N?.locale?.()||'it-IT',{minimumFractionDigits:d,maximumFractionDigits:d});" +
    helpers + price + ';this.h={eur,eurAbs,eurPrice,yeToDisp,yeFromDisp,yeCurCode};', ctx);
  return ctx.h;
}
const money = (locale, code, value, min = 2, max = min) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: min, maximumFractionDigits: max }).format(value);

const cached = JSON.stringify({ timestamp: Date.now(), rates: { USD: 1.17, CHF: 0.93 } });
const currency = create({ storage: { getItem: key => key === 'yeExchangeRates' ? cached : null, setItem() {} } });
for (const [code, rate] of [['EUR', 1], ['USD', 1.17], ['CHF', 0.93]]) {
  assert.equal(currency.setCurrency(code), true);
  for (const locale of ['it-IT', 'en-GB', 'de-DE']) {
    const h = load(currency, locale);
    assert.equal(h.yeCurCode(), code);
    assert.equal(h.eur(1000), money(locale, code, 1000 * rate), `${code} ${locale} total`);
    assert.equal(h.eurPrice(0.5), money(locale, code, 0.5 * rate, 2, 4), `${code} ${locale} small price`);
    assert.equal(h.eurAbs(1000), '€ ' + (1000).toLocaleString(locale, { minimumFractionDigits: 2 }), 'real EUR balances stay in euro');
    assert.ok(Math.abs(h.yeFromDisp(h.yeToDisp(250)) - 250) < 1e-9, 'calculator inputs convert back to euro');
  }
}

// Senza cambi (servizio non raggiungibile, nessuna cache): tutto resta in euro.
const offline = create({ storage: { getItem: () => null, setItem() {} } });
offline.restore('USD');
assert.equal(offline.setCurrency('CHF'), false);
const h = load(offline);
assert.equal(h.yeCurCode(), 'EUR');
assert.equal(h.eur(1000), money('it-IT', 'EUR', 1000));
// Senza modulo valuta: ripiego in euro.
assert.equal(load(null).eur(1), money('it-IT', 'EUR', 1));
console.log('Display currency view tests passed.');
