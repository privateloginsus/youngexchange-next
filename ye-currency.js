(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.YECurrency = api.create(); api.attach(root.YECurrency, root); }
})(globalThis, function (root) {
  'use strict';
  const CURRENCIES = ['EUR', 'USD', 'CHF'];
  const CACHE_KEY = 'yeExchangeRates', CHOICE_KEY = 'yeDisplayCurrency', TTL = 3600000, TIMEOUT = 4000;
  const URLS = [
    'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD,CHF',
    'https://api.frankfurter.app/latest?from=EUR&to=USD,CHF'
  ];
  const validRates = rates => rates && ['USD', 'CHF'].every(code => Number.isFinite(rates[code]) && rates[code] > 0);
  function create(options = {}) {
    let storage = options.storage;
    if (!storage) { try { storage = root.localStorage; } catch (e) { console.warn('[YECurrency] Archivio non disponibile', e); } }
    const fetcher = options.fetch || root.fetch?.bind(root);
    const now = options.now || Date.now, listeners = new Set();
    let rates = null, timestamp = 0, currency = 'EUR', wanted = 'EUR', updating = null;
    try {
      const cached = JSON.parse(storage?.getItem(CACHE_KEY) || 'null');
      if (cached && validRates(cached.rates) && Number.isFinite(cached.timestamp) && cached.timestamp > 0 && cached.timestamp <= now()) {
        rates = cached.rates; timestamp = cached.timestamp;
      } else if (cached) console.warn('[YECurrency] Cache dei cambi non valida');
    } catch (e) { console.warn('[YECurrency] Cache non disponibile', e); }
    try {
      const saved = storage?.getItem(CHOICE_KEY);
      if (CURRENCIES.includes(saved)) wanted = saved;
    } catch (e) { console.warn('[YECurrency] Preferenza non disponibile', e); }
    if (rates) currency = wanted;
    const snapshot = () => ({ currency, selected: wanted, available: !!rates, updatedAt: timestamp, rates: rates && { ...rates } });
    const notify = detail => { for (const listener of listeners) listener(snapshot(), detail); };
    const persist = () => {
      try { storage?.setItem(CHOICE_KEY, wanted); } catch (e) { console.warn('[YECurrency] Preferenza non salvata', e); }
    };
    function setCurrency(code, opts = {}) {
      if (!CURRENCIES.includes(code) || (code !== 'EUR' && !rates)) return false;
      const changed = code !== currency || code !== wanted;
      wanted = currency = code;
      persist();
      notify({ saveAccount: opts.saveAccount !== false && changed, changed });
      return true;
    }
    function restore(code) {
      if (!CURRENCIES.includes(code)) return false;
      wanted = code;
      currency = code === 'EUR' || rates ? code : 'EUR';
      persist(); notify({ saveAccount: false });
      return true;
    }
    const convert = (eur, opts = {}) => {
      if (eur == null || eur === '' || !Number.isFinite(Number(eur))) throw new TypeError('Importo EUR non valido');
      const selected = opts.currency ?? currency;
      if (!CURRENCIES.includes(selected)) throw new RangeError('Valuta non valida');
      if (selected !== 'EUR' && !rates) throw new Error('Tassi di cambio non disponibili');
      return Number(eur) * (selected === 'EUR' ? 1 : rates[selected]);
    };
    function format(eur, opts = {}) {
      const min = opts.minimumFractionDigits ?? 2, max = opts.maximumFractionDigits ?? min;
      const selected = opts.currency ?? currency;
      return new Intl.NumberFormat(opts.locale || options.locale?.() || root.YEI18N?.locale?.() || 'it-IT', {
        style: 'currency', currency: selected, minimumFractionDigits: min, maximumFractionDigits: max
      }).format(convert(eur, { currency: selected }));
    }
    // Prezzi: i decimali seguono il valore già convertito (come il vecchio formato in euro).
    function formatPrice(eur, opts = {}) {
      const v = Math.abs(convert(eur, opts));
      return format(eur, { ...opts, minimumFractionDigits: 2, maximumFractionDigits: v < 0.01 ? 8 : v < 1 ? 4 : 2 });
    }
    async function refresh(force = false) {
      if (!force && rates && now() - timestamp < TTL) return true;
      if (updating) return updating;
      updating = (async () => {
        const errors = [];
        for (const url of URLS) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), TIMEOUT);
          try {
            if (!fetcher) throw new Error('Fetch non disponibile');
            const response = await fetcher(url, { signal: controller.signal });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            if (data.base !== 'EUR' || !validRates(data.rates)) throw new Error('Tassi non validi');
            rates = { USD: data.rates.USD, CHF: data.rates.CHF }; timestamp = now();
            try { storage?.setItem(CACHE_KEY, JSON.stringify({ rates, timestamp })); }
            catch (e) { console.warn('[YECurrency] Cache non salvata', e); }
            currency = wanted;
            notify({ saveAccount: false });
            return true;
          } catch (e) { errors.push(e); }
          finally { clearTimeout(timer); }
        }
        console.warn('[YECurrency] Tassi di cambio non aggiornati', errors);
        notify({ saveAccount: false, error: true });
        return false;
      })();
      try { return await updating; } finally { updating = null; }
    }
    return { currencies: () => CURRENCIES.slice(), code: () => currency, snapshot, setCurrency, restore, convert, format, formatPrice, refresh, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  }
  // Collegamento al sito: selettori [data-ye-currency-select], evento ye:currencychange e aggiornamento orario dei cambi.
  function attach(instance, win) {
    const doc = win.document;
    if (!doc) return;
    const reason = () => win.YEI18N?.translateSource?.('Cambi BCE non disponibili: USD e CHF sono disattivati.') || 'Cambi BCE non disponibili: USD e CHF sono disattivati.';
    const sync = () => {
      const snap = instance.snapshot();
      doc.querySelectorAll('[data-ye-currency-select]').forEach(select => {
        if (!select.options.length) select.innerHTML = CURRENCIES.map(code => '<option value="' + code + '">' + code + '</option>').join('');
        for (const option of select.options) option.disabled = option.value !== 'EUR' && !snap.available;
        select.value = snap.currency;
        if (snap.available) select.removeAttribute('title'); else select.title = reason();
      });
    };
    instance.subscribe((snap, detail = {}) => {
      sync();
      if (typeof win.CustomEvent === 'function') win.dispatchEvent(new win.CustomEvent('ye:currencychange', { detail: { ...snap, ...detail } }));
    });
    doc.addEventListener('change', event => {
      if (!event.target.matches?.('[data-ye-currency-select]')) return;
      if (!instance.setCurrency(event.target.value)) sync();
    });
    win.addEventListener?.('ye:languagechange', sync);
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', sync, { once: true }); else sync();
    // Errore temporaneo all'avvio: un nuovo tentativo dopo un minuto, poi l'aggiornamento orario.
    instance.refresh().then(ok => { if (!ok) win.setTimeout?.(() => instance.refresh(), 60000); });
    win.setInterval?.(() => instance.refresh(), TTL);
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') instance.refresh(); });
  }
  return { create, attach, validRates, CURRENCIES };
});
