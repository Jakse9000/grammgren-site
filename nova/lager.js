// Hvor data ligger: Supabase, når config.js er udfyldt, ellers eksempler i hukommelsen.
import { URL_, KEY } from './config.js';
import { today } from './regn.js';
const fail = ({ data, error }) => { if (error) throw error; return data; };
const ENTRY = ['kind', 'topic', 'day', 'title', 'place', 'note', 'cost', 'odometer', 'litres', 'full_tank', 'missed_before', 'next_km', 'next_day', 'spread_months', 'spread_from', 'receipt'];
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

function sky() {
  const db = window.supabase.createClient(URL_, KEY, { auth: { experimental: { passkey: true } } }), box = db.storage.from('nova-kvitteringer');
  const owner = async () => { if (fail(await db.rpc('nova_is_owner'))) return true; await out(); throw new Error('ikke-ejer'); };
  // Databasen giver højst 1000 rækker ad gangen.
  const all = async (make, step = 1000) => { const out = []; for (let i = 0; ; i += step) { const d = fail(await make().range(i, i + step - 1)); out.push(...d); if (d.length < step) return out; } };
  // Kun denne enhed. Uden "local" logger Supabase også telefonen og tabletten ud.
  const out = () => db.auth.signOut({ scope: 'local' });
  return {
    demo: false,
    async session() { const { data } = await db.auth.getSession(); return data.session ? owner() : false; },
    async login(email, password) { fail(await db.auth.signInWithPassword({ email, password })); return owner(); },
    async finger() { fail(await db.auth.signInWithPasskey()); return owner(); },
    logout: out,
    onOut: (f) => db.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') f(); }),
    async addFinger() { fail(await db.auth.registerPasskey()); },
    fingers: async () => fail(await db.auth.passkey.list()) || [],
    dropFinger: async (id) => fail(await db.auth.passkey.delete({ passkeyId: id })),
    async load() {
      const [entries, trips, routes, reports, devices] = await Promise.all([
        all(() => db.from('nova_entries').select('*').order('day', { ascending: false }).order('id')),
        all(() => db.from('nova_trips').select('id,started_at,ended_at,km,max_kmh,max_rpm,max_coolant,start_volt,from_name,to_name,places,summary').order('id', { ascending: false })),
        db.from('nova_trips').select('id,route').order('id', { ascending: false }).limit(300).then(fail),
        db.from('nova_reports').select('*').order('day', { ascending: false }).limit(20).then(fail),
        db.from('nova_devices').select('id,name,revoked,created_at,last_seen').order('created_at').then(fail),
      ]);
      const r = new Map(routes.map((x) => [x.id, x.route])); trips.forEach((t) => { t.route = r.get(t.id) || []; });
      return { entries, trips, reports, devices };
    },
    /** Alt til en backup, med ruten på hver eneste tur. [load] henter kun de nyeste ruter, så siden er hurtig. */
    async backup() {
      const [entries, trips, reports] = await Promise.all([
        all(() => db.from('nova_entries').select('*').order('day', { ascending: false }).order('id')),
        all(() => db.from('nova_trips').select('*').order('id', { ascending: false }), 200),
        all(() => db.from('nova_reports').select('*').order('day', { ascending: false }).order('id')),
      ]);
      return { entries, trips, reports };
    },
    async save(e) { const row = Object.fromEntries(ENTRY.map((k) => [k, e[k] ?? null])); return fail(await (e.id ? db.from('nova_entries').update(row).eq('id', e.id) : db.from('nova_entries').insert(row)).select().single()); },
    async drop(e) { fail(await db.from('nova_entries').delete().eq('id', e.id)); if (e.receipt) await box.remove([e.receipt]); },
    dropTrip: async (id) => fail(await db.from('nova_trips').delete().eq('id', id)),
    async upload(blob) { const p = `${today()}-${crypto.randomUUID()}.${blob.type === 'application/pdf' ? 'pdf' : 'jpg'}`; fail(await box.upload(p, blob, { contentType: blob.type })); return p; },
    unload: async (p) => { await box.remove([p]); },
    receipt: async (p) => fail(await box.createSignedUrl(p, 300)).signedUrl,
    /** Laver en kode til en tablet. Databasen gemmer kun kodens fingeraftryk, så den kan ikke vises igen. */
    async addDevice(name) {
      const t = hex(crypto.getRandomValues(new Uint8Array(24)));
      fail(await db.from('nova_devices').insert({ name, token_hash: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))) }));
      return 'nova1.' + btoa(JSON.stringify([URL_, KEY, t])).replace(/=+$/, '');
    },
    block: async (id) => fail(await db.from('nova_devices').update({ revoked: true }).eq('id', id)),
  };
}

function demo() {
  let d = null; const id = () => crypto.randomUUID(), back = (n) => today(Date.now() - n * 86400000);
  return {
    demo: true, session: async () => true, login: async () => true, finger: async () => true, logout: async () => {}, onOut() {},
    addFinger: async () => {}, fingers: async () => [], dropFinger: async () => {},
    async load() {
      if (d) return d;
      const ex = await (await fetch('landskab/eksempelture.json')).json(), shift = Math.floor((Date.now() - ex[ex.length - 1].slut) / 86400000) * 86400000;
      const trips = ex.map((t, i) => ({ id: t.start + shift, started_at: new Date(t.start + shift).toISOString(), ended_at: new Date(t.slut + shift).toISOString(), km: t.distance_km, max_kmh: 74 + ((i * 17) % 31), max_rpm: 3100 + ((i * 370) % 1400), max_coolant: 91 + (i % 7), start_volt: 12.6 - (i % 4) / 10, places: [], summary: 'Et eksempel på en tur. Her står Novas resumé, når dine egne ture kommer ind.', route: t.rute })).reverse();
      const e = (kind, topic, n, title, more) => ({ id: id(), kind, topic, day: back(n), title, full_tank: true, missed_before: false, spread_months: 1, ...more });
      const entries = []; let km = 98120;
      [[118, 41.2, 402], [104, 39.8, 418], [91, 43.1, 431], [79, 38.4, 372], [66, 42.6, 446], [52, 40.1, 409], [39, 36.9, 391], [25, 41.8, 452], [11, 39.2, 421]].forEach(([n, l, k], i) => { km += k; entries.push(e('fuel', 'andet', n, 'Tankning', { odometer: km, litres: l, cost: Math.round(l * (676 + ((i * 13) % 29))), place: i % 2 ? 'Delta' : 'Uno' })); });
      entries.push(e('service', 'olie', 46, 'Olieskift og filter', { cost: 41000, odometer: 100790, next_km: 110790, place: 'Eksempelværksted' }),
        e('part', 'bremser', 97, 'Bremseklodser, for', { cost: 68500, odometer: 98900, next_km: 128900, place: 'Eksempelværksted' }),
        e('fee', 'marchamo', 40, 'Marchamo', { cost: 190000, next_day: back(-326), spread_months: 12, spread_from: back(0).slice(0, 7) + '-01' }),
        e('part', 'batteri', 150, 'Nyt batteri', { cost: 74000, odometer: 97400, note: 'Et eksempel på en note.' }),
        e('fee', 'syn', 210, 'Syn', { cost: 9500, next_day: back(-34) }));
      return (d = { entries, trips, reports: [{ id: id(), day: back(3), title: 'Ugens bil', body: 'Et eksempel på den ugentlige rapport. Forbruget er lidt bedre end i sidste måned, og batteriet starter bilen med normal spænding. Intet haster.' }], devices: [] });
    },
    async backup() { const { devices, ...rest } = await this.load(); return rest; },
    async save(e) { const row = { ...e, id: e.id || id() }, i = d.entries.findIndex((x) => x.id === row.id); if (i < 0) d.entries.push(row); else d.entries[i] = row; return row; },
    async drop(e) { d.entries = d.entries.filter((x) => x.id !== e.id); }, async dropTrip(i) { d.trips = d.trips.filter((t) => t.id !== i); },
    upload: async (b) => URL.createObjectURL(b), unload: async () => {}, receipt: async (p) => p,
    addDevice: async () => 'nova1.EKSEMPEL', block: async () => {},
  };
}
export const store = URL_ && KEY ? sky() : demo();
