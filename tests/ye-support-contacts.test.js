const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('app.js', 'utf8');
const support = source.slice(source.indexOf('function ycSupportContacts()'), source.indexOf('\nfunction ycRenderSupport()'));
const events = {};
const panel = { innerHTML: '' };
const context = {
  console,
  YEI18N: { language: 'it' },
  document: { querySelector: selector => selector === '#ycDrawer.on [data-yc-support-contacts]' ? panel : null },
  addEventListener: (name, callback) => { events[name] = callback; },
  esc: value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
};
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync('legal-info.js', 'utf8'), context);
vm.runInContext("const ycDash=v=>{const s=v==null?'':String(v).trim();return s?esc(s):'—'};\n" + support, context);

let html = context.ycSupportContacts();
assert.match(html, /href="mailto:youngexchange@pec-dev\.it">youngexchange@pec-dev\.it<\/a>/);
assert.match(html, /href="tel:\+390687153493">\+39 06 8715 3493<\/a>/);
assert.match(html, /dal lunedì al venerdì, dalle 9:00 alle 19:00 \(ora italiana\)/);
assert.match(html, /quasi immediati/);
assert.equal(context.YE_LEGAL_INFO.emailContatti, context.YE_CONTACTS.email);

context.YEI18N.language = 'en';
events['ye:languagechange']();
assert.match(panel.innerHTML, /Monday to Friday, 9:00–19:00 \(Italian time\)/);
assert.match(panel.innerHTML, /almost immediate/);
context.YEI18N.language = 'it';
events['ye:languagechange']();
assert.match(panel.innerHTML, /quasi immediati/);

context.YE_CONTACTS = {};
html = context.ycSupportContacts();
assert.equal((html.match(/—/g) || []).length, 4);
context.YE_CONTACTS = { email: '<invalid>', phone: 'not a number', hours: { it: 'disponibile' } };
html = context.ycSupportContacts();
assert.match(html, /&lt;invalid&gt;/);
assert.match(html, /not a number/);
assert.doesNotMatch(html, /href=/);
context.YEI18N.language = 'en';
assert.match(context.ycSupportContacts(), /disponibile/);
context.YEI18N.language = 'it';
context.YE_CONTACTS.hours = { it: ' ', en: 'available' };
assert.match(context.ycSupportContacts(), /available/);
console.log('All support contacts tests passed.');
