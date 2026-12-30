/*
 * Bjergene bag byen: Costa Ricas rigtige højder, set fra bilen, med himlen over og navne på vulkanerne.
 * Kortet selv er fladt. Landskabet tager over et par kilometer ude, hvor gaderne alligevel ikke kan ses mere.
 *
 * Øverst står regnestykkerne uden grafik (testes i app/src/test/js/horizon.test.cjs). create(...) nederst
 * tegner med three.js i kortets lærred. citymap.js bestemmer kameraet, så gader og bjerge passer sammen.
 */
(function (root) {
  const RAD = Math.PI / 180, STEP_M = 4;                          // cr-relief.webp har 4 meter pr. trin
  /** Bjergene er lidt højere end i virkeligheden. Det svarer bedre til, hvordan man oplever dem ud ad ruden. */
  const LIFT = 1.2;
  const FAR = 100000, CURVE = 0.87 / (2 * 6371000);               // Jordens krumning, med luftens brydning

  // Navn, højde i meter (kun hvor vi kender den, som i Places.kt), bredde og længde.
  const PEAKS = [
    ['Irazú', 3432, 9.9792, -83.8525], ['Turrialba', 3340, 10.0181, -83.7639], ['Poás', 2697, 10.1977, -84.2308], ['Barva', 2906, 10.1350, -84.1000],
    ['Arenal', 0, 10.4621, -84.7034], ['Tenorio', 0, 10.6728, -85.0150], ['Miravalles', 2028, 10.7483, -85.1528], ['Rincón de la Vieja', 0, 10.8300, -85.3239],
    ['Chirripó', 3821, 9.4841, -83.4887], ['Cerro de la Muerte', 0, 9.5667, -83.7500],
  ];

  const mercY = (lat) => Math.asinh(Math.tan(lat * RAD));
  /** Højderne som et gitter. [d] er billedets punkter (RGBA), [b] er kanterne: { west, east, north, south }. */
  function relief(d, w, h, b) {
    const m = new Int16Array(w * h), water = new Uint8Array(w * h), n = mercY(b.north), s = mercY(b.south);
    for (let i = 0; i < m.length; i++) { m[i] = (d[i * 4] * 256 + d[i * 4 + 1]) * STEP_M; water[i] = d[i * 4 + 2] > 127 ? 1 : 0; }
    const g = {
      w, h, m, water,
      px: (lat, lon) => [(lon - b.west) / (b.east - b.west) * w - 0.5, (n - mercY(lat)) / (n - s) * h - 0.5],
      ll: (x, y) => [Math.atan(Math.sinh(n - (y + 0.5) / h * (n - s))) / RAD, b.west + (x + 0.5) / w * (b.east - b.west)],
      /** Så mange meter er ét punkt i billedet på denne breddegrad. */
      cell: (lat) => (b.east - b.west) / w * 111320 * Math.cos(lat * RAD),
      /** Højden i meter ved punktet x, y. Uden for billedet er alt fladt. */
      atPx(x, y) {
        if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return 0;
        const i = Math.floor(x), j = Math.floor(y), a = x - i, c = y - j, k = j * w + i;
        return (m[k] * (1 - a) + m[k + 1] * a) * (1 - c) + (m[k + w] * (1 - a) + m[k + w + 1] * a) * c;
      },
      at(lat, lon) { const p = g.px(lat, lon); return g.atPx(p[0], p[1]); },
      inside(lat, lon) { const p = g.px(lat, lon); return p[0] >= 0 && p[1] >= 0 && p[0] < w - 1 && p[1] < h - 1; },
    };
    return g;
  }

  /**
   * Kameraet, som kortet bruger det: [pitch] er hældningen (0 = lige ned), [offY] er bilens plads under
   * midten, og [mpp] er meter pr. pixel ved bilen. Vinkler er i radianer, længder på skærmen i pixels.
   */
  function view(w, h, pitch, fov, offY, mpp) {
    const f = h / 2 / Math.tan(fov * RAD / 2), dist = f * mpp, el = (90 - pitch) * RAD;
    const cut = Math.max(1500, Math.min(4000, 10 * dist));          // Her har landskabet afløst det flade kort
    const horizon = h / 2 + offY - f * Math.tan(el);
    // [top] er den største stigning (højde/afstand), der er plads til under navnet øverst i billedet.
    return { w, h, f, dist, el, cx: w / 2, cy: h / 2 + offY, up: dist * Math.sin(el), back: dist * Math.cos(el), cut, rise: cut + 3500, horizon, lift: LIFT, top: Math.max(0.04, (horizon - 70) / f) };
  }
  /** Hvor på skærmen ligger punktet [e] meter øst, [n] nord og [u] oppe, målt fra bilen? Null, hvis det er bag kameraet. */
  function project(v, bearing, e, n, u) {
    const b = bearing * RAD, ahead = e * Math.sin(b) + n * Math.cos(b) + v.back, side = e * Math.cos(b) - n * Math.sin(b), y = u - v.up;
    const z = ahead * Math.cos(v.el) - y * Math.sin(v.el), t = ahead * Math.sin(v.el) + y * Math.cos(v.el);
    return z > 1 ? [v.cx + v.f * side / z, v.cy - v.f * t / z] : null;
  }
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  /** Højden på skærmen af et sted [d] meter væk: over bilen, hævet, og sænket af jordens krumning. Tæt på er alt fladt som kortet. */
  const lifted = (v, m, base, d) => (m - base) * v.lift * smooth(v.cut * 0.5, v.rise, d) - d * d * CURVE;
  /**
   * Hvor meget højderne skal ganges med. Står bilen lige under et højt bjerg, sænkes hele landskabet, så toppen
   * er med i billedet. Alle højder ganges med det samme, så en vulkan beholder sin form.
   */
  function fit(g, v, lat, lon) {
    const p = g.px(lat, lon), c = g.cell(lat), base = g.atPx(p[0], p[1]); let most = 0;
    for (let a = 0; a < 96; a++) {
      const s = Math.sin(a * Math.PI / 48) / c, n = Math.cos(a * Math.PI / 48) / c;
      for (let d = v.cut; d < 45000; d *= 1.07) most = Math.max(most, (g.atPx(p[0] + s * d, p[1] - n * d) - base) * smooth(v.cut * 0.5, v.rise, d) / d);
    }
    return Math.min(LIFT, v.top / Math.max(1e-6, most));
  }

  /** Den højeste celle inden for et par kilometer, så navnet står på toppen, også når koordinaten er krateret. */
  function summit(g, lat, lon) {
    const p = g.px(lat, lon), r = 7; let best = -1, at = null;
    for (let y = Math.round(p[1]) - r; y <= p[1] + r; y++) for (let x = Math.round(p[0]) - r; x <= p[0] + r; x++) {
      const m = x >= 0 && y >= 0 && x < g.w && y < g.h ? g.m[y * g.w + x] : 0; if (m > best) { best = m; at = [x, y]; }
    }
    const l = g.ll(at[0], at[1]); return { lat: l[0], lon: l[1], m: best };
  }
  const away = (lat, lon, lat2, lon2) => [(lon2 - lon) * 111320 * Math.cos((lat + lat2) / 2 * RAD), (lat2 - lat) * 110600];
  /** Kan toppen ses fra bilen, eller står et andet bjerg foran? */
  function sees(g, v, lat, lon, base, top) {
    const [e, n] = away(lat, lon, top.lat, top.lon), d = Math.hypot(e, n), a = g.px(lat, lon), b = g.px(top.lat, top.lon);
    const tilt = (lifted(v, top.m, base, d) - v.up) / d, steps = Math.min(400, Math.ceil(d / 300));
    if (tilt < 0.004) return false;                               // For lav til at skille sig ud
    for (let i = 1; i < steps; i++) {
      const t = i / steps, q = d * t; if (d - q < 2500) break;     // Selve bjerget skygger ikke for sin top
      if ((lifted(v, g.atPx(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), base, q) - v.up) / q > tilt + 0.001) return false;
    }
    return true;
  }
  /** Navnene på de toppe, der kan ses, den tydeligste først. */
  function peaks(g, v, lat, lon, tops) {
    const base = g.at(lat, lon), out = [];
    for (const t of tops) {
      const [e, n] = away(lat, lon, t.lat, t.lon), d = Math.hypot(e, n);
      if (d > 75000 || d < v.rise || !sees(g, v, lat, lon, base, t)) continue;
      out.push({ top: t, e, n, d, u: lifted(v, t.m, base, d), tilt: lifted(v, t.m, base, d) / d });
    }
    return out.sort((a, b) => b.tilt - a.tilt);
  }

  /**
   * Nettet omkring bilen: fint tæt på og grovere længere ude. Punkterne ligger fast på jorden, så bjergene
   * ikke flimrer, mens bilen kører. [x, y] er midten i billedets punkter. Giver x, højde og z i punkter og meter.
   */
  const RINGS = [[1, 0, 52], [2, 24, 68], [4, 32, 84]];              // skridt, hul i midten og rækkevidde (i skridt)
  function net(g, x, y) {
    let nv = 0, ni = 0; for (const [, a, b] of RINGS) { nv += (2 * b + 1) ** 2; ni += ((2 * b) ** 2 - (2 * a) ** 2) * 6; }
    const pos = new Float32Array(nv * 3), index = new Uint32Array(ni); let v = 0, k = 0;
    for (const [s, a, b] of RINGS) {
      const n = 2 * b + 1, first = v / 3;
      for (let j = -b; j <= b; j++) for (let i = -b; i <= b; i++) {
        const px = x + i * s, py = y + j * s; let m = 0;
        if (px >= 0 && py >= 0 && px < g.w && py < g.h) {
          m = g.m[py * g.w + px];
          // Langt ude springes punkter over. Toppene skal med alligevel.
          if (s > 1) { let hi = m; for (let q = -(s >> 1); q <= s >> 1; q++) for (let p = -(s >> 1); p <= s >> 1; p++) { const X = px + p, Y = py + q; if (X >= 0 && Y >= 0 && X < g.w && Y < g.h) hi = Math.max(hi, g.m[Y * g.w + X]); } m = (m + 2 * hi) / 3; }
        }
        pos[v++] = i * s; pos[v++] = m; pos[v++] = j * s;
      }
      for (let j = -b; j < b; j++) for (let i = -b; i < b; i++) {
        if (i >= -a && i < a && j >= -a && j < a) continue;
        const o = first + (j + b) * n + i + b; index[k++] = o; index[k++] = o + n; index[k++] = o + 1; index[k++] = o + 1; index[k++] = o + n; index[k++] = o + n + 1;
      }
    }
    return { pos, index };
  }

  /** Skyernes mønster: blød støj, der passer sammen med sig selv i alle kanter. To forskellige i R og G. */
  function noise(n) {
    const out = new Uint8Array(n * n * 4), grid = (seed) => Array.from({ length: 5 }, (_, o) => {
      const k = 4 << o, a = new Float32Array(k * k); for (let i = 0; i < a.length; i++) { const x = Math.sin((i + 1) * 12.9898 + (o + seed) * 78.233) * 43758.5453; a[i] = x - Math.floor(x); } return a; });
    const sets = [grid(1), grid(9)];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 2; c++) {
      let v = 0, w = 0.5;
      for (let o = 0; o < 5; o++, w /= 2) {
        const k = 4 << o, a = sets[c][o], X = x * k / n, Y = y * k / n, i = Math.floor(X), j = Math.floor(Y), u = smooth(0, 1, X - i), q = smooth(0, 1, Y - j), i2 = (i + 1) % k, j2 = (j + 1) % k;
        v += w * ((a[j * k + i] * (1 - u) + a[j * k + i2] * u) * (1 - q) + (a[j2 * k + i] * (1 - u) + a[j2 * k + i2] * u) * q);
      }
      out[(y * n + x) * 4 + c] = Math.round(Math.max(0, Math.min(1, (v / 0.96875 - 0.5) * 1.5 + 0.5)) * 255); out[(y * n + x) * 4 + 3] = 255;
    }
    return out;
  }

  // ---- Grafikken ----
  /** Henter højderne. Giver null, hvis det ikke går. Så er landet bare fladt under himlen. */
  async function load(dir) {
    const get = (f) => fetch(f).then((r) => { if (!r.ok) throw new Error(f); return r; });
    try {
      const [land, blob] = await Promise.all([get(dir + '../dagbog/cr-land.json').then((r) => r.json()), get(dir + 'cr-relief.webp').then((r) => r.blob())]);
      const img = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const q = c.getContext('2d', { willReadFrequently: true }); q.drawImage(img, 0, 0);
      const g = relief(q.getImageData(0, 0, c.width, c.height).data, c.width, c.height, land); img.close();
      await new Promise((ok) => setTimeout(ok, 30));               // Et pusterum, så billederne på skærmen ikke hakker
      g.slope = slopes(g); return g;
    } catch (e) { console.warn('Bjerge: ' + (e && e.message)); return null; }
  }
  /** Hældningen mod øst og syd i hvert punkt (R, G), højden (B) og vand (A), til lys og skygge. */
  function slopes(g) {
    const { w, h, m, water } = g, out = new Uint8Array(w * h * 4), k = 128 * 0.9 / 600;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const dx = (m[x < w - 1 ? i + 1 : i] - m[x ? i - 1 : i]) * k, dy = (m[y < h - 1 ? i + w : i] - m[y ? i - w : i]) * k;
      out[i * 4] = Math.max(0, Math.min(255, 128 + dx)); out[i * 4 + 1] = Math.max(0, Math.min(255, 128 + dy)); out[i * 4 + 2] = m[i] / 16; out[i * 4 + 3] = water[i] * 255;
    }
    return out;
  }

  /** [el] er kortets element til navnene. Tegnes med draw(...), og names(...) flytter navnene. */
  function create(THREE, el, g) {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(), col = () => ({ value: new THREE.Color() });
    const U = { horizon: col(), sky: col(), low: col(), wet: col(), light: col(), sun: { value: new THREE.Vector3(0, 1, 0) }, dark: { value: 1 }, glow: { value: 0 }, haze: { value: 46000 },
      moon: { value: new THREE.Vector3(0, -1, 0) }, phase: { value: new THREE.Vector3(0, 0, 1) }, disc: { value: new THREE.Vector3(0, -1, 0) }, t: { value: 0 }, cloud: { value: 0.3 }, rain: { value: 0 }, drift: { value: new THREE.Vector2() }, bolt: { value: new THREE.Vector2() } };
    const puffs = new THREE.DataTexture(noise(256), 256, 256, THREE.RGBAFormat); puffs.wrapS = puffs.wrapT = THREE.RepeatWrapping; puffs.magFilter = THREE.LinearFilter; puffs.minFilter = THREE.LinearFilter; puffs.needsUpdate = true;

    // Himlen: farven afhænger af, hvor højt man ser, og nær solen er den varmere.
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { ...U, inv: { value: new THREE.Matrix4() }, puffs: { value: puffs } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'uniform mat4 inv; varying vec3 vD; void main() { gl_Position = vec4(position.xy, 1., 1.); vec4 p = inv * vec4(position.xy, 1., 1.); vD = p.xyz / p.w; }',
      fragmentShader: `uniform vec3 horizon, sky, sun, light, moon, phase, disc; uniform vec2 drift, bolt; uniform float glow, dark, t, cloud, rain; uniform sampler2D puffs; varying vec3 vD;
        float hash(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y); }
        void main() {
          vec3 d = normalize(vD); float e = d.y; if (e < -.036) discard;
          float az = atan(d.x, -d.z) / 6.28319;
          vec3 c = mix(horizon, sky, 1. - exp(-max(e, 0.) * 9.));
          vec2 s = normalize(sun.xz + 1e-5); float near = max(0., dot(normalize(d.xz), s));
          c += light * glow * (pow(near, 6.) * .22 + pow(near, 40.) * .26) * exp(-max(e, 0.) * 7.);
          // Stjernerne: ét felt på himlen har højst én. De blinker svagt og drejer langsomt med natten.
          float night = smoothstep(.75, 1., dark) * smoothstep(.0, .05, e);
          if (night > 0.) {
            vec2 q = vec2(az * 260. + t * .003, e * 41.4), i = floor(q); i.x = mod(i.x, 260.); float h = hash(i);
            vec2 o = fract(q) - .5 - (vec2(hash(i + 31.), hash(i + 57.)) - .5) * .8; float r = length(o * vec2(1.385, 1.385));
            float b = h > .45 ? pow(hash(i + 83.), 5.) * .85 + .15 : 0.;
            c += mix(vec3(1., .86, .72), vec3(.78, .87, 1.), hash(i + 13.)) * night * b * (1. - smoothstep(.02, .055 + .05 * b, r)) * (.75 + .25 * sin(t * (1.5 + 3. * h) + h * 90.));
          }
          // Månen: en kugle, der er lyst op fra den side, hvor solen er.
          vec3 mr = normalize(cross(moon, vec3(0., 1., 0.))), mu = cross(mr, moon); vec2 m = vec2(dot(d, mr), dot(d, mu)) / .0192; float ml = length(m), front = step(0., dot(d, moon));
          if (ml < 7. && moon.y > -.05) {
            float lit = smoothstep(-.06, .22, dot(vec3(m, sqrt(max(0., 1. - ml * ml))), phase)), on = front * (1. - smoothstep(.94, 1.02, ml)), full = .5 + .5 * phase.z;
            float spots = texture2D(puffs, m * .11 + .37).r; vec3 face = vec3(1., .97, .90) * (.78 + .34 * smoothstep(.3, .62, spots));
            c = mix(c, max(c, mix(c, face, mix(.38, 1., dark)) * mix(.12 * dark, 1., lit)), on);
            c += vec3(.55, .62, .8) * front * full * full * dark * .30 * exp(-max(0., ml - 1.) * .75) * (1. - on);
          }
          // Solen, når den står lavt. Den er større end i virkeligheden, som man husker en solnedgang.
          float sd = acos(clamp(dot(d, disc), -1., 1.)) / .021;
          c = mix(c, mix(light, vec3(1., .95, .82), .55) * 1.08, (1. - smoothstep(.92, 1.05, sd)) * step(-.03, disc.y)); c += light * .35 * exp(-max(0., sd - 1.) * .8) * step(-.03, disc.y) * step(1., sd);
          // Skyerne: bløde skyer med flad bund over horisonten, og et tyndt slør højere oppe.
          vec2 k = vec2(az * 8., e * 3.4) + vec2(drift.x, 0.);
          float n = texture2D(puffs, k).r * .72 + texture2D(puffs, k * vec2(3., 2.6) + vec2(-drift.x, .3)).g * .28, need = mix(.80, .22, cloud);
          float body = smoothstep(need, need + .13, n) * smoothstep(.012, .034, e + (n - .5) * .03), veil = smoothstep(.45, .85, texture2D(puffs, vec2(az * 5. + drift.x * .4, e * 7.)).g + (cloud - .5) * .5) * .4 * cloud;
          vec2 toSun = vec2(clamp(dot(cross(d, vec3(0., 1., 0.)), sun) * 2., -1., 1.) * .016, .026);
          float edge = clamp(.5 + (n - texture2D(puffs, k + toSun).r * .72 - texture2D(puffs, (k + toSun) * vec2(3., 2.6) + vec2(-drift.x, .3)).g * .28) * 3.4, 0., 1.);
          vec3 shade = mix(mix(sky, horizon, .55) * mix(.80, .62, cloud), sky * 1.5 + .012, dark * (1. - glow)), top = mix(mix(horizon, vec3(1.), .62), mix(horizon, light, .6), glow); top = mix(top, horizon * .9 + moon.y * .3, dark * (1. - glow)); top = mix(top, horizon, smoothstep(.75, 1., cloud) * .7);
          vec3 puff = mix(shade, top, edge) + light * glow * pow(near, 8.) * .18;
          c = mix(c, mix(horizon, top, .6), veil * smoothstep(.0, .05, e)); c = mix(c, puff, body * .94);
          c = mix(c, horizon * .92, rain * .55 * (1. - smoothstep(0., .13, e)));
          // Et lyn oplyser skyerne indefra.
          float bz = abs(fract(az - bolt.y + .5) - .5); c += vec3(.62, .68, .9) * bolt.x * exp(-bz * bz * 260.) * (.25 + .6 * n) * .7;
          gl_FragColor = vec4(c, smoothstep(-.035, -.022, e));
        }`,
    }));
    sky.frustumCulled = false; sky.renderOrder = 0; scene.add(sky);

    let land = null, at = null;
    if (g) {
      const tex = new THREE.DataTexture(g.slope, g.w, g.h, THREE.RGBAFormat); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...U, slope: { value: tex }, size: { value: new THREE.Vector2(g.w, g.h) }, mid: { value: new THREE.Vector2() }, off: { value: new THREE.Vector2() },
          cell: { value: 300 }, base: { value: 0 }, near: { value: new THREE.Vector2(1500, 5000) }, lift: { value: LIFT } },
        transparent: true, side: THREE.DoubleSide,
        vertexShader: `uniform vec2 size, mid, off, near; uniform float cell, base, lift; varying vec2 vUv; varying float vD, vM;
          void main() {
            vec2 q = (position.xz - off) * cell; vD = length(q); vM = position.y; vUv = (mid + position.xz + .5) / size;
            // De samme tal som i lifted(...).
            float y = (vM - base) * lift * smoothstep(near.x * .5, near.y, vD) - vD * vD * ${CURVE.toExponential(6)};
            gl_Position = projectionMatrix * viewMatrix * vec4(q.x, y, q.y, 1.);
          }`,
        fragmentShader: `uniform sampler2D slope; uniform vec3 horizon, low, wet, light, sun; uniform vec2 near; uniform float dark, haze; varying vec2 vUv; varying float vD, vM;
          void main() {
            float a = smoothstep(near.x * .25, near.x, vD) * (1. - smoothstep(${(FAR * 0.86).toFixed(1)}, ${FAR.toFixed(1)}, vD)); if (a < .004) discard;
            vec4 s = texture2D(slope, vUv); vec2 k = (s.rg - .50196) * 2. / .9 * 3.; vec3 n = normalize(vec3(-k.x, 1., -k.y));
            float h = s.b * 4080., up = max(0., dot(n, sun)), flat_ = max(.12, sun.y);
            // Skoven bliver mørkere opad, og de højeste toppe er bar klippe.
            vec3 c = mix(low, low * vec3(.66, .80, .74), smoothstep(200., 1500., h)); c = mix(c, vec3(dot(low, vec3(.4, .5, .1))) * vec3(1.35, 1.25, 1.18), smoothstep(2300., 3300., h));
            c *= mix(vec3(1.), light, .35) * (mix(.46, .30, dark) + mix(.60, .74, dark) * min(1.7, up / flat_));
            c = mix(c, wet, s.a);
            // Luften: jo længere væk, jo mere ligner bjergene himlen bag dem.
            float air = 1. - exp(-vD / haze);
            c = mix(c, horizon, air * mix(.92, .80, dark));
            gl_FragColor = vec4(c, a);
          }`,
      });
      land = new THREE.Mesh(new THREE.BufferGeometry(), mat); land.frustumCulled = false; land.renderOrder = 1; scene.add(land);
    }

    /** Nettet flyttes først, når bilen har kørt et par kilometer. Altid et helt antal grove skridt, så punkterne ligger fast. */
    function follow(lat, lon) {
      const p = g.px(lat, lon), x = Math.round(p[0] / 4) * 4, y = Math.round(p[1] / 4) * 4, u = land.material.uniforms;
      if (!at || Math.abs(p[0] - at[0]) > 6 || Math.abs(p[1] - at[1]) > 6) {
        const n = net(g, x, y); at = [x, y]; land.geometry.dispose(); land.geometry = new THREE.BufferGeometry();
        land.geometry.setAttribute('position', new THREE.BufferAttribute(n.pos, 3)); land.geometry.setIndex(new THREE.BufferAttribute(n.index, 1));
        u.mid.value.set(x, y);
      }
      u.off.value.set(p[0] - at[0], p[1] - at[1]); u.cell.value = g.cell(lat); u.base.value = g.atPx(p[0], p[1]);
    }

    let lift = 0, goal = LIFT, levelAt = null;
    /** Skalaen ændres blødt, mens bilen kører. */
    function level(v, lat, lon) {
      if (!levelAt || Math.abs(v.top - levelAt[2]) > 0.004 || Math.hypot(...away(lat, lon, levelAt[0], levelAt[1])) > 400) {
        const far = !levelAt || Math.hypot(...away(lat, lon, levelAt[0], levelAt[1])) > 5000; levelAt = [lat, lon, v.top]; goal = fit(g, v, lat, lon); if (far) lift = goal;
      }
      return lift += (goal - lift) * 0.03;
    }

    // ---- Navnene ----
    const tops = g ? PEAKS.map(([name, m, lat, lon]) => ({ name, high: m, ...summit(g, lat, lon) })) : [];
    const box = document.createElement('div'); box.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2'; el.append(box);
    const tags = new Map(); let seen = [], seenAt = 0, where = null;
    function tag(t) {
      if (tags.has(t)) return tags.get(t);
      const d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'), i = document.createElement('i');
      d.style.cssText = 'position:absolute;left:0;top:0;text-align:center;white-space:nowrap;opacity:0;transition:opacity .6s;font-family:Saira,Roboto,sans-serif;color:#fff;text-shadow:0 0 5px #000a,0 1px 2px #000c;line-height:1.15';
      b.style.cssText = 'display:block;font-size:15px;font-weight:600;letter-spacing:.3px'; s.style.cssText = 'display:block;font-size:11.5px;opacity:.85';
      i.style.cssText = 'position:absolute;left:50%;top:100%;width:1px;height:10px;margin-top:2px;background:linear-gradient(#fffc,#fff3)';
      b.textContent = t.name; d.append(b, s, i); box.append(d); const o = { d, s, w: 0, h: 0, on: false }; tags.set(t, o); return o;
    }
    const nr = (m) => String(m).replace(/\B(?=(\d{3})+$)/, '.');
    function names(v, bearing, lat, lon, now, show) {
      if (!g) return;
      const clear = U.haze.value * 1.5;                           // Bjerge, der er væk i regnen, får intet navn
      v.lift = lift || LIFT;
      // Hvem der kan ses, ændrer sig langsomt. Pladsen på skærmen regnes ud i hvert billede.
      if (now - seenAt > 1500 || !where || Math.hypot(...away(lat, lon, where[0], where[1])) > 300) { seenAt = now; where = [lat, lon]; seen = peaks(g, v, lat, lon, tops); }
      const taken = [], base = g.at(lat, lon), used = new Set();
      if (show) for (const p of seen) {
        const [e, n] = away(lat, lon, p.top.lat, p.top.lon), d = Math.hypot(e, n), q = project(v, bearing, e, n, lifted(v, p.top.m, base, d)); if (!q || d > clear) continue;
        const o = tag(p.top), text = (p.top.high ? nr(p.top.high) + ' m · ' : '') + Math.round(d / 1000) + ' km';
        if (o.text !== text) { o.s.textContent = o.text = text; o.w = o.d.offsetWidth; o.h = o.d.offsetHeight; }
        const x = q[0] - o.w / 2, y = q[1] - o.h - 14, r = [x - 8, y - 4, x + o.w + 8, y + o.h + 4];
        if (x < 6 || x + o.w > v.w - 6 || y < 4 || q[1] > v.horizon + 4) continue;
        // Farten står øverst til venstre og gearet øverst til højre.
        if ((x < Math.min(210, v.w * 0.3) || x + o.w > v.w - 90) && y < 110) continue;
        if (taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) continue;
        taken.push(r); used.add(o); o.d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      }
      for (const o of tags.values()) { const on = used.has(o); if (on !== o.on) { o.on = on; o.d.style.opacity = on ? 1 : 0; } }
      box.style.opacity = 1 - 0.45 * U.dark.value;
    }

    const eye = new THREE.Vector3(), aim = (out, az, alt) => out.set(Math.sin(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD), -Math.cos(az * RAD) * Math.cos(alt * RAD));
    const S = new THREE.Vector3(), M = new THREE.Vector3(), R = new THREE.Vector3(); let blow = 0, blowAt = null;
    return {
      grid: g, names, seen: () => seen.map((p) => p.top.name),
      /** Farverne fra citymap.js. [az] og [alt] er solens retning og højde i grader, og [moon] er månens, med dens højde i billedet. */
      paint(c, az, alt, dark, moon) {
        U.horizon.value.set(c.horizon); U.sky.value.set(c.sky); U.low.value.set(c.green).lerp(new THREE.Color(c.b0), 0.25); U.wet.value.set(c.water); U.light.value.set(c.light); U.dark.value = dark;
        // Om natten lyser månen på bjergene. Er den ikke oppe, bruges et svagt lys, så de ikke er helt flade.
        const up = alt > -4, byMoon = !up && moon.alt > 3; aim(U.sun.value, up ? az : byMoon ? moon.az : 220, up ? Math.max(7, alt) : byMoon ? Math.max(15, moon.alt) : 38);
        aim(U.disc.value, az, alt); aim(U.moon.value, moon.az, moon.shown);
        aim(S, az, alt); aim(M, moon.az, moon.alt); R.crossVectors(M, eye.set(0, 1, 0)).normalize(); eye.crossVectors(R, M); U.phase.value.set(S.dot(R), S.dot(eye), -S.dot(M));
         U.glow.value = alt > -8 && alt < 25 ? smooth(-8, 0, alt) * (1 - smooth(8, 25, alt)) : 0;
      },
      /** Vejret fra weather.js. [t] er sekunder, og [bolt] er lynet. Skyerne driver med vinden. */
      weather(s, t, bolt) {
        const dt = blowAt == null ? 0 : Math.max(0, Math.min(1, t - blowAt)); blowAt = t; blow = (blow + dt * (0.0004 + s.wind * 0.00006)) % 1;
        U.t.value = t % 5000; U.cloud.value = s.cloud; U.rain.value = s.rain; U.drift.value.set(blow, 0); U.bolt.value.set(bolt.on * s.storm, bolt.at);
        U.haze.value = 46000 * (1 - 0.8 * Math.max(s.rain, s.fog * 0.95)) * (1 - 0.25 * Math.max(0, s.cloud - 0.7));
      },
      draw(ren, v, bearing, lat, lon) {
        const near = 60, s = near / v.f, b = bearing * RAD;
        if (land) { land.visible = g.inside(lat, lon); if (land.visible) { follow(lat, lon); land.material.uniforms.near.value.set(v.cut, v.rise); land.material.uniforms.lift.value = v.lift = level(v, lat, lon); } }
        cam.projectionMatrix.makePerspective(-v.cx * s, (v.w - v.cx) * s, v.cy * s, -(v.h - v.cy) * s, near, FAR * 1.3); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
        eye.set(-Math.sin(b) * v.back, v.up, Math.cos(b) * v.back); cam.position.copy(eye);
        cam.lookAt(eye.x + Math.sin(b) * Math.cos(v.el), eye.y - Math.sin(v.el), eye.z - Math.cos(b) * Math.cos(v.el)); cam.updateMatrixWorld();
        // Himlen skal kun kende retningen, ikke kameraets sted.
        sky.material.uniforms.inv.value.extractRotation(cam.matrixWorld).multiply(cam.projectionMatrixInverse);
        ren.clearDepth(); ren.render(scene, cam); ren.clearDepth();
      },
      stop() { box.remove(); },
    };
  }

  const api = { relief, view, project, lifted, fit, summit, sees, peaks, net, noise, load, create, PEAKS, LIFT };
  if (typeof module !== 'undefined') module.exports = api; else root.Horizon = api;
})(this);
