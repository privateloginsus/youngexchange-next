const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const support = require('../ye-support.js');

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync('legal-info.js', 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync('support-content.js', 'utf8'), ctx);
const schedule = ctx.window.YE_CONTACTS.schedule;
const open = date => support.isOpen(schedule, new Date(date));
assert.equal(open('2026-12-14T07:59:00Z'), false);
assert.equal(open('2026-12-14T08:00:00Z'), true);
assert.equal(open('2026-12-14T17:59:00Z'), true);
assert.equal(open('2026-12-14T18:00:00Z'), false);
assert.equal(open('2026-07-06T07:00:00Z'), true, 'summer time in Rome');
assert.equal(open('2026-07-06T17:00:00Z'), false);
assert.equal(open('2026-12-19T10:00:00Z'), false, 'Saturday');
assert.equal(support.isOpen({}, new Date()), null);
schedule.end = '18:30';
assert.match(ctx.window.YE_CONTACTS.hours.it, /alle 18:30/);
assert.match(ctx.window.YE_CONTACTS.hours.en, /–18:30/);
ctx.window.YE_CONTACTS.schedule = null;
assert.equal(ctx.window.YE_CONTACTS.hours.it, '');

const it = ctx.window.YE_SUPPORT_CONTENT.it.categories;
const en = ctx.window.YE_SUPPORT_CONTENT.en.categories;
assert.equal(it.length, 7);
assert.deepEqual(Array.from(it, group => group.id), Array.from(en, group => group.id));
for (let i = 0; i < it.length; i++) {
  assert.deepEqual(Array.from(it[i].questions, q => q.id), Array.from(en[i].questions, q => q.id));
  for (const q of it[i].questions) {
    assert.ok(q.question && q.answer && q.steps.length);
    assert.equal(Boolean(q.action), Boolean(q.actionLabel));
  }
}
assert.equal(support.filterQuestions(it, 'prelievo rete', 'account')[0].question.id, 'withdraw', 'search covers all topics');
assert.equal(support.filterQuestions(it, 'identita', '')[0].question.id, 'verify', 'search ignores accents');
assert.equal(support.filterQuestions(it, '', 'markets').length, 6);
assert.equal(support.filterQuestions(it, '', '').length, 29);
assert.equal(support.filterQuestions(it, 'numero documento', '')[0].question.id, 'photo-storage');
assert.equal(support.filterQuestions(it, 'commissioni', 'exchange')[0].question.id, 'fees');
assert.equal(support.filterQuestions(it, 'nonexistent', '').length, 0);
assert.equal(support.highlight('Verifica identità <test>', support.words('identita')), 'Verifica <mark>identità</mark> &lt;test&gt;');
assert.equal(support.highlight('𝔄 test', support.words('test')), '𝔄 <mark>test</mark>');

globalThis.YE_SUPPORT_CONTENT = ctx.window.YE_SUPPORT_CONTENT;
const results = { innerHTML: '' };
const focused = { focus() {} };
const listeners = {};
const host = {
  innerHTML: '',
  addEventListener: (name, callback) => { listeners[name] = callback; },
  removeEventListener: name => { delete listeners[name]; },
  querySelector: selector => selector === '[data-yes-results]' ? results : focused,
  contains: () => true
};
let language = 'it', openedChat;
support.mount(host, 'faq', {
  language: () => language,
  contacts: () => ctx.window.YE_CONTACTS,
  openChat: (...args) => { openedChat = args; },
  go() {}
});
assert.match(host.innerHTML, /id="yesSearch"/);
assert.match(results.innerHTML, /Conto e accesso/);
assert.match(results.innerHTML, /Assistenza/);
assert.match(results.innerHTML, /aria-expanded="false"/);
assert.match(host.innerHTML, /youngexchange@pec-dev\.it/);
listeners.input({ target: { id: 'yesSearch', value: 'commissioni' } });
assert.match(results.innerHTML, /data-yes-question="fees"/);
assert.doesNotMatch(results.innerHTML, /data-yes-question="register"/);
const click = attributes => {
  const button = {
    dataset: Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value])),
    hasAttribute: name => Object.hasOwn(attributes, name)
  };
  listeners.click({ target: { closest: () => button } });
};
click({ 'data-yes-question': 'fees' });
assert.match(results.innerHTML, /aria-expanded="true"/);
click({ 'data-yes-vote': 'no', 'data-yes-id': 'fees' });
assert.match(results.innerHTML, /data-yes-chat="fees"/);
click({ 'data-yes-chat': 'fees' });
assert.deepEqual(openedChat, ['Conversioni e trasferimenti', 'Argomento: Conversioni e trasferimenti\nDomanda: Dove vedo le commissioni?']);
click({ 'data-yes-chat': '' });
assert.deepEqual(openedChat, ['', '']);
listeners.input({ target: { id: 'yesSearch', value: '' } });
language = 'en';
support.refresh();
assert.match(host.innerHTML, /Frequently asked questions/);
assert.match(results.innerHTML, /Account and access/);
support.unmount();
delete globalThis.YE_SUPPORT_CONTENT;
console.log('All support guide tests passed.');
