const fs = require('fs'), vm = require('vm');
const c = vm.createContext({ atob: s => Buffer.from(s, 'base64').toString('binary'), Math, console, Uint8Array, Float64Array, Date, Map, Set, performance });
vm.runInContext(fs.readFileSync(__dirname + '/weather.js', 'utf8') + fs.readFileSync(__dirname + '/engine.js', 'utf8') + ';globalThis.E=ENGINE', c);
const E = c.E, sum = a => a.reduce((x, y) => x + y, 0), f = n => Math.round(n);
let bad = 0; const ok = (n, t, x = '') => { console.log(t ? 'ok  ' : 'FAIL', n, x); if (!t) bad++; };
for (const k in E.REGIONS) { const s = sum(E.solarUnit(k, 20, 180, 0)), w = sum(E.solarUnit(k, 20, 270, 0)), n = sum(E.solarUnit(k, 20, 0, 0)); console.log('yield', k, f(s), 'west', f(w), 'north', f(n)); }
const cfg = o => ({ region: 'bay', tilt: 20, az: 180, shade: 5, roofKw: 12, plan: 'E-TOU-C', program: 'standard', territory: 'X', allElectric: false, hasTech: false, pays: ['cash', 'loan', 'prepaid', 'lease'], a: {}, ...o });
for (const id in E.SAMPLES) {
  const s = E.SAMPLES[id], h = E.sampleYear(id, '2026-12-23'), t0 = Date.now(), r = E.decide(h, cfg({ region: s.region, territory: E.REGIONS[s.region].terr, hasTech: id === 'electric', allElectric: id === 'electric' })), ms = Date.now() - t0;
  console.log('\n==', id, f(r.kwh), 'kWh', ms + 'ms', 'current', f(r.current.total), 'best plan', r.free.plan, f(r.base), 'perKw', f(r.perKw), 'CALL', r.call, r.best.id, r.best.kw + 'kW', r.best.n, 'win', r.stress.win, 'walk', f(r.walkAway), 'price', f(r.best.price), 'sell', r.year.sellPeak);
  for (const o of r.options) console.log(o.id.padEnd(14), o.kw, o.n, 'price', f(o.price), 'y1', f(o.year1), 'npv', f(o.npv), 'net', f(o.net), 'pb', o.payback && o.payback.toFixed(1));
  const y = r.year, D = y.detail;
  let worst = 0; const eff = E.BATT.eff;
  for (let i = 1; i < 8760; i++) { worst = Math.max(worst, Math.abs(D.direct[i] + D.batt[i] + D.grid[i] - r.load[i])); }
  ok('load is always served', worst < 1e-9, worst);
  // panels + grid + net battery draw = load + exports + losses
  const inn = sum(D.sun) + sum(D.grid), out = sum(r.load) + sum(D.exp), loss = inn - out; ok('energy balance: losses only from battery', loss > -7 && loss < .13 * sum(D.toBatt) + 7, f(loss) + ' kWh of ' + f(sum(D.toBatt)) + ' charged');
  ok('daily bills add to annual', Math.abs(sum(y.daily) - y.total) < .01, y.total.toFixed(2)); ok('base daily adds up', Math.abs(sum(r.free.daily) - r.base) < .01);
  ok('state of charge in range', Math.max(...D.soc) <= y.nBatt * 13.5 * .9 + 1e-6 && Math.min(...D.soc) >= 0);
  console.log('  credit', f(y.credit), 'used', f(y.used), 'cash', f(y.cash), 'imp', f(y.imp), 'exp', f(y.exp), 'made', f(y.made));
}
// Bill by hand: flat 1 kWh every hour on E-TOU-C, territory X.
{ const cal = E.calendar('2026-01-01'), L = new Float64Array(8760).fill(1), b = E.plainBill(L, 'E-TOU-C', cal, { program: 'standard', territory: 'X' });
  const s = 122, w = 243, hand = s * (5 * .522 + 19 * .399) + w * (5 * .398 + 19 * .368) - .08141 * (s * 9.8 + w * 9.7) + 365 * .79343; ok('flat-load bill matches hand calculation', Math.abs(b.total - hand) < .01, b.total.toFixed(2) + ' vs ' + hand.toFixed(2));
  const d = E.plainBill(L, 'E-TOU-D', cal, { program: 'standard', territory: 'X' }); console.log('E-TOU-D flat', d.total.toFixed(2)); }
// File round trip: CSV with preamble, 15-minute rows, XML.
{ const h = E.sampleYear('eastbay', '2026-12-23'); const pad = n => String(n).padStart(2, '0'), H = 'Name,SAMPLE\nAddress,"1 MAIN ST, TOWN CA"\n\n';
  let a = H + 'TYPE,DATE,START TIME,END TIME,USAGE,UNITS,COST,NOTES\n', b = H + 'TYPE,DATE,START TIME,END TIME,IMPORT (kWh),EXPORT (kWh),COST,NOTES\n', x = '<feed><powerOfTenMultiplier>-3</powerOfTenMultiplier>';
  h.cal.forEach((d, i) => { for (let k = 0; k < 24; k++) { const v = h.load[i * 24 + k]; a += `Electric usage,${d.iso},${pad(k)}:00,${pad(k)}:59,${v.toFixed(4)},kWh,$0.10,\n`; for (let q = 0; q < 4; q++) b += `Electric usage,${d.iso},${pad(k)}:${pad(q * 15)},${pad(k)}:${pad(q * 15 + 14)},${(v / 4).toFixed(5)},0.00,$0.10,\n`;
    const e = Date.parse(d.iso + 'T' + pad(k) + ':00:00Z') / 1000 + (d.dst ? 25200 : 28800); x += `<IntervalReading><cost>10000</cost><timePeriod><duration>3600</duration><start>${e}</start></timePeriod><value>${Math.round(v * 1e6)}</value></IntervalReading>`; } });
  for (const [n, t] of [['hourly csv', a], ['15-minute csv', b], ['xml', x]]) { const p = E.parseUsage(t), y = E.yearFromUsage(p); let m = 0; for (let i = 0; i < 8760; i++) m = Math.max(m, Math.abs(y.load[i] - h.load[i])); ok('reads ' + n, Math.abs(sum(y.load) - sum(h.load)) < 8 , f(sum(y.load)) + ' kWh, worst hour ' + m.toFixed(3) + ', filled ' + y.filled); }
  const half = a.split('\n').filter((l, i) => i < 4 || /2026-0[1-6]/.test(l)).join('\n'), y = E.yearFromUsage(E.parseUsage(half)); console.log('half-year file fills', y.filled, 'days', f(sum(y.load)));
  for (const t of ['hello', 'TYPE,START DATE,END DATE,USAGE,UNITS,COST\nElectric billing,2026-01-01,2026-01-30,500,kWh,$200']) try { E.parseUsage(t); ok('rejects', false); } catch (e) { ok('rejects bad file', true, e.message); } }
{ const h = E.sampleYear('eastbay', '2026-12-23'), r = E.decide(h, cfg()); const q = E.checkQuote(r, { kw: 8, n: 1, price: 46000, credit: true, made: 14500, save: 4800, up: 6 }); console.log(q); }
console.log(bad ? bad + ' FAILED' : 'ALL PASS');
console.log('--- cash and loan only');
for (const [id, o] of [['eastbay', {}], ['condo', {}], ['valley', {}], ['electric', {}], ['eastbay', { az: 0, shade: 30 }], ['eastbay', { program: 'care' }], ['eastbay', { a: { rateUp: 5 } }], ['eastbay', { a: { years: 8 } }]]) for (const pays of [['cash', 'loan'], ['cash', 'loan', 'prepaid', 'lease']]) {
  const s = E.SAMPLES[id], h = E.sampleYear(id, '2026-12-23'), r = E.decide(h, cfg({ region: s.region, territory: E.REGIONS[s.region].terr, hasTech: id === 'electric', allElectric: id === 'electric', pays, ...o }));
  console.log(id, JSON.stringify(o), pays.length, r.call, r.best.id, r.best.kw, r.best.n, 'npv', f(r.best.npv), 'win', r.stress.win, 'pb', r.best.payback && r.best.payback.toFixed(1), 'walk', f(r.walkAway), 'limitPay', f(r.limitPay), 'upfront', f(r.best.upfront)); }
