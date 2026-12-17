const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const store = {};
const listeners = {};
class Element {
  constructor(language) {
    this.nodeType = 1;
    this.dataset = language ? { language } : {};
    this.attributes = new Map();
    this.childNodes = [];
    this.parentElement = null;
    this.classList = { toggle() {}, add() {} };
  }
  matches() { return false; }
  closest(selector) { return selector === '[data-language]' && this.dataset.language ? this : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
}
class Text {
  constructor(data, parentElement) { this.nodeType = 3; this.data = data; this.parentElement = parentElement; }
}
const langButtons = [new Element('it'), new Element('en')];
const selects = [new Element(), new Element()];
for (const select of selects) {
  select.options = ['it'].map(value => ({ value }));
  Object.defineProperty(select, 'innerHTML', { set(value) {
    this.options = [...value.matchAll(/<option value="([^"]+)">/g)].map(match => ({ value: match[1] }));
  } });
}
const html = new Element();
html.childNodes = [
  new Text('Panoramica', html),
  new Text('Attività', html),
  new Text('A', html),
  new Text('Nessun asset disponibile.', html),
  new Text('Telefono', html),
  new Text('Orari', html),
  new Text('Tempi di risposta', html)
];
const document = {
  documentElement: html,
  addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
  querySelectorAll(selector) { return selector === '[data-language]' ? langButtons : selector === '[data-ye-language-select]' ? selects : []; }
};
const context = {
  window: null,
  document,
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  MutationObserver: class { observe() {} },
  CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
  location: { hostname: 'localhost' },
  dispatchEvent() {},
  localStorage: {
    getItem(key) { return store[key] ?? null; },
    setItem(key, value) { store[key] = value; }
  },
  console,
  Intl,
  Date,
  Number,
  String,
  Object,
  Map,
  WeakMap
};
context.window = context;
vm.createContext(context);
for (const file of ['i18n/it.js', 'i18n/en.js', 'i18n/fr.js', 'i18n/de.js', 'i18n/es.js', 'i18n/i18n.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}

const itKeys = Object.keys(context.YE_TRANSLATIONS_IT).filter(key => key !== 'sourceMap').sort();
const enKeys = Object.keys(context.YE_TRANSLATIONS_EN).filter(key => key !== 'sourceMap').sort();
assert.deepEqual(enKeys, itKeys, 'Italian and English dictionaries must define the same keys');
assert.equal(context.YEI18N.audit().missingEnglishKeys.length, 0, 'there must be no missing English keys');
assert.deepEqual(Array.from(context.YEI18N.audit().supportedLanguages), ['it', 'en', 'fr', 'de', 'es']);
assert.equal(context.YEI18N.language, 'it', 'Italian is the default when no preference is saved');
assert.equal(context.YEI18N.t('overview'), 'Panoramica');
assert.equal(context.YEI18N.setLanguage('en'), true);
assert.ok(selects.every(select => select.options.map(option => option.value).join(',') === 'it,en,fr,de,es'), 'menus are built from the complete-language list');
assert.equal(html.lang, 'en');
assert.equal(html.childNodes[0].data, 'Overview');
assert.equal(html.childNodes[1].data, 'Activity', 'short mappings must not alter substrings of longer words');
assert.equal(html.childNodes[2].data, 'A', 'single-letter user content must not be changed');
assert.equal(html.childNodes[3].data, 'No assets available.');
assert.equal(html.childNodes[4].data, 'Phone');
assert.equal(html.childNodes[5].data, 'Hours');
assert.equal(html.childNodes[6].data, 'Response time');
assert.equal(store.yeLanguage, 'en');
assert.equal(context.YEI18N.t('portfolio'), 'Portfolio');
assert.equal(context.YEI18N.error('Verifica KYC richiesta'), context.YEI18N.t('requiredKyc'));
assert.equal(context.YEI18N.error('unmapped database message'), context.YEI18N.t('genericDatabaseError'));
assert.equal(context.YEI18N.formatNumber(1234.56), '1,234.56');
assert.equal(context.YEI18N.formatCurrency(1234.56), '€1,234.56');
vm.runInContext(fs.readFileSync(path.join(root, 'ye-tools-calc.js'), 'utf8'), context, { filename: 'ye-tools-calc.js' });
assert.equal(context.YE_CALC.fmt(context.YE_CALC.parse('1234.56'), 2), '1,234.56');
context.YEI18N.setLanguage('it');
assert.equal(html.lang, 'it');
assert.equal(html.childNodes[0].data, 'Panoramica', 'switching back restores the original text');
assert.equal(html.childNodes[1].data, 'Attività');
assert.equal(html.childNodes[2].data, 'A');
assert.equal(html.childNodes[3].data, 'Nessun asset disponibile.');
assert.equal(html.childNodes[4].data, 'Telefono');
assert.equal(html.childNodes[5].data, 'Orari');
assert.equal(html.childNodes[6].data, 'Tempi di risposta');
assert.equal(context.YEI18N.formatNumber(1234.56), '1.234,56');
for (const [code, locale, overview] of [['fr', 'fr-FR', 'Aperçu'], ['de', 'de-DE', 'Übersicht'], ['es', 'es-ES', 'Resumen']]) {
  const dictionary = context['YE_TRANSLATIONS_' + code.toUpperCase()];
  assert.deepEqual(Object.keys(dictionary).filter(key => key !== 'sourceMap').sort(), itKeys);
  assert.equal(context.YEI18N.audit().missingKeys[code].length, 0, code + ' named translations');
  assert.equal(context.YEI18N.audit().missingSourceKeys[code].length, 0, code + ' source translations');
  assert.equal(context.YEI18N.setLanguage(code), true);
  assert.equal(html.lang, code);
  assert.equal(html.childNodes[0].data, overview);
  assert.equal(store.yeLanguage, code);
  assert.ok(selects.every(select => select.value === code && select.options.some(option => option.value === code)), 'both selectors follow the chosen language');
  assert.equal(context.YEI18N.formatNumber(1234.56), new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(1234.56));
}
assert.deepEqual(Array.from(context.YEI18N.availableLanguages(), item => item[0]), ['it', 'en', 'fr', 'de', 'es']);
assert.equal(context.YEI18N.setLanguage('invalid'), false);
store.yeLanguage = 'de';
vm.runInContext(fs.readFileSync(path.join(root, 'i18n/i18n.js'), 'utf8'), context, { filename: 'i18n/i18n.js' });
assert.equal(context.YEI18N.language, 'de', 'a saved language is restored');
// Fuso orario scelto: vale per tutte le date formattate dal sito.
const instant = Date.parse('2026-12-17T12:00:00Z');
assert.equal(context.YEI18N.setTimeZone('Not/AZone'), false);
assert.equal(context.YEI18N.setTimeZone('America/New_York'), true);
assert.equal(store.yeTimeZone, 'America/New_York');
assert.equal(context.YEI18N.timeZone(), 'America/New_York');
assert.equal(context.YEI18N.formatDate(instant, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), '07:00');
assert.equal(context.YEI18N.formatDate(instant, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }), '12:00');
assert.equal(context.YEI18N.formatDate('not a date'), '—');
vm.runInContext(fs.readFileSync(path.join(root, 'i18n/i18n.js'), 'utf8'), context, { filename: 'i18n/i18n.js' });
assert.equal(context.YEI18N.timeZone(), 'America/New_York', 'a saved time zone is restored');
console.log('All i18n tests passed.');
