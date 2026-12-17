(() => {
  'use strict';
  const dictionaries = { it: window.YE_TRANSLATIONS_IT, en: window.YE_TRANSLATIONS_EN };
  const localeNames = { it: 'it-IT', en: 'en-GB' };
  const storageKey = 'yeLanguage';
  const dev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  let language = 'it';
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'it' || saved === 'en') language = saved;
  } catch (e) {}

  const textOriginals = new WeakMap();
  const textRendered = new WeakMap();
  const attrOriginals = new WeakMap();
  const attrRendered = new WeakMap();
  const sourceMap = dictionaries.it.sourceMap || {};
  const substitutions = Object.entries(sourceMap)
    .filter(([source, translated]) => source.length > 1 && translated && source !== translated)
    .sort((a, b) => b[0].length - a[0].length);
  const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const excluded = node => !!node.parentElement?.closest(
    'script,style,noscript,textarea,[contenteditable="true"],.legal-document,[data-ye-i18n-manual]'
  );
  const substitute = value => {
    if (language === 'it') return value;
    for (const [source, translated] of substitutions) {
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(source)})(?=$|[^\\p{L}\\p{N}])`, 'gu');
      value = value.replace(pattern, (_match, prefix) => prefix + translated);
    }
    return value;
  };
  const t = (key, values) => {
    const dictionary = dictionaries[language] || dictionaries.it;
    let value = dictionary[key];
    if (typeof value !== 'string') {
      if (dev && language === 'en') console.warn('[i18n] Missing English translation:', key);
      value = dictionaries.it[key] || key;
    }
    if (values) value = value.replace(/\{(\w+)\}/g, (match, name) => name in values ? values[name] : match);
    return value;
  };
  const translateNode = node => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (excluded(node)) return;
      const current = node.data;
      const original = textRendered.get(node) === current ? textOriginals.get(node) : current;
      textOriginals.set(node, original);
      const shortLabel = language === 'en' && /^(\s*)A(\s*)$/.exec(original);
      const translated = shortLabel && node.parentElement?.matches('label,.ye-tool-lbl')
        ? shortLabel[1] + sourceMap.A + shortLabel[2]
        : substitute(original);
      if (translated !== current) {
        textRendered.set(node, translated);
        node.data = translated;
      } else if (original !== current) textRendered.set(node, current);
      else textRendered.delete(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node;
    if (el.closest('[data-ye-i18n-manual]')) return;
    if (el.matches('script,style,noscript,textarea,[contenteditable="true"],.legal-document')) return;
    const attrs = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt', 'content'];
    for (const name of attrs) {
      if (!el.hasAttribute(name)) continue;
      let originals = attrOriginals.get(el);
      if (!originals) { originals = new Map(); attrOriginals.set(el, originals); }
      let rendered = attrRendered.get(el);
      if (!rendered) { rendered = new Map(); attrRendered.set(el, rendered); }
      const current = el.getAttribute(name);
      const original = rendered.get(name) === current ? originals.get(name) : current;
      originals.set(name, original);
      const translated = substitute(original);
      if (translated !== current) {
        rendered.set(name, translated);
        el.setAttribute(name, translated);
      } else if (original !== current) rendered.set(name, current);
      else rendered.delete(name);
    }
    for (const child of el.childNodes) translateNode(child);
  };
  const translateDocument = () => translateNode(document.documentElement);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') translateNode(record.target);
      else if (record.type === 'attributes') translateNode(record.target);
      else for (const node of record.addedNodes) translateNode(node);
    }
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['title', 'aria-label', 'aria-description', 'placeholder', 'alt', 'content']
  });

  const updateSelectors = () => {
    document.querySelectorAll('[data-language]').forEach(button => {
      const active = button.dataset.language === language;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };
  const setLanguage = next => {
    if (next !== 'it' && next !== 'en') return false;
    const previous = language;
    language = next;
    document.documentElement.lang = next;
    try { localStorage.setItem(storageKey, next); } catch (e) {}
    translateDocument();
    refreshLocaleDates();
    updateSelectors();
    if (previous !== next) window.dispatchEvent(new CustomEvent('ye:languagechange', { detail: { language: next, locale: localeNames[next] } }));
    return true;
  };
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-language]');
    if (button) setLanguage(button.dataset.language);
  });
  document.addEventListener('DOMContentLoaded', () => {
    setLanguage(language);
  }, { once: true });

  const locale = () => localeNames[language];
  const formatNumber = (value, options = {}) => new Intl.NumberFormat(locale(), { useGrouping: 'always', ...options }).format(Number(value) || 0);
  const formatDate = (value, options = {}) => new Intl.DateTimeFormat(locale(), options).format(new Date(value));
  const formatCurrency = (value, currency = 'EUR', options = {}) =>
    new Intl.NumberFormat(locale(), { style: 'currency', currency, useGrouping: 'always', ...options }).format(Number(value) || 0);
  const refreshLocaleDates = () => {
    document.querySelectorAll('[data-locale-date]').forEach(el => {
      const date = new Date(el.dataset.localeDate);
      if (Number.isNaN(date.getTime())) return;
      const options = el.dataset.localeDateTime === 'true'
        ? { dateStyle: 'short', timeStyle: 'short' }
        : { dateStyle: 'short' };
      el.textContent = formatDate(date, options);
    });
  };
  const error = value => {
    const message = String(value?.message || value || '').trim();
    if (!message) return t('genericDatabaseError');
    if (/verifica kyc richiesta/i.test(message)) return t('requiredKyc');
    for (const [source] of substitutions) {
      if (message.toLowerCase() === source.toLowerCase()) return substitute(source);
    }
    return t('genericDatabaseError');
  };
  const audit = () => {
    const missing = Object.keys(dictionaries.it).filter(key => key !== 'sourceMap' && !(key in dictionaries.en));
    return { missingEnglishKeys: missing, supportedLanguages: ['it', 'en'] };
  };

  window.t = t;
  window.YEI18N = { t, setLanguage, get language() { return language; }, locale, formatNumber, formatDate, formatCurrency, error, audit };
  document.documentElement.lang = language;
  translateDocument();
})();
