/*
 * Turfilmens kamera: hvor det er, og hvor langt lyset er nået, på ethvert tidspunkt. Hele banen regnes
 * ud, før filmen begynder, så kameraet kan se frem, svinge blødt og løfte sig i god tid før et bjerg.
 * Uden grafik, så det kan testes med node (app/src/test/js/film.test.cjs).
 *
 *   indflyvning (hele landet -> start)  |  med bilen ad ruten  |  op og se hele turen, i en langsom bue
 *
 * plan(...) er én tur, tæt på. tour(...) er en hel rejse på mange ture, set højere oppefra: der kører
 * lyset frem og tilbage over landet, og et kamera lige bag det ville gøre folk svimle.
 */
(function (root) {
  const IN = 3.4, OUT = 4.6, RATE = 20;        // sekunder, sekunder og beregnede punkter i sekundet
  const CLEAR = 0.05, MAX_PITCH = 1.35;        // Luft mellem kameraets sigtelinje og bjergene (enheder)
  const MAX_TURN = 0.45;                       // radianer i sekundet, så ingen bliver søsyge
  const ease = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
  const mix = (a, b, k) => a + (b - a) * k;
  /** Den korteste vej fra vinklen a til b. */
  const turnTo = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

  /** Glidende gennemsnit. [w] er antal punkter til hver side. Enderne holdes. */
  function smooth(list, w) {
    if (w < 1) return list.slice();
    const at = (i) => list[Math.max(0, Math.min(list.length - 1, i))], out = new Array(list.length);
    let sum = 0; for (let i = -w; i <= w; i++) sum += at(i);
    for (let i = 0; i < list.length; i++) { out[i] = sum / (2 * w + 1); sum += at(i + w + 1) - at(i - w); }
    return out;
  }

  /** Rutens længde, og hvor man er efter s enheder. */
  function measure(route) {
    const at = [0]; for (let i = 1; i < route.length; i++) at.push(at[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]));
    const total = at[at.length - 1];
    return { total, where: (s) => {
      s = Math.max(0, Math.min(total, s)); let a = 0, b = at.length - 1;
      while (b - a > 1) { const m = (a + b) >> 1; if (at[m] <= s) a = m; else b = m; }
      const k = at[b] > at[a] ? (s - at[a]) / (at[b] - at[a]) : 0; return [mix(route[a][0], route[b][0], k), mix(route[a][1], route[b][1], k)];
    } };
  }
  /** Blød start og blød landing, jævn fart imellem. [A] er den del af tiden, hver af dem tager. */
  const even = (A) => (k) => (k < A ? k * k / (2 * A) : k > 1 - A ? 1 - A - (1 - k) * (1 - k) / (2 * A) : k - A / 2) / (1 - A);

  /**
   * [route]: punkter [x, z] tæt langs ruten. o: high(x, z) = landets højde i enheder, whole = {x, z, dist, pitch}
   * hvor hele turen ses, from = {x, z, dist, pitch, yaw}, hvor filmen begynder.
   */
  function plan(route, o) {
    const { total, where } = measure(route);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of route) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const span = Math.max(x1 - x0, z1 - z0);

    // En lang tur får længere tid, men aldrig så lang, at gæsterne når at stå af.
    const fly = Math.min(17, 8.5 + total * 1.6), n = Math.ceil(fly * RATE) + 1, times = Array.from({ length: n }, (_, i) => i / (n - 1));
    const along = even(0.18);
    const s = times.map((k) => total * along(k));
    const back = Math.round(RATE * 0.9);
    const X = smooth(s.map((v) => where(v)[0]), back), Z = smooth(s.map((v) => where(v)[1]), back);

    // Kameraet er bag bilen og kigger den vej, ruten går i det store hele. Hårnålesving følges ikke.
    const reach = Math.max(total * 0.14, 1e-6);
    let yaw = [], last = o.from.yaw;
    for (const v of s) {
      const a = where(v - reach), b = where(v + reach), dx = b[0] - a[0], dz = b[1] - a[1];
      if (Math.hypot(dx, dz) > reach * 0.35) last = turnTo(last, Math.atan2(-dx, -dz));
      yaw.push(last);
    }
    for (let w = RATE; ; w = Math.round(w * 1.4)) {
      const y = smooth(smooth(yaw, w), Math.round(w / 2));
      let worst = 0; for (let i = 1; i < y.length; i++) worst = Math.max(worst, Math.abs(y[i] - y[i - 1]) * RATE);
      if (worst <= MAX_TURN || w > n) { yaw = y; break; }
    }
    // Vend vejen rundt, så indflyvningen tager den korteste drejning.
    const shift = turnTo(o.from.yaw, yaw[0]) - yaw[0]; yaw = yaw.map((v) => v + shift);

    const dist = Math.max(0.85, Math.min(2.8, span * 0.75)), base = 0.5;
    const Y = smooth(X.map((x, i) => o.high(x, Z[i])), back);
    /** Så stejlt skal kameraet mindst kigge ned, for at intet bjerg står i vejen. */
    const needed = (x, y, z, w, d) => {
      let p = 0;
      for (let k = 1; k <= 14; k++) { const r = d * k / 14, h = o.high(x + Math.sin(w) * r, z + Math.cos(w) * r) + CLEAR - y; p = Math.max(p, Math.atan2(h, r)); }
      return p;
    };
    const need = X.map((x, i) => Math.max(base, Math.min(MAX_PITCH, needed(x, Y[i], Z[i], yaw[i], dist))));
    // Det højeste krav i nærheden, udjævnet med et smallere vindue: så er kravet opfyldt hele vejen.
    const W = RATE, wide = need.map((_, i) => { let m = 0; for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) m = Math.max(m, need[j]); return m; });
    const pitch = smooth(wide, W);

    return shoot(o, { X, Y, Z, yaw, pitch, dist, n, fly, total, along });
  }

  /**
   * Rejsefilmen. Kameraet følger lyset med lang snor og blikket trukket mod midten, mens det langsomt
   * svinger fra side til side. Højst et trekvart minut, også efter tre uger på landevejen.
   */
  function tour(route, o) {
    const { total, where } = measure(route), fly = Math.min(45, 15 + total * 0.6), n = Math.ceil(fly * RATE) + 1;
    const along = even(0.07), k = Array.from({ length: n }, (_, i) => i / (n - 1)), tip = k.map((v) => where(total * along(v)));
    const w = o.whole, dist = Math.max(1.8, Math.min(7.5, w.dist * 0.6)), back = Math.round(RATE * 1.6);
    const calm = (j, c) => smooth(smooth(tip.map((p) => mix(p[j], c, 0.3)), back), back);
    const X = calm(0, w.x), Z = calm(1, w.z);
    return shoot(o, {
      X, Z, Y: smooth(X.map((x, i) => o.high(x, Z[i])), back), n, fly, total, along, dist,
      yaw: k.map((v) => o.from.yaw + 0.38 * Math.sin(v * fly / 7)), pitch: k.map(() => 0.86),
    });
  }

  /** Indflyvningen, banen og slutbilledet sat sammen til én film. */
  function shoot(o, { X, Y, Z, yaw, pitch, dist, n, fly, total, along }) {
    const path = (i) => ({ x: X[i], y: Y[i], z: Z[i], yaw: yaw[i], pitch: pitch[i], dist });
    const blend = (a, b, k, kd) => ({
      x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k), yaw: mix(a.yaw, b.yaw, k), pitch: mix(a.pitch, b.pitch, k),
      dist: a.dist * Math.pow(b.dist / a.dist, kd === undefined ? k : kd),
    });
    const first = path(0), end = path(n - 1), from = { ...o.from, y: o.high(o.from.x, o.from.z) }, whole = { ...o.whole, y: o.high(o.whole.x, o.whole.z) };
    // Til sidst ses turen nogenlunde med nord opad, men uden at kameraet skal hele vejen rundt.
    const north = turnTo(end.yaw, o.from.yaw), rest = end.yaw + Math.max(-1.8, Math.min(1.8, north - end.yaw));
    whole.yaw = rest;
    return {
      /** Sekunder, til turen er nået frem, og til hele filmen er slut. */
      arrive: IN + fly, len: IN + fly + OUT, fly, total,
      /** drawn: 0-1, så meget af ruten er tegnet. */
      at(t) {
        if (t <= IN) { const k = ease(t / IN); return { ...blend(from, first, k), drawn: 0 }; }
        if (t < IN + fly) {
          const f = (t - IN) * (n - 1) / fly, i = Math.min(n - 2, Math.floor(f));
          return { ...blend(path(i), path(i + 1), f - i), drawn: along((t - IN) / fly) };
        }
        const k = ease((t - IN - fly) / OUT), v = blend(end, whole, k), more = Math.max(0, t - IN - fly - OUT * 0.5);
        v.yaw += 0.16 * Math.sin(more / 9); return { ...v, drawn: 1 };
      },
    };
  }

  const api = { plan, tour, smooth, IN, OUT, MAX_TURN };
  if (typeof module !== 'undefined') module.exports = api; else root.Film = api;
})(typeof window !== 'undefined' ? window : globalThis);
