/*
 * Dørene og bagklappen på 3D-bilen: hvornår de åbner, og hvordan de svinger. Bilen fortæller ikke, om
 * dens rigtige døre er åbne, så de følger kun velkomsten og tryk på skærmen.
 * Uden grafik, så det kan testes med node (app/src/test/js/doors.test.cjs).
 */
(function (root) {
  const ALL = ['fl', 'fr', 'rl', 'rr', 'trunk'];
  const PULL = 34, DAMP = 9.2;                 // Fjederen: hurtig i starten, og et lille efterslæb, når døren er helt åben
  const FORGOTTEN = 30;                        // sekunder, før en åben dør lukker sig selv
  // Velkomsten: dørene foran slår ud som vinger, så bagdørene og til sidst bagklappen. De lukker i samme rækkefølge.
  const WELCOME = [[0.5, 'fl', 1], [0.62, 'fr', 1], [1.15, 'rl', 1], [1.27, 'rr', 1], [1.9, 'trunk', 1],
    [3.5, 'fl', 0], [3.62, 'fr', 0], [3.95, 'rl', 0], [4.07, 'rr', 0], [4.5, 'trunk', 0]];
  /** Så lang er velkomsten, til sidste dør er i. Så blinker bilen. */
  const WELCOME_S = 5.3;

  function create() {
    const at = {}; for (const k of ALL) at[k] = { x: 0, v: 0, want: 0, for: 0 };
    let show = null;
    const want = (k, on) => { if (at[k]) { at[k].want = on ? 1 : 0; at[k].for = 0; } };
    return {
      /** Hvor åben er døren? 0 = lukket, 1 = åben. Kan være lidt over 1, mens den svinger. */
      open: (k) => at[k].x,
      /** Et tryk på døren. Trykker nogen under velkomsten, bestemmer de. */
      toggle(k) { show = null; if (at[k]) want(k, !at[k].want); },
      closeAll() { show = null; for (const k of ALL) want(k, 0); },
      welcome() { for (const k of ALL) want(k, 0); show = { t: 0, next: 0 }; },
      /** Flytter dørene [dt] sekunder frem. moved: der er noget nyt at tegne. shut: så mange døre smækkede i. */
      step(dt) {
        if (show) {
          show.t += dt;
          while (show && show.next < WELCOME.length && WELCOME[show.next][0] <= show.t) { const w = WELCOME[show.next++]; want(w[1], w[2]); }
          if (show.next >= WELCOME.length) show = null;
        }
        let moved = false, shut = 0;
        for (const k of ALL) {
          const d = at[k];
          if (d.want) { d.for += dt; if (d.for > FORGOTTEN) want(k, 0); }
          if (d.x === d.want && d.v === 0) continue;
          moved = true;
          // Små skridt, så fjederen også er rolig, når tabletten kun når få billeder i sekundet.
          for (let left = dt; left > 1e-6; left -= 1 / 120) {
            const h = Math.min(left, 1 / 120);
            d.v += ((d.want - d.x) * PULL - d.v * DAMP) * h; d.x += d.v * h;
            if (d.x <= 0 && !d.want) { d.x = 0; d.v = 0; shut++; break; }   // Karmen stopper døren
          }
          if (d.want && Math.abs(d.x - 1) < 0.001 && Math.abs(d.v) < 0.005) { d.x = 1; d.v = 0; }
          if (!d.want && d.x < 0.002 && d.x > 0) { d.x = 0; d.v = 0; shut++; }
        }
        return { moved, shut };
      },
    };
  }

  const api = { create, ALL, WELCOME_S };
  if (typeof module !== 'undefined') module.exports = api; else root.Doors = api;
})(typeof window !== 'undefined' ? window : globalThis);
