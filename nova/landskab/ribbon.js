/*
 * Rejsedagbogens regnestykker: fra længde- og breddegrad til landskabet, højden under et punkt og
 * turene som bånd. Uden grafik, så det kan testes med node (app/src/test/js/ribbon.test.cjs).
 */
(function (root) {
  const mercY = (lat) => Math.asinh(Math.tan(lat * Math.PI / 180));

  /** [land] er cr-land.json. Landskabet er 10 enheder højt (nord-syd) med midten i 0,0. x er øst, z er syd. */
  function projection(land) {
    const H = 10, W = H * land.w / land.h, n = mercY(land.north), s = mercY(land.south);
    const p = {
      W, H, unitKm: (land.north - land.south) * 110.6 / H,
      xz: (lat, lon) => [((lon - land.west) / (land.east - land.west) - 0.5) * W, ((n - mercY(lat)) / (n - s) - 0.5) * H],
      px: (x, y) => [(x / land.w - 0.5) * W, (y / land.h - 0.5) * H],
    };
    return p;
  }

  /** Højden i meter, blødt mellem gitterpunkterne. [grid]: {w, h, m} dækker hele landskabet. */
  function heightAt(grid, proj, x, z) {
    const u = Math.max(0, Math.min(grid.w - 1.001, (x / proj.W + 0.5) * (grid.w - 1)));
    const v = Math.max(0, Math.min(grid.h - 1.001, (z / proj.H + 0.5) * (grid.h - 1)));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * grid.w + i, m = grid.m;
    return (m[k] * (1 - a) + m[k + 1] * a) * (1 - b) + (m[k + grid.w] * (1 - a) + m[k + grid.w + 1] * a) * b;
  }

  /** Punkter langs ruten med højst [step] mellem sig, så stregen følger bjergene. Gentagne punkter fjernes. */
  function dense(points, step) {
    const out = [];
    for (const p of points) {
      const q = out[out.length - 1];
      if (!q) { out.push(p); continue; }
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < 1e-6) continue;
      const n = Math.ceil(d / step);
      for (let i = 1; i <= n; i++) out.push([q[0] + (p[0] - q[0]) * i / n, q[1] + (p[1] - q[1]) * i / n]);
    }
    return out;
  }

  /**
   * Alle ture som ét net af bånd: hvert punkt findes to gange (side -1 og 1), og skærmkortet trækker
   * dem fra hinanden til en streg med fast bredde. [lines] er lister af [x, m, z], hvor m er højden i meter.
   * [joined]: linjerne hører sammen (rejsefilmen) og tegnes i ét stræk, også hen over hullerne imellem dem.
   */
  function ribbons(lines, joined) {
    let n = 0, k = 0;
    for (const l of lines) if (l.length > 1) { n += l.length * 2; k += (l.length - 1) * 6; }
    const pos = new Float32Array(n * 3), prev = new Float32Array(n * 3), next = new Float32Array(n * 3), info = new Float32Array(n * 4), index = new Uint32Array(k);
    let v = 0, q = 0, whole = 0, end = null; const from = [];
    if (joined) for (const l of lines) {
      if (end && l.length) whole += Math.hypot(l[0][0] - end[0], l[0][2] - end[2]);
      from.push(whole); for (let i = 1; i < l.length; i++) whole += Math.hypot(l[i][0] - l[i - 1][0], l[i][2] - l[i - 1][2]);
      if (l.length) end = l[l.length - 1];
    }
    lines.forEach((l, trip) => {
      if (l.length < 2) return;
      let total = 0; const at = [0];
      for (let i = 1; i < l.length; i++) at.push(total += Math.hypot(l[i][0] - l[i - 1][0], l[i][2] - l[i - 1][2]));
      for (let i = 0; i < l.length; i++) for (const side of [-1, 1]) {
        pos.set(l[i], v * 3); prev.set(l[Math.max(0, i - 1)], v * 3); next.set(l[Math.min(l.length - 1, i + 1)], v * 3);
        info.set(joined ? [side, whole ? (from[trip] + at[i]) / whole : 0, trip, whole] : [side, total ? at[i] / total : 0, trip, total], v * 4); v++;
      }
      for (let i = 0; i < l.length - 1; i++) { const a = v - (l.length - i) * 2; index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; }
    });
    return { pos, prev, next, info, index };
  }

  /** Midten og størrelsen af det, punkterne fylder. */
  function bounds(points) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return points.length ? { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: z1 - z0 } : null;
  }

  const api = { projection, heightAt, dense, ribbons, bounds };
  if (typeof module !== 'undefined') module.exports = api; else root.Ribbon = api;
})(typeof window !== 'undefined' ? window : globalThis);
