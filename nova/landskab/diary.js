/*
 * Rejsedagbogen: Costa Rica som et landskab i mørke, med jeres ture som lysende spor hen over det.
 * Alt ligger i appen (højder, kyst og hovedveje), så dagbogen virker uden net.
 *
 * Appen styrer den gennem novaDiary: trips(...) når turene er læst, play() for hele historien,
 * select(...) for én tur, film(...) for turfilmen og pad(...) for den del af skærmen, som panelet dækker.
 */
(async function () {
  const LIFT = 4.4;                                   // Bjergene er overdrevet, ellers ser landet fladt ud
  const get = async (f, kind) => { const r = await fetch(f); if (!r.ok) throw new Error(f); return r[kind](); };
  const picture = (f) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = f; });
  const tell = (what, id) => { try { window.NovaDiaryApp && NovaDiaryApp[what](id === undefined ? -1 : id); } catch (e) {} };

  let land, hImg, shadeImg, maskImg;
  try { [land, hImg, shadeImg, maskImg] = await Promise.all([get('cr-land.json', 'json'), picture('cr-height.png'), picture('cr-shade.webp'), picture('cr-mask.png')]); }
  catch (e) { tell('broken'); return; }

  const P = Ribbon.projection(land), M = LIFT / (P.unitKm * 1000);         // meter over havet -> enheder
  const grid = (() => {
    const c = document.createElement('canvas'); c.width = hImg.width; c.height = hImg.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(hImg, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, m = new Float32Array(c.width * c.height);
    for (let i = 0; i < m.length; i++) m[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 8;
    return { w: c.width, h: c.height, m };
  })();
  const high = (x, z) => Ribbon.heightAt(grid, P, x, z);

  let ren;
  try { ren = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); } catch (e) { tell('broken'); return; }
  document.body.prepend(ren.domElement);
  ren.setClearColor(0x060709);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  const U = { grow: { value: 0 }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, dim: { value: 1 }, near: { value: 0 }, lamp: { value: new THREE.Vector3(0, 0, 0) }, day: { value: 1 }, reach: { value: 22 } };

  // ---- Landskabet ----
  {
    const g = new THREE.PlaneGeometry(P.W, P.H, grid.w - 1, grid.h - 1); g.rotateX(-Math.PI / 2);
    g.setAttribute('m', new THREE.BufferAttribute(grid.m, 1));
    const tex = (img) => { const t = new THREE.Texture(img); t.anisotropy = 4; t.needsUpdate = true; return t; };
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U, shade: { value: tex(shadeImg) }, mask: { value: tex(maskImg) }, size: { value: new THREE.Vector2(P.W, P.H) } },
      vertexShader: `attribute float m; uniform float grow; varying vec2 vUv; varying float vM; varying vec2 vP;
        void main() { vUv = uv; vM = m; vP = position.xz; vec3 p = position; p.y = m * ${M.toFixed(8)} * grow; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: `uniform sampler2D shade, mask; uniform float grow, dim; uniform vec2 size; uniform vec3 lamp; uniform float day, reach, near; varying vec2 vUv; varying float vM; varying vec2 vP;
        void main() {
          vec3 k = texture2D(mask, vUv).rgb; float d = (k.r - .502) * 63.75;                 // pixels ind i landet (minus: ude)
          float s = texture2D(shade, vUv).r * 2., w = max(fwidth(d), .02);
          float inside = smoothstep(-w, w, d), h = clamp(vM / 3400., 0., 1.);
          vec3 low = vec3(.088, .125, .145), mid = vec3(.20, .22, .245), top = vec3(.50, .47, .46);
          vec3 c = mix(mix(low, mid, smoothstep(0., .35, h)), top, smoothstep(.3, 1., h)) * mix(1., pow(s, 1.25), grow);
          c = mix(c, vec3(.03, .07, .12), k.b * .85);
          float out_ = max(0., -d);
          vec3 sea = vec3(.020, .026, .036) + vec3(.045, .10, .16) * exp(-out_ * .2);
          sea += vec3(.055, .07, .09) * (1. - smoothstep(0., .06 + w, abs(fract(out_ / 9.) - .5) * 2.)) * exp(-out_ * .07) * step(1., out_);
          vec3 other = (low * .5 * mix(1., s, .7)) + vec3(.02) * h;
          vec3 o = mix(sea, other, smoothstep(.35, .65, k.g) * (1. - k.b));
          vec3 col = mix(o, c, inside);
          col += vec3(.55, .72, .92) * .55 * (1. - smoothstep(0., w * 1.6 + .12, abs(d)));     // kystlinjen
          // Tæt på: højdekurver for hver 100 meter, og en kraftigere for hver 500, så landet står skarpt.
          float hc = vM / 100., hw = max(fwidth(hc), .0001), lines = 1. - smoothstep(.5, 1.5, abs(fract(hc - .5) - .5) / hw);
          float h5 = vM / 500., w5 = max(fwidth(h5), .0001), thick = 1. - smoothstep(.8, 2., abs(fract(h5 - .5) - .5) / w5);
          col += vec3(.42, .60, .72) * max(lines * .16, thick * .30) * smoothstep(.55, 1., near) * smoothstep(.9, .35, hw) * step(20., vM) * inside;
          // Turfilmen: lyset, der kører, farver landet omkring sig.
          float ld = distance(vP, lamp.xy); col += vec3(1., .16, .20) * lamp.z * exp(-ld * ld * reach) * (.05 + .55 * s * h + .12 * s) * inside;
          // Landet dukker frem fra midten, og kanten af kortet forsvinder i mørket.
          float r = length(vP), ring = grow * 9.;
          col *= smoothstep(ring + .3, ring - 1.2, r);
          vec2 e = abs(vP) / size * 2.; float f = max(e.x, e.y);
          gl_FragColor = vec4(mix(vec3(.0235, .0275, .0353), col * mix(1., dim, .25) * day, 1. - smoothstep(.72, .99, f)), 1.);
        }`,
      extensions: { derivatives: true },
    });
    scene.add(new THREE.Mesh(g, mat));
  }

  // ---- Hovedvejene: tynde grå streger, så turene har noget at ligge på ----
  const HUG = 0.006;
  {
    const pts = [];
    for (const r of land.roads) {
      const l = []; for (let i = 1; i < r.length; i += 2) l.push(P.px(r[i] / 8, r[i + 1] / 8));
      const d = Ribbon.dense(l, 0.03);
      for (let i = 1; i < d.length; i++) for (const p of [d[i - 1], d[i]]) pts.push(p[0], high(p[0], p[1]) * M, p[1]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false,
      vertexShader: `uniform float grow; varying float vR; void main() { vR = length(position.xz); vec3 p = position; p.y = p.y * grow + ${HUG}; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); gl_Position.z -= .0012 * gl_Position.w; }`,
      fragmentShader: `uniform float grow, near; varying float vR; void main() { gl_FragColor = vec4(.66, .72, .82, mix(.20, .42, near) * smoothstep(grow * 9., grow * 9. - 1.2, vR)); }`,
    })));
  }

  // ---- Turene ----
  /** [story]: turene tændes én for én, efterhånden som "shown" stiger. Ellers tegnes de med "drawn". */
  function trail(story) {
    const uni = { ...U, shown: { value: 0 }, drawn: { value: 0 }, wide: { value: 1 }, power: { value: 1 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 prev, next; attribute vec4 info; uniform float grow, shown, drawn, wide; uniform vec2 res; varying float vSide, vAt, vEnd, vLen;
        vec4 at(vec3 p) { return projectionMatrix * modelViewMatrix * vec4(p.x, p.y * grow + ${HUG * 1.6}, p.z, 1.); }
        void main() {
          vec4 a = at(prev), b = at(position), c = at(next);
          vec2 d = (c.xy / c.w - a.xy / a.w) * res; float l = length(d); d = l > .0001 ? d / l : vec2(1., 0.);
          b.xy += vec2(-d.y, d.x) * info.x * 13. * wide / res * b.w * 2.; b.z -= .0022 * b.w;
          vSide = info.x; vAt = info.y; vLen = info.w;
          vEnd = ${story ? 'clamp((shown - info.z) / 1.6, 0., 1.)' : 'drawn'}; gl_Position = b;
        }`,
      fragmentShader: `uniform float time, dim, power; varying float vSide, vAt, vEnd, vLen;
        void main() {
          if (vAt > vEnd || vEnd <= 0.) discard;
          float s = abs(vSide), core = 1. - smoothstep(.10, .20, s), glow = pow(max(0., 1. - s), 2.6);
          float tip = vEnd < .999 ? exp(-(vEnd - vAt) * vLen * 7.) : 0.;                                    // Spidsen, mens turen tegnes
          float go = fract(time * .05 / max(.35, sqrt(vLen)) ), run = exp(-pow((vAt - go * 1.2 + .1) * vLen * 9., 2.)) * step(.999, vEnd);   // Et lys, der kører turen
          vec3 c = vec3(1., .10, .20) * (glow * .42 + core * .75) + vec3(1., .75, .7) * (core + glow * .7) * (tip * 1.4 + run * .9);
          gl_FragColor = vec4(c * ${story ? 'dim' : 'power'}, 1.);
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
    return { uni, set(lines, joined) {
      const r = Ribbon.ribbons(lines, joined), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3)); g.setAttribute('prev', new THREE.BufferAttribute(r.prev, 3));
      g.setAttribute('next', new THREE.BufferAttribute(r.next, 3)); g.setAttribute('info', new THREE.BufferAttribute(r.info, 4)); g.setIndex(new THREE.BufferAttribute(r.index, 1));
      mesh.geometry.dispose(); mesh.geometry = g; mesh.visible = r.index.length > 0;
    } };
  }
  const all = trail(true), one = trail(false);
  const flatten = (route, step) => { const l = []; for (let i = 0; i + 1 < route.length; i += 2) l.push(P.xz(route[i], route[i + 1])); return { flat: l, line: Ribbon.dense(l, step).map(([x, z]) => [x, high(x, z) * M, z]) }; };

  // ---- Lyset, der kører turen i filmen, og ringen, der breder sig, når den er fremme ----
  const dot = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), q = g.createRadialGradient(64, 64, 1, 64, 64, 64);
    q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.09, 'rgba(255,235,230,1)'); q.addColorStop(0.16, 'rgba(255,70,90,.6)'); q.addColorStop(0.45, 'rgba(255,30,60,.14)'); q.addColorStop(1, 'rgba(255,20,50,0)');
    g.fillStyle = q; g.fillRect(0, 0, 128, 128);
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, opacity: 0 }));
    m.renderOrder = 5; m.visible = false; scene.add(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 96), new THREE.MeshBasicMaterial({ color: 0xff2346, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.renderOrder = 4; ring.visible = false; scene.add(ring);
    return { m, ring };
  })();

  // ---- Navnene ----
  const box = document.getElementById('names'); let names = [];
  function setNames(list) {
    box.textContent = '';
    names = list.map(([name, lat, lon, kind, when]) => {      // kind: 2 = har været der, 1 = sted, 0 = by. when: 0-1, hvornår filmen kommer forbi
      const e = document.createElement('div'), [x, z] = P.xz(lat, lon); e.textContent = name; if (kind === 2) e.className = 'lit'; box.append(e);
      return { e, kind, at: new THREE.Vector3(x, 0, z), y: high(x, z) * M, w: name.length * 8 + 14, on: false, when: when === undefined ? -1 : when, lit: kind === 2 };
    }).sort((a, b) => b.kind - a.kind);
  }
  const v3 = new THREE.Vector3();
  function placeNames() {
    let tipX = -1e9, tipY = 0; if (dot.m.visible) { v3.copy(dot.m.position).project(cam); tipX = (v3.x + 1) / 2 * innerWidth; tipY = (1 - v3.y) / 2 * innerHeight; }
    const taken = [], w = innerWidth - padR, h = innerHeight - padB, close = view.dist < 7;
    for (const n of names) {
      // I filmen lyser et navn først op, når turen kommer forbi.
      const lit = n.kind === 2 && (!movie || one.uni.drawn.value >= n.when);
      if (lit !== n.lit) { n.lit = lit; n.e.className = lit ? 'lit' : ''; }
      v3.copy(n.at); v3.y = n.y * U.grow.value + 0.02; v3.project(cam);
      let x = (v3.x + 1) / 2 * innerWidth; const y = (1 - v3.y) / 2 * innerHeight;
      if (Math.abs(y - tipY) < 26) { const d = Math.abs(x - tipX); if (d < 60) x += 26 * (1 - Math.max(0, d - 30) / 30); }   // Lyset må ikke dække navnet
      if (movie && movie.landed && Math.abs(y - tipY) < 26 && x < tipX && x + n.w > tipX - 20) x = tipX + 26;
      let on = U.grow.value > 0.9 && x > 24 && x + n.w < w && y > 20 && y < h - 20 && !(x < 330 && y < 115) && (n.kind === 2 || close);
      // I den rækkefølge, de betyder noget. Navne, der ville ligge oven i et andet, vises ikke.
      if (on && taken.some((t) => Math.abs(t[1] - y) < 20 && x < t[0] + t[2] && t[0] < x + n.w)) on = false;
      if (on) taken.push([x, y, n.w]);
      if (on !== n.on) { n.on = on; n.e.style.opacity = on ? 1 : 0; }
      if (on) n.e.style.transform = `translate(${x.toFixed(1)}px,${(y - 9).toFixed(1)}px)`;
    }
  }

  // ---- Kameraet ----
  let padR = 0, padB = 0;
  const HOME = { x: 0.05, z: 0.1, dist: 17, yaw: -0.16, pitch: 0.95 };
  const view = { ...HOME, dist: 24, pitch: 1.3 }, goal = { ...HOME };
  let homeDist = 17;
  // Panelet glider ind i filmen, og så glider billedets midte med.
  let offR = 0, offB = 0;
  function aim() { cam.setViewOffset(innerWidth, innerHeight, offR / 2, offB / 2, innerWidth, innerHeight); cam.updateProjectionMatrix(); }
  function size() {
    const w = innerWidth, h = innerHeight, px = w * h * devicePixelRatio * devicePixelRatio;
    ren.setPixelRatio(devicePixelRatio * Math.min(1, Math.sqrt([2.4e6, 1.4e6, 0.8e6][level] / px))); ren.setSize(w, h);
    U.res.value.set(w, h); cam.aspect = w / h;
    // Midten af det, der kan ses ved siden af panelet, er kameraets midte.
    if (!movie) { offR = padR; offB = padB; } aim();
    homeDist = fit(P.W * 0.93, P.H * 0.74); if (!chosen) goal.dist = homeDist;
  }
  /** Afstanden, hvor en flade på w gange h enheder fylder det synlige. */
  function fit(w, h) {
    const t = 2 * Math.tan(cam.fov * Math.PI / 360), vw = Math.max(80, innerWidth - padR) / innerHeight, vh = Math.max(80, innerHeight - padB) / innerHeight;
    return Math.max(w / (t * vw), h / (t * vh)) * 1.08;
  }
  let level = 0, chosen = false, touched = 0;
  /** Ligger alle turene tæt (de første uger er det mest byen), så gå tættere på, når historien er fortalt. */
  let extent = null;
  function gather() {
    if (!extent || chosen || touched > told0) return;
    const d = fit(extent.w * 1.6 + 0.5, extent.h * 1.6 + 0.5);
    if (d < homeDist * 0.6) Object.assign(goal, { x: extent.x, z: extent.z, pitch: 0.85, dist: Math.max(3.2, d) });
  }
  let told0 = 0;
  function home() { chosen = false; Object.assign(goal, HOME, { dist: homeDist }); }

  // Én finger drejer, to fingre flytter og zoomer.
  const fingers = new Map(); let pinch = null;
  const el = ren.domElement;
  const middle = () => { const a = [...fingers.values()]; return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) }; };
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = fingers.size === 2 ? middle() : null; });
  el.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId); if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; touched = performance.now();
    if (fingers.size === 1) { goal.yaw -= dx * 0.005; goal.pitch = Math.max(0.35, Math.min(1.5, goal.pitch + dy * 0.004)); }
    else if (fingers.size === 2 && pinch) {
      const m = middle(), s = goal.dist * 2 * Math.tan(cam.fov * Math.PI / 360) / innerHeight, a = goal.yaw, mx = (m.x - pinch.x) * s, my = (m.y - pinch.y) * s;
      goal.x = Math.max(-P.W / 2, Math.min(P.W / 2, goal.x - mx * Math.cos(a) - my * Math.sin(a)));
      goal.z = Math.max(-P.H / 2, Math.min(P.H / 2, goal.z + mx * Math.sin(a) - my * Math.cos(a)));
      zoom(pinch.d / Math.max(20, m.d)); pinch = m;
    }
  });
  const zoom = (k) => { goal.dist = Math.max(1.1, Math.min(homeDist * 1.3, goal.dist * k)); };
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, (e) => { fingers.delete(e.pointerId); pinch = null; });
  el.addEventListener('wheel', (e) => { touched = performance.now(); zoom(Math.exp(e.deltaY * 0.001)); });

  // ---- Historien ----
  let placed = [], count = 0, story = null, told = -1, running = true, grew = 0;
  function play() {
    if (!count) return;
    home(); one.uni.drawn.value = 0; pick = null;
    // Mange ture tændes hurtigere, så historien varer højst 9 sekunder.
    told0 = performance.now(); story = { t: 0, len: Math.min(9, 1.5 + count * 0.4) }; told = -1; all.uni.shown.value = 0;
  }
  let pick = null;

  // ---- Turfilmen ----
  let movie = null, before = null;
  /**
   * Begynder filmen forfra. Panelets plads (til sidst) er dér, hvor hele turen ses. [starts] er kun til
   * rejsefilmen: numrene på de punkter, hvor en ny streg begynder.
   */
  function roll(route, right, bottom, starts) {
    const cuts = [0, ...(starts || []), route.length / 2], parts = cuts.slice(1).map((c, i) => flatten(route.slice(cuts[i] * 2, c * 2), starts ? 0.03 : 0.012));
    const b = Ribbon.bounds(parts.flatMap((p) => p.flat)), line = parts.flatMap((p) => p.line);
    one.set(parts.map((p) => p.line), !!starts); one.uni.drawn.value = 0; pick = null; if (story) { story = null; all.uni.shown.value = count + 2; tell('lit', count); }
    chosen = true; padR = right; padB = bottom;
    const path = line.map((p) => [p[0], p[2]]), far = fit(b.w * (starts ? 1.25 : 1.5) + 0.1, b.h * (starts ? 1.25 : 1.5) + 0.1);
    movie = {
      t: 0, path, told: -1, landed: false, route, right, bottom, starts, steps: starts ? 1000 : 250,
      plan: (starts ? Film.tour : Film.plan)(path, {
        high: (x, z) => high(x, z) * M, from: { ...HOME, dist: homeDist * 0.95, pitch: 1.1 },
        whole: { x: b.x, z: b.z, pitch: 0.8, dist: Math.max(1.25, starts ? Math.min(homeDist * 1.15, far) : far) },
      }),
    };
    const at = [0]; for (let i = 1; i < path.length; i++) at.push(at[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    movie.at = at; offR = offB = 0; aim();
  }
  function tipAt(k) {
    const a = movie.at, s = k * a[a.length - 1]; let i = movie.i || 0; if (a[i] > s) i = 0;
    while (i < a.length - 2 && a[i + 1] < s) i++; movie.i = i;
    const f = a[i + 1] > a[i] ? Math.min(1, (s - a[i]) / (a[i + 1] - a[i])) : 0, p = movie.path;
    return [p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f];
  }
  function playMovie(dt) {
    // Landet er tonet frem, før kameraet dykker.
    if (grew > 0.45) movie.t += dt;
    const p = movie.plan, v = p.at(movie.t); Object.assign(view, { x: v.x, z: v.z, yaw: v.yaw, pitch: v.pitch, dist: v.dist }); view.y = v.y;
    one.uni.drawn.value = v.drawn;
    const over = movie.t > p.arrive, k = ease(dt, 0.7);
    offR += ((over ? movie.right : 0) - offR) * k; offB += ((over ? movie.bottom : 0) - offB) * k; aim();
    const [x, z] = tipAt(v.drawn), y = high(x, z) * M * U.grow.value + 0.012, since = movie.t - p.arrive;
    const on = Math.min(1, Math.max(0, (movie.t - Film.IN + 0.9) / 0.7)), beat = 1 + 0.10 * Math.sin(movie.t * 5);
    dot.m.visible = on > 0; dot.m.position.set(x, y, z); dot.m.material.opacity = on; dot.m.scale.setScalar(view.dist * 0.17 * beat);
    U.reach.value = 26 / (view.dist * view.dist) + 1;
    U.lamp.value.set(x, z, on * (since > 0 ? Math.max(0.45, 1 - since * 0.3) : 1));
    dot.ring.visible = since > 0 && since < 2.4;
    if (dot.ring.visible) { const q = since / 2.4; dot.ring.position.set(x, y, z); dot.ring.scale.setScalar(view.dist * 0.26 * (1 - Math.pow(1 - q, 3)) + 0.001); dot.ring.material.opacity = (1 - q) * 0.9; }
    const n = Math.round(v.drawn * movie.steps); if (n !== movie.told) { movie.told = n; tell('film', n * 1000 / movie.steps); }
    if (!movie.landed && since > 0.6) { movie.landed = true; tell('landed'); }
  }
  function cut() { movie = null; pick = { t: 99 }; view.y = undefined; dot.m.visible = dot.ring.visible = false; U.lamp.value.z = 0; if (before) { setNames(before); before = null; } }

  const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
  let last = 0, busy = 0, busyMs = 0;
  const stats = { fps: 0 };
  function frame(now) {
    requestAnimationFrame(frame);
    if (!running || now - last < 30) { return; }
    const real = now - last, dt = Math.min(0.1, real / 1000); last = now;
    // For langsomt? Så færre pixels.
    busy++; busyMs += Math.min(real, 1000);
    if (busy >= 60) { stats.fps = Math.round(busy * 1000 / busyMs); if (busyMs / busy > 55 && level < 2) { level++; size(); } busy = busyMs = 0; }
    U.time.value += dt; grew = Math.min(1, grew + dt / 2.6); U.grow.value = 1 - Math.pow(1 - grew, 3);
    if (story && grew > 0.75) {
      story.t += dt; const k = Math.min(1, story.t / story.len);
      all.uni.shown.value = k * (count + 1.6);
      const n = Math.min(count, Math.floor(all.uni.shown.value)); if (n !== told) { told = n; tell('lit', n); }
      if (k >= 1) { story = null; gather(); }
    }
    if (pick) { pick.t += dt; const k = Math.min(1, Math.max(0, (pick.t - 0.7) / 2.4)); one.uni.drawn.value = k * k * (3 - 2 * k); }
    U.dim.value += ((movie ? 0 : pick ? 0.16 : 1) - U.dim.value) * ease(dt, 0.4);
    U.day.value += ((movie ? 1.2 + 0.6 * Math.min(1, view.dist / 2.5) : 1) - U.day.value) * ease(dt, 0.8);
    if (movie) playMovie(dt); else {
    const idle = now - touched > 6000 && !fingers.size, sway = idle ? Math.sin(now / 9000) * 0.10 : 0;
    const k = ease(dt, fingers.size ? 0.08 : 0.55);
    for (const a of ['x', 'z', 'pitch']) view[a] += (goal[a] - view[a]) * k;
    view.yaw += (goal.yaw + sway - view.yaw) * ease(dt, fingers.size ? 0.08 : 0.9);
    view.dist *= Math.pow(goal.dist / view.dist, k);
    }
    U.near.value = Math.max(0, Math.min(1, (9 - view.dist) / 6));
    all.uni.wide.value = 0.7; one.uni.wide.value = 1.1;
    const y = (movie ? view.y : high(view.x, view.z) * M) * U.grow.value;
    cam.position.set(view.x + Math.sin(view.yaw) * Math.cos(view.pitch) * view.dist, y + Math.sin(view.pitch) * view.dist, view.z + Math.cos(view.yaw) * Math.cos(view.pitch) * view.dist);
    cam.lookAt(view.x, y, view.z); cam.updateMatrixWorld();
    ren.render(scene, cam); placeNames();
  }

  addEventListener('resize', () => { size(); if (movie) { const m = movie, t = m.t; roll(m.route, m.right, m.bottom, m.starts); movie.t = t; movie.landed = m.landed; } }); size();
  window.novaDiary = {
    /** [trips]: ruter som [bredde, længde, bredde, længde, ...], ældste først. [names]: [navn, bredde, længde, 0-2]. */
    trips(trips, places) {
      count = trips.length;
      const lines = trips.map((r) => flatten(r, 0.035)); all.set(lines.map((l) => l.line)); extent = Ribbon.bounds(lines.flatMap((l) => l.flat)); placed = places || []; setNames(placed); all.uni.shown.value = 0; play();
    },
    play,
    /** Flyv hen til én tur og tegn den. Uden rute: tilbage til hele landet. */
    select(route) {
      if (!route || route.length < 4) { pick = null; one.set([]); home(); return; }
      if (story) { story = null; all.uni.shown.value = count + 2; tell('lit', count); }
      const r = flatten(route, 0.02), b = Ribbon.bounds(r.flat); one.set([r.line]); one.uni.drawn.value = 0;
      pick = { t: 0 }; chosen = true;
      Object.assign(goal, { x: b.x, z: b.z, yaw: HOME.yaw, pitch: 0.82, dist: Math.max(1.5, fit(b.w * 1.35 + 0.1, b.h * 1.35 + 0.1)) });
    },
    /** Turfilmen: rute, navne [navn, bredde, længde, 0-2, hvornår 0-1] og panelets plads, når turen er slut. Uden rute stopper den. [starts]: se roll. */
    film(route, places, right, bottom, starts) {
      if (!route || route.length < 4) { if (movie) { cut(); size(); } return; }
      if (!before) before = placed;
      setNames(places || []); roll(route, right || 0, bottom || 0, starts);
    },
    /** Så meget dækker panelet til højre og forneden (i skærmens punkter). */
    pad(right, bottom) { if (movie) return; padR = right; padB = bottom; size(); },
    run(on) { running = !!on; },
    stats, view: goal, now: () => (movie ? { t: movie.t, len: movie.plan.len } : null),
  };
  requestAnimationFrame(frame);
  tell('ready');
})();
