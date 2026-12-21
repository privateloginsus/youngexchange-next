(() => {
  'use strict';
  const dictionaries = { it: window.YE_TRANSLATIONS_IT, en: window.YE_TRANSLATIONS_EN, fr: window.YE_TRANSLATIONS_FR, de: window.YE_TRANSLATIONS_DE, es: window.YE_TRANSLATIONS_ES };
  const localeNames = { it: 'it-IT', en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };
  const complete = ['it', 'en', 'fr', 'de', 'es'];
  const languageNames = { it: 'Italiano', en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español' };
  const storageKey = 'yeLanguage';
  const dev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const timeZoneKey = 'yeTimeZone';
  const validTimeZone = value => {
    if (typeof value !== 'string' || !value.trim()) return false;
    try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch (e) { return false; }
  };
  const browserTimeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };
  let language = 'it', timeZone = null;
  try {
    const saved = localStorage.getItem(storageKey);
    if (complete.includes(saved)) language = saved;
    const savedZone = localStorage.getItem(timeZoneKey);
    if (validTimeZone(savedZone)) timeZone = savedZone;
  } catch (e) {}

  const textOriginals = new WeakMap();
  const textRendered = new WeakMap();
  const attrOriginals = new WeakMap();
  const attrRendered = new WeakMap();
  const sourceMap = dictionaries.it.sourceMap || {};
  for (const code of ['fr', 'de', 'es']) {
    const dict = dictionaries[code];
    for (const key of Object.keys(dictionaries.it)) {
      if (key !== 'sourceMap' && !Object.hasOwn(dict, key)) dict[key] = null;
    }
    for (const [key, original] of Object.entries(dictionaries.it)) {
      if (key !== 'sourceMap' && typeof dict[key] === 'string' && typeof original === 'string' && Object.hasOwn(sourceMap, original) && !Object.hasOwn(dict.sourceMap, original)) {
        dict.sourceMap[original] = dict[key];
      }
    }
    for (const key of Object.keys(sourceMap)) if (!Object.hasOwn(dict.sourceMap, key)) dict.sourceMap[key] = null;
  }
  const warned = new Set();
  const missing = (code, key) => {
    const id = code + ':' + key;
    if (dev && !warned.has(id)) { warned.add(id); console.warn('[i18n] Missing translation:', code, key); }
  };
  const sourceTranslation = source => {
    if (language === 'it') return source;
    if (language === 'en') return sourceMap[source] || source;
    const translated = dictionaries[language].sourceMap[source];
    if (typeof translated === 'string') return translated;
    missing(language, source);
    return sourceMap[source] || source;
  };
  const substitutions = Object.entries(sourceMap)
    .filter(([source, translated]) => source.length > 1 && translated && (source !== translated ||
      ['fr', 'de', 'es'].some(code => typeof dictionaries[code].sourceMap[source] === 'string' && dictionaries[code].sourceMap[source] !== source)))
    .sort((a, b) => b[0].length - a[0].length);
  const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const substitutionPattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${substitutions.map(([source]) => escapeRegExp(source)).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'gu');
  const excluded = node => !!node.parentElement?.closest(
    'script,style,noscript,textarea,[contenteditable="true"],.legal-document,[data-ye-i18n-manual]'
  );
  const substitute = value => {
    if (language === 'it') return value;
    return value.replace(substitutionPattern, (_match, prefix, source) => prefix + sourceTranslation(source));
  };
  const t = (key, values) => {
    const dictionary = dictionaries[language] || dictionaries.it;
    let value = dictionary[key];
    if (typeof value !== 'string') {
      if (language !== 'it') missing(language, key);
      value = dictionaries.en[key];
      if (typeof value !== 'string') value = dictionaries.it[key] || key;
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
      const shortLabel = language !== 'it' && /^(\s*)A(\s*)$/.exec(original);
      const translated = shortLabel && node.parentElement?.matches('label,.ye-tool-lbl')
        ? shortLabel[1] + sourceTranslation('A') + shortLabel[2]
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
    const labels = { it: 'Lingua', en: 'Language', fr: 'Langue', de: 'Sprache', es: 'Idioma' };
    document.querySelectorAll('[data-ye-language-select]').forEach(select => {
      if (Array.from(select.options, option => option.value).join(',') !== complete.join(',')) {
        select.innerHTML = complete.map(code => '<option value="' + code + '">' + languageNames[code] + '</option>').join('');
      }
      select.value = language; select.setAttribute('aria-label', labels[language]);
    });
    document.querySelectorAll('[data-language]').forEach(button => {
      const active = button.dataset.language === language;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };
  const setLanguage = (next, options = {}) => {
    if (!complete.includes(next)) return false;
    const previous = language;
    language = next;
    document.documentElement.lang = next;
    try { localStorage.setItem(storageKey, next); } catch (e) {}
    translateDocument();
    refreshLocaleDates();
    updateSelectors();
    if (previous !== next) window.dispatchEvent(new CustomEvent('ye:languagechange', { detail: { language: next, locale: localeNames[next], saveAccount: options.saveAccount !== false } }));
    return true;
  };
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-language]');
    if (button) setLanguage(button.dataset.language);
  });
  document.addEventListener('change', event => {
    if (event.target.matches('[data-ye-language-select]')) setLanguage(event.target.value);
  });
  document.addEventListener('DOMContentLoaded', () => {
    setLanguage(language);
  }, { once: true });

  const locale = () => localeNames[language];
  const currentTimeZone = () => timeZone || browserTimeZone();
  // Tutte le date del sito passano da qui: il fuso scelto vale ovunque, salvo un timeZone esplicito.
  const dateOptions = (options = {}) => ({ ...options, timeZone: options.timeZone || currentTimeZone() });
  const formatNumber = (value, options = {}) => new Intl.NumberFormat(locale(), { useGrouping: 'always', ...options }).format(Number(value) || 0);
  const formatDate = (value, options = {}) => {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(locale(), dateOptions(options)).format(date);
  };
  const setTimeZone = (next, options = {}) => {
    if (!validTimeZone(next)) return false;
    const previous = currentTimeZone();
    timeZone = next;
    try { localStorage.setItem(timeZoneKey, next); } catch (e) {}
    refreshLocaleDates();
    if (previous !== next) window.dispatchEvent(new CustomEvent('ye:timezonechange', { detail: { timeZone: next, saveAccount: options.saveAccount !== false } }));
    return true;
  };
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
    if (/verifica del dispositivo richiesta/i.test(message)) return t('dvRequired');
    for (const [source] of substitutions) {
      if (message.toLowerCase() === source.toLowerCase()) return substitute(source);
    }
    return t('genericDatabaseError');
  };
  const audit = () => {
    const missing = Object.keys(dictionaries.it).filter(key => key !== 'sourceMap' && !(key in dictionaries.en));
    const missingKeys = Object.fromEntries(['en', 'fr', 'de', 'es'].map(code =>
      [code, Object.keys(dictionaries.it).filter(key => key !== 'sourceMap' && typeof dictionaries[code][key] !== 'string')]));
    const missingSourceKeys = Object.fromEntries(['fr', 'de', 'es'].map(code =>
      [code, Object.keys(sourceMap).filter(key => typeof dictionaries[code].sourceMap[key] !== 'string')]));
    return { missingEnglishKeys: missing, missingKeys, missingSourceKeys, supportedLanguages: Object.keys(localeNames) };
  };

  window.t = t;
  window.YEI18N = { t, translateSource: sourceTranslation, setLanguage, setTimeZone, timeZone: currentTimeZone, validTimeZone, dateOptions, availableLanguages: () => complete.map(code => [code, languageNames[code]]), get language() { return language; }, locale, formatNumber, formatDate, formatCurrency, error, audit };
  document.documentElement.lang = language;
  translateDocument();
})();
