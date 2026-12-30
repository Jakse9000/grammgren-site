/*
 * Regnen, tegnet med three.js: striber i luften, ringe på våd vej og dråber på lakken. Hvor meget det regner,
 * kommer fra weather.js. Både den parkerede bil (index.html) og kortet (citymap.js) bruger filen.
 */
(function () {
  const HASH = 'float wHash(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y); }\n';
  // Ringe i vand: giver hældningen (xy) og ringens lys (z) i punktet p, målt i meter.
  const RINGS = HASH + `
    vec3 wRings(vec2 p, float t, float amount) {
      vec3 o = vec3(0.);
      for (int k = 0; k < 2; k++) {
        vec2 q = p / .62 + float(k) * vec2(3.37, 7.11), i = floor(q), f = fract(q) - .5; float h = wHash(i + float(k) * 17.), a = fract(h + t * 1.1), n = floor(h + t * 1.1);
        if (wHash(i + n * 3.7 + 5.) > amount) continue;
        vec2 d = f - (vec2(wHash(i + n), wHash(i + n + 9.)) - .5) * .4; float l = length(d) + 1e-4, r = l - a * .26, w = exp(-r * r * 2600.) * (1. - a) * (1. - a);
        o += vec3(d / l * w * sign(r), w);
      }
      return o;
    }`;

  /** Regnstriber hen over hele billedet. set(...) skal kaldes før hvert billede. */
  function streaks(THREE, count) {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(count * 12), seed = new Float32Array(count * 16), idx = [];
    for (let i = 0; i < count; i++) {
      const s = [Math.random(), Math.random(), Math.pow(Math.random(), 1.6), i / count];
      for (let k = 0; k < 4; k++) { pos.set([k % 2 ? 0.5 : -0.5, k > 1 ? 1 : 0, 0], (i * 4 + k) * 3); seed.set(s, (i * 4 + k) * 4); }
      const o = i * 4; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4)); g.setIndex(idx);
    const u = { t: { value: 0 }, amount: { value: 0 }, slant: { value: 0 }, fan: { value: 0 }, px: { value: new THREE.Vector2(0.002, 0.002) }, tint: { value: new THREE.Color(0xdfe9f7) }, power: { value: 1 } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 seed; uniform float t, amount, slant, fan; uniform vec2 px; varying float vA;
        void main() {
          float z = seed.z, x = seed.x * 2.8 - 1.4, len = mix(.05, .17, z) * (.7 + .5 * amount);
          vec2 dir = vec2(slant + fan * x, -1.); float k = fract(seed.y + t * mix(1.1, 2., z));
          vec2 p = vec2(x, 1.25) + dir * (k * 2.7 - len * position.y); p.x += position.x * px.x * mix(1.1, 2., z);
          vA = mix(.10, .30, z) * (1. - position.y);
          gl_Position = seed.w < amount ? vec4(p, 0., 1.) : vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: 'uniform vec3 tint; uniform float power; varying float vA; void main() { gl_FragColor = vec4(tint, vA * power); }',
    }));
    m.frustumCulled = false; m.renderOrder = 9; m.visible = false;
    return {
      mesh: m,
      /** [amount] 0-1, [side] er vinden på tværs af billedet i km/t (positiv mod højre), [kmh] er bilens fart. */
      set(t, amount, side, kmh, w, h, power) {
        m.visible = amount > 0.01; u.t.value = t % 1000; u.amount.value = Math.min(1, 0.15 + amount * 0.85); u.power.value = Math.min(1, amount * 5) * (power == null ? 1 : power);
        u.slant.value = Math.max(-0.35, Math.min(0.35, side * 0.012)); u.fan.value = Math.min(0.35, kmh * 0.004); u.px.value.set(2 / w, 2 / h);
      },
    };
  }

  /** Ringe på vejen omkring bilen på kortet. */
  function splashes(THREE) {
    const u = { t: { value: 0 }, rain: { value: 0 }, road: { value: 0 } };
    const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float t, rain, road; varying vec2 vP; ${RINGS}
        void main() { float a = 1. - smoothstep(3.5, 8., length(vP)); gl_FragColor = vec4(vec3(.72, .8, .92), wRings(vP * .8 + vec2(road, 0.), t, rain).z * a * .5); }`,
    }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.04; m.visible = false;
    return { mesh: m, set(t, rain, road) { m.visible = rain > 0.02; u.t.value = t % 1000; u.rain.value = rain; u.road.value = road; } };
  }

  /**
   * Vand på lak og ruder: runde dråber på det, der vender opad, og dråber, der løber ned ad siderne.
   * Dråberne er større end i virkeligheden, ellers kunne de ikke ses. Bilen skal stå i scenens midte.
   */
  const water = { wWet: { value: 0 }, wT: { value: 0 } };
  function wetten(mat, glass) {
    if (mat.userData.wet) return; mat.userData.wet = true;
    mat.onBeforeCompile = (s) => {
      s.uniforms.wWet = water.wWet; s.uniforms.wT = water.wT;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wP;').replace('#include <project_vertex>', '#include <project_vertex>\nwP = (modelMatrix * vec4(transformed, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 wP; uniform float wWet, wT; ${HASH}
        vec3 wDrop(vec2 d, float r) { float q = length(d) / r; return vec3(d / r, 1.) * (1. - smoothstep(.75, 1., q)); }
        vec3 wBeads(vec2 p) {
          vec2 i = floor(p), f = fract(p) - .5; float h = wHash(i), a = fract(wHash(i + 11.) + wT * .07);
          if (h > wWet * .8) return vec3(0.);
          return wDrop(f - (vec2(wHash(i + 3.), wHash(i + 7.)) - .5) * .45, (.16 + .22 * wHash(i + 5.)) * smoothstep(0., .2, a) * (1. - smoothstep(.93, 1., a)) + 1e-3);
        }
        vec3 wRuns(vec2 p) {
          float c = floor(p.x), h = wHash(vec2(c, 2.)), y = p.y + wT * (1.2 + 2.2 * h) + .5 * sin(wT * (1. + h) + c) + h * 40., n = floor(y / 9.), v = y - n * 9.;
          if (wHash(vec2(c, n)) > wWet * .75) return vec3(0.);
          float x = fract(p.x) - .5 - .16 * sin(p.y * 1.3 + c * 2.);
          vec3 o = wDrop(vec2(x, (v - 1.) * .72), .3);
          // Sporet efter dråben: en smal stribe, der tørrer ind.
          float k = smoothstep(1., 1.3, v) * (1. - smoothstep(2.5, 6.5, v)), w = .11; o += vec3(x / w, 0., .6) * (1. - smoothstep(.6, 1., abs(x) / w)) * k * .6;
          return o;
        }`).replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
        if (wWet > .01) {
          vec3 wN = inverseTransformDirection(normal, viewMatrix), wA = abs(wN); float up = smoothstep(.45, .7, wN.y);
          vec3 b = wBeads(wP.xz * 15.) + .6 * wBeads(wP.xz * 27. + 5.), side = wA.z > wA.x ? vec3(1., 0., 0.) : vec3(0., 0., 1.);
          vec2 q = vec2(dot(wP, side), wP.y); vec3 r = wRuns(q * vec2(11., 13.)) + .55 * wBeads(q * 22.);
          vec3 bump = mix(side * r.x + vec3(0., r.y, 0.), vec3(b.x, 0., b.y), up); float wM = min(1., mix(r.z, b.z, up));
          vec3 nn = normalize((viewMatrix * vec4(normalize(wN + bump * .75), 0.)).xyz); normal = nn;
          #ifdef USE_CLEARCOAT
            clearcoatNormal = nn;
          #endif
          roughnessFactor = mix(roughnessFactor, .06, wM); diffuseColor.rgb *= 1. - .12 * wWet; ${glass ? 'diffuseColor.a = min(1., diffuseColor.a + .22 * wM); diffuseColor.rgb += .10 * wM;' : ''}
        }`);
    };
    mat.customProgramCacheKey = () => 'vand' + (glass ? 1 : 0); mat.needsUpdate = true;
  }

  window.Rain = { streaks, splashes, wetten, water, RINGS };
})();
