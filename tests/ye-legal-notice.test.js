const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync('i18n/legal-notice.js', 'utf8');
const expected = {
  en: 'This document is available in Italian only.',
  fr: 'Ce document est disponible uniquement en italien.',
  de: 'Dieses Dokument ist nur auf Italienisch verfügbar.',
  es: 'Este documento solo está disponible en italiano.'
};
function render(language, blocked = false) {
  const children = ['documento legale originale'];
  const main = { prepend: node => children.unshift(node) };
  const context = {
    localStorage: { getItem() { if (blocked) throw new Error('Storage unavailable'); return language; } },
    document: {
      querySelector: () => main,
      createElement: () => ({ style: {} })
    }
  };
  vm.runInNewContext(script, context);
  return children;
}
for (const [language, message] of Object.entries(expected)) {
  const children = render(language);
  assert.equal(children[0].lang, language);
  assert.equal(children[0].textContent, message);
  assert.equal(children[1], 'documento legale originale');
}
assert.deepEqual(render('it'), ['documento legale originale']);
assert.deepEqual(render('unknown'), ['documento legale originale']);
assert.deepEqual(render('fr', true), ['documento legale originale']);
console.log('Legal language notice tests passed.');
