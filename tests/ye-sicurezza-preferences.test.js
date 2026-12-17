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
      for (const tag of value.match(/<(?:input|select|button|div|small)\b[^>]*>/g) || []) {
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
  const i18n = {
    language: 'it', locale: () => 'it-IT', error: value => value,
    availableLanguages: () => [['it', 'Italiano'], ['en', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español']]
  };
  const context = {
    document, navigator: { userAgent: '' }, console: { warn() {}, error() {} },
    Intl, Date, Object, String, Number, Math, Promise, setTimeout() {}, clearTimeout() {},
    YEI18N: i18n, YE_TRANSLATIONS_IT: { sourceMap: { 'Novità': 'News and updates', 'Preferenze salvate': 'Preferences saved' } },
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

  await click(elements['notify:news']);
  elements.yseTimezone.value = 'Europe/London';
  elements.yseTimezone.listeners.input();
  i18n.language = 'en';
  windowEvents['ye:languagechange']();
  assert.equal(elements['notify:news'].attributes['aria-checked'], 'false', 'language change preserves draft');
  assert.equal(elements['notify:news'].attributes['aria-label'], 'News and updates');
  assert.equal(elements.yseTimezone.value, 'Europe/London');
  await click(elements['action:cancel-preferences']);
  assert.equal(elements['notify:news'].attributes['aria-checked'], 'true');
  assert.equal(elements.yseTimezone.value, 'Europe/Rome');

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
  assert.equal(updates[0].ye_preferences.extra, 'preserved');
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
  context.YESec.unmount();
  console.log('Preference interaction tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
