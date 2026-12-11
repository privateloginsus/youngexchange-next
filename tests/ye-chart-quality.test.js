// Qualità delle serie del grafico (node tests/ye-chart-quality.test.js):
// buchi, picchi isolati, salti tra storia e prezzo live, poche candele.
const assert = require('node:assert/strict');
const M = require('../ye-chart-math.js');

const STEP = 3600;
const T0 = 1796169600; // allineato all'ora
const C = (i, o, h, l, c, n = 5) => ({ t: T0 + i * STEP, o, h, l, c, v: null, n });
// Serie realistica: chiusure lente attorno a 300 con aperture leggermente diverse.
const base = (count, from = 0) => Array.from({ length: count }, (_, k) => {
  const i = from + k, c = 300 + Math.sin(i / 4) * 3, o = c - 0.4;
  return C(i, o, Math.max(o, c) + 0.6, Math.min(o, c) - 0.6, c);
});
const clean = (rows, step = STEP) => assert.deepEqual(M.verifySeries(rows, step), [], 'serie continua e senza anomalie');

// 1. Buchi sotto il 30%: riempiti con candele piatte, spaziatura uniforme, aperture collegate.
{
  const rows = base(60).filter((_, i) => i % 10 !== 5);
  const r = M.prepareCandles(rows, STEP, { min: 40 });
  assert.equal(r.ok, true);
  assert.equal(r.filled, 6);
  assert.equal(r.rows.length, 60);
  for (const f of r.rows.filter(x => x.filled)) {
    const prev = r.rows[r.rows.indexOf(f) - 1];
    assert.deepEqual([f.o, f.h, f.l, f.c], [prev.c, prev.c, prev.c, prev.c], 'candela piatta alla chiusura precedente');
  }
  for (let i = 1; i < r.rows.length; i++) assert.equal(r.rows[i].o, r.rows[i - 1].c, 'apertura = chiusura precedente');
  clean(r.rows);
}

// 2. Buchi oltre il 30%: niente candele, si passa alla Linea.
{
  const rows = base(90).filter((_, i) => i % 3 !== 0);
  const r = M.prepareCandles(rows, STEP, { min: 40 });
  assert.deepEqual([r.ok, r.reason], [false, 'gaps']);
}

// 2b. Candele senza scambi (n=0, Kraken poco liquido) contano come buchi.
{
  const rows = base(80).map((r, i) => i % 2 ? { ...r, n: 0 } : r);
  assert.deepEqual([M.prepareCandles(rows, STEP, { min: 60 }).ok, M.prepareCandles(rows, STEP, { min: 60 }).reason], [false, 'gaps']);
}

// 3. Picco isolato: l'ombra è tagliata al valore plausibile più vicino.
{
  const rows = base(50);
  rows[25] = { ...rows[25], h: 420, l: 210 };
  const r = M.prepareCandles(rows, STEP, { min: 40 });
  assert.equal(r.ok, true);
  assert.equal(r.clipped, 1);
  const spike = r.rows[25];
  assert.ok(spike.h < 300 * 1.12 && spike.l > 300 * 0.88, 'ombra riportata vicino alle candele vicine');
  assert.ok(spike.h >= Math.max(spike.o, spike.c) && spike.l <= Math.min(spike.o, spike.c));
  clean(r.rows);
}

// 3b. Scala dei prezzi: un'ombra isolata (es. DAI a 0,856 con prezzo 0,93) non allarga l'asse.
{
  const dai = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 0.93, h: 0.9315, l: 0.9285, c: 0.9305 }));
  dai[12] = { ...dai[12], l: 0.856 };
  const r = M.robustRange(dai);
  assert.ok(r.min > 0.92 && r.max <= 0.9315, 'asse sui corpi e sulle ombre tipiche');
  const normal = base(30);
  const n = M.robustRange(normal);
  assert.deepEqual([n.min, n.max], [Math.min(...normal.map(x => x.l)), Math.max(...normal.map(x => x.h))], 'ombre normali incluse');
}

// 4. Caso Monero: storia ~300 €, ultima candela che apre a 338,8 dopo un buco (fonti mescolate).
{
  const rows = base(48);
  rows.push(C(50, 338.8, 338.8, 300.72, 300.72, 3));
  const r = M.prepareCandles(rows, STEP, { min: 40 });
  assert.equal(r.ok, true);
  const last = r.rows.at(-1);
  assert.equal(last.o, r.rows.at(-2).c, 'apertura anomala ricondotta alla chiusura precedente');
  assert.ok(last.h < 310, 'nessuna candela enorme verso 338,8');
  clean(r.rows);
}

// 5. Salto oltre il 15% senza dati intermedi: vista Linea con "Dati insufficienti".
(async () => {
  const jump = base(50);
  jump.push(C(50, 350, 352, 349, 351, 1));
  assert.deepEqual([M.prepareCandles(jump, STEP, { min: 40 }).ok, M.prepareCandles(jump, STEP, { min: 40 }).reason], [false, 'jump']);
  const picked = await M.pickSeries({
    server: async () => jump,
    kraken: null,
    line: async () => base(30).map(r => ({ ...r, t: T0 + (r.t - T0) / 60 }))
  }, STEP, { now: (T0 + 50 * STEP) * 1000 });
  assert.equal(picked.source, 'line');
  assert.equal(picked.note, 'Dati insufficienti');
  assert.deepEqual(M.verifySeries(picked.rows, 60, { line: true }), []);

  // 6. Poche candele: server < 40 → Kraken se ≥ 60, altrimenti Linea a 1 minuto.
  const fromKraken = await M.pickSeries({ server: async () => base(12), kraken: async () => base(70), line: async () => [] }, STEP, { now: (T0 + 69 * STEP) * 1000 });
  assert.equal(fromKraken.source, 'kraken');
  clean(fromKraken.rows);
  const calls = [];
  const fewEverywhere = await M.pickSeries({
    server: async () => { calls.push('server'); return base(12); },
    kraken: async () => { calls.push('kraken'); return base(30); },
    line: async () => { calls.push('line'); return base(3); }
  }, STEP);
  assert.deepEqual(calls, ['server', 'kraken', 'line'], 'ordine delle fonti');
  assert.equal(fewEverywhere.source, 'line');
  assert.equal(fewEverywhere.note, null);
  const fromServer = await M.pickSeries({ server: async () => base(45), kraken: async () => { throw new Error('non deve essere chiamato'); }, line: async () => [] }, STEP, { now: (T0 + 44 * STEP) * 1000 });
  assert.equal(fromServer.source, 'rpc', 'lo storico server sufficiente ha la precedenza');

  // 7. Tick live: aggiorna solo massimo/minimo/chiusura; nuovo intervallo continuo; salto > 10% → ricarica.
  const arr = fromServer.rows.map(r => ({ ...r }));
  const last = arr.at(-1), at = (last.t + 10) * 1000;
  assert.equal(M.applyTick(arr, last.c * 1.02, at, STEP).changed, last.t);
  assert.equal(arr.at(-1).o, last.o, 'apertura invariata');
  assert.equal(arr.at(-1).c, last.c * 1.02);
  const r = M.applyTick(arr, last.c * 1.5, at + 1000, STEP);
  assert.deepEqual([r.changed, r.reload], [null, true], 'salto tra storia e live: nessuna candela, ricarica');
  assert.equal(arr.at(-1).c, last.c * 1.02);
  M.applyTick(arr, last.c, (last.t + 3 * STEP + 5) * 1000, STEP);
  assert.equal(arr.length, fromServer.rows.length + 3, 'intervalli saltati riempiti con candele piatte');
  clean(arr);
  console.log('Qualità delle serie del grafico: OK');
})().catch(e => { console.error(e); process.exit(1); });
