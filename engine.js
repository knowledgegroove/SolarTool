/* Solar decision engine: pure functions, no page code. Loaded after weather.js.
   Every price below is dated. Change them here when PG&E or the market moves. */
const ENGINE = (() => {
  'use strict';

  /* ---------- Rates: PG&E tariffs effective June 1, 2026 ($/kWh, bundled) ---------- */
  const NBC = 0.0123;               // E-ELEC: public purpose + nuclear + competition transition + wildfire fund
  const BASELINE_CREDIT = 0.08141;  // E-1 tier 2 minus tier 1; same credit on E-TOU-C
  const BSC = { standard: 0.79343, fera: 0.39688, care: 0.19713 };  // base services charge, $/day
  const DISCOUNT = { standard: 1, fera: 0.82, care: 0.65 };
  // summer [peak, part, off], winter [peak, part, off]
  const PLANS = {
    'E-TOU-C': { name: 'E-TOU-C (peak 4 to 9 pm)', s: [.522, .399, .399], w: [.398, .368, .368], baseline: true },
    'E-TOU-D': { name: 'E-TOU-D (peak 5 to 8 pm weekdays)', s: [.47708, .34212, .34212], w: [.38747, .34886, .34886] },
    'E-1': { name: 'E-1 (tiered)', s: [.40702, .40702, .40702], w: [.40702, .40702, .40702], baseline: true },
    'E-ELEC': { name: 'E-ELEC (Electric Home)', s: [.55214, .39026, .33358], w: [.32063, .29854, .28468], tech: true },
    'EV2-A': { name: 'EV2-A (home charging)', s: [.538, .428, .226], w: [.411, .394, .226], tech: true }
  };
  // Baseline kWh/day, basic electric: [summer, winter]; all-electric: [summer, winter]. PG&E Schedule E-1.
  const BASELINE = {
    P: [13.5, 11, 15.2, 26], Q: [9.8, 11, 8.5, 26], R: [17.7, 10.4, 19.9, 26.7], S: [15, 10.2, 17.8, 23.7],
    T: [6.5, 7.5, 7.1, 12.9], V: [7.1, 8.1, 10.4, 19.1], W: [19.2, 9.8, 22.4, 19], X: [9.8, 9.7, 8.5, 14.6],
    Y: [10.5, 11.1, 12, 24], Z: [5.9, 7.8, 6.7, 15.7]
  };
  // What PG&E pays for exports, $/kWh, hour rows x month columns: 2025 weekday averages (Tesla's chart of the CPUC values).
  const EXPORT = `
.090 .086 .069 .075 .075 .079 .075 .086 .092 .089 .087 .089
.088 .084 .069 .074 .071 .074 .072 .088 .089 .087 .086 .085
.086 .084 .068 .075 .071 .073 .068 .085 .086 .084 .084 .082
.086 .084 .067 .074 .071 .076 .067 .080 .084 .083 .083 .082
.087 .085 .068 .071 .072 .075 .066 .080 .083 .081 .086 .085
.092 .084 .071 .073 .069 .077 .067 .081 .085 .084 .087 .089
.092 .080 .072 .070 .065 .076 .071 .078 .084 .083 .083 .090
.088 .076 .070 .065 .060 .071 .065 .069 .071 .075 .072 .083
.073 .055 .049 .018 .029 .055 .060 .064 .063 .064 .064 .074
.065 .043 .023 .011 .016 .045 .052 .063 .061 .059 .061 .069
.062 .038 .016 .010 .012 .042 .055 .063 .060 .059 .061 .069
.061 .038 .019 .011 .016 .041 .053 .062 .060 .059 .060 .063
.060 .034 .015 .012 .013 .039 .053 .061 .059 .058 .060 .063
.058 .032 .018 .008 .009 .044 .050 .062 .059 .057 .058 .061
.057 .031 .021 .002 .009 .041 .046 .063 .059 .057 .058 .062
.061 .032 .017 .001 .007 .038 .050 .066 .062 .058 .064 .069
.081 .062 .028 .002 .014 .124 .137 .157 .073 .062 .090 .091
.098 .099 .064 .011 .033 .229 .320 .825 .125 .092 .095 .095
.095 .089 .082 .081 .080 .267 .358 .933 .368 .103 .088 .091
.089 .082 .081 .077 .082 .262 .446 1.034 .497 .101 .085 .089
.088 .083 .077 .071 .073 .176 .276 .989 .292 .091 .085 .088
.090 .082 .081 .072 .070 .082 .088 .720 .143 .088 .088 .090
.090 .086 .069 .073 .069 .076 .080 .700 .136 .091 .088 .090
.091 .087 .067 .071 .072 .074 .074 .088 .093 .090 .086 .091`.trim().split('\n').map(r => r.trim().split(/\s+/).map(Number));
  // The chart covers weekdays only. On weekends, summer evening premiums are left out and the 11 pm value is used.
  const exportPrice = (m, h, weekend) => weekend && m > 4 && m < 9 && h > 15 && h < 23 ? EXPORT[23][m] : EXPORT[h][m];
  const ACC_PLUS = { 2026: [.0088, .036], 2027: [.0044, .018] };   // early-adopter adder [standard, low income], 9 years
  const NET_SURPLUS = 0.03;

  /* ---------- Sun: monthly average sunshine, kWh/m2/day, NASA POWER 2001-2025 ---------- */
  const NASA = {
    bay: [2.424, 3.458, 4.789, 6.221, 7.474, 8.331, 8.197, 7.361, 6.013, 4.402, 2.927, 2.169],
    north: [2.319, 3.303, 4.562, 6.084, 7.282, 8.136, 8.012, 7.083, 5.833, 4.177, 2.776, 2.012],
    sac: [2.199, 3.316, 4.640, 6.155, 7.468, 8.290, 8.238, 7.362, 5.954, 4.284, 2.762, 1.973],
    bak: [2.661, 3.807, 5.241, 6.633, 7.767, 8.509, 8.123, 7.496, 6.281, 4.666, 3.262, 2.479],
    slo: [2.918, 3.814, 5.192, 6.570, 7.662, 8.311, 7.967, 7.305, 6.152, 4.605, 3.307, 2.579],
    hum: [1.897, 2.723, 3.889, 5.241, 6.243, 6.951, 6.544, 5.628, 4.738, 3.403, 2.172, 1.574],
    red: [2.036, 3.000, 4.164, 5.766, 7.105, 8.079, 8.181, 7.209, 5.770, 3.970, 2.419, 1.709]
  };
  // Satellite averages run about 5% above the ground station at Fresno, so satellite regions are cut by the same 5%.
  const REGIONS = {
    bay: { name: 'East Bay, South Bay, Peninsula inland (San Ramon, San Jose)', lat: 37.6, lon: -121.95, wx: 'mix', ghi: NASA.bay, terr: 'X' },
    coast: { name: 'San Francisco and the coast (Oakland, Daly City)', lat: 37.7, lon: -122.4, wx: 'SF', terr: 'T' },
    north: { name: 'North Bay (Santa Rosa, Napa, San Rafael)', lat: 38.4, lon: -122.6, wx: 'mix', ghi: NASA.north, terr: 'X' },
    sac: { name: 'Sacramento Valley and foothills (Davis, Chico, Auburn)', lat: 38.7, lon: -121.6, wx: 'FR', ghi: NASA.sac, terr: 'S' },
    stk: { name: 'North San Joaquin (Stockton, Tracy)', lat: 37.9, lon: -121.3, wx: 'FR', ghi: NASA.bay, terr: 'S' },
    fre: { name: 'Fresno and Madera', lat: 36.75, lon: -119.8, wx: 'FR', terr: 'R' },
    bak: { name: 'Bakersfield and Kern', lat: 35.4, lon: -119, wx: 'FR', ghi: NASA.bak, terr: 'W' },
    slo: { name: 'Central Coast (San Luis Obispo, Paso Robles)', lat: 35.3, lon: -120.7, wx: 'SF', ghi: NASA.slo, terr: 'T' },
    red: { name: 'Far north (Redding, Red Bluff)', lat: 40.5, lon: -122.3, wx: 'FR', ghi: NASA.red, terr: 'R' },
    hum: { name: 'Humboldt (Eureka, Arcata)', lat: 40.8, lon: -124.1, wx: 'SF', ghi: NASA.hum, terr: 'V' }
  };
  const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const MSTART = MDAYS.map((_, i) => MDAYS.slice(0, i).reduce((a, b) => a + b, 0));
  const R = Math.PI / 180;

  const decoded = {};
  function wx(key) {
    if (decoded[key]) return decoded[key];
    const raw = Uint8Array.from(atob(WEATHER[key]), c => c.charCodeAt(0));
    const o = { ghi: new Float64Array(8760), dni: new Float64Array(8760), dhi: new Float64Array(8760), t: new Float64Array(8760) };
    for (let i = 0; i < 8760; i++) {
      o.ghi[i] = raw[i * 4] * 5; o.dni[i] = raw[i * 4 + 1] * 5; o.dhi[i] = raw[i * 4 + 2] * 3; o.t[i] = raw[i * 4 + 3] / 4 - 15;
    }
    return decoded[key] = o;
  }
  // A region's typical year: hourly pattern from the ground stations, monthly totals from the satellite record.
  function regionWeather(id) {
    if (decoded['r_' + id]) return decoded['r_' + id];
    const g = REGIONS[id], sf = wx('SF'), fr = wx('FR');
    const o = { ghi: new Float64Array(8760), dni: new Float64Array(8760), dhi: new Float64Array(8760), t: new Float64Array(8760) };
    for (let m = 0; m < 12; m++) {
      const src = g.wx === 'SF' ? sf : g.wx === 'FR' ? fr : (m > 3 && m < 9 ? fr : sf);
      const a = MSTART[m] * 24, b = a + MDAYS[m] * 24;
      let sum = 0;
      for (let i = a; i < b; i++) sum += src.ghi[i];
      const k = g.ghi ? g.ghi[m] * .95 * MDAYS[m] * 1000 / sum : 1;
      for (let i = a; i < b; i++) {
        o.ghi[i] = src.ghi[i] * k; o.dni[i] = Math.min(1050, src.dni[i] * k); o.dhi[i] = src.dhi[i] * k;
        o.t[i] = g.wx === 'mix' ? (sf.t[i] + fr.t[i]) / 2 : src.t[i];
      }
    }
    return decoded['r_' + id] = o;
  }

  /* kWh AC per kW of panels for each standard-time hour of a typical year.
     Hay-Davies sky, NOCT cell temperature, PVWatts-style 14% system losses, 96% inverter. */
  function solarUnit(regionId, tilt, az, shadePct) {
    const g = REGIONS[regionId], w = regionWeather(regionId), out = new Float64Array(8760);
    const sl = Math.sin(g.lat * R), cl = Math.cos(g.lat * R), st = Math.sin(tilt * R), ct = Math.cos(tilt * R);
    const keep = 1 - (shadePct || 0) / 100;
    for (let i = 0; i < 8760; i++) {
      if (w.ghi[i] <= 0) continue;
      const n = Math.floor(i / 24) + 1, B = 2 * Math.PI * (n - 81) / 364;
      const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
      const solarTime = i % 24 + .5 + (4 * (g.lon + 120) + eot) / 60;
      const ha = 15 * (solarTime - 12) * R, dec = 23.45 * Math.sin(2 * Math.PI * (284 + n) / 365) * R;
      const cz = sl * Math.sin(dec) + cl * Math.cos(dec) * Math.cos(ha);
      if (cz < .02) continue;
      const sz = Math.sqrt(1 - cz * cz);
      const sinA = -Math.cos(dec) * Math.sin(ha) / sz, cosA = (Math.sin(dec) - cz * sl) / (sz * cl);  // from north, clockwise
      const cosi = Math.max(0, cz * ct + sz * st * (cosA * Math.cos(az * R) + sinA * Math.sin(az * R)));
      const ext = 1361 * (1 + .033 * Math.cos(2 * Math.PI * n / 365)), Ai = Math.min(1, w.dni[i] / ext);
      const Rb = Math.min(5, cosi / Math.max(.087, cz));
      const iam = cosi > .05 ? Math.max(0, 1 - .05 * (1 / cosi - 1)) : 0;
      const poa = w.dni[i] * cosi * iam + w.dhi[i] * (Ai * Rb + (1 - Ai) * (1 + ct) / 2) * .96 + w.ghi[i] * .2 * (1 - ct) / 2;
      const cell = w.t[i] + poa / 800 * 24;
      out[i] = Math.min(.84, poa / 1000 * (1 - .0037 * (cell - 25)) * .86 * .96) * keep;
      if (out[i] < 0) out[i] = 0;
    }
    return out;
  }

  /* ---------- Calendar ---------- */
  const iso = d => d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  const day0 = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
  function nth(y, m, dow, n) { const f = new Date(Date.UTC(y, m, 1)); return 1 + (dow - f.getUTCDay() + 7) % 7 + (n - 1) * 7; }
  const isDst = d => {
    const y = d.getUTCFullYear(), k = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    return k >= 300 + nth(y, 2, 0, 2) && k < 1100 + nth(y, 10, 0, 1);
  };
  function isHoliday(d) {
    const m = d.getUTCMonth(), n = d.getUTCDate(), y = d.getUTCFullYear(), md = m * 100 + n;
    return md === 1 || md === 604 || md === 1011 || md === 1125 || (m === 1 && n === nth(y, 1, 1, 3)) ||
      (m === 4 && d.getUTCDay() === 1 && n > 24) || (m === 8 && n === nth(y, 8, 1, 1)) || (m === 10 && n === nth(y, 10, 4, 4));
  }
  function calendar(startIso) {
    const s = day0(startIso), days = [];
    for (let i = 0; i < 365; i++) {
      const d = addDays(s, i), m = d.getUTCMonth(), n = Math.min(d.getUTCDate(), MDAYS[m]);
      days.push({ iso: iso(d), m, dow: d.getUTCDay(), off: d.getUTCDay() % 6 === 0 || isHoliday(d), summer: m > 4 && m < 9, dst: isDst(d), doy: MSTART[m] + n - 1 });
    }
    return days;
  }
  // Move a standard-time typical year onto the home's own dates and clock.
  function onCalendar(unit, cal) {
    const o = new Float64Array(8760);
    cal.forEach((d, i) => { for (let h = 0; h < 24; h++) { const s = h - (d.dst ? 1 : 0); o[i * 24 + h] = s < 0 ? unit[(d.doy * 24 - 1 + 8760) % 8760] : unit[d.doy * 24 + s]; } });
    return o;
  }

  /* ---------- Reading a PG&E Green Button file ---------- */
  function splitCsv(line) {
    const o = []; let c = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; }
    o.push(c); return o.map(x => x.trim());
  }
  function normDate(s) {
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s); if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
    return null;
  }
  function parseUsage(text) {
    const days = new Map(); let cost = 0, costN = 0, exported = 0, rows = 0;
    const put = (date, h, kwh) => { if (!days.has(date)) days.set(date, { v: new Float64Array(24), n: new Uint8Array(24) }); const d = days.get(date); d.v[h] += kwh; d.n[h]++; rows++; };
    if (/<\s*(\w+:)?IntervalReading/.test(text)) {
      const pow = +(/<(?:\w+:)?powerOfTenMultiplier>\s*(-?\d+)/.exec(text) || [, 0])[1];
      const rev = /<(?:\w+:)?flowDirection>\s*19/.test(text) && !/<(?:\w+:)?flowDirection>\s*1\s*</.test(text);
      if (rev) throw new Error('That file holds energy sent to the grid, not energy used. Download the usage file.');
      for (const b of text.match(/<(?:\w+:)?IntervalReading>[\s\S]*?<\/(?:\w+:)?IntervalReading>/g) || []) {
        const s = +(/<(?:\w+:)?start>\s*(\d+)/.exec(b) || [])[1], v = +(/<(?:\w+:)?value>\s*(-?\d+)/.exec(b) || [])[1], c = /<(?:\w+:)?cost>\s*(-?\d+)/.exec(b);
        const dur = +(/<(?:\w+:)?duration>\s*(\d+)/.exec(b) || [, 3600])[1];
        if (!s || isNaN(v) || dur > 3600) continue;
        let d = new Date((s - 28800) * 1000);
        if (isDst(new Date((s - 28800 - 7200) * 1000))) d = new Date((s - 25200) * 1000);
        put(iso(d), d.getUTCHours(), v * 10 ** pow / 1000); if (c) { cost += +c[1] / 1e5; costN++; }
      }
    } else {
      const lines = text.split(/\r?\n/); let col = null;
      for (const line of lines) {
        if (!line.trim()) continue;
        const c = splitCsv(line);
        if (!col) {
          const u = c.map(x => x.toUpperCase());
          const find = re => u.findIndex(x => re.test(x));
          const date = find(/^(START )?DATE/), start = find(/^START TIME|^TIME$|^START$/), use = find(/^USAGE|^IMPORT/), exp = find(/^EXPORT/);
          if (date >= 0 && use >= 0) { if (start < 0) throw new Error('This is a bill summary, not hourly usage. In PG&E, choose "Export usage for a range of days" and download again.'); col = { date, start, use, exp, cost: find(/^COST/), type: find(/^TYPE/), unit: find(/^UNITS/) }; }
          continue;
        }
        if (col.type >= 0 && !/electric/i.test(c[col.type])) continue;
        const date = normDate(c[col.date] || ''), t = /(\d{1,2}):(\d\d)\s*([AP]M)?/i.exec(c[col.start] || ''); if (!date || !t) continue;
        let h = +t[1]; if (t[3]) h = h % 12 + (/p/i.test(t[3]) ? 12 : 0);
        const v = parseFloat(c[col.use]); if (isNaN(v) || h > 23) continue;
        if (col.exp >= 0) exported += Math.abs(parseFloat(c[col.exp])) || 0;
        if (v < 0) exported -= v;
        put(date, h, Math.max(0, v));
        const $ = col.cost >= 0 ? parseFloat((c[col.cost] || '').replace(/[$,]/g, '')) : NaN; if (!isNaN($)) { cost += $; costN++; }
      }
      if (!col) throw new Error('No usage table found. Use the CSV or XML file inside the PG&E download.');
    }
    const good = [...days.keys()].filter(k => days.get(k).n.reduce((a, b) => a + (b > 0 ? 1 : 0), 0) >= 22).sort();
    if (good.length < 14) throw new Error(rows ? 'Only ' + good.length + ' full days of hourly data found. At least 14 are needed, and 365 is best.' : 'No hourly electric readings found in this file.');
    return { days, good, cost: costN > rows * .8 ? cost : null, exported, rows };
  }
  function yearFromUsage(p) {
    const end = day0(p.good[p.good.length - 1]), start = iso(addDays(end, -364)), cal = calendar(start), have = new Set(p.good);
    const load = new Float64Array(8760), pool = p.good.map(k => { const d = day0(k), m = d.getUTCMonth(); return { k, off: d.getUTCDay() % 6 === 0, doy: MSTART[m] + d.getUTCDate() }; });
    let filled = 0, inYearCost = 0;
    cal.forEach((d, i) => {
      if (have.has(d.iso)) { load.set(p.days.get(d.iso).v, i * 24); return; }
      filled++;
      const near = pool.filter(x => x.off === (d.dow % 6 === 0)).map(x => { const a = Math.abs(x.doy - d.doy); return [Math.min(a, 365 - a), x.k]; }).sort((a, b) => a[0] - b[0]).slice(0, 6);
      for (let h = 0; h < 24; h++) load[i * 24 + h] = near.reduce((s, x) => s + p.days.get(x[1]).v[h], 0) / near.length;
    });
    return { cal, load, filled, inYearCost };
  }

  /* ---------- Sample homes, clearly invented ---------- */
  const SAMPLES = {
    eastbay: { name: 'East Bay family home', kwh: 8400, region: 'bay', ac: .30, heat: .05, ev: 0, night: .35 },
    condo: { name: 'Small, light-use home', kwh: 3600, region: 'coast', ac: 0, heat: .04, ev: 0, night: .32 },
    valley: { name: 'Central Valley home with heavy AC', kwh: 12500, region: 'fre', ac: .48, heat: .06, ev: 0, night: .35 },
    electric: { name: 'All-electric home with an EV', kwh: 15500, region: 'bay', ac: .14, heat: .24, ev: .24, night: .3 }
  };
  function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function sampleYear(id, endIso, kwh) {
    const s = SAMPLES[id], cal = calendar(iso(addDays(day0(endIso), -364))), w = regionWeather(s.region), T = onCalendar(w.t, cal), r = rng(7 + id.length);
    const shape = [.42, .38, .36, .36, .38, .5, .8, 1, .9, .75, .7, .72, .78, .75, .75, .85, 1.1, 1.45, 1.7, 1.75, 1.6, 1.35, .95, .6];
    const base = new Float64Array(8760), ac = new Float64Array(8760), ht = new Float64Array(8760), ev = new Float64Array(8760);
    cal.forEach((d, i) => {
      const busy = .8 + r() * .4, away = r() < .03 ? .45 : 1, plug = r() < .5;
      for (let h = 0; h < 24; h++) {
        const k = i * 24 + h, weekend = d.off && h > 8 && h < 17 ? 1.3 : 1;
        base[k] = shape[h] * busy * away * weekend * (.75 + r() * .5) * (d.m < 2 || d.m > 9 ? 1.12 : 1);
        ac[k] = Math.max(0, (k > 2 ? (T[k] + T[k - 1] + T[k - 2]) / 3 : T[k]) - 23.5) * (h > 11 && h < 23 ? 1 : .35) * away * (.7 + r() * .6);
        ht[k] = Math.max(0, 14 - T[k]) * (h > 4 && h < 23 ? 1 : .4) * (.7 + r() * .6);
        ev[k] = plug && h < 4 ? 1 : 0;
      }
    });
    const tot = a => a.reduce((x, y) => x + y, 0), total = kwh || s.kwh, load = new Float64Array(8760);
    const parts = [[base, 1 - s.ac - s.heat - s.ev], [ac, s.ac], [ht, s.heat], [ev, s.ev]];
    for (const [a, f] of parts) { if (!f) continue; const k = total * f / (tot(a) || 1); for (let i = 0; i < 8760; i++) load[i] += a[i] * k; }
    return { cal, load, filled: 0 };
  }
  // Electric changes the homeowner is planning.
  function addPlans(load, cal, regionId, p) {
    const o = Float64Array.from(load), T = onCalendar(regionWeather(regionId).t, cal);
    if (p.evMiles > 0) { const perDay = p.evMiles * .3 / 365; for (let i = 0; i < 365; i++) for (let h = 0; h < 4; h++) o[i * 24 + h] += perDay / 4; }
    if (p.heatPump) { let s = 0; const d = new Float64Array(8760); for (let i = 0; i < 8760; i++) s += d[i] = Math.max(0, 15 - T[i]) * (i % 24 > 4 ? 1 : .5); for (let i = 0; i < 8760; i++) o[i] += d[i] / s * 2600; }
    if (p.waterHeater) for (let i = 0; i < 8760; i++) o[i] += [6, 7, 11, 12, 13, 18, 19].includes(i % 24) ? 1000 / 365 / 7 : 0;
    return o;
  }

  /* ---------- Bills ---------- */
  function period(plan, d, h) {   // 0 peak, 1 part-peak, 2 off-peak
    if (plan === 'E-TOU-D') return !d.off && h >= 17 && h < 20 ? 0 : 2;
    if (h >= 16 && h < 21) return 0;
    return h === 15 || h >= 21 ? 1 : 2;
  }
  function prices(plan, cal, program) {
    const p = PLANS[plan], o = new Float64Array(8760), k = DISCOUNT[program];
    cal.forEach((d, i) => { const t = d.summer ? p.s : p.w; for (let h = 0; h < 24; h++) o[i * 24 + h] = t[period(plan, d, h)] * k; });
    return o;
  }
  function plainBill(load, plan, cal, ctx) {
    const pr = prices(plan, cal, ctx.program), daily = new Float64Array(365), use = new Float64Array(12), n = new Uint8Array(12), al = new Float64Array(12);
    const b = BASELINE[ctx.territory], e = ctx.allElectric ? 2 : 0;
    cal.forEach((d, i) => { n[d.m]++; al[d.m] += b[e + (d.summer ? 0 : 1)]; for (let h = 0; h < 24; h++) { use[d.m] += load[i * 24 + h]; daily[i] += load[i * 24 + h] * pr[i * 24 + h]; } });
    let total = 0;
    cal.forEach((d, i) => {
      if (PLANS[plan].baseline) { let u = 0; for (let h = 0; h < 24; h++) u += load[i * 24 + h]; if (use[d.m] > 0) daily[i] -= u / use[d.m] * Math.min(use[d.m], al[d.m]) * BASELINE_CREDIT * DISCOUNT[ctx.program]; }
      daily[i] += BSC[ctx.program]; total += daily[i];
    });
    return { total, daily };
  }

  /* One year, hour by hour, with panels and a battery.
     sellPeak: also sell stored energy on the evenings when PG&E pays more than the home would save by keeping it. */
  const BATT = { kwh: 13.5, kw: 8, eff: Math.sqrt(.9), reserve: .1 };
  function simulate(load, sun, kw, nBatt, cal, ctx, opt = {}) {
    const pr = ctx.eelec || (ctx.eelec = prices('E-ELEC', cal, ctx.program));
    const cap = nBatt * BATT.kwh * (1 - BATT.reserve), pw = nBatt * BATT.kw, eff = BATT.eff;
    const D = opt.detail ? { sun: new Float64Array(8760), direct: new Float64Array(8760), batt: new Float64Array(8760), grid: new Float64Array(8760), exp: new Float64Array(8760), soc: new Float64Array(8760), toBatt: new Float64Array(8760) } : null;
    const di = new Float64Array(365), de = new Float64Array(365), sellPlan = new Float64Array(24);
    let soc = cap * .5, imp = 0, exp = 0, impCost = 0, credit = 0, made = 0, direct = 0;
    for (let i = 0; i < 365; i++) {
      const d = cal[i];
      sellPlan.fill(0);
      if (opt.sellPeak && nBatt && d.summer && !d.off) {
        // Energy on hand by 4 pm plus evening sun, ranked against the best use of each stored kWh tonight.
        let e = soc; const uses = [];
        for (let h = 6; h < 16; h++) { const k = i * 24 + h, n = sun[k] * kw - load[k]; e = n > 0 ? Math.min(cap, e + n * eff) : Math.max(0, e + n / eff); }
        for (let h = 16; h < 31; h++) {
          const k = i * 24 + h; if (k >= 8760) break;
          const n = sun[k] * kw - load[k], hh = h % 24;
          if (n > 0) e += n * eff * .8; else uses.push([pr[k], -n / eff, -1]);
          if (h < 23) { const v = exportPrice(d.m, hh, false); uses.push([v, (pw - Math.max(0, -n)) / eff, hh]); }
        }
        uses.sort((a, b) => b[0] - a[0]); e = Math.min(e, cap * 1.3);
        for (const [, amt, h] of uses) { const x = Math.min(amt, e); if (h >= 0) sellPlan[h] = x * eff; e -= x; if (e <= 0) break; }
      }
      for (let h = 0; h < 24; h++) {
        const k = i * 24 + h, s = sun[k] * kw, L = load[k]; made += s;
        const dir = Math.min(s, L); let left = s - dir, need = L - dir, b = 0, sold = 0, chg = 0; direct += dir;
        if (cap) {
          if (left > 0 && !(sellPlan[h] > .2)) { chg = Math.min(left, pw, (cap - soc) / eff); soc += chg * eff; left -= chg; }
          if (need > 0) { b = Math.min(need, pw, soc * eff); soc -= b / eff; need -= b; }
          if (sellPlan[h] > 0) { sold = Math.min(sellPlan[h], pw - b, soc * eff); soc -= sold / eff; left += sold; }
          if (soc < 1e-9) soc = 0;
        }
        const c = need * pr[k], x = left * exportPrice(d.m, h, d.off);
        imp += need; exp += left; impCost += c; credit += x; di[i] += c; de[i] += x;
        if (D) { D.sun[k] = s; D.direct[k] = dir; D.batt[k] = b; D.grid[k] = need; D.exp[k] = left; D.soc[k] = soc; D.toBatt[k] = chg; }
      }
    }
    // Annual true-up under the Net Billing Tariff.
    const surplus = Math.max(0, exp - imp), share = exp ? surplus / exp : 0;
    const adder = (ACC_PLUS[ctx.year] || ACC_PLUS[2027])[ctx.program === 'standard' ? 0 : 1] * exp;
    const offset = Math.max(0, impCost - imp * NBC);
    const used = Math.min(credit * (1 - share), offset), fixed = BSC[ctx.program] * 365;
    const cash = Math.min(adder, impCost + fixed - used) + surplus * NET_SURPLUS;
    const total = impCost + fixed - used - cash, f = exp ? (used + cash) / Math.max(1e-9, credit) : 0;
    const daily = new Float64Array(365); for (let i = 0; i < 365; i++) daily[i] = di[i] + BSC[ctx.program] - de[i] * f;
    return { kw, nBatt, total, imp, exp, impCost, fixed, credit, used, cash, made, direct, daily, detail: D, sellPeak: !!opt.sellPeak };
  }
  function bestDispatch(load, sun, kw, n, cal, ctx, detail) {
    const a = simulate(load, sun, kw, n, cal, ctx, {}), b = n ? simulate(load, sun, kw, n, cal, ctx, { sellPeak: true }) : a;
    const w = b.total < a.total - 1 ? b : a;
    return detail ? simulate(load, sun, kw, n, cal, ctx, { sellPeak: w.sellPeak, detail: true }) : w;
  }
  // Battery with no panels: charge after midnight, use in the evening peak on the cheapest battery-eligible plan.
  function batteryOnly(load, cal, ctx) {
    let best = Infinity;
    for (const plan of ['E-ELEC', 'EV2-A']) {
      const pr = prices(plan, cal, ctx.program), cap = BATT.kwh * .9; let cost = 0;
      cal.forEach((d, i) => {
        const hrs = []; for (let h = 15; h < 24; h++) hrs.push([pr[i * 24 + h], load[i * 24 + h]]);
        const night = pr[i * 24 + 2]; let e = cap;
        for (let h = 0; h < 24; h++) cost += load[i * 24 + h] * pr[i * 24 + h];
        hrs.sort((a, b) => b[0] - a[0]);
        for (const [p, l] of hrs) { if (p * BATT.eff * BATT.eff <= night) break; const x = Math.min(l / BATT.eff, e); cost -= x * BATT.eff * p; cost += x / BATT.eff * night; e -= x; if (e <= 0) break; }
      });
      best = Math.min(best, cost + BSC[ctx.program] * 365);
    }
    return best;
  }

  /* ---------- Money ---------- */
  const DEFAULTS = {
    ppw: 2.8, battFirst: 15000, battNext: 10000, panel: 0, rateUp: 3, discount: 6, exportAfter: 50, years: 25, apr: 7.5, term: 20,
    prepaidCut: 20, leaseUp: 2.5, leaseFactor: .0067, propTax: 1.15, upkeep: 100, reroof: 0, plugin: 2400, year: 2027
  };
  const solarPrice = (kw, a) => 2500 + (a.ppw * 1000 - 2500 / 7) * kw;       // a.ppw is the price per watt at 7 kW
  const battPrice = (n, a) => n ? a.battFirst + (n - 1) * a.battNext : 0;
  const systemPrice = (kw, n, a) => solarPrice(kw, a) + battPrice(n, a) + a.panel;

  /* Year-by-year cash against the cheapest no-solar bill. r: base bill, s: simulated year, s0: same panels without the battery. */
  function cashflow(base, s, s0, price, pay, a, x = {}) {
    const g = 1 + (x.rateUp ?? a.rateUp) / 100, after = (x.exportAfter ?? a.exportAfter) / 100, sunF = x.sun ?? 1, N = Math.round(a.years);
    const battShare = s.nBatt ? Math.max(0, (s0.total - s.total) / Math.max(1, base - s.total)) : 0;
    const cost = price * (x.price ?? 1), battCost = battPrice(s.nBatt, a), flows = [];
    const owned = pay === 'cash' || pay === 'loan', lm = cost * a.leaseFactor * 12;
    const rm = a.apr / 1200, nper = a.term * 12, loanYr = pay === 'loan' ? 12 * cost * rm / (1 - (1 + rm) ** -nper) : 0;
    flows.push(pay === 'cash' ? -cost : pay === 'prepaid' ? -cost * (1 - (x.cut ?? a.prepaidCut) / 100) : 0);
    for (let t = 1; t <= N; t++) {
      const up = g ** (t - 1), locked = t <= 9 ? 1 : after * g ** (t - 10);
      const retail = (base - s.impCost - s.fixed) * up, ex = s.used * locked + s.cash * (t <= 9 ? 1 : .4);
      const age = t <= 15 ? t - 1 : t - 16;
      const fade = (1 - battShare) * .995 ** (t - 1) + battShare * (1 - .02 * age);
      let f = (retail + ex) * fade * sunF;
      // A prepaid lease is charged property tax and a second battery too, since contracts differ on who pays. Upkeep is the provider's.
      if (pay !== 'lease') { f -= (a.propTax / 100) * cost * 1.02 ** (t - 1); if (t === 15 && N > 17) f -= battCost * (x.replace ?? .6); }
      if (owned) { f -= a.upkeep * 1.025 ** (t - 1); if (t === 14 && !s.nBatt && N > 16) f -= 1000 + 150 * s.kw; }
      if (a.reroof && t === 8) f -= a.reroof;
      if (pay === 'loan' && t <= a.term) f -= loanYr;
      if (pay === 'lease') f -= lm * (1 + a.leaseUp / 100) ** (t - 1);
      if (t === N && N < 25 && owned) { f += cost * (1 - N / 25) * .5; if (pay === 'loan' && t < a.term) f -= loanYr / 12 * (1 - (1 + rm) ** -((a.term - t) * 12)) / rm; }
      flows.push(f);
    }
    return flows;
  }
  function score(flows, disc) {
    let npv = 0, cum = 0, payback = null; const run = [];
    flows.forEach((f, t) => { npv += f / (1 + disc / 100) ** t; const was = cum; cum += f; run.push(cum); if (payback === null && t && was < 0 && cum >= 0) payback = t - 1 + -was / f; });
    if (payback !== null && run.slice(Math.ceil(payback)).some(v => v < -1)) { let last = 0; run.forEach((v, t) => { if (v < 0) last = t; }); payback = last + 1 < run.length ? last + 1 : null; }
    return { npv, net: cum, payback, run };
  }
  function stress(base, s, s0, price, pay, a, n = 500) {
    const r = rng(42), nrm = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()), runs = [], npvs = [];
    for (let i = 0; i < n; i++) {
      const f = cashflow(base, s, s0, price, pay, a, { rateUp: Math.max(-1.5, Math.min(8, a.rateUp + nrm() * 1.7)), sun: 1 + nrm() * .06, exportAfter: Math.max(0, a.exportAfter + (r() - .5) * 80), price: 1 + nrm() * .05, replace: .35 + r() * .55, cut: Math.max(0, a.prepaidCut + (r() - .5) * 24) });
      const q = score(f, a.discount); runs.push(q.run); npvs.push(q.npv);
    }
    const band = p => runs[0].map((_, t) => { const c = runs.map(x => x[t]).sort((x, y) => x - y); return c[Math.floor(p * (n - 1))]; });
    const sorted = [...npvs].sort((x, y) => x - y);
    return { win: npvs.filter(v => v > 0).length / n, lo: band(.1), mid: band(.5), hi: band(.9), npv10: sorted[Math.floor(n * .1)], npv90: sorted[Math.floor(n * .9)] };
  }

  const PAY = { cash: 'Buy with cash', loan: 'Buy with a loan', prepaid: 'Prepaid lease or PPA', lease: 'Monthly lease or PPA' };
  /* The whole decision. home: {cal, load}, cfg: region, tilt, az, shade, roofKw, plan, program, territory, allElectric, hasTech, pays[], a{} */
  function decide(home, cfg) {
    const a = { ...DEFAULTS, ...cfg.a }, cal = home.cal, load = home.load;
    const ctx = { program: cfg.program, territory: cfg.territory, allElectric: cfg.allElectric, year: a.year };
    const kwh = load.reduce((x, y) => x + y, 0);
    const unit = solarUnit(cfg.region, cfg.tilt, cfg.az, cfg.shade), sun = onCalendar(unit, cal), perKw = sun.reduce((x, y) => x + y, 0);
    const current = plainBill(load, cfg.plan, cal, ctx);
    const plans = Object.keys(PLANS).filter(p => !PLANS[p].tech || cfg.hasTech || p === cfg.plan).map(p => ({ plan: p, ...plainBill(load, p, cal, ctx) })).sort((x, y) => x.total - y.total);
    const free = plans[0], base = free.total;
    const maxKw = Math.max(1, Math.min(cfg.roofKw, 1.5 * kwh / perKw)), sizes = [];
    for (let k = 3; k <= maxKw + .01; k += 1)   // few installers take jobs under 3 kW
      sizes.push(k);
    if (!sizes.length) sizes.push(3);
    const grid = [];
    for (const kw of sizes) { const s0 = bestDispatch(load, sun, kw, 0, cal, ctx); for (let n = 0; n <= 3; n++) grid.push({ kw, n, s: n ? bestDispatch(load, sun, kw, n, cal, ctx) : s0, s0 }); }
    const value = (g, pay, price) => { const p = price ?? systemPrice(g.kw, g.n, a); return { ...g, pay, price: p, flows: cashflow(base, g.s, g.s0, p, pay, a), ...score(cashflow(base, g.s, g.s0, p, pay, a), a.discount) }; };
    const top = (list) => list.reduce((x, y) => y.npv > x.npv ? y : x);
    const options = [];
    for (const pay of ['cash', 'loan', 'prepaid', 'lease']) {
      options.push({ id: 'solar-' + pay, kind: 'solar', label: 'Solar only', ...top(grid.filter(g => !g.n).map(g => value(g, pay))) });
      options.push({ id: 'both-' + pay, kind: 'both', label: 'Solar + battery', ...top(grid.filter(g => g.n).map(g => value(g, pay))) });
    }
    options.forEach(o => { o.allowed = cfg.pays.includes(o.pay); o.year1 = o.flows[1]; o.upfront = -o.flows[0]; });
    // Plug-in panels: 1.2 kW, legal without utility sign-off from January 1, 2027. Not paid for exports, so only self-use counts. Cut 25% for a patio or fence spot.
    let plugSave = 0, plugKwh = 0; { const pr = prices(free.plan, cal, cfg.program); for (let i = 0; i < 8760; i++) { const u = Math.min(sun[i] * 1.2 * .75, load[i]); plugKwh += u; plugSave += u * (pr[i] - (PLANS[free.plan].baseline ? .03 : 0)); } }
    const plugFlows = [-a.plugin]; for (let t = 1; t <= Math.min(20, a.years); t++) plugFlows.push(plugSave * (1 + a.rateUp / 100) ** (t - 1) * .993 ** (t - 1));
    options.push({ id: 'plugin', kind: 'plugin', label: 'Plug-in panels, 1.2 kW', pay: 'cash', kw: 1.2, n: 0, price: a.plugin, upfront: a.plugin, flows: plugFlows, year1: plugSave, allowed: true, ...score(plugFlows, a.discount) });
    const bo = base - batteryOnly(load, cal, ctx), boFlows = [-a.battFirst]; for (let t = 1; t <= Math.min(15, a.years); t++) boFlows.push(bo * (1 + a.rateUp / 100) ** (t - 1) * (1 - .02 * (t - 1)) - a.battFirst * a.propTax / 100);
    options.push({ id: 'battery', kind: 'battery', label: 'Battery only', pay: 'cash', kw: 0, n: 1, price: a.battFirst, upfront: a.battFirst, flows: boFlows, year1: boFlows[1], allowed: true, ...score(boFlows, a.discount) });

    const roof = options.filter(o => (o.kind === 'solar' || o.kind === 'both') && o.allowed), best = top(roof.length ? roof : options.filter(o => o.kind === 'solar' || o.kind === 'both'));
    const st = stress(base, best.s, best.s0, best.price, best.pay, a);
    // Price at which this exact system stops paying, paid in cash.
    const n1 = score(cashflow(base, best.s, best.s0, best.price, 'cash', a), a.discount).npv, n2 = score(cashflow(base, best.s, best.s0, best.price * .5, 'cash', a), a.discount).npv;
    const slope = (n1 - n2) / (best.price * .5), walkAway = Math.max(0, best.price - n1 / slope);
    // The same limit in the best option's own terms: upfront payment, or first monthly payment.
    const h = score(cashflow(base, best.s, best.s0, best.price * .5, best.pay, a), a.discount).npv, limit = Math.max(0, best.price - best.npv / ((best.npv - h) / (best.price * .5)));
    const limitPay = best.pay === 'prepaid' ? limit * (1 - a.prepaidCut / 100) : best.pay === 'lease' ? limit * a.leaseFactor : limit;
    const call = best.npv > 0 && st.win >= .75 ? 'yes' : best.npv > 0 && st.win >= .5 || st.win >= .4 ? 'maybe' : 'no';
    const year = bestDispatch(load, sun, best.kw, best.n, cal, ctx, true);
    return { a, ctx, kwh, perKw, sun, load, cal, current, plans, free, base, options, best, stress: st, walkAway, limit, limitPay, call, year, value: (kw, n, pay, price) => { const s0 = bestDispatch(load, sun, kw, 0, cal, ctx); return value({ kw, n, s: n ? bestDispatch(load, sun, kw, n, cal, ctx) : s0, s0 }, pay, price); } };
  }

  /* ---------- Quote check ---------- */
  function checkQuote(r, q) {
    const v = r.value(q.kw, q.n, 'cash', q.price), made = v.s.made, save = r.base - v.s.total, fair = systemPrice(q.kw, q.n, r.a), notes = [];
    const add = (level, title, text) => notes.push({ level, title, text }), $ = n => '$' + Math.round(n).toLocaleString('en-US');
    const over = q.price / fair - 1;
    if (over > .15) add('bad', 'Price is high', `${$(q.price)} is ${Math.round(over * 100)}% above the ${$(fair)} this size usually costs. Ask for a line-item price and two more bids.`);
    else if (over < -.2) add('warn', 'Price is unusually low', `It is ${Math.round(-over * 100)}% under the usual ${$(fair)}. Confirm that permits, roof work and the interconnection fee are included.`);
    else add('ok', 'Price is in the normal range', `The usual price for this size is about ${$(fair)}.`);
    if (q.credit) add('bad', 'It counts a tax credit you cannot claim', `The 30% homeowner credit ended for systems installed after December 31, 2025. Taking it out adds about ${$(q.price * .3)} to your real cost.`);
    if (q.made) { const d = q.made / made - 1; add(d > .12 ? 'bad' : d > .05 ? 'warn' : 'ok', d > .05 ? 'Production looks overstated' : 'Production is believable', `They say ${Math.round(q.made).toLocaleString('en-US')} kWh a year. The model gets ${Math.round(made).toLocaleString('en-US')} for your roof.`); }
    if (q.save) { const d = q.save / save - 1; add(d > .25 ? 'bad' : d > .1 ? 'warn' : 'ok', d > .1 ? 'First-year savings look overstated' : 'First-year savings are believable', `They say ${$(q.save)}. Your hourly use gives ${$(save)}. A gap this way usually means exports were valued at the full retail price.`.replace(d > .1 ? '' : ' A gap this way usually means exports were valued at the full retail price.', '')); }
    if (q.up) add(q.up > 5 ? 'bad' : q.up > 4 ? 'warn' : 'ok', q.up > 4 ? 'It assumes steep PG&E increases' : 'Rate growth assumption is reasonable', `They use ${q.up}% a year. The long-run average is near 3%.`);
    const sc = score(cashflow(r.base, v.s, v.s0, q.price, 'cash', r.a), r.a.discount);
    const lo = score(cashflow(r.base, v.s, v.s0, q.price * .5, 'cash', r.a), r.a.discount).npv, target = Math.max(0, q.price - sc.npv / ((sc.npv - lo) / (q.price * .5)));
    return { notes, made, save, fair, npv: sc.npv, net: sc.net, payback: sc.payback, target };
  }

  return { PLANS, REGIONS, BASELINE, SAMPLES, DEFAULTS, PAY, BATT, EXPORT, parseUsage, yearFromUsage, sampleYear, addPlans, decide, checkQuote, simulate, bestDispatch, plainBill, solarUnit, onCalendar, calendar, systemPrice, prices, exportPrice, isDst, iso };
})();
