const assert = require('node:assert/strict');
const { create } = require('../ye-currency.js');

async function main() {
  const data = {};
  const storage = { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
  let time = 1700000000000, calls = [];
  const fetch = async url => {
    calls.push(url);
    if (url.includes('.dev')) throw new Error('offline');
    return { ok: true, json: async () => ({ base: 'EUR', rates: { USD: 1.1, CHF: 0.95 } }) };
  };
  const c = create({ storage, fetch, now: () => time, locale: () => 'en-GB' });
  assert.equal(c.setCurrency('USD'), false);
  assert.equal(c.snapshot().currency, 'EUR');
  assert.equal(await c.refresh(), true);
  assert.equal(calls.length, 2, 'uses fallback endpoint');
  assert.equal(c.setCurrency('USD'), true);
  assert.equal(c.convert(100), 110.00000000000001);
  assert.equal(c.format(100), new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(110));
  assert.equal(c.setCurrency('CHF'), true);
  assert.equal(c.format(100), new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'CHF', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(95));
  assert.equal(c.setCurrency('EUR'), true);
  assert.equal(c.format(100), '€100.00');
  assert.equal(c.format(100, { currency: 'CHF', locale: 'fr-FR' }), new Intl.NumberFormat('fr-FR', {
    style: 'currency', currency: 'CHF', minimumFractionDigits: 2, maximumFractionDigits: 2
  }).format(95), 'a preview can use draft settings without changing the saved currency');
  assert.equal(c.snapshot().currency, 'EUR');
  assert.equal(data.yeDisplayCurrency, 'EUR', 'a preview does not persist a draft');
  assert.throws(() => c.convert(100, { currency: 'BAD' }), /Valuta non valida/);
  const italian = create({ storage, fetch, now: () => time, locale: () => 'it-IT' });
  for (const [code, amount] of [['EUR', 100], ['USD', 110], ['CHF', 95]]) {
    assert.equal(italian.setCurrency(code), true);
    assert.equal(italian.format(100), new Intl.NumberFormat('it-IT', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount));
  }
  for (const locale of ['it-IT', 'en-GB', 'fr-FR', 'de-DE', 'es-ES']) {
    const localized = create({ storage, fetch, now: () => time, locale: () => locale });
    for (const [code, amount] of [['EUR', 100], ['USD', 110], ['CHF', 95]]) {
      assert.equal(localized.setCurrency(code), true);
      assert.equal(localized.format(100), new Intl.NumberFormat(locale, {
        style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2
      }).format(amount), `${locale} ${code}`);
    }
  }
  assert.throws(() => c.convert(null), /non valido/);
  await c.refresh();
  assert.equal(calls.length, 2, 'fresh cache avoids unnecessary requests');
  time += 3600001;
  const stale = create({ storage, now: () => time, fetch: async () => { throw new Error('offline'); } });
  assert.equal(stale.setCurrency('CHF'), true);
  const originalWarn = console.warn;
  console.warn = () => {};
  try { assert.equal(await stale.refresh(), false); } finally { console.warn = originalWarn; }
  assert.equal(stale.convert(100), 95, 'stale cached rates remain usable after failure');
  const empty = create({ storage: { getItem: () => null, setItem() {} }, fetch: async () => { throw new Error('offline'); } });
  console.warn = () => {};
  try { assert.equal(await empty.refresh(), false); } finally { console.warn = originalWarn; }
  assert.equal(empty.snapshot().available, false);
  assert.equal(empty.setCurrency('USD'), false);
  assert.throws(() => empty.convert(100, { currency: 'USD' }), /Tassi di cambio non disponibili/);
  assert.throws(() => empty.format(100, { currency: 'CHF' }), /Tassi di cambio non disponibili/);
  empty.restore('USD');
  assert.equal(empty.snapshot().currency, 'EUR');
  const late = create({ storage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: true, json: async () => ({ base: 'EUR', rates: { USD: 1.1, CHF: 0.95 } }) }) });
  late.restore('USD');
  assert.equal(late.snapshot().currency, 'EUR');
  assert.equal(await late.refresh(), true);
  assert.equal(late.snapshot().currency, 'USD', 'stored selection is restored only once rates are available');
  late.restore('USD');
  late.setCurrency('EUR');
  await late.refresh(true);
  assert.equal(late.snapshot().currency, 'EUR', 'a newer choice is not overwritten by refresh');
  console.warn = () => {};
  const invalid = create({ storage: { getItem: () => JSON.stringify({ timestamp: time, rates: { USD: -1, CHF: 0.9 } }), setItem() {} }, now: () => time });
  const unavailableStorage = create({ storage: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } } });
  console.warn = originalWarn;
  assert.equal(invalid.snapshot().available, false);
  assert.equal(unavailableStorage.snapshot().currency, 'EUR');
  console.log('Currency tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
