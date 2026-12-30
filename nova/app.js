import { store } from './lager.js';
import * as R from './regn.js';

// ---- Småting ----
const $ = (s, r = document) => r.querySelector(s), app = $('#app');
/** Laver et element. Tekst sættes altid som tekst og aldrig som HTML, så det, bilen eller du skriver, ikke kan blive til kode. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false)); if (props && props.value !== undefined && tag === 'select') e.value = props.value;
  return e;
}
const s = (tag, props = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...kids); return e; };
const n = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(+v) ? '–' : (+v).toLocaleString('da-DK', { minimumFractionDigits: d, maximumFractionDigits: d }));
const kr = (v) => (v === null || v === undefined ? '–' : '₡ ' + n(v));
const date = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d + 'T12:00Z').toLocaleDateString('da-DK', { timeZone: 'UTC', ...o });
const when = (iso) => new Date(iso).toLocaleString('da-DK', { timeZone: 'America/Costa_Rica', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const span = (t) => { const m = Math.round((Date.parse(t.ended_at) - Date.parse(t.started_at)) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} t ${m % 60} min`; };
/** Læser et tal, som det skrives på dansk: 43.000 og 41,5. */
const read = (v) => { let t = String(v ?? '').replace(/[\s₡]/g, ''); if (!t) return null; if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); const x = Number(t); return Number.isFinite(x) ? x : NaN; };
const show = (v) => (v === null || v === undefined ? '' : (+v).toLocaleString('da-DK', { maximumFractionDigits: 2 }));
function toast(t) { $('#toast')?.remove(); const e = h('div', { id: 'toast', role: 'status' }, t); (($('dialog[open]')) || document.body).append(e); setTimeout(() => e.remove(), 3600); }
const why = (e) => {
  const m = String(e?.message || e);
  if (m === 'ikke-ejer') return 'Brugeren er ikke bilens ejer. Kør 2-ejer-og-historik.sql i Supabase.';
  if (/invalid login/i.test(m)) return 'Forkert mail eller kodeord.';
  if (/fetch|network/i.test(m)) return 'Ingen forbindelse. Tjek nettet. Har portalen ikke været brugt længe, kan databasen være sat på pause i Supabase.';
  if (e?.name === 'NotAllowedError' || /not ?allowed|abort|cancel/i.test(m)) return 'Fingeraftrykket blev ikke bekræftet.';
  return 'Det gik ikke: ' + m;
};

const TOPICS = { olie: 'Olie', bremser: 'Bremser', 'dæk': 'Dæk', batteri: 'Batteri', filtre: 'Filtre', 'tændrør': 'Tændrør', 'væsker': 'Væsker', syn: 'Syn', marchamo: 'Marchamo', forsikring: 'Forsikring', andet: 'Andet' };
const KINDS = { service: 'Værksted', part: 'Reservedel', fee: 'Fast udgift', other: 'Andet' };
let D = null, spots = [];
const km = () => R.odometer(D.entries, D.trips);

// ---- Ramme ----
const ICON = { overblik: 'M3 13l2-5q.6-2 3-2h8q2.4 0 3 2l2 5v5H3zM7 18v2M17 18v2M6 14h2M16 14h2', ture: 'M6 20c6 0 0-8 6-8s0-8 6-8M6 20h.01M18 4h.01', benzin: 'M5 20V5q0-1 1-1h7q1 0 1 1v15M4 20h11M7 8h5M14 11h2q1 0 1 1v4a1.5 1.5 0 003 0V9l-3-3', servicebog: 'M14.5 6.5a4 4 0 00-5 5L4 17l3 3 5.500-5.500a4 4 0 005-5L15 12l-3-3z' };
const PAGES = { overblik: ['Overblik', overview], ture: ['Ture', trips], benzin: ['Benzin', fuel], servicebog: ['Servicebog', book] };
const here = () => { const p = location.hash.slice(1); return PAGES[p] ? p : 'overblik'; };
function draw(keep) {
  const p = here(), y = keep ? scrollY : 0;
  const nav = h('nav', { 'aria-label': 'Sider' }, Object.entries(PAGES).map(([k, [t]]) => { const a = h('a', { href: '#' + k, 'aria-current': k === p && 'page' }, t), g = s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); g.append(s('path', { d: ICON[k] })); a.prepend(g); return a; }));
  const main = h('main', {}, PAGES[p][1]());
  document.title = PAGES[p][0] + ' · Nova';
  app.replaceChildren(h('header', {}, h('img', { src: 'nova.svg', alt: '' }), h('b', {}, 'Nova'), nav, store.demo && h('span', { class: 'tag' }, 'Eksempler'), h('button', { class: 'bare', style: store.demo ? '' : 'margin-left:auto', onclick: settings }, 'Indstillinger')), main);
  scrollTo(0, y); after.splice(0).forEach((f) => f());
}
const after = [];
async function reload() { D = await store.load(); draw(true); }
addEventListener('hashchange', () => { if (D && !$('dialog[open]')) draw(); });

// ---- Overblik ----
function carBox(...text) {
  const box = h('div', { class: 'hero' }, h('img', { src: 'bil.webp', alt: 'Den bronzefarvede Qashqai' }), h('div', {}, h('div', { class: 'stack', style: 'gap:4px' }, text), h('button', { onclick: (e) => { box.querySelector('img').replaceWith(h('iframe', { src: 'bil/index.html?kort=2d', title: 'Bilen i 3D' })); e.target.remove(); } }, 'Drej bilen')));
  return box;
}
function overview() {
  const o = km(), eco = R.economy(D.entries), rem = R.reminders(D.entries, o?.km), all = R.allIn(D.entries), m = R.months(D.entries), last = D.trips[0], rep = D.reports[0], now = m[m.length - 1];
  return [
    carBox(h('span', { class: 'muted' }, o ? (o.exact ? `Aflæst ${date(o.day)}` : 'Cirka, med Novas ture') : 'Kilometertal'), h('span', { class: 'big' }, n(o?.km), h('small', {}, 'km'))),
    h('div', { class: 'row' }, h('button', { class: 'go', onclick: () => fuelForm() }, 'Ny tankning'), h('button', { onclick: () => entryForm() }, 'Ny post'), h('button', { onclick: odoForm }, 'Ret kilometertal')),
    h('div', { class: 'facts' },
      fact('Forbrug', eco.kmPerL === null ? '–' : n(eco.kmPerL, 1), 'km/l', eco.kmPerL === null ? 'Kommer efter to fulde tanke' : `Snit af ${eco.legs.length} tanke`),
      fact('Benzin', eco.perKm === null ? '–' : '₡ ' + n(eco.perKm, 1), 'pr. km', eco.legs.length ? `Sidst ${eco.legs.at(-1).perKm === null ? '–' : '₡ ' + n(eco.legs.at(-1).perKm, 1)}` : 'Kommer efter to fulde tanke'),
      fact('Alt i alt', all ? '₡ ' + n(all.perKm, 1) : '–', 'pr. km', all ? `Over ${n(all.km)} km` : 'Kommer efter 30 dage og 500 km'),
      fact('Denne måned', kr(now.total), '', 'Faste udgifter er fordelt')),
    h('div', { class: 'grid g2' },
      h('section', { class: 'panel stack' }, h('h2', {}, 'Husk'), rem.length ? h('div', {}, rem.map(remindRow)) : h('p', { class: 'muted' }, 'Der er ingen påmindelser endnu. Skriv "næste gang" på en post i servicebogen.')),
      h('div', { class: 'stack', style: 'gap:16px' },
        rep && h('section', { class: 'panel stack' }, h('div', { class: 'row between' }, h('h2', {}, rep.title), h('span', { class: 'muted small' }, date(rep.day))), rep.body.split(/\n+/).map((t) => h('p', {}, t))),
        h('section', { class: 'panel stack' }, h('h2', {}, 'Seneste tur'), last ? h('a', { href: '#ture', class: 'stack', style: 'color:inherit;text-decoration:none' }, h('div', {}, h('h3', {}, R.tripTitle(last, spots)), h('span', { class: 'muted small' }, when(last.started_at))), tripNums(last)) : h('p', { class: 'muted' }, 'Når Nova er koblet til, kommer turene her af sig selv.')))),
    h('section', { class: 'panel stack' }, h('h2', {}, 'Udgifter pr. måned'), bars(m), h('div', { class: 'key' }, [['Benzin', 'red'], ['Værksted og dele', 'amber'], ['Faste udgifter', 'muted']].map(([t, c]) => h('span', {}, h('i', { style: `background:var(--${c})` }), t)))),
  ];
}
const fact = (t, v, u, sub) => h('div', {}, h('span', { class: 'muted small' }, t), h('span', { class: 'big', style: 'font-size:clamp(23px,6.4vw,34px)' }, v, u && h('small', {}, u)), h('span', { class: 'muted small' }, sub));
function remindRow(r) {
  const e = r.entry, left = [r.kmLeft !== null && (r.kmLeft > 0 ? `${n(r.kmLeft)} km tilbage` : `${n(-r.kmLeft)} km over`), r.daysLeft !== null && (r.daysLeft >= 0 ? (r.daysLeft > 90 ? date(e.next_day) : r.daysLeft === 0 ? 'i dag' : `${r.daysLeft} dage tilbage`) : `${-r.daysLeft} dage over`)].filter(Boolean).join(' · ');
  return h('div', { class: 'remind ' + r.state }, h('div', { class: 'row between' }, h('b', {}, e.topic && e.topic !== 'andet' ? TOPICS[e.topic] || e.topic : e.title), h('span', { class: r.state === 'over' ? 'red' : r.state === 'soon' ? 'amber' : 'muted' }, left)), h('div', { class: 'bar' }, h('i', { style: `width:${Math.max(2, r.used * 100)}%` })));
}

// ---- Diagrammer ----
function chart(paint, label) { const g = s('svg', { class: 'chart', role: 'img', 'aria-label': label }); after.push(() => { const go = () => { g.replaceChildren(); paint(g, g.clientWidth || 320, 170); }; go(); new ResizeObserver(go).observe(g.parentElement); }); return g; }
const word = (x, y, t, a = 'middle', c = '') => { const e = s('text', { x, y, 'text-anchor': a, class: c }); e.textContent = t; return e; };
const short = (v) => (v >= 1e6 ? n(v / 1e6, 1) + ' mio.' : v >= 1000 ? n(v / 1000) + '.000' : n(v));
function bars(m) {
  const max = Math.max(...m.map((x) => x.total));
  if (!max) return h('p', { class: 'muted' }, 'Udgifterne kommer her, når du har skrevet den første.');
  return chart((g, w, H) => {
    const step = w / m.length, bw = Math.min(46, step * 0.66), top = 24, base = H - 24, k = (base - top) / max, big = m.reduce((a, x, i) => (x.total > m[a].total ? i : a), 0);
    m.forEach((x, i) => {
      const cx = step * (i + 0.5); let y = base;
      for (const [f, c] of [['fee', 'muted'], ['care', 'amber'], ['fuel', 'red']]) { const hh = x[f] * k; if (hh > 0) { y -= hh; g.append(s('rect', { x: cx - bw / 2, y, width: bw, height: Math.max(1, hh - 1), fill: `var(--${c})` })); } }
      if (w > 520 || i % 2 === (m.length - 1) % 2) g.append(word(cx, H - 5, new Date(x.month + '-15T12:00Z').toLocaleDateString('da-DK', { month: 'short', timeZone: 'UTC' }).replace('.', '')));
      if (i === big || (w > 520 && i === m.length - 1 && big !== i)) g.append(word(Math.min(w - 26, Math.max(26, cx)), y - 7, short(Math.round(x.total / 1000) * 1000), 'middle', 'v'));
    });
  }, 'Udgifter de seneste 12 måneder. Højest: ' + kr(max));
}
function line(legs) {
  return chart((g, w, H) => {
    const v = legs.map((l) => l.kmPerL), lo = Math.floor(Math.min(...v) - 0.6), hi = Math.ceil(Math.max(...v) + 0.4), x = (i) => 34 + ((w - 60) * (legs.length === 1 ? 0.5 : i / (legs.length - 1))), y = (a) => H - 28 - ((a - lo) / (hi - lo)) * (H - 52);
    const jump = Math.max(1, Math.ceil((hi - lo) / 4));
    for (let a = lo; a <= hi; a += jump) g.append(s('line', { x1: 30, x2: w, y1: y(a), y2: y(a), stroke: 'var(--line)' }), word(22, y(a) + 4, String(a), 'end'));
    g.append(s('polyline', { points: v.map((a, i) => `${x(i)},${y(a)}`).join(' '), fill: 'none', stroke: 'var(--red)', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
    v.forEach((a, i) => g.append(s('circle', { cx: x(i), cy: y(a), r: i === v.length - 1 ? 6 : 4, fill: i === v.length - 1 ? '#fff' : 'var(--red)' })));
    const e = v.length - 1; g.append(word(Math.min(w - 16, x(e)), y(v[e]) - 13, n(v[e], 1), 'middle', 'v'), word(34, H - 5, date(legs[0].day, { day: 'numeric', month: 'short' }), 'start')); if (e) g.append(word(w - 4, H - 5, date(legs[e].day, { day: 'numeric', month: 'short' }), 'end'));
  }, `Forbrug i km/l fra tank til tank. Senest ${n(legs.at(-1).kmPerL, 1)}`);
}

// ---- Ture ----
let picked = null;
const tripNums = (t) => h('div', { class: 'nums' }, [['Afstand', n(t.km, 1) + ' km'], ['Tid', span(t)], ['Topfart', t.max_kmh ? n(t.max_kmh) + ' km/t' : null], ['Motor, højst', t.max_coolant ? n(t.max_coolant) + ' °C' : null], ['Omdr., højst', t.max_rpm ? n(t.max_rpm) : null], ['Startspænding', t.start_volt ? n(t.start_volt, 1) + ' V' : null]].filter((x) => x[1]).map(([a, b]) => h('div', {}, h('span', { class: 'muted small' }, a), h('b', {}, b))));
function trips() {
  const T = D.trips, routed = T.filter((t) => t.route.length > 1);
  if (!T.length) return [h('h1', {}, 'Ture'), h('section', { class: 'panel stack' }, h('p', {}, 'Turene kommer af sig selv, når Nova er koblet til portalen.'), h('div', { class: 'row' }, h('button', { class: 'go', onclick: settings }, 'Kobl Nova til')))];
  const note = h('p', {}, 'Henter landskabet …'), frame = h('iframe', { src: 'landskab/index.html', title: 'Turene på et kort over Costa Rica' }), detail = h('div', { class: 'stack' }), list = h('div', { class: 'list' });
  const flat = (t) => t.route.flat(), send = (f) => { try { f(frame.contentWindow.novaDiary); } catch { /* landskabet er ikke klar endnu */ } };
  function choose(t, scroll) {
    picked = t?.id ?? null; send((d) => d.select(t && t.route.length > 1 ? flat(t) : null));
    list.querySelectorAll('.item').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === String(picked))));
    detail.replaceChildren(...(t ? [h('section', { class: 'panel stack' }, h('div', { class: 'row between' }, h('h2', {}, R.tripTitle(t, spots)), h('button', { class: 'bare', onclick: () => choose(null) }, 'Vis alle')), h('span', { class: 'muted small' }, when(t.started_at)), tripNums(t), t.places?.length ? h('p', { class: 'small' }, 'Forbi: ' + t.places.join(', ')) : null, t.summary ? h('p', {}, t.summary) : null,
      h('details', {}, h('summary', {}, 'Slet turen'), h('p', { class: 'muted small' }, 'Den slettes kun her. På tabletten bliver den i Novas dagbog.'), h('button', { onclick: () => run(async () => { await store.dropTrip(t.id); picked = null; await reload(); toast('Turen er slettet'); }) }, 'Slet nu')))] : []));
    if (scroll) scrollTo({ top: 0, behavior: 'smooth' });
  }
  const onMsg = (e) => {
    if (!frame.isConnected) return removeEventListener('message', onMsg);
    if (e.source !== frame.contentWindow) return;
    if (e.data?.nova === 'broken') note.textContent = 'Telefonen kan ikke vise landskabet. Turene står herunder.';
    if (e.data?.nova === 'ready') { note.remove(); send((d) => d.trips(routed.map(flat).reverse(), spots)); const t = T.find((x) => x.id === picked); if (t) choose(t); }
  };
  addEventListener('message', onMsg);
  let shown = 0; const more = h('button', { onclick: () => add() }, 'Vis flere');
  function add() { T.slice(shown, shown + 40).forEach((t) => list.append(h('button', { class: 'item', 'data-id': t.id, 'aria-pressed': 'false', onclick: () => choose(t, true) }, h('b', {}, R.tripTitle(t, spots)), h('span', { class: 'n' }, n(t.km, 1) + ' km'), h('span', { class: 'muted small' }, when(t.started_at)), h('span', { class: 'muted small', style: 'text-align:right' }, span(t))))); shown += 40; more.hidden = shown >= T.length; }
  add();
  const t = T.find((x) => x.id === picked); if (t) choose(t);
  return [h('div', { class: 'grid trips' }, h('div', { class: 'land' }, frame, note), h('div', { class: 'stack' }, h('div', { class: 'row between' }, h('h1', {}, 'Ture'), h('span', { class: 'muted' }, `${n(T.length)} ture · ${n(T.reduce((a, x) => a + (+x.km || 0), 0))} km`)), detail, list, more))];
}

// ---- Benzin ----
const newest = (a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : (b.odometer || 0) - (a.odometer || 0));
function fuel() {
  const eco = R.economy(D.entries), f = D.entries.filter((e) => e.kind === 'fuel').sort(newest), leg = new Map(eco.legs.map((l) => [l.id, l])), litres = f.reduce((a, e) => a + +e.litres, 0), priced = f.filter((e) => e.cost), last = priced[0];
  return [h('div', { class: 'row between' }, h('h1', {}, 'Benzin'), h('button', { class: 'go', onclick: () => fuelForm() }, 'Ny tankning')),
    h('div', { class: 'facts' }, fact('Forbrug', n(eco.kmPerL, 1), 'km/l', eco.legs.length ? 'Gennemsnit' : 'Kommer efter to fulde tanke'), fact('Pris', eco.perKm === null ? '–' : '₡ ' + n(eco.perKm, 1), 'pr. km', 'Kun benzin'), fact('Literpris', last ? '₡ ' + n(last.cost / last.litres) : '–', '', last ? date(last.day) : ''), fact('Tanket i alt', n(litres), 'liter', `${f.length} tankninger`)),
    eco.legs.length ? h('section', { class: 'panel stack' }, h('h2', {}, 'Kilometer pr. liter, fra tank til tank'), line(eco.legs)) : null,
    h('section', { class: 'panel' }, f.length ? h('div', { class: 'list' }, f.map((e) => { const l = leg.get(e.id); return h('button', { class: 'item', onclick: () => fuelForm(e) }, h('b', {}, `${n(e.litres, 1)} liter`, !e.full_tank && ' (ikke fuld tank)'), h('span', { class: 'n' }, l ? n(l.kmPerL, 1) + ' km/l' : ''), h('span', { class: 'muted small' }, [date(e.day), e.place, e.odometer && n(e.odometer) + ' km'].filter(Boolean).join(' · ')), h('span', { class: 'muted small', style: 'text-align:right' }, e.cost ? kr(e.cost) : '')); }))
      : h('p', { class: 'muted' }, 'Fyld tanken helt op, og skriv liter, pris og kilometertal. Efter den næste fulde tank kommer det første tal for km/l.'))];
}

// ---- Servicebog ----
function book() {
  const list = D.entries.filter((e) => e.kind !== 'fuel').sort(newest), years = [...new Set(list.map((e) => e.day.slice(0, 4)))], rem = R.reminders(D.entries, km()?.km);
  return [h('div', { class: 'row between' }, h('h1', {}, 'Servicebog'), h('button', { class: 'go', onclick: () => entryForm() }, 'Ny post')),
    rem.length ? h('section', { class: 'panel stack' }, h('h2', {}, 'Næste gang'), h('div', {}, rem.map(remindRow))) : null,
    list.length ? years.map((y) => h('section', { class: 'panel' }, h('div', { class: 'row between' }, h('h2', {}, y), h('span', { class: 'muted small' }, 'Betalt, uden benzin: ' + kr(R.paidIn(list, y)))), h('div', { class: 'list' }, list.filter((e) => e.day.startsWith(y)).map((e) => h('button', { class: 'item', onclick: () => (e.kind === 'odometer' ? odoForm(e) : entryForm(e)) }, h('b', {}, e.title || 'Kilometertal'), h('span', { class: 'n' }, e.cost ? kr(e.cost) : ''), h('span', { class: 'muted small' }, [date(e.day), e.place, e.odometer && n(e.odometer) + ' km', e.receipt && 'kvittering'].filter(Boolean).join(' · ')), h('span', {}), e.note ? h('span', { class: 'small', style: 'grid-column:1/-1' }, e.note) : null)))))
      : h('section', { class: 'panel' }, h('p', { class: 'muted' }, 'Her samles værksted, reservedele og faste udgifter.'))];
}

// ---- Vinduer og felter ----
function open(title, build) {
  const d = h('dialog', { 'aria-label': title }), close = () => d.close();
  d.append(h('form', { onsubmit: (e) => e.preventDefault() }, h('div', { class: 'row between' }, h('h2', {}, title), h('button', { type: 'button', class: 'bare', onclick: close }, 'Luk')), build(close)));
  d.addEventListener('close', () => { d.remove(); if (D && document.title.split(' · ')[0] !== PAGES[here()][0]) draw(); }); document.body.append(d); d.showModal(); return d;
}
let busy = false;
async function run(f, btn) { if (busy) return; busy = true; if (btn) btn.disabled = true; try { return await f(); } catch (e) { console.error(e); toast(why(e)); } finally { busy = false; if (btn) btn.disabled = false; } }
const field = (t, el) => h('label', {}, t, el);
const text = (v, more) => h('input', { type: 'text', value: v ?? '', autocomplete: 'off', ...more }), amount = (v, more) => text(show(v), { inputmode: 'decimal', ...more });
const day = (v) => h('input', { type: 'date', value: v ?? '' }), check = (t, on) => { const i = h('input', { type: 'checkbox' }); i.checked = on; return [h('label', { class: 'check' }, i, t), i]; };
/** Læser talfelterne. Et felt, der ikke kan læses, bliver markeret, i stedet for at gemme noget forkert. */
function numbers(o) { const r = {}; for (const [k, [i, name, need, max]] of Object.entries(o)) { const v = read(i.value); if (Number.isNaN(v) || (v !== null && (v < 0 || v > max)) || (need && !v)) { i.focus(); toast(`Tjek feltet "${name}"`); return null; } r[k] = v; } return r; }
/** Et kilometertal, der ikke passer med de andre, er næsten altid en slåfejl. */
function kmOdd(v, d, id) { if (v === null) return null; const r = R.readings(D.entries.filter((e) => e.id !== id)), before = r.filter((x) => x.day < d).at(-1), aft = r.find((x) => x.day > d); if (before && v < before.km) return `Den ${date(before.day)} stod der ${n(before.km)} km. Er ${n(v)} rigtigt?`; if (aft && v > aft.km) return `Den ${date(aft.day)} stod der ${n(aft.km)} km. Er ${n(v)} rigtigt?`; if (before && v - before.km > 5000 && R.dayDiff(before.day, d) < 30) return `Det er ${n(v - before.km)} km mere end sidst. Er ${n(v)} rigtigt?`; return null; }
function buttons(e, save, close) {
  let sure = false; const ask = h('p', { class: 'amber', hidden: true }), b = h('button', { class: 'go', type: 'submit' }, 'Gem');
  b.addEventListener('click', () => run(async () => {
    const row = await save(); if (!row) return;
    const odd = kmOdd(row.odometer ?? null, row.day, e?.id); if (odd && !sure) { sure = true; ask.textContent = odd; ask.hidden = false; b.textContent = 'Ja, gem'; return; }
    await row.go?.(); delete row.go; await store.save({ ...(e?.id ? { id: e.id } : {}), ...row }); close(); await reload(); toast('Gemt');
  }, b));
  const del = e?.id && h('details', {}, h('summary', {}, 'Slet'), h('button', { type: 'button', onclick: (x) => run(async () => { await store.drop(e); close(); await reload(); toast('Slettet'); }, x.target) }, 'Slet for altid'));
  return [ask, h('div', { class: 'row' }, b), del];
}
const base = { topic: 'andet', title: '', place: null, note: null, cost: null, odometer: null, litres: null, full_tank: true, missed_before: false, next_km: null, next_day: null, spread_months: 1, spread_from: null, receipt: null };
const pastDay = (i) => { if (!i.value) { i.focus(); toast('Vælg en dato'); return false; } if (i.value > R.today()) { i.focus(); toast('Datoen er i fremtiden'); return false; } return true; };

function fuelForm(e) {
  open(e ? 'Ret tankning' : 'Ny tankning', (close) => {
    const o = km(), d = day(e?.day || R.today()), l = amount(e?.litres), c = amount(e?.cost), k = amount(e?.odometer, { placeholder: o ? 'Sidst: ' + n(o.km) : '' }), p = text(e?.place, { maxlength: 120 }), [fl, f] = check('Tanken blev fyldt helt op', e?.full_tank ?? true), [ml, m] = check('Jeg glemte at skrive en tankning før denne', e?.missed_before ?? false);
    return [h('div', { class: 'two' }, field('Liter', l), field('Pris i alt, colones', c)), h('div', { class: 'two' }, field('Kilometertal', k), field('Dato', d)), field('Tankstation', p), fl, ml,
      buttons(e, async () => { const v = numbers({ litres: [l, 'Liter', true, 199], cost: [c, 'Pris', false, 1e7], odometer: [k, 'Kilometertal', false, 1999999] }); if (!v || !pastDay(d)) return null; return { ...base, kind: 'fuel', title: 'Tankning', day: d.value, place: p.value.trim() || null, full_tank: f.checked, missed_before: m.checked, ...v }; }, close)];
  });
}
function odoForm(e) {
  e = e?.id ? e : null;
  open('Kilometertal', (close) => {
    const k = amount(e?.odometer), d = day(e?.day || R.today());
    return [h('p', { class: 'muted' }, 'Skriv tallet fra instrumentbrættet. Nova lægger selv de næste ture til.'), h('div', { class: 'two' }, field('Kilometertal', k), field('Dato', d)), buttons(e, async () => { const v = numbers({ odometer: [k, 'Kilometertal', true, 1999999] }); return v && pastDay(d) ? { ...base, kind: 'odometer', title: 'Aflæst på instrumentbrættet', day: d.value, ...v } : null; }, close)];
  });
}
/** Gør et foto fra telefonen mindre, så det er hurtigt at sende og stadig kan læses. */
async function shrink(file) {
  if (file.type === 'application/pdf') { if (file.size > 8e6) throw new Error('filen er over 8 MB'); return file; }
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1800 / Math.max(b.width, b.height)), c = h('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('billedet kan ikke læses'))), 'image/jpeg', 0.82));
}
function entryForm(e) {
  open(e ? 'Ret post' : 'Ny post', (close) => {
    let kind = e?.kind || 'service'; const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Type' }, Object.entries(KINDS).map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === kind), onclick: (x) => { kind = k; seg.childNodes.forEach((b) => b.setAttribute('aria-pressed', String(b === x.target))); if (k === 'fee' && !more.open) more.open = true; } }, t)));
    const top = h('select', { value: e?.topic || 'andet' }, Object.entries(TOPICS).map(([k, t]) => h('option', { value: k }, t))); top.value = e?.topic || 'andet';
    const t = text(e?.title, { maxlength: 120, placeholder: 'Fx olieskift og filter' }), d = day(e?.day || R.today()), c = amount(e?.cost), k = amount(e?.odometer), p = text(e?.place, { maxlength: 120 }), nk = amount(e?.next_km), nd = day(e?.next_day), sm = amount(e?.spread_months ?? 1), sf = day(e?.spread_from), note = h('textarea', { maxlength: 2000 }); note.value = e?.note || '';
    const file = h('input', { type: 'file', accept: 'image/*,application/pdf' }), see = e?.receipt && h('button', { type: 'button', onclick: (x) => run(async () => { const u = await store.receipt(e.receipt); if (/\.pdf/i.test(u)) return x.target.replaceWith(h('a', { href: u, target: '_blank', rel: 'noopener' }, 'Åbn kvitteringen')); x.target.replaceWith(h('img', { src: u, alt: 'Kvittering', style: 'max-width:100%' })); }) }, 'Vis kvittering');
    const more = h('details', { open: !!(e && (e.spread_months > 1)) }, h('summary', {}, 'Fordel udgiften over flere måneder'), h('div', { class: 'two' }, field('Antal måneder', sm), field('Fra', sf)));
    return [seg, h('div', { class: 'two' }, field('Emne', top), field('Dato', d)), field('Hvad', t), h('div', { class: 'two' }, field('Pris, colones', c), field('Kilometertal', k)), field('Værksted eller butik', p), h('div', { class: 'two' }, field('Næste gang ved km', nk), field('Næste gang, dato', nd)), more, field('Note', note), see, field(e?.receipt ? 'Ny kvittering' : 'Kvittering, billede eller PDF', file),
      buttons(e, async () => {
        const v = numbers({ cost: [c, 'Pris', false, 1e9], odometer: [k, 'Kilometertal', false, 1999999], next_km: [nk, 'Næste gang ved km', false, 1999999], spread_months: [sm, 'Antal måneder', false, 60] }); if (!v || !pastDay(d)) return null;
        if (!t.value.trim()) { t.focus(); toast('Skriv, hvad det var'); return null; }
        if (v.next_km && v.odometer && v.next_km <= v.odometer) { nk.focus(); toast('"Næste gang" skal være højere end kilometertallet'); return null; }
        const row = { ...base, kind, topic: top.value, title: t.value.trim(), day: d.value, place: p.value.trim() || null, note: note.value.trim() || null, next_day: nd.value || null, spread_from: sf.value || null, receipt: e?.receipt || null, ...v, next_km: v.next_km || null, spread_months: Math.max(1, Math.round(v.spread_months || 1)) };
        if (file.files[0]) row.go = async () => { row.receipt = await store.upload(await shrink(file.files[0])); if (e?.receipt) await store.unload(e.receipt); };
        return row;
      }, close)];
  });
}

// ---- Indstillinger ----
function settings() {
  open('Indstillinger', (close) => {
    const prints = h('div', { class: 'list' }), pads = h('div', { class: 'list' }), out = h('div', { class: 'stack' }), name = text('Tabletten i bilen', { maxlength: 60 });
    const listPrints = async () => { const l = await store.fingers(); prints.replaceChildren(...(l.length ? l.map((x) => h('div', { class: 'item' }, h('b', {}, x.friendly_name || 'Fingeraftryk'), h('button', { type: 'button', class: 'bare', onclick: () => run(async () => { await store.dropFinger(x.id); await listPrints(); }) }, 'Fjern'), h('span', { class: 'muted small' }, x.created_at ? 'Tilføjet ' + date(x.created_at.slice(0, 10)) : ''))) : [h('p', { class: 'muted small' }, 'Der er ikke tilføjet et fingeraftryk endnu.')])); };
    const listPads = () => pads.replaceChildren(...D.devices.map((x) => h('div', { class: 'item' }, h('b', {}, x.name), x.revoked ? h('span', { class: 'red small' }, 'Spærret') : h('button', { type: 'button', class: 'bare', onclick: () => run(async () => { await store.block(x.id); x.revoked = true; listPads(); toast('Spærret. Den kan ikke sende mere.'); }) }, 'Spær'), h('span', { class: 'muted small' }, x.last_seen ? 'Sidst set ' + when(x.last_seen) : 'Ikke set endnu'))));
    listPads(); if (!store.demo) run(listPrints);
    const demo = store.demo && h('p', { class: 'amber' }, 'Portalen viser eksempler. Det, du skriver, bliver ikke gemt. Følg LÆS-MIG.md for at slå den rigtige til.');
    return [demo, h('h3', {}, 'Fingeraftryk'), prints, h('div', { class: 'row' }, h('button', { type: 'button', disabled: store.demo, onclick: (x) => run(async () => { await store.addFinger(); await listPrints(); toast('Fingeraftrykket er tilføjet'); }, x.target) }, 'Tilføj på denne enhed')),
      h('h3', {}, 'Nova i bilen'), pads, field('Navn', name), h('div', { class: 'row' }, h('button', { type: 'button', disabled: store.demo, onclick: (x) => run(async () => {
        const code = await store.addDevice(name.value.trim() || 'Tablet'); D.devices = (await store.load()).devices; listPads();
        out.replaceChildren(h('p', {}, 'Sæt koden ind i Nova under Indstillinger → Portal. Den vises kun denne ene gang.'), h('div', { class: 'code' }, code), h('button', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(code); toast('Koden er kopieret'); } catch { toast('Hold fingeren på koden for at kopiere den'); } } }, 'Kopiér koden'));
      }, x.target) }, 'Lav en kode')), out,
      h('h3', {}, 'Backup'), h('p', { class: 'muted small' }, 'Den gratis database har ingen automatisk backup, så hent en fil i ny og næ. Billeder af kvitteringer er ikke med.'), h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ gemt: new Date().toISOString(), ...D, devices: undefined }, null, 1)], { type: 'application/json' })), download: `nova-backup-${R.today()}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } }, 'Hent backup')),
      h('p', { class: 'muted small' }, '3D-model: "2018 Nissan Qashqai" af 007 (Sketchfab), CC BY 4.0. Højder: Terrain Tiles (SRTM, GMTED2010 og ETOPO1, med tak til U.S. Geological Survey og NOAA). Veje, byer og grænser © OpenStreetMap-bidragydere via OpenFreeMap og OpenMapTiles.'),
      !store.demo && h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => run(async () => { close(); await store.logout(); }) }, 'Log ud'))];
  });
}

// ---- Login og start ----
function login(msg) {
  D = null; document.querySelectorAll('dialog').forEach((d) => d.remove()); document.title = 'Nova';
  const mail = h('input', { type: 'email', autocomplete: 'username webauthn', required: true, id: 'mail' }), pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, id: 'kode' }), err = h('p', { class: 'red', role: 'alert' }, msg || '');
  const go = (f) => async (x) => { x.preventDefault(); err.textContent = ''; const b = x.submitter || x.currentTarget; b.disabled = true; try { await f(); await start(); } catch (e) { console.error(e); err.textContent = why(e); b.disabled = false; } };
  app.replaceChildren(h('div', { class: 'login' }, h('img', { src: 'bil.webp', alt: '' }), h('form', { onsubmit: go(() => store.login(mail.value.trim(), pass.value)) }, h('h1', {}, 'Nova'), h('button', { type: 'button', class: 'go', onclick: go(() => store.finger()) }, 'Log ind med fingeraftryk'), h('p', { class: 'muted small' }, 'Eller med kodeord. Første gang skal du bruge kodeordet.'), field('Mail', mail), field('Kodeord', pass), h('button', { type: 'submit' }, 'Log ind'), err)));
}
async function start() {
  if (!(await store.session())) return login();
  D = await store.load(); try { spots = await (await fetch('landskab/steder.json')).json(); } catch { spots = []; }
  draw();
}
store.onOut(() => { if (D) login(); });
start().catch((e) => { console.error(e); login(why(e)); });
