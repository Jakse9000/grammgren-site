/*
 * Byen omkring bilen: MapLibre tegner gader og bygninger i 3D (OpenFreeMap/OpenStreetMap), og jeres
 * egen bil tegnes oveni med three.js i det samme lærred. Kameraet følger bilen bagfra.
 *
 * Kameraets stilling og bilens størrelse på skærmen (pose) er de samme tal, som 3D-visningen af den
 * parkerede bil ender på (se index.html). Derfor kan de to billeder bytte plads, uden at det ses.
 */
(function () {
  // Så langt hælder kameraet, at horisonten ligger en femtedel nede i billedet, med plads til bjergene over byen.
  const PITCH = 73, FOV = 36.87, CAR_M = 4.4;
  // Så tæt på er kortet i byen. Bilen tegnes ca. 3,5 gange sin rigtige størrelse: i samme skala som byen
  // ville den kun være en lille prik, og meget større ligner den en kæmpe mellem husene.
  const CITY_ZOOM = 19.4;
  /** Bilens længde i pixels, og hvor langt under midten den står. Afhænger kun af panelets størrelse. */
  function pose(w, h) {
    const len = Math.max(84, Math.min(0.22 * h, 0.3 * w));
    return { len, offY: 0.2 * h, dist: 0.5 / Math.tan(FOV * Math.PI / 360) * h * CAR_M / len, elevation: (90 - PITCH) * Math.PI / 180, fov: FOV };
  }

  // ---- Solen: højde og retning i grader, ud fra tid og sted ----
  function sun(ms, lat, lon) {
    const r = Math.PI / 180, d = ms / 86400000 - 10957.5;
    const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
    const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r;
    const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
    const ha = ((280.46062 + 360.98564737 * d + lon) % 360) * r - ra;
    const alt = Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha));
    const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat * r) - Math.sin(lat * r) * Math.cos(ha));
    return { alt: alt / r, az: (az / r + 360) % 360 };
  }

  // ---- Farver: nat, skumring og dag. Også dagen er dæmpet, så skærmen ikke blænder ----
  const NIGHT = { bg: '#0a0c11', green: '#0d1714', water: '#0a1b2e', r1: '#262c38', r2: '#38414f', r3: '#56627a', b0: '#1c212e', b1: '#323d54', b2: '#6278a4', text: '#c3ccda', halo: '#07080a', light: '#b4c4de', li: 0.5, sky: '#070a14', horizon: '#223054' };
  const DUSK = { bg: '#15131d', green: '#18231f', water: '#20284a', r1: '#373243', r2: '#4f4860', r3: '#7d7088', b0: '#2b2a40', b1: '#57496c', b2: '#b98791', text: '#eee2e4', halo: '#0d0a12', light: '#ffd2b4', li: 0.55, sky: '#2a2450', horizon: '#e8703f' };
  const DAY = { bg: '#39434f', green: '#3c5a49', water: '#3b6c94', r1: '#586377', r2: '#7a89a2', r3: '#a9b8cf', b0: '#7787a0', b1: '#9cadc7', b2: '#d3deee', text: '#ffffff', halo: '#1f2731', light: '#fff6e8', li: 0.4, sky: '#4d86c4', horizon: '#c4dbf0' };
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16));
  const mix = (a, b, t) => {
    const o = {};
    for (const k in a) {
      if (typeof a[k] === 'number') o[k] = a[k] + (b[k] - a[k]) * t;
      else { const x = hex(a[k]), y = hex(b[k]); o[k] = '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
    }
    return o;
  };
  const ramp = (a, b, x) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  const palette = (alt) => alt < 0 ? mix(NIGHT, DUSK, ramp(-9, -1, alt)) : mix(DUSK, DAY, ramp(1, 12, alt));

  // ---- Kortkilden. Adressen på fliserne skifter hver uge, så den hentes ved hver start ----
  const PLANET = 'https://tiles.openfreemap.org/planet';
  /** Adressen på kortfliserne. Uden dækning bruges den sidst kendte, så fliser i browserens mellemlager kan findes. */
  async function tiles() {
    try {
      const r = await fetch(PLANET); if (!r.ok) throw new Error('HTTP ' + r.status);
      const t = (await r.json()).tiles;
      try { localStorage.setItem('fliser', JSON.stringify(t)); } catch (e) {}
      return { tiles: t, live: true };
    } catch (e) {
      let old = null; try { old = JSON.parse(localStorage.getItem('fliser')); } catch (x) {}
      return { tiles: old || [PLANET + '/ukendt/{z}/{x}/{y}.pbf'], live: false };
    }
  }

  // ---- Kortets stil ----
  // Bredder i meter, så veje og huse passer sammen. En anelse bredere end i virkeligheden, så de er lette at se.
  const wide = (m) => ['interpolate', ['exponential', 2], ['zoom'], 12, Math.max(0.6, m * 0.07), 16, m * 0.85, 20, m * 13.6];
  const road = (id, cls, w) => ({
    id, type: 'line', source: 'o', 'source-layer': 'transportation',
    filter: ['all', ['in', ['get', 'class'], ['literal', cls]], ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': wide(w) },
  });
  const height = ['coalesce', ['get', 'render_height'], 5];
  // Højhuse tegnes lavere end i virkeligheden: 60 meter bliver til 32. Ellers dækker et enkelt hus hele udsigten.
  const low = (m) => ['interpolate', ['linear'], m, 0, 0, 12, 12, 212, 96];
  const line = (pts) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
  function style(source, start) {
    return {
      version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { o: source, trail: { type: 'geojson', lineMetrics: true, data: line([start, start]) } },
      layers: [
        { id: 'bg', type: 'background' },
        { id: 'green', type: 'fill', source: 'o', 'source-layer': 'landcover' },
        { id: 'park', type: 'fill', source: 'o', 'source-layer': 'park' },
        { id: 'water', type: 'fill', source: 'o', 'source-layer': 'water' },
        { id: 'river', type: 'line', source: 'o', 'source-layer': 'waterway', paint: { 'line-width': wide(8) } },
        road('r0', ['service', 'track'], 5), road('r1', ['minor'], 9), road('r2', ['tertiary', 'secondary'], 12), road('r3', ['primary', 'trunk', 'motorway'], 15),
        { id: 'glow', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': 46, 'line-blur': 38, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(230,0,35,0)', 1, 'rgba(230,0,35,.6)'] } },
        { id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': 7, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(230,0,35,0)', 1, '#ff2346'] } },
        { id: 'buildings', type: 'fill-extrusion', source: 'o', 'source-layer': 'building', minzoom: 14,
          paint: { 'fill-extrusion-height': low(height), 'fill-extrusion-base': low(['coalesce', ['get', 'render_min_height'], 0]), 'fill-extrusion-opacity': 0.92 } },
        { id: 'names', type: 'symbol', source: 'o', 'source-layer': 'transportation_name', minzoom: 14,
          layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 15, 'text-pitch-alignment': 'viewport', 'symbol-spacing': 420 }, paint: { 'text-halo-width': 1.6 } },
      ],
    };
  }

  /**
   * [car] er en kopi af bilen med fronten mod +x og hjulene på y = 0. [opts.env] er rummet, der spejles i lakken.
   * [opts.life] er bilens bevægelse (carlife.js): hjul, bremselys og hældning.
   * [opts.onState] får 'ok', når der er kort at se, 'empty' uden dækning, og 'failed', hvis enheden ikke kan.
   */
  function create(el, THREE, car, opts) {
    const START = opts.start, life = opts.life, move = CarLife.rig(car);
    let fix = null, pos = START.slice(), head = 0, bearing = 0, kmh = 0, zoom = CITY_ZOOM;
    let shown = false, carShown = false, land = 0, lookYaw = 0, lookZoom = 0, lookUntil = 0;
    let level = 0, day = null, dark = 1, dirty = true, dead = false;
    const map = new maplibregl.Map({
      container: el, style: style({ type: 'vector', tiles: opts.source.tiles, maxzoom: 14 }, START), center: START, zoom, pitch: PITCH, maxPitch: 75, bearing: 0,
      interactive: false, attributionControl: false, antialias: true, trackResize: false, fadeDuration: 200, maxTileCacheSize: 60, pixelRatio: ratio(),
    });
    // Kortet tegner ikke selv, når det har lyst. Det beder om et billede, og løkken herunder tegner højst 30 i sekundet.
    map.triggerRepaint = () => { dirty = true; };
    function ratio() {
      // Som 3D-bilen: et loft over antallet af pixels. Trappes ned, hvis enheden ikke kan følge med.
      const px = Math.max(1, el.clientWidth * el.clientHeight), cap = [1.3e6, 0.8e6, 0.45e6][level || 0];
      return Math.max(0.5, Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(cap / px)));
    }

    // ---- Himlen og bjergene (horizon.js), tegnet efter gader og gadenavne og før husene, så det fjerne toner ud ----
    let far = null, look = null, ren = null;
    const eye = () => Horizon.view(el.clientWidth, el.clientHeight, PITCH, FOV, pose(el.clientWidth, el.clientHeight).offY, 40075017 * Math.cos(pos[1] * Math.PI / 180) / (512 * Math.pow(2, map.getZoom())));
    function painter(m, gl) {
      if (ren) return ren;
      ren = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl });
      ren.autoClear = false; ren.outputEncoding = THREE.sRGBEncoding; ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = 1.1;
      return ren;
    }
    function begin() { const c = map.getCanvas(); ren.resetState(); ren.setViewport(0, 0, c.width / ren.getPixelRatio(), c.height / ren.getPixelRatio()); }
    const land3d = {
      id: 'land', type: 'custom', renderingMode: '3d', onAdd: painter,
      render() { if (far) { begin(); far.draw(ren, eye(), bearing + lookYaw, pos[1], pos[0]); ren.resetState(); } },
    };
    Horizon.load(opts.dir || '').then((g) => { if (dead) return; far = Horizon.create(THREE, el, g); if (look) far.paint(...look); dirty = true; });

    // ---- Bilen som et lag i kortet ----
    const T = { cold: [] }, HALF = Math.PI / 2;
    function glowTexture(draw, w, h) {
      const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return new THREE.CanvasTexture(c);
    }
    const flat = (tex, w, l, x, y, additive, color) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ map: tex, color: color || 0xffffff, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
      m.rotation.set(-HALF, 0, -HALF); m.position.set(x, y, 0); return m;
    };
    /**
     * Gør bilens dele klar til kortet, mens den parkerede bil vises: få ad gangen og klippet ned til én pixel,
     * så det ikke ses. Ellers skal grafikken klargøre ca. 20 programmer på én gang, midt i overgangen, og billedet står stille.
     */
    function warmCar() {
      const all = [], t0 = performance.now(); T.scene.traverse((o) => { if (o.isMesh) all.push([o, o.visible]); });
      all.forEach(([o]) => { o.visible = false; });
      T.ren.setScissorTest(true); T.ren.setScissor(0, 0, 1, 1);
      while (T.cold.length && performance.now() - t0 < 8) {
        const o = T.cold.pop(), cull = o.frustumCulled; o.visible = true; o.frustumCulled = false; T.ren.render(T.scene, T.cam); o.visible = false; o.frustumCulled = cull;
      }
      T.ren.setScissorTest(false); T.ren.resetState();
      all.forEach(([o, v]) => { o.visible = v; });
      if (T.cold.length) dirty = true;
    }
    const layer = {
      id: 'car', type: 'custom', renderingMode: '3d',
      onAdd(m, gl) {
        T.cam = new THREE.Camera(); T.scene = new THREE.Scene();
        T.ren = painter(m, gl);
        const pm = new THREE.PMREMGenerator(T.ren); T.scene.environment = pm.fromScene(opts.env, 0.04).texture; pm.dispose();
        T.sun = new THREE.DirectionalLight(0xffffff, 1.2); T.sky = new THREE.HemisphereLight(0xdfeaff, 0x1a1c22, 0.6); T.scene.add(T.sun, T.sky);
        const back = new THREE.DirectionalLight(0xfff1e4, 1.3); back.position.set(-6, 4, 0); T.scene.add(back); // Som i index.html
        T.car = new THREE.Group(); T.scene.add(T.car);
        const soft = (rgb) => glowTexture((g) => { const q = g.createRadialGradient(64, 64, 6, 64, 64, 64); q.addColorStop(0, `rgba(${rgb},1)`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }, 128, 128);
        T.car.add(flat(soft('0,0,0'), 3.4, 6.4, 0, 0.02, false));
        T.brake = flat(soft('225,0,20'), 3.6, 3.2, -3.0, 0.05, false); T.car.add(T.brake);
        // To lyskegler på vejen foran bilen.
        const beam = glowTexture((g) => {
          const im = g.createImageData(128, 256);
          for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) {
            const d = (255 - y) / 255, w = 5 + 24 * d; let v = 0;       // d: 0 ved lygten, 1 længst væk
            for (const c of [50, 78]) v += Math.exp(-Math.pow((x - c) / w, 2));
            v *= Math.pow(1 - d, 1.4) * Math.min(1, d * 12) * Math.min(1, x / 14, (127 - x) / 14);
            const i = 4 * (y * 128 + x); im.data[i] = 255; im.data[i + 1] = 244; im.data[i + 2] = 220; im.data[i + 3] = Math.min(255, 150 * v);
          }
          g.putImageData(im, 0, 0);
        }, 128, 256);
        T.beam = flat(beam, 9, 17, 8.6, 0.06, true); T.aim = new THREE.Group(); T.aim.position.x = 1.8; T.aim.add(T.beam); T.car.add(T.aim);
        T.car.add(car);
        T.wet = Rain.splashes(THREE); T.car.add(T.wet.mesh);
        T.fall = Rain.streaks(THREE, 420); T.air = new THREE.Scene(); T.air.add(T.fall.mesh); T.flat = new THREE.Camera();
        T.scene.traverse((o) => { if (o.isMesh && o.visible) T.cold.push(o); });
        lightUp();
      },
      render(gl, mx) {
        if (!carShown && !T.cold.length) return;
        const mc = maplibregl.MercatorCoordinate.fromLngLat(pos, 0);
        // Ved højere fart ses mere af vejen, og bilen bliver lidt mindre sammen med byen.
        const s = pose(el.clientWidth, el.clientHeight).len * Math.pow(2, (zoom - CITY_ZOOM) * 0.6) / CAR_M / (512 * Math.pow(2, map.getZoom()));
        const l = new THREE.Matrix4().makeTranslation(mc.x, mc.y, 0).scale(new THREE.Vector3(s, -s, s))
          .multiply(new THREE.Matrix4().makeRotationX(HALF)).multiply(new THREE.Matrix4().makeRotationY(HALF - head * Math.PI / 180));
        T.cam.projectionMatrix.fromArray(mx.defaultProjectionData ? mx.defaultProjectionData.mainMatrix : mx).multiply(l);
        // Kortets matrix rummer både kamera og linse. Kameraets sted regnes ud af den, så genskinnet i lakken passer.
        const eye = new THREE.Vector4(0, 0, 1, 0).applyMatrix4(T.cam.projectionMatrix.clone().invert());
        T.cam.position.set(eye.x / eye.w, eye.y / eye.w, eye.z / eye.w);
        T.cam.projectionMatrix.multiply(new THREE.Matrix4().makeTranslation(T.cam.position.x, T.cam.position.y, T.cam.position.z));
        T.cam.projectionMatrixInverse.copy(T.cam.projectionMatrix).invert();
        move(life.state); T.aim.rotation.y = -life.state.steer * 0.6;       // Lyset peger lidt ind i svinget
        T.beam.material.opacity = 0.25 + 0.75 * dark; T.beam.visible = dark > 0.15; T.brake.material.opacity = 0.15 * dark + 0.75 * life.state.brake;
        // Våd vej spejler baglyset længere bagud.
        const W = opts.weather.state, t = last / 1000, side = W.wind * Math.sin((W.from + 180 - bearing - lookYaw) * Math.PI / 180); T.brake.scale.y = 1 + 0.9 * W.wet; T.brake.position.x = -3 - 1.4 * W.wet;
        T.wet.set(t, level ? 0 : W.rain * (1 - ramp(15, 45, kmh)), along); T.fall.set(t, W.rain * land * (level ? 0.5 : 1), side, kmh, el.clientWidth, el.clientHeight, 0.62 + 0.38 * dark);
        begin();
        if (!carShown) { warmCar(); return; }
        T.cold.length = 0;
        // Bilen ses altid, også når et højt hus står mellem den og kameraet.
        // Dråberne på lakken er for små til at ses herfra, så dem slipper grafikken for.
        const drops = Rain.water.wWet.value; Rain.water.wWet.value = 0;
        T.ren.clearDepth(); T.ren.render(T.scene, T.cam); if (T.fall.mesh.visible) T.ren.render(T.air, T.flat); T.ren.resetState(); Rain.water.wWet.value = drops;
      },
    };

    // ---- Lyset følger solen ----
    function lightUp() {
      const at = opts.now ? opts.now() : Date.now(), s = sun(at, pos[1], pos[0]), W = opts.weather.state, m = Weather.moon(at, pos[1], pos[0]);
      const key = [s.alt * 2, s.az / 4, m.alt, m.az / 2, W.cloud * 16, W.rain * 12, W.wet * 6, W.fog * 6].map(Math.round).join(':');
      if (key === day || !map.getLayer('buildings')) return;
      day = key;
      const c = Weather.mood(palette(s.alt), W), up = s.alt > -4, byMoon = !up && m.alt > 3, az = up ? s.az : byMoon ? m.az : 220, pol = up ? Math.min(75, 90 - Math.max(8, s.alt)) : byMoon ? Math.min(70, 90 - m.alt) : 40;
      dark = 1 - ramp(-1, 9, s.alt);
      const P = (id, k, v) => map.setPaintProperty(id, k, v);
      P('bg', 'background-color', c.bg); P('green', 'fill-color', c.green); P('park', 'fill-color', c.green); P('water', 'fill-color', c.water); P('river', 'line-color', c.water);
      P('r0', 'line-color', c.r1); P('r1', 'line-color', c.r1); P('r2', 'line-color', c.r2); P('r3', 'line-color', c.r3);
      P('buildings', 'fill-extrusion-color', ['interpolate', ['linear'], height, 0, c.b0, 14, c.b1, 50, c.b2]);
      P('names', 'text-color', c.text); P('names', 'text-halo-color', c.halo);
      map.setLight({ anchor: 'map', color: c.light, intensity: c.li, position: [1.3, az, pol] });
      look = [c, s.az, s.alt, dark, { az: m.az, alt: m.alt, shown: Weather.shownAlt(m.alt) }]; if (far) far.paint(...look);
      el.style.background = c.bg;
      if (T.sun) {
        // Bilens verden drejer med bilen, så solens retning regnes ud fra kursen i step().
        T.az = az; T.pol = pol; T.sun.color.set(mix({ c: '#ffffff' }, { c: c.light }, 0.3).c); T.sun.intensity = 1.2 + 0.8 * (1 - dark); T.sky.intensity = 0.55 + 0.5 * (1 - dark);
      }
    }

    // ---- Vejen under bilen (se roadsnap.js) ----
    let onRoad = null;
    const DRIVABLE = ['service', 'track', 'minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'], roadTiles = new Map();
    /** Vejene i kortflisen, læst én gang pr. flise. Null, til flisen er hentet. */
    function roadsIn(x, y) {
      const key = x + '/' + y; if (roadTiles.has(key)) return roadTiles.get(key);
      if (!map.getSource('o')) return null;
      const found = map.querySourceFeatures('o', { sourceLayer: 'transportation', filter: ['!=', ['get', 'brunnel'], 'tunnel'] })
        .filter((f) => f.tile.z === 14 && f.tile.x === x && f.tile.y === y);
      if (!found.length) return null;
      const roads = found.filter((f) => DRIVABLE.includes(f.properties.class) && /LineString/.test(f.geometry.type)).map((f) => ({
        name: f.properties.class, cls: f.properties.class, oneway: f.properties.oneway || 0,
        lines: f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates }));
      roadTiles.set(key, roads); if (roadTiles.size > 12) roadTiles.delete(roadTiles.keys().next().value);
      return roads;
    }
    function roadsNear(lon, lat) {
      const n = 16384, r = lat * Math.PI / 180, m = 28 / (40075017 * Math.cos(r) / n);       // 28 meter målt i fliser
      const x = (lon + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n, out = [];
      for (let i = Math.floor(x - m); i <= Math.floor(x + m); i++) for (let j = Math.floor(y - m); j <= Math.floor(y + m); j++) out.push(...(roadsIn(i, j) || []));
      return out;
    }

    // ---- Bevægelsen: GPS'en melder én gang i sekundet, men bilen skal glide ----
    const M = 111320, wrap = (a) => ((a + 540) % 360) - 180, ease = (dt, tau) => 1 - Math.exp(-dt / tau);
    let trail = [], trailAt = 0, along = 0;
    function step(dt, now) {
      let moving = life.step(now);
      if (fix) {
        const age = Math.min(2.5, (now - fix.t) / 1000), v = now - fix.t > 4000 ? 0 : fix.kmh / 3.6, a = fix.course * Math.PI / 180, cl = Math.cos(pos[1] * Math.PI / 180);
        const vx = Math.sin(a) * v, vy = Math.cos(a) * v;
        const ex = (fix.lon - pos[0]) * M * cl + vx * age, ey = (fix.lat - pos[1]) * M + vy * age, err = Math.hypot(ex, ey);
        if (err > 250) { pos = [fix.lon, fix.lat]; head = bearing = fix.course; trail = []; moving = true; }
        else if (v > 0 || err > 0.3) {
          // Holder bilen stille, trækkes den kun langsomt mod målingen, så GPS-støj ikke får den til at hoppe.
          const k = ease(dt, v > 0.5 ? 0.7 : 5);
          pos = [pos[0] + (vx * dt + ex * k) / (M * cl), pos[1] + (vy * dt + ey * k) / M]; moving = true;
        }
        const dh = wrap(fix.course - head); if (Math.abs(dh) > 0.05) { head += dh * ease(dt, 0.45); moving = true; }
        // Byen drejer lidt efter bilen, så man ser den svinge.
        const db = wrap(head - bearing); if (Math.abs(db) > 0.05) { bearing += db * ease(dt, 0.9); moving = true; }
        const dk = fix.kmh - kmh; kmh += dk * ease(dt, 0.8); along = (along + v * dt / 3.5) % 500;
        // Tættere på i byen, længere ude på landevejen.
        const z = CITY_ZOOM - (carShown ? 1.6 * ramp(30, 100, kmh) : 0); if (Math.abs(z - zoom) > 0.002) { zoom += (z - zoom) * ease(dt, 1.8); moving = true; }
      }
      if (now > lookUntil && (lookYaw || lookZoom)) {
        lookYaw *= 1 - ease(dt, 0.5); lookZoom *= 1 - ease(dt, 0.5); if (Math.abs(lookYaw) < 0.1 && Math.abs(lookZoom) < 0.01) lookYaw = lookZoom = 0; moving = true;
      }
      const tl = shown ? 1 : 0; if (Math.abs(tl - land) > 0.001) { land += (tl - land) * ease(dt, 0.55); moving = true; } else land = tl;
      if (moving && fix) {
        const e = trail[trail.length - 1], cl = Math.cos(pos[1] * Math.PI / 180);
        if (!e || Math.hypot((pos[0] - e[0]) * M * cl, (pos[1] - e[1]) * M) > 3) { trail.push(pos.slice()); if (trail.length > 160) trail.shift(); }
        if (now - trailAt > 160 && trail.length > 1 && map.getSource('trail')) { trailAt = now; map.getSource('trail').setData(line(trail.concat([pos]))); }
      }
      return moving;
    }
    let resized = false, sharp = 0;
    function draw() {
      // Panelet vokser, mens byen toner frem. Kortet følger med i hvert billede.
      if (resized) map.resize();
      const p = pose(el.clientWidth, el.clientHeight);
      if (T.sun) { const a = (T.az - head) * Math.PI / 180, q = T.pol * Math.PI / 180; T.sun.position.set(Math.cos(a) * Math.sin(q) * 8, Math.cos(q) * 8, Math.sin(a) * Math.sin(q) * 8); }
      map.jumpTo({ center: pos, bearing: bearing + lookYaw, zoom: zoom + lookZoom - 1.6 * (1 - land), pitch: PITCH, padding: { top: 2 * p.offY, bottom: 0, left: 0, right: 0 } });
      const t = last / 1000; if (far) far.weather(opts.weather.state, t, Weather.bolt(t));
      resized = dirty = false; drawn = last; map.redraw();
      if (far) far.names(eye(), bearing + lookYaw, pos[1], pos[0], last, land > 0.9);
    }

    // ---- Billeder: højst 30 i sekundet, og ingen, når intet bevæger sig ----
    let last = performance.now(), drawn = 0, litAt = 0, slow = 0, warm = 0, frames = 0, spent = 0; const stats = { fps: 0, level: 0 };
    function loop(now) {
      if (dead) return;
      requestAnimationFrame(loop);
      if (document.hidden || now - last < 31) return;
      if (now - last > 1000) warm = now + 4000;                  // Siden har været skjult
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      if (!shown && land < 0.01 && !dirty) return;
      const m = step(dt, now), W = opts.weather.step(now);
      if (now - litAt > 700) { litAt = now; lightUp(); }
      // Regnen falder, også når bilen holder. Skyer og stjerner flytter sig så langsomt, at et par billeder i sekundet er nok.
      if (shown && (W.rain > 0.01 || now - drawn > 400 || (W.storm && Weather.bolt(now / 1000).on > 0.02))) dirty = true;
      if (!m && !dirty) return;
      draw();
      // De første sekunder siger intet om enheden, og målingen holder pause, mens nye fliser læses ind.
      // Den begynder ikke forfra: under kørsel hentes der fliser hele tiden, og så blev den aldrig færdig.
      if (!shown || land < 0.98) warm = now + 4000;
      if (now > warm && map.areTilesLoaded()) { frames++; spent += dt; }
      if (spent > 3) {
        stats.fps = Math.round(frames / spent); frames = spent = 0;
        // To dårlige målinger i træk: færre pixels, og til sidst uden bygninger og glød.
        slow = stats.fps < 18 ? slow + 1 : 0;
        if (slow >= 2 && level < 2) { slow = 0; quality(level + 1); }
      }
    }
    function quality(n) {
      level = stats.level = n; map.setPixelRatio(ratio());
      if (map.getLayer('glow')) { map.setLayoutProperty('glow', 'visibility', n > 0 ? 'none' : 'visible'); map.setLayoutProperty('buildings', 'visibility', n > 1 ? 'none' : 'visible'); }
      dirty = true;
    }

    // ---- Er der kort at se? ----
    let state = '', bad = 0;
    const tell = (s) => { if (s !== state) { state = s; opts.onState && opts.onState(s); } };
    map.on('sourcedata', (e) => { if (e.sourceId === 'o' && e.tile && e.tile.state === 'loaded') tell('ok'); });
    map.on('error', (e) => { stats.err = String(e.error && e.error.message || e.error); if (e.sourceId === 'o') { bad++; if (state !== 'ok') tell('empty'); } });
    // Fliser, der fejlede uden dækning, hentes igen, når der er gået lidt tid.
    let live = opts.source.live;
    const retry = setInterval(async () => {
      if (!bad || !shown) return;
      bad = 0;
      const next = live ? opts.source : await tiles();
      if (dead || !next.live) { bad = 1; return; }
      live = true; opts.source.tiles = next.tiles; map.getSource('o').setTiles(next.tiles);
    }, 15000);
    map.getCanvas().addEventListener('webglcontextlost', () => { dead = true; tell('failed'); });
    map.on('style.load', () => { map.addLayer(land3d, 'buildings'); map.moveLayer('names', 'land'); map.addLayer(layer); lightUp(); dirty = true; });
    const sunTimer = setInterval(lightUp, 60000);
    requestAnimationFrame(loop);

    // ---- Kig rundt med en finger, zoom med to. Efter lidt tid følger kameraet bilen igen ----
    const touch = new Map();
    el.addEventListener('pointerdown', (e) => { touch.set(e.pointerId, [e.clientX, e.clientY]); try { el.setPointerCapture(e.pointerId); } catch (x) {} });
    el.addEventListener('pointermove', (e) => {
      const p = touch.get(e.pointerId); if (!p) return;
      const gap = () => { const [a, b] = [...touch.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
      const g0 = touch.size === 2 ? gap() : 0; touch.set(e.pointerId, [e.clientX, e.clientY]);
      if (g0) lookZoom = Math.max(-5, Math.min(0.8, lookZoom + Math.log2(gap() / g0))); else lookYaw = wrap(lookYaw - (e.clientX - p[0]) * 0.35);
      lookUntil = performance.now() + 6000; dirty = true;
    });
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, (e) => touch.delete(e.pointerId));

    return {
      stats, map, horizon: () => far,
      /** Ny måling. [course] er null, til bilen har kørt lidt. */
      fix(lat, lon, course, speed) {
        const c = course == null ? (fix ? fix.course : 0) : course, first = !fix;
        // Uden kendt retning kan vejen ikke vælges. Så bruges målingen, som den er.
        onRoad = course == null && !onRoad ? null : RoadSnap.snap(roadsNear(lon, lat), { lon, lat, course: c, kmh: speed || 0 }, onRoad);
        stats.road = onRoad;
        fix = { lat, lon, course: c, kmh: speed || 0, t: performance.now() };
        if (onRoad) { fix.lon = onRoad.lon; fix.lat = onRoad.lat; fix.course = onRoad.course; }
        if (first) { pos = [fix.lon, fix.lat]; head = bearing = fix.course; day = null; lightUp(); }
        dirty = true;
      },
      show(v) { shown = v; if (v && !land && fix) { pos = [fix.lon, fix.lat]; head = bearing = fix.course; } dirty = true; },
      carShown(v) { carShown = v; dirty = true; },
      resize() { resized = dirty = true; clearTimeout(sharp); sharp = setTimeout(() => { if (!dead) { map.setPixelRatio(ratio()); dirty = true; } }, 300); },
      relight() { day = null; lightUp(); dirty = true; }, quality,
      stop() { dead = true; clearInterval(retry); clearInterval(sunTimer); if (far) far.stop(); map.remove(); },
    };
  }

  window.CityMap = { create, pose, sun, palette, tiles };
})();
