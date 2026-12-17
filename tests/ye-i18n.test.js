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
for (const [code, overview, locale] of [['fr', 'Aperçu', 'fr-FR'], ['de', 'Übersicht', 'de-DE'], ['es', 'Resumen', 'es-ES']]) {
  const dictionary = context['YE_TRANSLATIONS_' + code.toUpperCase()];
  assert.deepEqual(Object.keys(dictionary).filter(key => key !== 'sourceMap').sort(), itKeys);
  assert.equal(context.YEI18N.setLanguage(code), true);
  assert.equal(html.lang, code);
  assert.equal(context.YEI18N.t('overview'), overview);
  assert.equal(html.childNodes[0].data, overview);
  assert.equal(context.YEI18N.locale(), locale);
  assert.equal(context.YEI18N.translateSource('Lingua'), { fr: 'Langue', de: 'Sprache', es: 'Idioma' }[code]);
  assert.equal(context.YEI18N.formatNumber(1234.56), new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(1234.56));
  assert.equal(context.YEI18N.formatDate('2026-12-17T12:00:00Z', { dateStyle: 'short', timeZone: 'UTC' }), new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC' }).format(new Date('2026-12-17T12:00:00Z')));
  assert.ok(selects.every(select => select.value === code), 'both selectors follow language changes');
  const savedTranslation = dictionary.chartTools;
  dictionary.chartTools = null;
  assert.equal(context.YEI18N.t('chartTools'), context.YE_TRANSLATIONS_EN.chartTools, 'missing translation falls back to English');
  dictionary.chartTools = savedTranslation;
  assert.equal(context.YEI18N.error('Verifica KYC richiesta'), dictionary.requiredKyc);
}
context.YE_TRANSLATIONS_EN.chartTools = null;
context.YE_TRANSLATIONS_ES.chartTools = null;
assert.equal(context.YEI18N.t('chartTools'), context.YE_TRANSLATIONS_IT.chartTools, 'missing English translation falls back to Italian');
assert.equal(context.YEI18N.setLanguage('invalid'), false);
console.log('All i18n tests passed.');
