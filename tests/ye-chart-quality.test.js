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
  for (const original of rows) assert.equal(r.rows.find(x => x.t === original.t).o, original.o, 'apertura osservata preservata');
  clean(r.rows);
}

// 2. I buchi brevi sono riempiti anche se frequenti.
{
  const rows = base(90).filter((_, i) => i % 3 !== 0);
  const r = M.prepareCandles(rows, STEP, { min: 40 });
  assert.equal(r.ok, true);
}

// 2b. Le candele senza scambi già presenti non vengono inventate di nuovo.
{
  const rows = base(80).map((r, i) => i % 2 ? { ...r, n: 0 } : r);
  assert.equal(M.prepareCandles(rows, STEP, { min: 60 }).filled, 0);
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

// 3b. Scala dei prezzi: un'ombra isolata (es. stablecoin a 0,856 con prezzo 0,93) non allarga l'asse.
{
  const peg = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 0.93, h: 0.9315, l: 0.9285, c: 0.9305 }));
  peg[12] = { ...peg[12], l: 0.856 };
  const r = M.robustRange(peg);
  assert.ok(r.min > 0.92 && r.max <= 0.9315, 'asse sui corpi e sulle ombre tipiche');
  const normal = base(30);
  const n = M.robustRange(normal);
  assert.deepEqual([n.min, n.max], [Math.min(...normal.map(x => x.l)), Math.max(...normal.map(x => x.h))], 'ombre normali incluse');
}

// Stablecoin: filtro allo 0,5% anche ai bordi e sui tick live.
{
  const rows = Array.from({ length: 20 }, (_, i) => C(i, 1, 1, 1, 1));
  rows[0] = C(0, 1.006, 1.006, 1.006, 1.006);
  rows[8] = C(8, 1.004, 1.004, 1.004, 1.004);
  rows[12] = C(12, 1, 1.006, 1, 1);
  rows[19] = C(19, 0.994, 0.994, 0.994, 0.994);
  const result = M.prepareCandles(rows, STEP, { min: 1, stable: true });
  assert.deepEqual(Array.from(result.rows, r => r.t).filter(t => [rows[0].t, rows[12].t, rows[19].t].includes(t)), []);
  assert.ok(result.rows.some(r => r.t === rows[8].t), 'variazione entro 0,5% conservata');
  assert.equal(result.filtered, 3);
  const line = M.prepareLine(rows.map((r, i) => ({ ...r, t: i * 60 })), { stable: true });
  assert.equal(line.filtered, 3);
  const ticks = Array.from({ length: 12 }, (_, i) => C(i, 1, 1, 1, 1));
  assert.deepEqual(M.applyTick(ticks, 1.006, (ticks.at(-1).t + 1) * 1000, STEP, { stable: true }), { changed: null, reload: true });
  assert.equal(ticks.at(-1).c, 1);
  assert.equal(M.applyTick(ticks, 1.004, (ticks.at(-1).t + 2) * 1000, STEP, { stable: true }).changed, ticks.at(-1).t);
}

// 4. Caso Monero: storia ~300 €, ultima candela che apre a 338,8 dopo un buco (fonti mescolate).
{
  const rows = base(48);
  rows.push(C(50, 338.8, 338.8, 300.72, 300.72, 3));
  const r = M.prepareCandles(rows, STEP, { min: 40 });
  assert.equal(r.ok, true);
  const last = r.rows.at(-1);
  assert.equal(last.o, 338.8, 'senza vicino successivo non si altera un valore osservato');
  clean(r.rows);
}

// 5. Un salto finale non ha due vicini e non può essere classificato come picco isolato.
(async () => {
  const jump = base(50);
  jump.push(C(50, 350, 352, 349, 351, 1));
  assert.equal(M.prepareCandles(jump, STEP, { min: 40 }).ok, true);
  const picked = await M.pickSeries({
    server: async () => jump,
    kraken: null,
    line: async () => base(30).map(r => ({ ...r, t: T0 + (r.t - T0) / 60 }))
  }, STEP, { now: (T0 + 50 * STEP) * 1000 });
  assert.equal(picked.source, 'rpc');

  // 6. Scelta della fonte: Kraken e server in parallelo; Kraken solo con ≥ 150 candele
  //    e ultima chiusura entro l'1% dal prezzo server; poi server ≥ 40; poi Linea.
  const nowAt = n => ({ now: (T0 + (n - 1) * STEP) * 1000 });
  const price = rows => () => rows.at(-1).c;
  const k200 = base(200), s45 = base(45, 155);
  const fromKraken = await M.pickSeries({ server: async () => s45, kraken: async () => k200, line: async () => [], price: price(k200) }, STEP, nowAt(200));
  assert.equal(fromKraken.source, 'kraken', 'storia lunga e prezzo allineato: Kraken');
  clean(fromKraken.rows);
  const drift = await M.pickSeries({ server: async () => s45, kraken: async () => k200, line: async () => [], price: () => k200.at(-1).c * 1.015 }, STEP, nowAt(200));
  assert.equal(drift.source, 'rpc', 'prezzo Kraken oltre l’1% dal server: storico server');
  assert.equal(drift.tried[0].reason, 'drift');
  const stableServer = Array.from({ length: 200 }, (_, i) => C(i, 1, 1, 1, 1));
  const stableKraken = stableServer.map(r => ({ ...r }));
  for (let i = 197; i < 200; i++) stableKraken[i] = C(i, 1, 1.006, 1, 1);
  const freshStable = await M.pickSeries({ server: async () => stableServer, kraken: async () => stableKraken, line: async () => [], price: () => 1 }, STEP, { ...nowAt(200), stable: true });
  assert.equal(freshStable.source, 'rpc', 'stablecoin: il server più aggiornato prevale dopo il filtro Kraken');
  assert.equal(freshStable.tried[0].reason, 'stale');
  assert.equal(freshStable.rows.at(-1).t, stableServer.at(-1).t);
  const shortKraken = await M.pickSeries({ server: async () => s45, kraken: async () => base(149, 51), line: async () => [], price: price(s45) }, STEP, nowAt(200));
  assert.equal(shortKraken.source, 'rpc', 'meno di 150 candele Kraken: storico server');
  const noPrice = await M.pickSeries({ server: async () => k200.slice(-45), kraken: async () => k200, line: async () => [] }, STEP, nowAt(200));
  assert.equal(noPrice.source, 'rpc', 'senza ye_prices non si può verificare Kraken');
  const started = [];
  let release;
  const gate = new Promise(r => { release = r; });
  const parallel = M.pickSeries({
    server: async () => { started.push('server'); await gate; return base(12); },
    kraken: async () => { started.push('kraken'); await gate; return base(30); },
    line: async () => { started.push('line'); return base(3); }
  }, STEP);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(started, ['server', 'kraken'], 'Kraken e server caricati in parallelo');
  release();
  const fewEverywhere = await parallel;
  assert.deepEqual(started, ['server', 'kraken', 'line']);
  assert.equal(fewEverywhere.source, 'line');
  assert.equal(fewEverywhere.note, null);
  const fromServer = await M.pickSeries({ server: async () => base(45), kraken: null, line: async () => [] }, STEP, { now: (T0 + 44 * STEP) * 1000 });
  assert.equal(fromServer.source, 'rpc');

  // 6b. I buchi lunghi rimangono vuoti senza generare migliaia di candele.
  const lead = base(60, 10);
  const isolated = [C(0, 280, 281, 279, 280, 1), { ...C(3, 300, 300, 300, 300, 0) }, ...lead];
  const trimmed = M.prepareCandles(isolated, STEP, { min: 40 });
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.rows[0].t, isolated[0].t);
  assert.equal(trimmed.filled, 2, 'riempito solo il buco breve');
  assert.equal(M.maxGap(trimmed.rows, STEP), 6, 'buco lungo lasciato vuoto');
  const smallStep = [C(0, 299, 300, 298, 300, 1), ...base(60, 1)];
  assert.equal(M.prepareCandles(smallStep, STEP, { min: 40 }).trimmed, 0, 'candela iniziale contigua e senza salto: conservata');
  const linePts = M.prepareLine([{ t: 0, o: 280, h: 280, l: 280, c: 280 }, ...base(10).map((r, i) => ({ ...r, t: 600 + i * 60 }))]);
  assert.equal(linePts.rows[0].t, 0, 'Linea: primo dato reale preservato');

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
