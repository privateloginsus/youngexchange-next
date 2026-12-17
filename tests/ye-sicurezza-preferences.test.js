const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function main() {
  const events = {}, elements = {}, windowEvents = {};
  const makeElement = attrs => ({
    dataset: attrs.dataset || {},
    value: attrs.value || '',
    disabled: !!attrs.disabled,
    attributes: attrs.attributes || {},
    listeners: {},
    addEventListener(name, fn) { this.listeners[name] = fn; },
    setAttribute(name, value) { this.attributes[name] = value; },
    focus() {},
    classList: { add() {}, remove() {}, toggle() {} }
  });
  const host = makeElement({});
  host.addEventListener = (name, fn) => { events[name] = fn; };
  const panes = makeElement({});
  let html = '';
  Object.defineProperty(panes, 'innerHTML', {
    get: () => html,
    set(value) {
      html = value;
      for (const key of Object.keys(elements)) if (key !== 'yse' && key !== 'ysePanes' && key !== 'yseToast') delete elements[key];
      for (const tag of value.match(/<(?:input|select|button|div|small|b)\b[^>]*>/g) || []) {
        const attr = name => tag.match(new RegExp('\\b' + name + '="([^"]*)"'))?.[1];
        const id = attr('id'), action = attr('data-a'), notify = attr('data-notify');
        const element = makeElement({
          dataset: { ...(action ? { a: action } : {}), ...(notify ? { notify } : {}) },
          value: attr('value'),
          disabled: /\sdisabled(?:\s|>)/.test(tag),
          attributes: { 'aria-checked': attr('aria-checked'), 'aria-label': attr('aria-label') }
        });
        if (id) elements[id] = element;
        if (action) elements['action:' + action] = element;
        if (notify) elements['notify:' + notify] = element;
      }
      for (const [, id, body] of value.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
        elements[id].value = body.match(/<option value="([^"]+)"[^>]*\bselected/)?.[1] || body.match(/<option value="([^"]+)"/)?.[1];
        elements[id].options = [...body.matchAll(/<option value="([^"]+)"([^>]*)>/g)].map(([, v, rest]) => ({ value: v, disabled: /\bdisabled\b/.test(rest) }));
      }
      for (const [, id, inner] of value.matchAll(/<b id="([^"]+)">([^<]*)<\/b>/g)) elements[id].textContent = inner;
      for (const [, id, inner] of value.matchAll(/<(?:div|small)\b[^>]*\bid="([^"]+)"[^>]*>([^<]*)<\/(?:div|small)>/g)) elements[id].textContent = inner;
    }
  });
  elements.yse = host;
  elements.ysePanes = panes;
  const document = {
    getElementById: id => elements[id] || null,
    querySelector: selector => elements['action:' + selector.match(/data-a="([^"]+)"/)?.[1]] || null,
    querySelectorAll: () => [],
    createElement: () => makeElement({}),
    body: { append(element) { elements[element.id] = element; } }
  };
  let account = { id: 'user-1', user_metadata: { ye_preferences: { timeZone: 'Europe/Rome', extra: 'preserved' }, notify_prefs: { news: true, future_option: false } } };
  let updates = [], failSave = false, failLoad = false, holdSave = null;
  const auth = {
    async getUser() { return failLoad ? { error: new Error('offline') } : { data: { user: structuredClone(account) } }; },
    async updateUser({ data }) {
      updates.push(structuredClone(data));
      if (holdSave) await holdSave;
      if (failSave) return { error: new Error('offline') };
      account.user_metadata = { ...account.user_metadata, ...structuredClone(data) };
      return { data: { user: structuredClone(account) } };
    },
    mfa: { async listFactors() { return { data: { all: [] } }; } }
  };
  const applied = [];
  let zone = 'Europe/Rome';
  const i18n = {
    language: 'it', locale: () => 'it-IT', error: value => value,
    availableLanguages: () => [['it', 'Italiano'], ['en', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español']],
    timeZone: () => zone,
    setTimeZone(next) { applied.push(['timeZone', next]); zone = next; windowEvents['ye:timezonechange']?.(); return true; },
    setLanguage(next) { applied.push(['language', next]); i18n.language = next; windowEvents['ye:languagechange']?.(); return true; }
  };
  const cache = { yeExchangeRates: JSON.stringify({ timestamp: Date.now(), rates: { USD: 1.17, CHF: 0.93 } }) };
  const currency = require('../ye-currency.js').create({ storage: { getItem: key => cache[key] ?? null, setItem: (key, value) => { cache[key] = value; } } });
  currency.subscribe(() => windowEvents['ye:currencychange']?.());
  const context = {
    document, navigator: { userAgent: '' }, console: { warn() {}, error() {} },
    Intl, Date, Object, String, Number, Math, Promise, setTimeout() {}, clearTimeout() {},
    YEI18N: i18n, YECurrency: currency, YE_TRANSLATIONS_IT: { sourceMap: { 'Novità': 'News and updates', 'Preferenze salvate': 'Preferences saved' } },
    addEventListener(name, fn) { windowEvents[name] = fn; },
    removeEventListener(name) { delete windowEvents[name]; }
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync('ye-sicurezza.js', 'utf8'), context);
  context.YESec.init({ sb: { auth }, user: () => account, setUser() {} });
  context.YESec.mount();
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const click = async element => { await events.click({ target: { closest: () => element } }); await flush(); };
  await flush();
  await click(makeElement({ dataset: { tab: 'pre' } }));
  assert.match(html, /<option value="it"/);
  assert.match(html, /<option value="en"/);
  for (const code of ['fr', 'de', 'es']) assert.match(html, new RegExp('<option value="' + code + '"'));
  assert.equal((html.match(/role="switch"/g) || []).length, 5);
  assert.equal(elements['notify:operations_completed'].attributes['aria-checked'], 'true');
  assert.equal(elements['notify:news'].attributes['aria-checked'], 'true');
  assert.equal(elements['action:save-preferences'].disabled, true);
  assert.doesNotMatch(html, /Invio email non configurato|Non disponibile/);

  await click(elements['notify:operations_completed']);
  assert.equal(elements['notify:operations_completed'].attributes['aria-checked'], 'false');
  assert.equal(elements['action:save-preferences'].disabled, false);
  await click(elements['notify:operations_completed']);
  assert.equal(elements['action:save-preferences'].disabled, true, 'reverting a switch clears dirty state');

  // Una sola card "Preferenze di visualizzazione": nessuna vecchia card né frase "EUR unica valuta".
  assert.match(html, /Preferenze di visualizzazione/);
  assert.doesNotMatch(html, /Impostazioni locali|unica valuta/);
  assert.equal((html.match(/<label for="yse(Language|Currency|Timezone)"/g) || []).length, 3, 'labels are linked to the fields');
  assert.match(html, /id="yseDisplayState" role="status" aria-live="polite"/);
  assert.match(html, /Le operazioni restano in euro/);
  assert.equal(elements.yseCurrency.value, 'EUR');
  assert.deepEqual(elements.yseCurrency.options.map(o => o.value), ['EUR', 'USD', 'CHF']);
  assert.equal(elements.yseCurrency.options.some(o => o.disabled), false, 'USD/CHF enabled when ECB rates are available');
  assert.equal(elements['action:save-display'].disabled, true);
  assert.equal(elements['action:cancel-display'].disabled, true);

  // Anteprima dal vivo con la bozza (valuta, lingua e fuso scelti), senza applicare nulla.
  elements.yseCurrency.value = 'USD'; elements.yseCurrency.listeners.change();
  elements.yseLanguage.value = 'de'; elements.yseLanguage.listeners.change();
  elements.yseTimezone.value = 'America/New_York'; elements.yseTimezone.listeners.input();
  const sample = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(1234.56 * 1.17);
  assert.equal(elements.ysePvAmount.textContent, sample);
  assert.match(elements.ysePvNow.textContent, /\d{2}:\d{2}:\d{2}/);
  assert.equal(elements.yseDisplayState.textContent, 'Modifiche non salvate');
  assert.equal(elements['action:save-display'].disabled, false);
  assert.equal(currency.code(), 'EUR', 'draft is not applied before saving');
  assert.equal(applied.length, 0);

  elements.yseTimezone.value = 'Mars/Olympus'; elements.yseTimezone.listeners.input();
  assert.match(elements.yseTimezoneErr.textContent, /Fuso non riconosciuto/);
  assert.equal(elements['action:save-display'].disabled, true, 'invalid time zone blocks saving');
  await click(elements['action:detect-timezone']);
  assert.equal(elements.yseTimezone.value, Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.equal(elements.yseTimezoneErr.textContent, '');
  elements.yseTimezone.value = 'America/New_York'; elements.yseTimezone.listeners.input();

  // Cambio lingua dall'intestazione: la bozza della card resta, i campi non toccati seguono il sito.
  await click(elements['notify:news']);
  i18n.language = 'en';
  windowEvents['ye:languagechange']();
  assert.equal(elements['notify:news'].attributes['aria-checked'], 'false', 'language change preserves draft');
  assert.equal(elements['notify:news'].attributes['aria-label'], 'News and updates');
  assert.equal(elements.yseTimezone.value, 'America/New_York');
  assert.equal(elements.yseCurrency.value, 'USD');
  await click(elements['action:cancel-display']);
  assert.equal(elements.yseTimezone.value, 'Europe/Rome');
  assert.equal(elements.yseCurrency.value, 'EUR');
  assert.equal(elements.yseLanguage.value, 'en', 'cancel returns to the language applied in the header');
  await click(elements['action:cancel-preferences']);
  assert.equal(elements['notify:news'].attributes['aria-checked'], 'true');

  // Cambio valuta dall'intestazione: la card mostra subito lo stesso valore.
  currency.setCurrency('CHF');
  assert.equal(elements.yseCurrency.value, 'CHF');
  assert.equal(elements['action:save-display'].disabled, true, 'header change is not an unsaved card change');
  currency.setCurrency('EUR');

  // Salvataggio: account (stessa chiave ye_preferences) e applicazione immediata a tutto il sito.
  elements.yseCurrency.value = 'USD'; elements.yseCurrency.listeners.change();
  elements.yseTimezone.value = 'Europe/Zurich'; elements.yseTimezone.listeners.input();
  elements.yseLanguage.value = 'fr'; elements.yseLanguage.listeners.change();
  await click(elements['action:save-display']);
  const saved = updates.shift();
  assert.deepEqual({ ...saved.ye_preferences }, { timeZone: 'Europe/Zurich', extra: 'preserved', language: 'fr', currency: 'USD' });
  assert.deepEqual(applied, [['timeZone', 'Europe/Zurich'], ['language', 'fr']]);
  assert.equal(currency.code(), 'USD');
  assert.equal(cache.yeDisplayCurrency, 'USD', 'currency is stored in localStorage');
  assert.equal(elements.yseDisplayState.textContent, 'Preferenze salvate');
  assert.equal(elements['action:save-display'].disabled, true);
  assert.equal(elements.yseCurrency.value, 'USD');
  currency.setCurrency('EUR'); i18n.language = 'en';
  windowEvents['ye:languagechange']();

  await click(elements['notify:operations_completed']);
  let finishSave;
  holdSave = new Promise(resolve => { finishSave = resolve; });
  await click(elements['action:save-preferences']);
  assert.equal(elements['notify:news'].disabled, true, 'switches are disabled while saving');
  await click(makeElement({ dataset: { tab: 'sec' } }));
  assert.ok(elements['notify:news'], 'tab changes are blocked while saving');
  finishSave();
  holdSave = null;
  await flush();
  assert.equal(updates[0].notify_prefs.operations_completed, false);
  assert.equal(updates[0].notify_prefs.news, true);
  assert.equal(updates[0].notify_prefs.future_option, false);
  assert.equal(updates[0].ye_preferences, undefined, 'notification save does not touch display preferences');
  assert.equal(elements.yseToast.textContent, 'Preferences saved');
  assert.equal(elements['action:save-preferences'].disabled, true);
  await click(makeElement({ dataset: { tab: 'sec' } }));
  await click(makeElement({ dataset: { tab: 'pre' } }));
  assert.equal(elements['notify:operations_completed'].attributes['aria-checked'], 'false', 'saved value reloads');

  failSave = true;
  await click(elements['notify:news']);
  await click(elements['action:save-preferences']);
  assert.equal(elements['notify:news'].attributes['aria-checked'], 'false', 'failed save retains draft');
  assert.equal(elements['action:save-preferences'].disabled, false);
  await click(elements['action:cancel-preferences']);
  await click(makeElement({ dataset: { tab: 'sec' } }));
  failLoad = true;
  await click(makeElement({ dataset: { tab: 'pre' } }));
  assert.ok(elements['action:reload-preferences'], 'failed load does not show editable defaults');
  failLoad = false;
  await click(elements['action:reload-preferences']);
  assert.equal(elements['notify:operations_completed'].attributes['aria-checked'], 'false');
  // Senza cambi BCE: USD e CHF disattivati con spiegazione.
  context.YECurrency = require('../ye-currency.js').create({ storage: { getItem: () => null, setItem() {} } });
  await click(makeElement({ dataset: { tab: 'sec' } }));
  await click(makeElement({ dataset: { tab: 'pre' } }));
  assert.deepEqual(elements.yseCurrency.options.filter(o => o.disabled).map(o => o.value), ['USD', 'CHF']);
  assert.match(html, /Cambi BCE non disponibili: USD e CHF sono disattivati/);
  context.YESec.unmount();
  console.log('Preference interaction tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
