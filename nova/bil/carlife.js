/*
 * Bilens bevægelse: hvor hurtigt hjulene ruller, hvor meget de er drejet, om der bremses, og hvor
 * meget karrosseriet hælder. Alt regnes ud fra farten og kørselsretningen, for bilen fortæller
 * hverken om rattet eller bremsepedalen. Bremselyset er derfor et skøn: det tænder, når farten
 * falder hurtigere, end den gør ved at slippe gassen på flad vej.
 *
 * Både den parkerede bil (index.html) og bilen på kortet (citymap.js) viser de samme tal.
 */
(function (root) {
  const WHEELBASE = 2.65, TYRE = 0.345;       // meter
  // Hurtigere må hjulet ikke dreje på skærmen: ved 30 billeder i sekundet ville egerne ellers se ud
  // til at stå stille eller køre baglæns, som i en gammel western.
  const MAX_SPIN = 13;                         // radianer i sekundet
  const MAX_STEER = 0.5;                       // ca. 29 grader
  const BRAKE_ON = 3, BRAKE_OFF = 1.2;         // km/t under den udglattede fart (ca. 1 m/s² og 0,4 m/s²)
  const wrap = (a) => ((a + 540) % 360) - 180;
  const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));

  function create() {
    const s = { kmh: 0, spin: 0, steer: 0, brake: 0, pitch: 0, lean: 0 };
    let target = 0, slow = 0, braking = false, offFor = 0, last = null;
    let course = null, courseAt = 0, turn = 0, turnAt = -1e9;

    return {
      state: s,
      /** Ny fart i km/t. Ingen fart (null) er det samme som at holde stille. */
      speed(kmh) { target = Math.max(0, Number(kmh) || 0); },
      /** Ny kørselsretning i grader, eller null, når den ikke kendes. [now] er i millisekunder. */
      heading(deg, now) {
        if (deg == null) { course = null; turn = 0; return; }
        const dt = (now - courseAt) / 1000;
        if (course != null && dt > 0.2) turn = dt < 4 ? wrap(deg - course) / dt : 0;
        else if (course != null) return;       // To målinger lige oven i hinanden siger intet om svinget.
        course = deg; courseAt = turnAt = now;
      },
      /** Flytter alt frem til [now]. Svaret er sandt, hvis der er noget nyt at tegne. */
      step(now) {
        const dt = last == null ? 0 : Math.min(0.25, (now - last) / 1000); last = now;
        if (!(dt > 0)) return false;
        const was = Object.assign({}, s);
        s.kmh += (target - s.kmh) * ease(dt, 0.35); if (Math.abs(target - s.kmh) < 0.05) s.kmh = target;
        const v = s.kmh / 3.6;
        if (v > 0.1) s.spin = (s.spin + MAX_SPIN * (1 - Math.exp(-v / TYRE / MAX_SPIN)) * dt) % (2 * Math.PI);

        // Rattet: hvor meget hjulene skal drejes for at give det sving, GPS'en måler ved den fart.
        const known = now - turnAt < 2500 && target > 6;
        const rate = known && Math.abs(turn) > 1.5 ? turn * Math.PI / 180 : 0;
        const want = rate ? clamp(Math.atan(WHEELBASE * rate / Math.max(2, v)), MAX_STEER) : 0;
        s.steer += (want - s.steer) * ease(dt, 0.4); if (!want && Math.abs(s.steer) < 0.002) s.steer = 0;

        // Bremsen. GPS'en måler kun én gang i sekundet, så lyset holdes lidt og blinker ikke mellem målingerne.
        slow += (target - slow) * ease(dt, 0.8); if (Math.abs(target - slow) < 0.05) slow = target;
        const drop = slow - target;
        if (drop > BRAKE_ON) { braking = true; offFor = 0; }
        else if (braking) { offFor = drop > BRAKE_OFF ? 0 : offFor + dt; if (offFor > (target < 1 ? 2.5 : 0.9)) braking = false; }
        const b = braking ? 1 : 0; s.brake += (b - s.brake) * ease(dt, 0.08); if (Math.abs(b - s.brake) < 0.01) s.brake = b;

        // Karrosseriet dykker, når der bremses, sætter sig, når der gasses, og læner sig ud i svinget.
        const dive = clamp((target < 1 && slow < 1 ? 0 : drop) * 0.0028, 0.022), side = clamp(v * rate * 0.006, 0.03);
        s.pitch += (dive - s.pitch) * ease(dt, 0.35); if (!dive && Math.abs(s.pitch) < 0.0002) s.pitch = 0;
        s.lean += (side - s.lean) * ease(dt, 0.5); if (!side && Math.abs(s.lean) < 0.0002) s.lean = 0;
        return Object.keys(s).some((k) => s[k] !== was[k]);
      },
    };
  }

  /** Finder de bevægelige dele i bilen (se index.html), så [apply] kan flytte dem. */
  function rig(car) {
    const get = (n) => car.getObjectByName(n), wheels = ['fl', 'fr', 'rl', 'rr'].map((k) => ({ turn: get('turn-' + k), roll: get('roll-' + k), front: k[0] === 'f' }));
    const body = get('body');
    return (s, extraSteer) => {
      // Fronten peger mod +x, og højre side er +z.
      for (const w of wheels) {
        if (w.roll) w.roll.rotation.z = -s.spin;
        if (w.turn && w.front) w.turn.rotation.y = -(s.steer + (extraSteer || 0));
      }
      if (body) { body.rotation.z = -s.pitch; body.rotation.x = -s.lean; }
    };
  }

  root.CarLife = { create, rig, MAX_STEER, MAX_SPIN };
})(typeof window === 'undefined' ? module.exports : window);
