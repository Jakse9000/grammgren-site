/*
 * Holder bilen på vejen. En GPS rammer tit 3-10 meter forkert, og på et kort i naturlig størrelse ses det.
 * For hver måling vælges den vej, der passer bedst på afstand og retning. GPS-fejlen ændrer sig langsomt, så
 * en vej, der kræver et pludseligt spring til siden, skal passe meget bedre for at blive valgt. Det er det,
 * der holder bilen fra at hoppe over på en parallel vej.
 * Er der ingen vej i nærheden (parkeringsplads, privat vej, ny vej), bruges målingen, som den er.
 */
(function (root) {
  const M = 111320, R = Math.PI / 180;
  const MAX_M = 18, KEEP_M = 27, MAX_TURN = 60;
  const wrap = (a) => ((a % 360) + 540) % 360 - 180;

  /**
   * [roads]: [{ name, cls, oneway, lines: [[[lon, lat], ...], ...] }]. [fix]: { lon, lat, course, kmh }.
   * [prev]: det forrige svar eller null. Svaret er { lon, lat, course, name, dx, dy } eller null (ingen vej passer).
   */
  function snap(roads, fix, prev) {
    const kx = M * Math.cos(fix.lat * R);
    // Holder bilen stille, siger retningen intet, og målingen vandrer. Så bliver den, hvor den er.
    if (prev && fix.kmh < 4 && Math.hypot((fix.lon - prev.lon) * kx, (fix.lat - prev.lat) * M) < 25) return prev;
    let best = null, bestCost = Infinity;
    for (const road of roads) for (const line of road.lines) for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - fix.lon) * kx, ay = (line[i - 1][1] - fix.lat) * M;
      const ex = (line[i][0] - fix.lon) * kx - ax, ey = (line[i][1] - fix.lat) * M - ay, len2 = ex * ex + ey * ey;
      if (len2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, -(ax * ex + ay * ey) / len2)), dx = ax + ex * t, dy = ay + ey * t, d = Math.hypot(dx, dy);
      if (d > (prev ? KEEP_M : MAX_M)) continue;                        // Er bilen først på en vej, holdes der længere fast
      let along = Math.atan2(ex, ey) / R, turn = Math.abs(wrap(along - fix.course)), against = false;
      if (turn > 90) { along += 180; turn = 180 - turn; against = road.oneway === 1; } else against = road.oneway === -1;
      if (turn > MAX_TURN) continue;
      let cost = d + turn * 0.25;
      if (against) cost += 20;                                          // Imod ensretningen
      if (road.cls === 'service' || road.cls === 'track') cost += 6;    // Indkørsler og markveje
      if (prev) cost += 0.8 * Math.hypot(dx - prev.dx, dy - prev.dy) + (road.name && road.name === prev.name ? 0 : 3);
      if (cost < bestCost) {
        bestCost = cost;
        best = { lon: fix.lon + dx / kx, lat: fix.lat + dy / M, course: turn < 40 ? (along + 360) % 360 : fix.course, name: road.name || '', dx, dy };
      }
    }
    return best;
  }

  const api = { snap };
  if (typeof module !== 'undefined') module.exports = api; else root.RoadSnap = api;
})(this);
