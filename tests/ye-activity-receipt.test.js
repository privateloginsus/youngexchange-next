const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const activitySource = app.slice(app.indexOf('const ycKind='), app.indexOf('const ycActFiltered='));
const detailSource = app.slice(app.indexOf('function ycActDetail('), app.indexOf('function ycConfirm('));
assert.ok(activitySource.includes('async function activity()') && detailSource.includes('ycDrawer('));

const requests = [
  { operation_type: 'withdrawal', currency: 'BTC', amount: 1, status: 'pending', id: 'ref-op', tx_hash: 'withdraw-hash' }
];
const clients = [
  { kind: 'deposit', currency: 'EUR', amount: 2, status: 'approved', reference: 'ref-client', tx_hash: 'client-hash' }
];
const deposits = [
  { currency: 'ETH', amount: 3, reference: 'ref-internal', tx_hash: '<hash>&' },
  { currency: 'EUR', amount: 4, reference: '', tx_hash: '  ' }
];
const selected = {};
const buttons = { '[data-yc-copy]': {}, '[data-yc-done]': {} };
let receipt, copied, copyError = false, closed = false, messages = [];
const context = {
  adminOperationLabels: { internal_deposit: 'Accredito interno', withdrawal: 'Prelievo', deposit: 'Deposito' },
  fmt: n => String(n),
  yeDate: () => 'data',
  esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  ycSvg: d => `<svg><path d="${d}"/></svg>`,
  session: { user: { id: 'u' } },
  location: { hash: '#activity' },
  $: id => id === 'ycActivity' ? {} : null,
  ycRenderActivity: () => {},
  toast: msg => messages.push(msg),
  console,
  sb: {
    from(table) {
      return {
        select(columns) {
          selected[table] = columns;
          return { eq: () => ({ order: () => ({ limit: async () => ({ data: table === 'operation_requests' ? requests : [], error: null }) }) }) };
        }
      };
    },
    rpc: async name => ({ data: name === 'ye_my_client_requests' ? clients : deposits, error: null })
  },
  ycDrawer: (title, body, options) => {
    receipt = { title, body, options };
    return { querySelector: selector => buttons[selector] };
  },
  ycCloseDrawer: () => { closed = true; },
  navigator: { clipboard: { writeText: async value => { if (copyError) throw Error('clipboard'); copied = value; } } }
};
vm.createContext(context);
vm.runInContext('let ycActRows=[];' + activitySource + detailSource + ';this.rows=()=>ycActRows;this.load=activity;this.detail=ycActDetail;', context);

(async () => {
  await context.load();
  assert.equal(selected.operation_requests, '*');
  const rows = context.rows();
  assert.equal(rows.find(r => r.ref === 'ref-op').tx_hash, 'withdraw-hash');
  assert.equal(rows.find(r => r.ref === 'ref-client').tx_hash, 'client-hash');
  const internal = rows.find(r => r.ref === 'ref-internal');
  assert.equal(internal.tx_hash, '<hash>&');
  context.detail(internal);
  assert.equal(receipt.options.receipt, true);
  assert.match(receipt.body, /Hash transazione/);
  assert.match(receipt.body, /&lt;hash&gt;&amp;/);
  assert.doesNotMatch(receipt.body, /<hash>/);
  assert.doesNotMatch(receipt.body, /Documento interno generato da YoungExchange/);
  assert.doesNotMatch(receipt.body, /yc-receipt-perf/);
  assert.match(receipt.body, /yc-receipt-icon ok/);
  await buttons['[data-yc-copy]'].onclick();
  assert.equal(copied, 'ref-internal');
  copyError = true;
  await buttons['[data-yc-copy]'].onclick();
  assert.match(messages.at(-1), /Copia non riuscita/);
  buttons['[data-yc-done]'].onclick();
  assert.equal(closed, true);

  context.detail(rows.find(r => r.ref === 'ref-op'));
  assert.match(receipt.body, /yc-receipt-icon wr/);
  assert.match(receipt.body, /withdraw-hash/);
  context.detail(rows.find(r => r.ref === 'ref-client'));
  assert.doesNotMatch(receipt.body, /L’approvazione non equivale/);
  context.detail(rows.find(r => !r.ref));
  assert.doesNotMatch(receipt.body, /Hash transazione/);
  assert.match(receipt.body, /data-yc-copy disabled/);
  context.detail({ type: 'withdrawal', status: 'rejected' });
  assert.match(receipt.body, /yc-receipt-icon er/);
  assert.doesNotMatch(receipt.body, /Hash transazione/);
  console.log('ye-activity-receipt: ok');
})().catch(err => { console.error(err); process.exitCode = 1; });
