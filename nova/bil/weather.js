/*
 * Vejret og månen, uden grafik (testes i app/src/test/js/weather.test.cjs). rain.js og horizon.js tegner det.
 *
 * Vejret er en prognose fra Open-Meteo (CC BY 4.0), ikke en måling ved bilen. Den hentes for tolv timer ad gangen,
 * så himlen følger med, også når dækningen forsvinder. Bilens sted rundes af til ca. 10 km, før det sendes.
 */
(function (root) {
  const RAD = Math.PI / 180, MIN = 60000, HOUR = 60 * MIN;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

  /** Uden kendt vejr: et par lette skyer og ingen regn. */
  const PLAIN = { cloud: 0.3, rain: 0, storm: 0, fog: 0, wind: 8, from: 60 };

  // ---- Prognosen ----
  const round = (v) => Math.round(v * 10) / 10;
  const url = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${round(lat)}&longitude=${round(lon)}` +
    '&hourly=weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m&forecast_hours=13&timeformat=unixtime';

  /** Svaret som en kort liste, eller null, hvis det ikke ligner en prognose. */
  function parse(json, lat, lon, now) {
    const h = json && json.hourly, num = (a, i, or) => a && Number.isFinite(a[i]) ? a[i] : or;
    if (!h || !Array.isArray(h.time) || h.time.length < 2) return null;
    const hours = h.time.map((t, i) => ({
      t: t * 1000, code: num(h.weather_code, i, 0), cloud: clamp(num(h.cloud_cover, i, 30) / 100), mm: Math.max(0, num(h.precipitation, i, 0)),
      wind: num(h.wind_speed_10m, i, 8), from: num(h.wind_direction_10m, i, 60),
    }));
    return hours.every((x) => Number.isFinite(x.t)) ? { lat: round(lat), lon: round(lon), at: now, hours } : null;
  }

  /** Hvor meget regn der skal tegnes (0-1), ud fra millimeter i timen. Støvregn kan også ses. */
  const rainOf = (mm) => mm < 0.1 ? 0 : 0.2 + 0.8 * (1 - Math.exp(-mm / 4));

  /** Vejret på et tidspunkt, eller null, når prognosen ikke dækker det. */
  function at(f, now) {
    if (!f) return null;
    const i = f.hours.findIndex((x) => x.t > now); if (i < 1) return null;
    const a = f.hours[i - 1], b = f.hours[i], k = (now - a.t) / (b.t - a.t), mix = (x, y) => x + (y - x) * k;
    const turn = ((b.from - a.from + 540) % 360) - 180, code = b.code;
    // Regn og torden i en time står ved timens slutning. Skyer og vind gælder på klokkeslættet.
    const rain = rainOf(b.mm);
    return { cloud: Math.max(mix(a.cloud, b.cloud), rain ? 0.7 : 0), rain, storm: code >= 95 && rain ? 1 : 0, fog: code === 45 || code === 48 ? 1 : 0, wind: mix(a.wind, b.wind), from: (a.from + turn * k + 360) % 360 };
  }

  const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos(a.lat * RAD));

  /**
   * Holder styr på vejret. [get] henter JSON fra en adresse, og [store] er browserens lager.
   * state ændrer sig blødt, så skyer trækker ind, og regnen begynder stille.
   */
  function create({ get, store, now }) {
    const s = { ...PLAIN, wet: 0, known: false };
    let on = true, f = null, busy = false, tried = -1e15, last = null, seen = false, here = null, forced = null;
    try { const o = JSON.parse(store.getItem('vejr')); if (o && Array.isArray(o.hours) && Number.isFinite(o.lat)) f = o; } catch (e) {}
    const usable = () => on && f && here && km(f, here) < 40 ? f : null;

    async function fetchIt(lat, lon) {
      busy = true; tried = now();
      try {
        const got = parse(await get(url(lat, lon)), lat, lon, now());
        if (got) { f = got; try { store.setItem('vejr', JSON.stringify(f)); } catch (e) {} }
      } catch (e) {}                                              // Uden net bruges den sidste prognose, til den er for gammel
      busy = false;
    }
    return {
      state: s,
      /** Brugeren kan slå vejret fra. Så sendes der ikke noget. */
      enable(v) { on = !!v; tried = -1e15; },
      /** Bilens sted. Henter en ny prognose efter 30 minutter eller 10 km, og prøver igen efter 2 minutter, hvis det gik galt. */
      where(lat, lon) {
        here = { lat, lon };
        if (!on || busy || now() - tried < 2 * MIN) return null;
        if (f && now() - f.at < 30 * MIN && now() >= f.at && km(f, here) < 15) return null;
        return fetchIt(lat, lon);
      },
      /** Til afprøvning: { rain: 0.8, cloud: 1 }, eller null for det rigtige vejr. */
      force(w) { forced = w; },
      /** Flytter vejret frem til [ms] på sidens ur. */
      step(ms) {
        const dt = last == null ? 0 : Math.min(1, Math.max(0, (ms - last) / 1000)), real = at(usable(), now()), w = forced ? { ...PLAIN, ...forced } : real || PLAIN;
        last = ms; s.known = !!(forced || real);
        // Første gang vejret kendes, er det der bare. Derefter skifter det i løbet af nogle sekunder.
        const k = !seen && s.known ? 1 : ease(dt, 4); if (s.known) seen = true;
        for (const n of ['cloud', 'rain', 'storm', 'fog', 'wind']) { s[n] += (w[n] - s[n]) * k; if (Math.abs(w[n] - s[n]) < 0.004) s[n] = w[n]; }
        s.from = (s.from + (((w.from - s.from + 540) % 360) - 180) * k + 360) % 360;
        // Vejen bliver hurtigt våd og tørrer langsomt.
        const wet = clamp(s.rain * 3); s.wet += (wet - s.wet) * (k === 1 ? 1 : ease(dt, wet > s.wet ? 6 : 150)); if (Math.abs(wet - s.wet) < 0.004) s.wet = wet;
        return s;
      },
    };
  }

  // ---- Månen: højde og retning i grader ----
  function place(lon, lat, ms, atLat, atLon) {
    const d = ms / 86400000 - 10957.5, e = 23.439 * RAD, l = lon * RAD, b = lat * RAD;
    const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)), dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
    const ha = ((280.46062 + 360.98564737 * d + atLon) % 360) * RAD - ra, p = atLat * RAD;
    const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(ha)), az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(ha));
    return { alt: alt / RAD, az: (az / RAD + 360) % 360 };
  }
  /** [full] er 0 ved nymåne og 1 ved fuldmåne. */
  function moon(ms, lat, lon) {
    const d = ms / 86400000 - 10957.5, M = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.22935 * d) * RAD, L = 218.316 + 13.176396 * d;
    const D = (297.85 + 12.190749 * d) * RAD, g = (357.529 + 0.98560028 * d) * RAD;
    const l = L + 6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(g), b = 5.128 * Math.sin(F);
    const sunLon = 280.459 + 0.98564736 * d + 1.915 * Math.sin(g);
    return { ...place(l, b, ms, lat, lon), full: (1 - Math.cos((l - sunLon) * RAD) * Math.cos(b * RAD)) / 2 };
  }
  /**
   * Månens højde i billedet. Kameraet ser kun de nederste 8 grader af himlen, så en høj måne trækkes ned i det.
   * Retningen er rigtig, og nær horisonten er højden det også.
   */
  const shownAlt = (alt) => alt < 2 ? alt : 2 + 3.6 * (1 - Math.exp(-(alt - 2) / 14));

  // ---- Lyn: sjældne og bløde, så de ikke tager opmærksomheden fra vejen ----
  const BOLT_S = 16;
  const rnd = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
  /** Lyset fra lynet [t] sekunder inde (0-1), og hvor det er (0-1 rundt i horisonten). */
  function bolt(t) {
    const n = Math.floor(t / BOLT_S), d = t - n * BOLT_S - rnd(n) * (BOLT_S - 2);
    return { on: d < 0 || d > 1 ? 0 : Math.min(1, d / 0.1) * Math.exp(-Math.max(0, d - 0.1) * 5), at: rnd(n + 0.5) };
  }

  // ---- Farverne i gråvejr ----
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16));
  const str = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  /** Farverne [c] fra citymap.js, dæmpet af skyer og regn. Våd vej er mørkere, og himlen mister sin farve. */
  function mood(c, s) {
    const grey = Math.max(clamp((s.cloud - 0.55) / 0.45) * 0.75, s.rain * 0.95, s.fog * 0.9), dim = 1 - 0.14 * grey - 0.16 * s.rain, o = { ...c };
    const wash = (k, to, by) => { const a = hex(c[k]), l = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11, tint = [0.94, 1, 1.08]; o[k] = str(a.map((v, i) => (v + (l * tint[i] - v) * to) * by)); };
    wash('sky', grey * 0.85, dim); wash('horizon', grey * 0.85, dim); wash('light', grey * 0.8, 1);
    for (const k of ['green', 'water', 'b0', 'b1', 'b2']) wash(k, grey * 0.35, 1 - 0.12 * grey);
    for (const k of ['bg', 'r1', 'r2', 'r3']) wash(k, grey * 0.2, 1 - 0.2 * s.wet);
    o.li = c.li * (1 - 0.45 * grey);
    return o;
  }

  const api = { create, parse, at, url, rainOf, moon, shownAlt, bolt, mood, PLAIN, BOLT_S };
  if (typeof module !== 'undefined') module.exports = api; else root.Weather = api;
})(this);
