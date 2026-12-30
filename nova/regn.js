// Alle beregninger. Ingen skærm og intet net her, så de kan testes: node --test portal/test/*.mjs
const DAY = 86400000;
/** Dagens dato i Costa Rica som ÅÅÅÅ-MM-DD. */
export const today = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
export const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00Z') - Date.parse(a + 'T00:00Z')) / DAY);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? null : +v);
const month = (day, add) => { const [y, m] = day.split('-').map(Number), n = y * 12 + m - 1 + add; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`; };

/** Kilometertal, der er aflæst: [{day, km}], ældste først. Et tal, der er lavere end et tidligere, er en slåfejl og springes over. */
export function readings(entries) {
  const all = entries.filter((e) => num(e.odometer) !== null).map((e) => ({ day: e.day, km: +e.odometer })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.km - b.km));
  const out = [];
  for (const r of all) if (!out.length || r.km >= out[out.length - 1].km) out.push(r);
  return out;
}

/** Kilometertallet lige nu: det sidst aflæste plus Novas ture fra dagene efter. [exact]: der er ikke kørt siden. */
export function odometer(entries, trips) {
  const r = readings(entries), last = r[r.length - 1];
  if (!last) return null;
  const since = trips.filter((t) => today(Date.parse(t.started_at)) > last.day).reduce((s, t) => s + (num(t.km) || 0), 0);
  return { km: last.km + since, day: last.day, exact: since === 0 };
}

/**
 * Forbruget fra fuld tank til fuld tank. Det, der er fyldt på undervejs, tæller med. En glemt tankning gør
 * strækningen umulig at regne på, så den springes over i stedet for at give et flot, men forkert tal.
 */
export function economy(entries) {
  const f = entries.filter((e) => e.kind === 'fuel').sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (num(a.odometer) ?? 0) - (num(b.odometer) ?? 0)));
  const legs = [];
  let from = null, litres = 0, cost = 0, ok = true;
  for (const e of f) {
    if (e.missed_before) ok = false;
    litres += +e.litres; if (num(e.cost) === null) cost = null; else if (cost !== null) cost += +e.cost;
    const km = num(e.odometer);
    if (!e.full_tank) continue;
    // Uden kilometertal kendes strækningen ikke endnu. Literne tælles med i den næste.
    if (km === null) { if (from === null) { litres = 0; cost = 0; ok = true; } continue; }
    if (from !== null && ok && km > from) legs.push({ id: e.id, day: e.day, km: km - from, litres, cost, kmPerL: (km - from) / litres, perKm: cost === null ? null : cost / (km - from) });
    from = km; litres = 0; cost = 0; ok = true;
  }
  const sum = (k, l = legs) => l.reduce((s, x) => s + x[k], 0), paid = legs.filter((l) => l.cost !== null);
  return { legs, kmPerL: legs.length ? sum('km') / sum('litres') : null, perKm: paid.length ? sum('cost', paid) / sum('km', paid) : null };
}

/** Udgifterne måned for måned. En udgift, der dækker flere måneder (fx marchamo), deles ligeligt mellem dem. */
export function months(entries, now = today(), n = 12) {
  const keys = Array.from({ length: n }, (_, i) => month(now, i - n + 1));
  const at = new Map(keys.map((k) => [k, { month: k, fuel: 0, care: 0, fee: 0 }]));
  for (const e of entries) {
    const c = num(e.cost); if (!c) continue;
    const parts = Math.max(1, e.spread_months || 1), start = (parts > 1 && e.spread_from) || e.day;
    for (let i = 0; i < parts; i++) { const m = at.get(month(start, i)); if (m) m[e.kind === 'fuel' ? 'fuel' : e.kind === 'fee' ? 'fee' : 'care'] += c / parts; }
  }
  return [...at.values()].map((m) => ({ ...m, total: m.fuel + m.care + m.fee }));
}

/** Betalt i alt i et kalenderår, efter den dag der blev betalt. */
export const paidIn = (entries, year) => entries.filter((e) => e.day.startsWith(String(year))).reduce((s, e) => s + (num(e.cost) || 0), 0);

/** Påmindelser: den nyeste post om hvert emne bestemmer, hvornår det er tid igen. Den, der haster mest, står først. */
export function reminders(entries, km, now = today()) {
  const latest = new Map();
  for (const e of [...entries].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.created_at || '') < (b.created_at || '') ? -1 : 1))) {
    if (e.kind === 'fuel' || e.kind === 'odometer') continue;
    latest.set(!e.topic || e.topic === 'andet' ? 'andet:' + (e.title || '').trim().toLowerCase() : e.topic, e);
  }
  const out = [];
  for (const e of latest.values()) {
    const nk = num(e.next_km), kmLeft = nk !== null && km !== null && km !== undefined ? nk - km : null, daysLeft = e.next_day ? dayDiff(now, e.next_day) : null;
    if (nk === null && daysLeft === null) continue;
    const used = [];
    if (kmLeft !== null && num(e.odometer) !== null && nk > +e.odometer) used.push((km - e.odometer) / (nk - e.odometer));
    if (daysLeft !== null) { const all = dayDiff(e.day, e.next_day); if (all > 0) used.push((all - daysLeft) / all); }
    const over = (kmLeft !== null && kmLeft <= 0) || (daysLeft !== null && daysLeft < 0), soon = (kmLeft !== null && kmLeft <= 1000) || (daysLeft !== null && daysLeft <= 60);
    out.push({ entry: e, kmLeft, daysLeft, used: used.length ? Math.max(0, Math.min(1, Math.max(...used))) : 0, state: over ? 'over' : soon ? 'soon' : 'ok' });
  }
  const rank = { over: 0, soon: 1, ok: 2 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || b.used - a.used);
}

/** Hvad bilen reelt koster pr. kilometer: alle udgifter, fordelt over tiden, delt med det, der er kørt imellem første og sidste aflæsning. */
export function allIn(entries) {
  const r = readings(entries); if (r.length < 2) return null;
  const a = r[0], b = r[r.length - 1], km = b.km - a.km, days = dayDiff(a.day, b.day);
  if (km < 500 || days < 30) return null;                       // for lidt til et ærligt tal
  let sum = 0;
  for (const e of entries) {
    const c = num(e.cost); if (!c) continue;
    const parts = Math.max(1, e.spread_months || 1);
    if (parts === 1) { if (e.day > a.day && e.day <= b.day) sum += c; continue; }
    const s = e.spread_from || e.day, end = month(s, parts) + '-01', len = dayDiff(s, end);
    const lap = dayDiff(s > a.day ? s : a.day, end < b.day ? end : b.day);
    if (len > 0 && lap > 0) sum += (c * lap) / len;
  }
  return { perKm: sum / km, km, days };
}

/** Navnet på den nærmeste by eller null. [spots]: [navn, bredde, længde, art]. */
export function near(spots, lat, lon, maxKm = 4) {
  let best = null, d = maxKm;
  for (const [n, a, o] of spots) { const k = Math.hypot((a - lat) * 110.6, (o - lon) * 111.32 * Math.cos((lat * Math.PI) / 180)); if (k < d) { d = k; best = n; } }
  return best;
}
export function tripTitle(t, spots = []) {
  const r = t.route || [], a = t.from_name || (r.length ? near(spots, ...r[0]) : null), b = t.to_name || (r.length ? near(spots, ...r[r.length - 1]) : null);
  if (a && b) return a === b ? `Rundt om ${a}` : `${a} til ${b}`;
  return b ? `Til ${b}` : a ? `Fra ${a}` : 'Tur';
}
