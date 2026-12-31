import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CELL } from '../game/plan.js';
import { mulberry32 } from '../game/math.js';

const PAL = ['#ffffff', '#fdf1dc', '#ffd9c7', '#ffc9a8', '#cfeee6', '#bfe3ff', '#ffe9a6', '#e6d8ff', '#f7b7a3', '#a9dccb', '#9fc9f5', '#ffffff', '#f4f7fb'];
const CAPS = ['#ffffff', '#f2f5f9', '#ff8a70', '#34c3b2', '#ffcf4d', '#5aa9f0'];
const GREENS = ['#6fd35b', '#4fbf6a', '#8fe06a', '#3fae7c'];
const CARS = ['#ff6b57', '#ffd24a', '#4aa8ff', '#ffffff', '#35c9a5', '#ff9bc2'];

function prismGeo() { // unit rounded-rect prism, y 0..1
  const r = 0.13, s = new THREE.Shape(); const a = 0.5;
  s.moveTo(-a + r, -a); s.lineTo(a - r, -a); s.quadraticCurveTo(a, -a, a, -a + r); s.lineTo(a, a - r); s.quadraticCurveTo(a, a, a - r, a);
  s.lineTo(-a + r, a); s.quadraticCurveTo(-a, a, -a, a - r); s.lineTo(-a, -a + r); s.quadraticCurveTo(-a, -a, -a + r, -a);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 4 }); g.rotateX(-Math.PI / 2); return g; // z->y
}

function windowMaterial(uLit) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.72 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uLit = uLit;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP; varying vec3 vLN; varying float vSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      mat4 wim = modelMatrix;
      #ifdef USE_INSTANCING
      wim = modelMatrix * instanceMatrix;
      #endif
      vLP = position * vec3(length(wim[0].xyz), length(wim[1].xyz), length(wim[2].xyz)); vLN = normal;
      vSeed = fract(sin(dot(wim[3].xz, vec2(12.9898,78.233)))*43758.5453);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vLP; varying vec3 vLN; varying float vSeed; uniform float uLit; float wLit; float wMask;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float sd = floor(vSeed*61.)/61. + 0.004; vec3 n = normalize(vLN); float side = step(abs(n.y), 0.5);
        float u = abs(n.x) > abs(n.z) ? vLP.z : vLP.x; if (abs(abs(n.x)-abs(n.z)) < 0.9 && abs(n.x*n.z) > 0.02) u = atan(n.z, n.x)*length(vLP.xz);
        vec2 c = vec2(u/3.4 + 0.5, vLP.y/4.2); vec2 f = fract(c); vec2 id = floor(c);
        float wx = smoothstep(0.24,0.3,f.x)*smoothstep(0.76,0.7,f.x), wy = smoothstep(0.3,0.36,f.y)*smoothstep(0.74,0.68,f.y);
        if (sd > 0.78) wx = 1.; else if (sd > 0.6) { wy = smoothstep(0.08,0.14,f.y)*smoothstep(0.92,0.86,f.y); wx = smoothstep(0.3,0.36,f.x)*smoothstep(0.7,0.64,f.x); }
        float dist = gl_FragCoord.z / gl_FragCoord.w;
        float aa = fwidth(c.x)+fwidth(c.y);
        wMask = wx*wy*side*(1.-smoothstep(170.,330.,dist))*(1.-smoothstep(0.18,0.5,aa));
        wLit = step(0.66, h21(id + sd*17.));
        vec3 glass = mix(vec3(0.36,0.56,0.76), vec3(0.66,0.86,0.98), h21(id*1.7+sd));
        diffuseColor.rgb = mix(diffuseColor.rgb, glass, wMask*0.92); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0,0.66,0.26)*wMask*wLit*uLit*0.95;`);
  };
  return m;
}

export class City {
  constructor(scene) {
    this.scene = scene; this.group = null; this.uLit = { value: 0 };
    this.winMat = windowMaterial(this.uLit);
    this.plain = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    this.lampMat = new THREE.MeshStandardMaterial({ color: '#fff2c4', emissive: '#ffc35e', emissiveIntensity: 0 });
    this.geo = { prism: prismGeo(), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 22).translate(0, 0.5, 0), box: new RoundedBoxGeometry(1, 1, 1, 2, 0.12), ball: new THREE.IcosahedronGeometry(1, 2), rock: new THREE.DodecahedronGeometry(1, 1), pole: new THREE.CylinderGeometry(0.5, 0.5, 1, 8).translate(0, 0.5, 0), sphere: new THREE.SphereGeometry(1, 14, 10), cone: new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0) };
  }
  dispose() {
    if (!this.group) return;
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose(); });
    this.group = null;
  }
  setLit(v) { this.uLit.value = v; this.lampMat.emissiveIntensity = v * 2.2; }

  build(plan, path) {
    this.dispose();
    const rng = mulberry32(plan.seed ^ 0x9e3779b9), R = (a, b) => a + rng() * (b - a), pick = (a) => a[Math.floor(rng() * a.length)];
    const G = this.group = new THREE.Group(); this.scene.add(G);
    const geo = this.geo, P = {}, sets = { bridges: [], towers: [], crates: [], floaters: [], bumps: [], landing: null };
    const inst = { prism: [], cyl: [], capP: [], capC: [], box: [], ball: [], rock: [], pole: [], lamp: [], cone: [] };
    const push = (k, x, y, z, sx, sy, sz, color, ry = 0, rx = 0, rz = 0) => inst[k].push({ x, y, z, sx, sy, sz, color, ry, rx, rz });
    const at = (s) => path.at(s, {});
    const mesh = (g, mat, color) => { const m = new THREE.Mesh(g, color ? mat.clone() : mat); if (color) { m.material.color.set(color); m.material.onBeforeCompile = mat.onBeforeCompile; } m.castShadow = true; m.receiveShadow = true; return m; };

    // ---------- clear zones & specials ----------
    const clears = []; const reserved = new Set(); const key = (cx, cz) => cx + ',' + cz;
    const land = plan.segs[plan.segs.length - 1]; const lp = at(land.s0 + land.len * 0.72);
    const LV = path.levelAt(lp.z);
    clears.push({ x: lp.x + lp.tx * 20, z: lp.z + lp.tz * 20, r: 120 });
    for (const seg of plan.segs) {
      if (seg.type === 'bridge') { const c = at(seg.s0 + seg.len / 2); clears.push({ x: c.x, z: c.z, h: seg.h, band: 34 }); }
    }
    const cleared = (x, z) => clears.some((c) => c.band ? Math.abs((x - c.x) * c.h[0] + (z - c.z) * c.h[1]) < c.band : Math.hypot(x - c.x, z - c.z) < c.r);

    // ---------- buildings ----------
    const building = (x, z, near) => {
      const lv = path.levelAt(z) - 12, col = pick(PAL), cap = rng() < 0.6 ? '#ffffff' : pick(CAPS);
      const type = rng(); let H = near ? R(38, 105) : R(55, 175); let w = R(33, 40), d = R(33, 40);
      const stack = (k, wx, dz, y0, h, ox = 0, oz = 0) => {
        push(k, x + ox, y0, z + oz, wx, h, dz, col); push(k === 'prism' ? 'capP' : 'capC', x + ox, y0 + h, z + oz, wx + 1.6, 1.5, dz + 1.6, cap);
        return y0 + h + 1.5;
      };
      let top, tw = w;
      if (type < 0.4) top = stack('prism', w, d, lv, H + 12);
      else if (type < 0.7) { let y = stack('prism', w, d, lv, H * 0.55 + 12); tw = w * 0.72; y = stack('prism', tw, d * 0.72, y, H * 0.3); if (rng() < 0.5) { tw = w * 0.45; y = stack('prism', tw, d * 0.45, y, H * 0.2); } top = y; }
      else if (type < 0.88) { tw = Math.min(w, d); top = stack('cyl', tw, tw, lv, H + 12); }
      else { let y = stack('prism', w, d, lv, 26 + 12); tw = w * 0.42; stack('prism', tw, d * 0.8, y, H * 0.6, -w * 0.25, 0); top = stack('prism', tw, d * 0.8, y, H * 0.85, w * 0.25, 0); x += w * 0.25; }
      // awning band near the waterline
      if (type < 0.7) push('capP', x, lv + 12 + 4.6, z, w + 2.2, 1.0, d + 2.2, pick(CAPS));
      // roof props
      const r = rng();
      if (r < 0.25) { push('pole', x, top, z, 0.5, R(10, 22), 0.5, '#e9eef5'); push('ball', x, top + 0.5, z, 1.6, 1.2, 1.6, '#ff6b57'); }
      else if (r < 0.45) { push('pole', x + tw * 0.2, top, z - tw * 0.15, 5.5, 5, 5.5, '#c98a55'); push('cone', x + tw * 0.2, top + 5, z - tw * 0.15, 3.2, 2.4, 3.2, '#a96a3d'); }
      else if (r < 0.62) { push('capP', x, top, z, tw * 0.7, 0.8, tw * 0.7, '#7ed957'); for (let i = 0; i < 3; i++) push('ball', x + R(-0.25, 0.25) * tw, top + 2.2, z + R(-0.25, 0.25) * tw, 2.4, 2.4, 2.4, pick(GREENS)); }
      else if (r < 0.75) { push('box', x - tw * 0.18, top + 1.2, z, 5, 2.4, 3.5, '#dfe6ee'); push('box', x + tw * 0.2, top + 0.9, z + tw * 0.15, 3, 1.8, 3, '#cfd8e3'); }
    };
    const cells = new Set();
    for (let i = 0; i < path.samples.length; i += 2) { const cx = Math.round(path.samples[i] / CELL), cz = Math.round(path.samples[i + 1] / CELL); for (let a = -4; a <= 4; a++) for (let b = -4; b <= 5; b++) cells.add(key(cx + a, cz + b)); }
    // falling tower reservation
    for (const seg of plan.segs) if (seg.type === 'tower') {
      const side = rng() < 0.5 ? 1 : -1, zc = Math.round((seg.z0 + seg.len * 0.92) / CELL), xc = Math.round(seg.x0 / CELL) + side;
      reserved.add(key(xc, zc)); seg.towerSide = side; seg.towerCell = [xc, zc];
    }
    for (const k of cells) {
      if (reserved.has(k)) continue;
      const [cx, cz] = k.split(',').map(Number), x = cx * CELL, z = cz * CELL, d = path.dist(x, z);
      if (d < 46 || cleared(x, z)) continue;
      building(x, z, d < 70);
    }

    // ---------- street-edge kits ----------
    for (const seg of plan.segs) {
      if (seg.type === 'bridge' || seg.type === 'landing') continue;
      for (const side of [-1, 1]) {
        let kit = 0;
        for (let s = seg.s0 + 12; s < seg.s1; s += 24) {
          if (Math.round((s - seg.s0 - 12) / 24) % 2 === 0) kit = Math.floor(rng() * 4);
          const p = at(s), nx = p.tz * side, nz = -p.tx * side, x = p.x + nx * 25, z = p.z + nz * 25, lv = path.levelAt(z);
          if (cleared(x, z) || path.dist(x, z) < 23) continue;
          if (seg.type === 'waterfall' && Math.abs(s - seg.s0 - seg.edge) < 30) continue;
          if (kit === 0) { // lamp post
            push('pole', x, lv - 10, z, 0.5, 17.5, 0.5, '#6b7a90'); push('box', x - nx * 1.3, lv + 7.4, z - nz * 1.3, 0.4 + Math.abs(nx) * 2.6, 0.35, 0.4 + Math.abs(nz) * 2.6, '#6b7a90');
            inst.lamp.push({ x: x - nx * 2.6, y: lv + 7.0, z: z - nz * 2.6, sx: 0.8, sy: 0.55, sz: 0.8, color: '#fff2c4' });
          } else if (kit === 1) { // tree crown poking out
            const c = pick(GREENS), r = R(3, 4.2); push('ball', x, lv + r * 0.45, z, r, r * 0.9, r, c); push('ball', x + R(-1.5, 1.5), lv + r * 1.25, z + R(-1.5, 1.5), r * 0.68, r * 0.66, r * 0.68, pick(GREENS));
          } else if (kit === 2 && rng() < 0.55) { // floating car (decor)
            const c = pick(CARS), ry = R(0, 6.28), xx = x - nx * R(1, 5), zz = z - nz * R(1, 5);
            push('box', xx, lv + 0.25, zz, 2.3, 1.2, 4.8, c, ry, R(-0.15, 0.15), R(-0.2, 0.2)); push('box', xx, lv + 1.05, zz, 2.0, 0.95, 2.5, '#e8f4ff', ry, 0, 0);
          }
        }
      }
    }

    // ---------- set pieces ----------
    for (const seg of plan.segs) {
      const hx = seg.h[0], hz = seg.h[1], nx = hz, nz = -hx; // lateral
      if (seg.type === 'street' && seg.ev < 0 && seg !== plan.segs[0] && rng() < 0.7) { // smashable floaters
        const s = seg.s0 + seg.len * R(0.55, 0.8), p = at(s), lat = R(-2.5, 2.5), c = pick(CARS), bus = rng() < 0.4;
        const m = new THREE.Group(); const body = mesh(geo.box, this.plain, c); body.scale.set(bus ? 3 : 2.4, bus ? 2.6 : 1.3, bus ? 9 : 4.8); const cab = mesh(geo.box, this.plain, '#e8f4ff'); cab.scale.set(bus ? 3.05 : 2.1, 1, bus ? 8 : 2.5); cab.position.y = bus ? 0.5 : 1; m.add(body, cab);
        m.position.set(p.x + nx * lat, path.levelAt(p.z) + 0.3, p.z + nz * lat); m.rotation.y = R(0, 6.28); G.add(m);
        sets.floaters.push({ s, mesh: m, color: c, hit: false });
      }
      if (seg.type === 'bridge') {
        const c = at(seg.s0 + seg.len / 2), lv = path.levelAt(c.z), bg = new THREE.Group(); bg.position.set(c.x, lv, c.z); bg.rotation.y = Math.atan2(-nz, nx); G.add(bg);
        const red = '#ff6b57', pieces = [], hang = new THREE.Group(); bg.add(hang);
        const deckG = new RoundedBoxGeometry(8.1, 1.1, 10, 2, 0.2), railG = new RoundedBoxGeometry(8.1, 0.25, 0.3, 1, 0.1);
        for (let x = -148; x <= 148; x += 8) {
          const pc = new THREE.Group(); const d = mesh(deckG, this.plain, '#5d6780'); pc.add(d);
          for (const s of [-1, 1]) { const r = mesh(railG, this.plain, '#ffffff'); r.position.set(0, 1.5, s * 4.7); pc.add(r); const po = mesh(geo.pole, this.plain, '#ffffff'); po.scale.set(0.25, 1.5, 0.25); po.position.set(0, 0.3, s * 4.7); pc.add(po); }
          const yl = mesh(geo.box, this.plain, '#ffd24a'); yl.scale.set(4, 0.1, 0.4); yl.position.y = 0.56; pc.add(yl);
          pc.position.set(x, 2.4, 0); bg.add(pc); if (Math.abs(x) < 34) pieces.push(pc);
        }
        const legG = new RoundedBoxGeometry(3.2, 60, 3.2, 2, 0.6), beamG = new RoundedBoxGeometry(3, 3, 15, 2, 0.6);
        for (const x of [-124, -36, 36, 124]) { for (const s of [-1, 1]) { const l = mesh(legG, this.plain, red); l.position.set(x, 18, s * 6.4); bg.add(l); } for (const y of [14, 34, 46]) { const b = mesh(beamG, this.plain, red); b.position.set(x, y, 0); bg.add(b); } }
        const cableY = (x) => { const ax = Math.abs(x); if (ax <= 36) return 17 + 29 * Math.pow(ax / 36, 2); if (ax <= 124) { const k = (ax - 80) / 44; return 20 + 26 * k * k; } return 46 - 43 * (ax - 124) / 26; };
        for (const s of [-1, 1]) { const pts = []; for (let x = -150; x <= 150; x += 4) pts.push(new THREE.Vector3(x, cableY(x), s * 6.4)); const cb = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 150, 0.38, 5), this.plain, red); bg.add(cb);
          for (let x = -144; x <= 144; x += 8) { if ([36, 124].includes(Math.abs(x) - 4) ) continue; const h = cableY(x) - 3; if (h < 1) continue; const hm = mesh(geo.pole, this.plain, '#ffffff'); hm.scale.set(0.16, h, 0.16); hm.position.set(x, 3, s * 6.4); (Math.abs(x) < 34 ? hang : bg).add(hm); } }
        sets.bridges.push({ ev: seg.ev, seg, s: seg.s0 + seg.len / 2, pos: new THREE.Vector3(c.x, lv + 2.4, c.z), pieces, hang, group: bg });
      }
      if (seg.type === 'rapids') {
        // web of fallen towers leaning over the street
        const n = 4;
        for (let i = 0; i < n; i++) {
          const s = seg.s0 + seg.len * (0.14 + 0.24 * i), p = at(s), side = i % 2 ? 1 : -1, lv = path.levelAt(p.z), len = R(78, 96), w = R(13, 17);
          const m = mesh(geo.prism, this.winMat, pick(PAL)); m.scale.set(w, len, w);
          const piv = new THREE.Group(); piv.position.set(p.x + nx * side * 31, lv - 10, p.z + nz * side * 31); piv.add(m);
          const f = new THREE.Vector3(-nx * side, 0, -nz * side).applyAxisAngle(new THREE.Vector3(0, 1, 0), R(-0.35, 0.35));
          piv.quaternion.setFromAxisAngle(new THREE.Vector3(f.z, 0, -f.x).normalize(), R(0.8, 0.95)); G.add(piv);
          const capm = mesh(geo.prism, this.plain, '#ffffff'); capm.scale.set(w + 1.4, 1.4, w + 1.4); capm.position.y = len; piv.add(capm);
        }
        for (let i = 0; i < 26; i++) { const s = seg.s0 + seg.len * R(0.08, 0.95), p = at(s), lat = (rng() < 0.5 ? -1 : 1) * R(11, 26), r = R(1.6, 4.2); push('rock', p.x + nx * lat, path.levelAt(p.z) - r * 0.25, p.z + nz * lat, r * R(0.9, 1.5), r, r * R(0.9, 1.4), pick(['#b9c0cc', '#a3acba', '#d5dae2', '#c9b9a6']), R(0, 6)); }
        for (const f of [0.2, 0.42, 0.63, 0.82]) sets.bumps.push({ s: seg.s0 + seg.len * f, ev: seg.ev, done: false });
      }
      if (seg.type === 'waterfall') {
        const ez = seg.z0 + seg.edge;
        for (let i = 0; i < 22; i++) { const lat = (rng() < 0.5 ? -1 : 1) * R(13, 30), r = R(2, 5); push('rock', seg.x0 + lat, 0 + path.levelAt(ez - 6) - r * 0.2, ez + R(-7, 3), r * 1.3, r, r * 1.2, pick(['#b9c0cc', '#a3acba', '#d5dae2']), R(0, 6)); }
        for (let i = 0; i < 14; i++) { const lat = (rng() < 0.5 ? -1 : 1) * R(12, 30), r = R(2, 5); push('rock', seg.x0 + lat, path.levelAt(ez + 30) - r * 0.2, ez + R(16, 30), r * 1.3, r, r * 1.2, pick(['#b9c0cc', '#a3acba']), R(0, 6)); }
      }
      if (seg.type === 'tower') {
        const side = seg.towerSide, zt = seg.towerCell[1] * CELL, lv = path.levelAt(zt), Ht = 118, w = 24;
        const piv = new THREE.Group(); piv.position.set(seg.x0 + nx * side * 36, lv - 2, zt - 4); G.add(piv);
        const body = mesh(geo.prism, this.winMat, '#ffe9a6'); body.scale.set(w, Ht + 12, w); body.position.set(nx * side * 12, -10, nz * side * 12); piv.add(body);
        const capm = mesh(geo.prism, this.plain, '#ff8a70'); capm.scale.set(w + 1.6, 1.6, w + 1.6); capm.position.set(nx * side * 12, Ht + 2, nz * side * 12); piv.add(capm);
        const sp = mesh(geo.pole, this.plain, '#e9eef5'); sp.scale.set(0.6, 20, 0.6); sp.position.set(nx * side * 12, Ht + 3, nz * side * 12); piv.add(sp);
        const f = new THREE.Vector3(-nx * side * 0.5 - hx * 0.86, 0, -nz * side * 0.5 - hz * 0.86).normalize();
        sets.towers.push({ ev: seg.ev, seg, pivot: piv, axis: new THREE.Vector3(f.z, 0, -f.x).normalize(), fall: f, height: Ht, top: new THREE.Vector3(piv.position.x + nx * side * 12, lv + Ht, piv.position.z + nz * side * 12), impactZ: piv.position.z + f.z * Ht * 0.8, level: lv });
      }
    }
    // crates
    for (const c of plan.crates) {
      const seg = plan.segs[c.seg], s = seg.s0 + seg.len * c.frac, p = at(s);
      const m = mesh(geo.box, new THREE.MeshStandardMaterial({ color: '#ffcc33', emissive: '#ff9d00', emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.3 })); m.scale.setScalar(3.4);
      const band = mesh(geo.box, this.plain, '#ffffff'); band.scale.set(1.04, 0.22, 1.04); m.add(band);
      m.position.set(p.x, path.levelAt(p.z) + 1, p.z); G.add(m); sets.crates.push({ s, mesh: m, amount: c.amount, hit: false });
    }

    // ---------- landing ----------
    {
      const hx = land.h[0], hz = land.h[1], nx = hz, nz = -hx, type = plan.landing;
      const Ppos = new THREE.Vector3(lp.x, LV, lp.z), L = sets.landing = { type, pos: Ppos, h: [hx, hz], s: land.s0 + land.len * 0.72 };
      const grass = '#7ed957';
      const tree = (x, y, z, sc = 1) => { push('pole', x, y - 1, z, 0.9 * sc, 4.5 * sc, 0.9 * sc, '#a9744a'); push('ball', x, y + 5.2 * sc, z, 3 * sc, 3 * sc, 3 * sc, pick(GREENS)); push('ball', x + 1.4 * sc, y + 7 * sc, z - 0.8 * sc, 2 * sc, 2 * sc, 2 * sc, pick(GREENS)); };
      if (type === 'hill') {
        const C = new THREE.Vector3(lp.x + hx * 42, LV - 9, lp.z + hz * 42), RX = 78, RY = 30;
        const m = mesh(new THREE.SphereGeometry(1, 48, 24), this.plain, grass); m.scale.set(RX, RY, RX); m.position.copy(C); m.castShadow = false; G.add(m);
        L.hillY = (x, z) => { const q = 1 - ((x - C.x) ** 2 + (z - C.z) ** 2) / (RX * RX); return q > 0 ? C.y + RY * Math.sqrt(q) : -1e9; };
        for (let i = 0; i < 26; i++) { const a = R(0, 6.28), r = R(18, 66), x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r; const lat = (x - lp.x) * nx + (z - lp.z) * nz, al = (x - lp.x) * hx + (z - lp.z) * hz; if (Math.abs(lat) < 13 && al < 50) continue; tree(x, L.hillY(x, z), z, R(0.8, 1.5)); }
        for (let i = 0; i < 40; i++) { const a = R(0, 6.28), r = R(8, 70), x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r; push('ball', x, L.hillY(x, z) + 0.2, z, 0.5, 0.5, 0.5, pick(['#ffffff', '#ffd24a', '#ff9bc2'])); }
      } else if (type === 'harbor') {
        for (const s of [-1, 1]) { // fallen buildings as breakwaters
          const m = mesh(geo.prism, this.winMat, pick(PAL)); m.scale.set(22, 120, 22); const piv = new THREE.Group(); piv.add(m);
          piv.position.set(lp.x + nx * s * 62 - hx * 62, LV - 5, lp.z + nz * s * 62 - hz * 62);
          const f = new THREE.Vector3(hx - nx * s * 0.32, 0, hz - nz * s * 0.32).normalize(); piv.quaternion.setFromAxisAngle(new THREE.Vector3(f.z, 0, -f.x), 1.5); G.add(piv);
        }
        const isl = mesh(new THREE.SphereGeometry(1, 32, 16), this.plain, grass); isl.scale.set(46, 9, 46); isl.position.set(lp.x + hx * 62, LV - 3, lp.z + hz * 62); isl.castShadow = false; G.add(isl);
        for (let i = 0; i < 9; i++) { const a = R(0, 6.28), r = R(4, 30); tree(isl.position.x + Math.cos(a) * r, LV + 5 - r * 0.1, isl.position.z + Math.sin(a) * r, R(0.9, 1.5)); }
        // pier on the port side
        for (let i = 0; i < 9; i++) { const al = -14 + i * 6.4; push('box', lp.x - nx * 13.5 + hx * al, LV + 1.5, lp.z - nz * 13.5 + hz * al, 6.2 + Math.abs(hx) * 0.1, 0.5, 6.2, '#e2b678'); if (i % 2 === 0) push('pole', lp.x - nx * 16.4 + hx * al, LV - 6, lp.z - nz * 16.4 + hz * al, 0.9, 9.4, 0.9, '#a9744a'); }
        // lighthouse
        const lx = isl.position.x + nx * 14, lz = isl.position.z + nz * 14;
        push('pole', lx, LV + 4, lz, 6, 22, 6, '#ffffff'); push('pole', lx, LV + 12, lz, 6.15, 5, 6.15, '#ff6b57'); push('pole', lx, LV + 26, lz, 7.4, 1, 7.4, '#3a4a66'); inst.lamp.push({ x: lx, y: LV + 28.5, z: lz, sx: 2.2, sy: 2.2, sz: 2.2, color: '#fff2c4' }); push('cone', lx, LV + 30.4, lz, 3.6, 3.4, 3.6, '#ff6b57');
        L.rainbowAt = new THREE.Vector3(lp.x + hx * 230, LV - 10, lp.z + hz * 230);
      } else if (type === 'tree') {
        const C = new THREE.Vector3(lp.x + hx * 14, LV, lp.z + hz * 14);
        const isl = mesh(new THREE.SphereGeometry(1, 32, 16), this.plain, grass); isl.scale.set(34, 7, 34); isl.position.set(C.x, LV - 3.5, C.z); isl.castShadow = false; G.add(isl);
        push('pole', C.x, LV, C.z, 7, 13, 7, '#a9744a');
        for (const [a, r, y, sz] of [[0, 0, 11, 13], [1, 12, 13, 10], [2.6, 12, 12, 10.5], [4.2, 11, 13, 10], [5.4, 12, 12, 9.5], [0.5, 6, 19, 8]]) push('ball', C.x + Math.cos(a) * r, LV + y, C.z + Math.sin(a) * r, sz, sz * 0.72, sz, pick(GREENS));
        for (let i = 0; i < 8; i++) { const a = R(0, 6.28); push('rock', C.x + Math.cos(a) * R(24, 32), LV - 0.5, C.z + Math.sin(a) * R(24, 32), R(2, 4), R(1.5, 3), R(2, 4), '#b9c0cc', R(0, 6)); }
        L.center = C;
      } else { // wreck: rubble shoal
        const C = new THREE.Vector3(lp.x + hx * 8, LV, lp.z + hz * 8); L.center = C;
        for (let i = 0; i < 34; i++) { const a = R(0, 6.28), r = R(0, 26), s = R(2.5, 7) * (1 - r / 50); push('rock', C.x + Math.cos(a) * r, LV - s * 0.3 + (1 - r / 26) * 1.5, C.z + Math.sin(a) * r, s * 1.3, s * 0.8, s * 1.2, pick(['#b9c0cc', '#a3acba', '#d5dae2', '#c9b9a6']), R(0, 6)); }
        const m = mesh(geo.prism, this.winMat, pick(PAL)); m.scale.set(20, 80, 20); const piv = new THREE.Group(); piv.add(m); piv.position.set(C.x + nx * 30 + hx * 22, LV - 6, C.z + nz * 30 + hz * 22); piv.rotation.set(0.3, 0.6, 1.25); G.add(piv);
      }
    }

    // ---------- instancing ----------
    const mk = (k, g, mat) => {
      const list = inst[k]; if (!list.length) return;
      const im = new THREE.InstancedMesh(g, mat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      list.forEach((o, i) => { q.setFromEuler(e.set(o.rx || 0, o.ry || 0, o.rz || 0)); im.setMatrixAt(i, m.compose(v.set(o.x, o.y, o.z), q, sc.set(o.sx, o.sy, o.sz))); im.setColorAt(i, c.set(o.color)); });
      im.castShadow = k !== 'prism' && k !== 'cyl' && k !== 'capP' && k !== 'capC'; im.receiveShadow = true; im.frustumCulled = false; G.add(im);
    };
    mk('prism', geo.prism, this.winMat); mk('cyl', geo.cyl, this.winMat); mk('capP', geo.prism, this.plain); mk('capC', geo.cyl, this.plain);
    mk('box', geo.box, this.plain); mk('ball', geo.ball, this.plain); mk('rock', geo.rock, this.plain); mk('pole', geo.pole, this.plain); mk('lamp', geo.sphere, this.lampMat);
    mk('cone', geo.cone, this.plain);
    return sets;
  }
}
