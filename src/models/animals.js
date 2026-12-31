// Procedural "designer toy" animals + Noah, built only from three.js primitives.
// Conventions: origin on the ground between the feet, creature faces +Z, Y up.
//
//   const a = createAnimal('giraffe');
//   a.userData.update(timeSeconds, 'walk', 1);
//
// userData: { id, height, radius, headAnchor:Vector3, neck:Object3D, body:Object3D, update(t, mood, intensity) }
//   neck  – pivot holding everything from the neck up (neck + head)
//   body  – sibling group holding everything else (torso, legs, tail, arms); hide it to
//           leave just the head poking out of a window.

import * as THREE from 'three';

export const ANIMAL_IDS = ['sheep', 'penguin', 'cow', 'monkey', 'panda', 'lion', 'giraffe', 'elephant'];

export const ANIMAL_COLORS = {
  sheep: '#f3ead9',
  penguin: '#3d4f73',
  cow: '#f29bb0',
  monkey: '#a8683c',
  panda: '#4a4a57',
  lion: '#f3a83b',
  giraffe: '#f6c544',
  elephant: '#8fa9c7',
};

// ---------------------------------------------------------------------------------
// shared caches
// ---------------------------------------------------------------------------------
const _mats = new Map();
function M(color, rough = 0.7) {
  const key = color + '|' + rough;
  let m = _mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
    _mats.set(key, m);
  }
  return m;
}
let _eyeMat, _glintMat;
const eyeMat = () => (_eyeMat ||= new THREE.MeshStandardMaterial({ color: '#17161d', roughness: 0.12, metalness: 0 }));
const glintMat = () => (_glintMat ||= new THREE.MeshBasicMaterial({ color: '#ffffff' }));

const _geos = new Map();
function G(key, make) {
  let g = _geos.get(key);
  if (!g) {
    g = make();
    _geos.set(key, g);
  }
  return g;
}
const sphereGeo = () => G('sph', () => new THREE.SphereGeometry(1, 20, 14));
const sphereLoGeo = () => G('sphlo', () => new THREE.SphereGeometry(1, 10, 8));
const capGeo = (r, len) => G(`cap|${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 5, 12));

// ---------------------------------------------------------------------------------
// tiny builders
// ---------------------------------------------------------------------------------
function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
/** ellipsoid */
function E(parent, color, rx, ry, rz, x, y, z, rotX = 0, rotY = 0, rotZ = 0, lo = false) {
  const m = mesh(parent, lo ? sphereLoGeo() : sphereGeo(), typeof color === 'string' ? M(color) : color, x, y, z);
  m.scale.set(rx, ry, rz);
  m.rotation.set(rotX, rotY, rotZ);
  return m;
}
/** capsule centred at x,y,z (axis = Y before rotation) */
function C(parent, color, r, len, x, y, z, rotX = 0, rotY = 0, rotZ = 0) {
  const m = mesh(parent, capGeo(r, len), M(color), x, y, z);
  m.rotation.set(rotX, rotY, rotZ);
  return m;
}
function pivot(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
/** limb: pivot at the top, capsule hanging down -Y */
function limb(parent, color, r, len, x, y, z) {
  const p = pivot(parent, x, y, z);
  C(p, color, r, len, 0, -len / 2, 0);
  return p;
}
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);
/** point on an ellipsoid surface. ax = yaw from +Z, ay = elevation. f = fraction of radius */
function surf(c, r, ax, ay, f = 1) {
  const dx = Math.sin(ax) * Math.cos(ay), dy = Math.sin(ay), dz = Math.cos(ax) * Math.cos(ay);
  _n.set(dx / r[0], dy / r[1], dz / r[2]).normalize();
  return _v.set(c[0] + dx * r[0] * f, c[1] + dy * r[1] * f, c[2] + dz * r[2] * f);
}
/** flat-ish blob hugging an ellipsoid surface (spots, eye patches) */
function patch(parent, color, c, r, ax, ay, w, h, d = 0.3, roll = 0, f = 0.97) {
  const p = surf(c, r, ax, ay, f);
  const m = E(parent, color, w, h, Math.min(w, h) * d, p.x, p.y, p.z, 0, 0, 0, true);
  m.quaternion.setFromUnitVectors(_zAxis, _n);
  if (roll) m.rotateZ(roll);
  return m;
}
/**
 * Big glossy eye sitting on an ellipsoid surface. Returns a group (scale.y = blink).
 * sclera:true -> white eyeball with dark pupil (for dark faces).
 */
function eye(rig, parent, c, r, ax, ay, size, { sclera = false, f = 0.9, side = Math.sign(ax) || 1 } = {}) {
  const p = surf(c, r, ax, ay, f);
  const g = pivot(parent, p.x, p.y, p.z);
  g.rotation.set(-ay * 0.7, ax * 0.75, 0, 'YXZ');
  if (sclera) {
    E(g, M('#ffffff', 0.35), size, size * 1.08, size * 0.75, 0, 0, 0);
    E(g, eyeMat(), size * 0.62, size * 0.68, size * 0.4, -side * size * 0.12, 0, size * 0.48);
    E(g, glintMat(), size * 0.2, size * 0.2, size * 0.12, -side * size * 0.12 + size * 0.2, size * 0.26, size * 0.8, 0, 0, 0, true);
  } else {
    E(g, eyeMat(), size, size * 1.12, size * 0.7, 0, 0, 0);
    E(g, glintMat(), size * 0.3, size * 0.3, size * 0.16, size * 0.3, size * 0.42, size * 0.52, 0, 0, 0, true);
    E(g, glintMat(), size * 0.13, size * 0.13, size * 0.08, -size * 0.3, -size * 0.3, size * 0.58, 0, 0, 0, true);
  }
  rig.eyes.push(g);
  return g;
}

// ---------------------------------------------------------------------------------
// rig
// ---------------------------------------------------------------------------------
function makeRig(h) {
  const group = new THREE.Group();
  const root = pivot(group);
  const body = pivot(root);
  const rig = {
    group, root, body, neck: null, head: null, h,
    legs: [], arms: [], ears: [], eyes: [], tail: null, extra: [],
    headCenter: [0, 0, 0], phase: Math.random() * 40,
  };
  return rig;
}
function setNeck(rig, x, y, z) {
  rig.neck = pivot(rig.root, x, y, z);
  rig.head = rig.neck;
  return rig.neck;
}
function leg(rig, p, side, front, ph) {
  p.userData.side = side; p.userData.front = front; p.userData.ph = ph;
  rig.legs.push(p);
  return p;
}
function sided(list, p, side) {
  p.userData.side = side;
  list.push(p);
  return p;
}

function finish(rig, id, radius, animate) {
  const { group } = rig;
  const set = new Set([rig.root, rig.body, rig.neck, rig.head, rig.tail, ...rig.legs, ...rig.arms, ...rig.ears, ...rig.eyes, ...rig.extra]);
  set.delete(null); set.delete(undefined);
  const nodes = [...set];
  const rest = nodes.map((n) => ({ n, p: n.position.clone(), r: n.rotation.clone(), s: n.scale.clone() }));
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  group.updateMatrixWorld(true);
  const anchor = rig.head.localToWorld(new THREE.Vector3(...rig.headCenter));
  group.userData.id = id;
  group.userData.height = rig.h;
  group.userData.radius = radius;
  group.userData.headAnchor = anchor;
  group.userData.neck = rig.neck;
  group.userData.body = rig.body;
  group.userData.update = (t, mood = 'idle', intensity = 1) => {
    for (let i = 0; i < rest.length; i++) {
      const e = rest[i];
      e.n.position.copy(e.p); e.n.rotation.copy(e.r); e.n.scale.copy(e.s);
    }
    animate(rig, t + rig.phase, mood, intensity);
  };
  group.userData.update(0, 'idle', 1);
  return group;
}

// ---------------------------------------------------------------------------------
// animation helpers (pure functions of time)
// ---------------------------------------------------------------------------------
const sin = Math.sin, cos = Math.cos, abs = Math.abs;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** occasional slow look left / right, -1..1 */
const headTurn = (T) => sin(T * 0.9) * sstep(0.15, 0.7, sin(T * 0.37));
/** short spike 0..1 every now and then */
const flick = (T, f = 1.3) => Math.pow(Math.max(0, sin(T * f)), 12) * sin(T * 22);
/** snappy left/right darting */
const dart = (T) => Math.tanh(3 * sin(T * 4.3)) * 0.6 + sin(T * 9.1) * 0.2;
const blinkAt = (T) => ((T % 3.4) < 0.13 || ((T + 1.1) % 7.9) < 0.12 ? 0.12 : 1);

function setEyes(rig, wide, open) {
  for (const e of rig.eyes) e.scale.set(wide, wide * open, wide);
}

// --- four legged -----------------------------------------------------------------
function animQuad(rig, T, mood, k) {
  const { root, body, neck, legs, ears, tail, h } = rig;
  const P = rig.p;
  let wide = 1, open = blinkAt(T);
  switch (mood) {
    case 'walk': {
      const w = P.gait;
      for (const l of legs) l.rotation.x += sin(T * w + l.userData.ph) * P.stride * k;
      root.position.y += abs(sin(T * w)) * 0.022 * h * k;
      root.rotation.z += sin(T * w) * 0.035 * k;
      root.rotation.x += sin(T * w * 2) * 0.012 * k;
      neck.rotation.x += sin(T * w * 2 + 0.6) * 0.05 * k;
      neck.rotation.y += headTurn(T) * 0.15;
      if (tail) tail.rotation.z += sin(T * w) * 0.35 * k;
      for (const e of ears) e.rotation.z += e.userData.side * sin(T * w * 2 + 1) * 0.08 * k;
      break;
    }
    case 'panic': {
      root.position.x += sin(T * 41) * 0.008 * h * k;
      root.position.y += abs(sin(T * 23)) * 0.012 * h * k;
      root.rotation.z += sin(T * 31) * 0.05 * k;
      root.rotation.x += sin(T * 27) * 0.03 * k;
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i], u = l.userData;
        l.rotation.x += (-u.front * 0.28 + sin(T * 33 + i * 2) * 0.07) * k;
        l.rotation.z += u.side * 0.2 * k;
      }
      neck.rotation.y += dart(T) * 0.55 * k;
      neck.rotation.x += (-0.12 + sin(T * 19) * 0.04) * k;
      neck.rotation.z += sin(T * 13) * 0.06 * k;
      for (const e of ears) e.rotation.z += e.userData.side * (-0.3 + sin(T * 37) * 0.12) * k;
      if (tail) { tail.rotation.x += -0.4 * k; tail.rotation.z += sin(T * 35) * 0.3 * k; }
      wide = 1 + 0.3 * k; open = 1;
      break;
    }
    case 'fly': {
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i], u = l.userData;
        l.rotation.x += (-u.front * 0.75 + sin(T * 17 + i * 1.9) * 0.45) * k;
        l.rotation.z += u.side * (0.45 + 0.2 * sin(T * 13 + i)) * k;
      }
      neck.rotation.x += (-0.25 + sin(T * 11) * 0.18) * k;
      neck.rotation.z += sin(T * 9) * 0.2 * k;
      neck.rotation.y += sin(T * 7) * 0.2 * k;
      for (const e of ears) e.rotation.z += e.userData.side * (0.2 + sin(T * 19) * 0.45) * k;
      if (tail) { tail.rotation.z += sin(T * 21) * 0.9 * k; tail.rotation.x += -0.5 * k; }
      wide = 1 + 0.4 * k; open = 1;
      break;
    }
    case 'swim': {
      root.position.y += sin(T * 2.6) * 0.02 * h * k;
      root.rotation.z += sin(T * 1.7) * 0.06 * k;
      root.rotation.x += (-0.1 + sin(T * 2.6 + 1) * 0.03) * k;
      for (const l of legs) l.rotation.x += sin(T * 7 + l.userData.ph) * 0.6 * k;
      neck.rotation.x += (-0.16 + sin(T * 2.6 + 1.2) * 0.08) * k;
      neck.rotation.y += sin(T * 0.9) * 0.2 * k;
      for (const e of ears) e.rotation.z += e.userData.side * flick(T + e.userData.side) * 0.4;
      if (tail) tail.rotation.z += sin(T * 6) * 0.5 * k;
      wide = 1.1;
      break;
    }
    default: { // idle
      body.scale.y *= 1 + sin(T * 2) * 0.012 * k;
      body.scale.x *= 1 + sin(T * 2) * 0.008 * k;
      neck.position.y += sin(T * 2) * 0.006 * h * k;
      neck.rotation.y += headTurn(T) * 0.45 * k;
      neck.rotation.x += sin(T * 1.1) * 0.04 * k;
      neck.rotation.z += headTurn(T + 4) * 0.1 * k;
      for (const e of ears) e.rotation.z += e.userData.side * flick(T + e.userData.side * 0.7) * 0.45 * k;
      if (tail) tail.rotation.z += (sin(T * 2.3) * 0.3 + flick(T, 0.9) * 0.5) * k;
    }
  }
  setEyes(rig, wide, open);
  if (P.extra) P.extra(rig, T, mood, k);
}

// --- two legged ------------------------------------------------------------------
function animBiped(rig, T, mood, k) {
  const { root, body, neck, legs, arms, ears, tail, h } = rig;
  const P = rig.p;
  let wide = 1, open = blinkAt(T);
  switch (mood) {
    case 'walk': {
      const w = P.gait;
      for (const l of legs) {
        const s = sin(T * w + l.userData.ph);
        l.rotation.x += s * P.stride * k;
        l.position.y += Math.max(0, -cos(T * w + l.userData.ph)) * 0.03 * h * k;
      }
      for (const a of arms) a.rotation.x += sin(T * w + (a.userData.side > 0 ? 0 : Math.PI)) * P.armSwing * k;
      root.position.y += abs(sin(T * w)) * 0.025 * h * k;
      root.rotation.z += sin(T * w) * P.waddle * k;
      root.rotation.y += sin(T * w) * P.waddle * 0.6 * k;
      neck.rotation.z -= sin(T * w) * P.waddle * 0.6 * k;
      neck.rotation.y += headTurn(T) * 0.15;
      if (tail) tail.rotation.y += sin(T * w) * 0.25 * k;
      break;
    }
    case 'panic': {
      root.position.x += sin(T * 41) * 0.01 * h * k;
      root.position.y += abs(sin(T * 23)) * 0.02 * h * k;
      root.rotation.z += sin(T * 31) * 0.06 * k;
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        l.rotation.z += l.userData.side * 0.25 * k;
        l.rotation.x += sin(T * 33 + i * 2) * 0.08 * k;
      }
      for (let i = 0; i < arms.length; i++) {
        const a = arms[i];
        a.rotation.z += a.userData.side * (P.armUp + sin(T * 29 + i * 2) * 0.18) * k;
        a.rotation.x += sin(T * 25 + i) * 0.2 * k;
      }
      neck.rotation.y += dart(T) * 0.6 * k;
      neck.rotation.x += (-0.1 + sin(T * 19) * 0.05) * k;
      for (const e of ears) e.rotation.z += e.userData.side * sin(T * 37) * 0.1 * k;
      if (tail) tail.rotation.y += sin(T * 35) * 0.3 * k;
      wide = 1 + 0.3 * k; open = 1;
      break;
    }
    case 'fly': {
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        l.rotation.z += l.userData.side * (0.55 + sin(T * 13 + i) * 0.2) * k;
        l.rotation.x += sin(T * 17 + i * 2.2) * 0.6 * k;
      }
      for (let i = 0; i < arms.length; i++) {
        const a = arms[i];
        a.rotation.z += a.userData.side * (P.armUp * 0.75 + sin(T * 15 + i * 2.4) * 0.5) * k;
        a.rotation.x += sin(T * 19 + i * 1.3) * 0.5 * k;
      }
      neck.rotation.x += (-0.2 + sin(T * 11) * 0.18) * k;
      neck.rotation.z += sin(T * 9) * 0.2 * k;
      if (tail) { tail.rotation.y += sin(T * 21) * 0.6 * k; tail.rotation.x += sin(T * 16) * 0.3 * k; }
      wide = 1 + 0.4 * k; open = 1;
      break;
    }
    case 'swim': {
      root.position.y += sin(T * 2.6) * 0.02 * h * k;
      root.rotation.z += sin(T * 1.7) * 0.07 * k;
      for (const l of legs) l.rotation.x += sin(T * 8 + l.userData.ph) * 0.5 * k;
      for (let i = 0; i < arms.length; i++) {
        const a = arms[i];
        a.rotation.z += a.userData.side * (P.armUp * 0.42 + sin(T * 6 + i * Math.PI) * 0.25) * k;
        a.rotation.x += sin(T * 6 + i * Math.PI + 1.2) * 0.6 * k;
      }
      neck.rotation.x += (-0.14 + sin(T * 2.6 + 1.2) * 0.08) * k;
      neck.rotation.y += sin(T * 0.9) * 0.25 * k;
      if (tail) tail.rotation.y += sin(T * 6) * 0.3 * k;
      wide = 1.1;
      break;
    }
    default: {
      body.scale.y *= 1 + sin(T * 2) * 0.014 * k;
      body.scale.x *= 1 + sin(T * 2) * 0.008 * k;
      neck.position.y += sin(T * 2) * 0.008 * h * k;
      neck.rotation.y += headTurn(T) * 0.5 * k;
      neck.rotation.z += headTurn(T + 4) * 0.12 * k;
      neck.rotation.x += sin(T * 1.1) * 0.04 * k;
      for (let i = 0; i < arms.length; i++) {
        const a = arms[i];
        a.rotation.z += a.userData.side * (sin(T * 2 + i) * 0.05 + abs(flick(T + i * 3, 0.7)) * 0.5) * k;
      }
      for (const e of ears) e.rotation.z += e.userData.side * flick(T + e.userData.side * 0.7) * 0.4 * k;
      if (tail) tail.rotation.y += (sin(T * 1.8) * 0.2 + flick(T, 0.9) * 0.3) * k;
    }
  }
  setEyes(rig, wide, open);
  if (P.extra) P.extra(rig, T, mood, k);
}

const TROT = [0, Math.PI, Math.PI, 0]; // FL FR BL BR
function quadLegs(rig, make, x, y, z, zBack = -z) {
  const defs = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  defs.forEach(([s, f], i) => leg(rig, make(s * x, y, f > 0 ? z : zBack, s, f), s, f, TROT[i]));
}

// ---------------------------------------------------------------------------------
// species
// ---------------------------------------------------------------------------------
function buildSheep() {
  const rig = makeRig(1.5);
  const WOOL = '#fbf3e4', FACE = '#4a4252', b = rig.body;
  quadLegs(rig, (x, y, z) => limb(b, FACE, 0.1, 0.36, x, y, z), 0.25, 0.46, 0.36);
  E(b, WOOL, 0.58, 0.5, 0.72, 0, 0.86, 0);
  const bumps = [
    [0, 1.2, -0.28, 0.3], [0, 1.22, 0.22, 0.3], [0.4, 1.02, 0.28, 0.27], [-0.4, 1.02, 0.28, 0.27],
    [0.42, 1.0, -0.26, 0.28], [-0.42, 1.0, -0.26, 0.28], [0, 0.96, -0.58, 0.3], [0, 0.84, 0.56, 0.28],
  ];
  for (const [x, y, z, r] of bumps) E(b, WOOL, r, r, r, x, y, z, 0, 0, 0, true);
  rig.tail = pivot(b, 0, 0.98, -0.78);
  E(rig.tail, WOOL, 0.15, 0.15, 0.15, 0, 0, -0.06, 0, 0, 0, true);

  const n = setNeck(rig, 0, 0.9, 0.6);
  const hc = [0, 0.16, 0.26], hr = [0.31, 0.35, 0.33];
  rig.headCenter = hc;
  E(n, FACE, ...hr, ...hc);
  E(n, '#5d5466', 0.2, 0.15, 0.14, 0, 0.0, 0.5); // muzzle
  E(n, '#f4a7b5', 0.055, 0.04, 0.035, 0, 0.04, 0.635, 0, 0, 0, true); // nose
  E(n, WOOL, 0.25, 0.22, 0.24, 0, 0.48, 0.14, 0, 0, 0, true);
  E(n, WOOL, 0.18, 0.17, 0.18, -0.19, 0.42, 0.16, 0, 0, 0, true);
  E(n, WOOL, 0.18, 0.17, 0.18, 0.19, 0.42, 0.16, 0, 0, 0, true);
  for (const s of [1, -1]) {
    const e = sided(rig.ears, pivot(n, s * 0.27, 0.27, 0.2), s);
    e.rotation.z = -s * 0.35;
    E(e, FACE, 0.2, 0.075, 0.11, s * 0.17, 0, 0, 0, 0, 0, true);
    eye(rig, n, hc, hr, s * 0.48, 0.2, 0.1, { sclera: true, f: 0.88 });
  }
  rig.p = { gait: 11, stride: 0.5 };
  return finish(rig, 'sheep', 0.8, animQuad);
}

function buildPenguin() {
  const rig = makeRig(1.3);
  const NAVY = '#34435f', WHITE = '#fdfdfb', ORANGE = '#ffa62b', b = rig.body;
  E(b, NAVY, 0.5, 0.52, 0.46, 0, 0.52, 0);
  E(b, WHITE, 0.4, 0.44, 0.36, 0, 0.47, 0.14);
  for (const s of [1, -1]) {
    const f = leg(rig, pivot(b, s * 0.2, 0.1, 0.06), s, 1, s > 0 ? 0 : Math.PI);
    E(f, ORANGE, 0.17, 0.065, 0.24, 0, -0.04, 0.1);
    const a = sided(rig.arms, pivot(b, s * 0.43, 0.74, 0), s);
    a.rotation.z = s * 0.3;
    E(a, NAVY, 0.075, 0.3, 0.17, 0, -0.27, 0);
  }
  rig.tail = pivot(b, 0, 0.2, -0.4);
  E(rig.tail, NAVY, 0.13, 0.08, 0.16, 0, 0, -0.06, -0.4, 0, 0, true);

  const n = setNeck(rig, 0, 0.76, 0);
  const hc = [0, 0.13, 0.02], hr = [0.43, 0.41, 0.41];
  rig.headCenter = hc;
  E(n, NAVY, ...hr, ...hc);
  for (const s of [1, -1]) {
    E(n, WHITE, 0.21, 0.23, 0.2, s * 0.15, 0.17, 0.24);
    eye(rig, n, [s * 0.15, 0.17, 0.24], [0.21, 0.23, 0.2], s * 0.12, 0.1, 0.085, { f: 0.9, side: s });
    E(n, '#ff9fb0', 0.07, 0.045, 0.03, s * 0.29, 0.04, 0.34, 0, s * 0.6, 0, true); // blush
  }
  E(n, WHITE, 0.22, 0.14, 0.16, 0, 0.02, 0.27);
  E(n, ORANGE, 0.1, 0.07, 0.15, 0, 0.07, 0.44); // beak
  rig.p = { gait: 12, stride: 0.45, armSwing: 0.15, waddle: 0.16, armUp: 1.5 };
  return finish(rig, 'penguin', 0.6, animBiped);
}

function buildCow() {
  const rig = makeRig(2.0);
  const WHITE = '#fffaf3', SPOT = '#3b3744', PINK = '#f7b2b7', b = rig.body;
  quadLegs(rig, (x, y, z) => {
    const l = limb(b, WHITE, 0.18, 0.4, x, y, z);
    E(l, SPOT, 0.2, 0.14, 0.21, 0, -0.53, 0.01, 0, 0, 0, true);
    return l;
  }, 0.36, 0.67, 0.6);
  const bc = [0, 1.12, 0], br = [0.6, 0.56, 0.95];
  E(b, WHITE, ...br, ...bc);
  patch(b, SPOT, bc, br, 1.2, 0.55, 0.3, 0.26, 0.35, 0.4);
  patch(b, SPOT, bc, br, 2.3, 0.2, 0.3, 0.36, 0.3, -0.3);
  patch(b, SPOT, bc, br, -1.0, 0.35, 0.34, 0.26, 0.3, 0.2);
  patch(b, SPOT, bc, br, -2.2, 0.75, 0.3, 0.3, 0.3, 0);
  patch(b, SPOT, bc, br, -2.6, -0.1, 0.2, 0.22, 0.3, 0);
  E(b, PINK, 0.22, 0.2, 0.24, 0, 0.6, -0.3, 0, 0, 0, true); // udder
  rig.tail = pivot(b, 0, 1.4, -0.9);
  rig.tail.rotation.x = 0.3;
  C(rig.tail, WHITE, 0.04, 0.6, 0, -0.32, 0);
  E(rig.tail, SPOT, 0.09, 0.13, 0.09, 0, -0.7, 0, 0, 0, 0, true);

  const n = setNeck(rig, 0, 1.3, 0.72);
  const hc = [0, 0.28, 0.3], hr = [0.43, 0.42, 0.4];
  rig.headCenter = hc;
  E(n, WHITE, ...hr, ...hc);
  patch(n, SPOT, hc, hr, 0.62, 0.42, 0.23, 0.25, 0.3, 0.3, 0.95);
  E(n, PINK, 0.33, 0.22, 0.23, 0, 0.1, 0.6); // muzzle
  for (const s of [1, -1]) {
    E(n, '#c9727c', 0.045, 0.055, 0.03, s * 0.12, 0.14, 0.81, 0, 0, 0, true); // nostril
    E(n, '#f4e3c1', 0.075, 0.15, 0.075, s * 0.24, 0.68, 0.26, 0, 0, -s * 0.5, true); // horn
    const e = sided(rig.ears, pivot(n, s * 0.36, 0.48, 0.24), s);
    e.rotation.z = -s * 0.15;
    E(e, WHITE, 0.2, 0.1, 0.07, s * 0.17, 0, 0, 0, 0, 0, true);
    E(e, PINK, 0.13, 0.06, 0.04, s * 0.18, 0, 0.045, 0, 0, 0, true);
    eye(rig, n, hc, hr, s * 0.5, 0.25, 0.1);
  }
  rig.p = { gait: 9, stride: 0.45 };
  return finish(rig, 'cow', 1.1, animQuad);
}

let _tailGeo;
function monkeyTailGeo() {
  if (_tailGeo) return _tailGeo;
  const pts = [
    [0, 0, 0], [0, -0.04, -0.24], [0, 0.14, -0.5], [0, 0.5, -0.62], [0, 0.82, -0.48],
    [0, 0.86, -0.22], [0, 0.66, -0.12], [0, 0.52, -0.26], [0, 0.6, -0.4], [0, 0.7, -0.34],
  ].map((p) => new THREE.Vector3(...p));
  _tailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.05, 7, false);
  return _tailGeo;
}
function buildMonkey() {
  const rig = makeRig(1.5);
  const FUR = '#9a6238', TAN = '#f5d3a6', b = rig.body;
  for (const s of [1, -1]) {
    const l = leg(rig, limb(b, FUR, 0.1, 0.18, s * 0.17, 0.34, 0), s, 1, s > 0 ? 0 : Math.PI);
    E(l, TAN, 0.12, 0.075, 0.19, 0, -0.27, 0.07, 0, 0, 0, true);
    const a = sided(rig.arms, limb(b, FUR, 0.085, 0.46, s * 0.31, 0.8, 0), s);
    a.rotation.z = s * 0.28;
    E(a, TAN, 0.11, 0.11, 0.11, 0, -0.54, 0, 0, 0, 0, true);
  }
  E(b, FUR, 0.33, 0.36, 0.28, 0, 0.6, 0);
  E(b, TAN, 0.23, 0.26, 0.2, 0, 0.57, 0.11);
  rig.tail = pivot(b, 0, 0.4, -0.2);
  mesh(rig.tail, monkeyTailGeo(), M(FUR));

  const n = setNeck(rig, 0, 0.9, 0);
  const hc = [0, 0.2, 0.02], hr = [0.41, 0.4, 0.39];
  rig.headCenter = hc;
  E(n, FUR, ...hr, ...hc);
  E(n, TAN, 0.3, 0.2, 0.2, 0, 0.07, 0.3); // muzzle
  E(n, '#6b3f24', 0.045, 0.03, 0.03, 0, 0.13, 0.49, 0, 0, 0, true); // nose
  for (const s of [1, -1]) {
    E(n, TAN, 0.19, 0.2, 0.15, s * 0.14, 0.29, 0.27);
    eye(rig, n, [s * 0.14, 0.29, 0.27], [0.19, 0.2, 0.15], s * 0.1, 0.0, 0.085, { f: 0.85, side: s });
    const e = sided(rig.ears, pivot(n, s * 0.38, 0.22, 0), s);
    E(e, FUR, 0.17, 0.17, 0.07, s * 0.09, 0, 0, 0, 0, 0, true);
    E(e, TAN, 0.105, 0.105, 0.04, s * 0.1, 0, 0.045, 0, 0, 0, true);
  }
  rig.p = { gait: 12, stride: 0.6, armSwing: 0.6, waddle: 0.07, armUp: 2.3 };
  return finish(rig, 'monkey', 0.7, animBiped);
}

function buildPanda() {
  const rig = makeRig(2.0);
  const WHITE = '#fdfcf8', BLACK = '#34323c', b = rig.body;
  for (const s of [1, -1]) {
    const l = leg(rig, limb(b, BLACK, 0.23, 0.16, s * 0.34, 0.39, 0.04), s, 1, s > 0 ? 0 : Math.PI);
    E(l, BLACK, 0.22, 0.14, 0.28, 0, -0.25, 0.1, 0, 0, 0, true);
    const a = sided(rig.arms, limb(b, BLACK, 0.17, 0.4, s * 0.56, 1.16, 0.02), s);
    a.rotation.z = s * 0.35;
  }
  E(b, WHITE, 0.68, 0.66, 0.58, 0, 0.8, 0);
  E(b, BLACK, 0.63, 0.3, 0.55, 0, 1.13, 0);
  rig.tail = pivot(b, 0, 0.5, -0.55);
  E(rig.tail, WHITE, 0.14, 0.14, 0.14, 0, 0, 0, 0, 0, 0, true);

  const n = setNeck(rig, 0, 1.24, 0.02);
  const hc = [0, 0.24, 0.05], hr = [0.6, 0.53, 0.52];
  rig.headCenter = hc;
  E(n, WHITE, ...hr, ...hc);
  E(n, WHITE, 0.24, 0.17, 0.16, 0, 0.1, 0.5); // muzzle
  E(n, BLACK, 0.085, 0.06, 0.05, 0, 0.17, 0.65, 0, 0, 0, true); // nose
  for (const s of [1, -1]) {
    const e = sided(rig.ears, pivot(n, s * 0.4, 0.62, 0.02), s);
    E(e, BLACK, 0.2, 0.2, 0.12, s * 0.06, 0.06, 0, 0, 0, 0, true);
    patch(n, BLACK, hc, hr, s * 0.5, 0.2, 0.17, 0.22, 0.45, s * 0.45, 0.97);
    eye(rig, n, hc, hr, s * 0.47, 0.22, 0.085, { sclera: true, f: 1.01 });
    E(n, '#ffb3c0', 0.09, 0.055, 0.03, s * 0.37, 0.05, 0.45, 0, s * 0.7, 0, true); // blush
  }
  rig.p = { gait: 9, stride: 0.5, armSwing: 0.5, waddle: 0.1, armUp: 2.1 };
  return finish(rig, 'panda', 0.9, animBiped);
}

function buildLion() {
  const rig = makeRig(1.9);
  const GOLD = '#f6b84e', MANE = '#c5622b', CREAM = '#fde9c4', b = rig.body;
  quadLegs(rig, (x, y, z) => {
    const l = limb(b, GOLD, 0.17, 0.4, x, y, z);
    E(l, GOLD, 0.17, 0.11, 0.21, 0, -0.47, 0.05, 0, 0, 0, true);
    return l;
  }, 0.3, 0.6, 0.52);
  E(b, GOLD, 0.48, 0.47, 0.82, 0, 0.93, 0);
  E(b, CREAM, 0.34, 0.3, 0.6, 0, 0.78, 0.08);
  rig.tail = pivot(b, 0, 1.1, -0.76);
  rig.tail.rotation.x = 0.85;
  C(rig.tail, GOLD, 0.05, 0.66, 0, -0.34, 0);
  E(rig.tail, MANE, 0.13, 0.17, 0.13, 0, -0.76, 0, 0, 0, 0, true);

  const n = setNeck(rig, 0, 1.12, 0.56);
  const hc = [0, 0.3, 0.32], hr = [0.42, 0.4, 0.4];
  rig.headCenter = hc;
  E(n, MANE, 0.66, 0.66, 0.42, 0, 0.3, 0.06);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.35;
    E(n, MANE, 0.23, 0.23, 0.22, sin(a) * 0.56, 0.3 + cos(a) * 0.56, 0.12, 0, 0, 0, true);
  }
  E(n, GOLD, ...hr, ...hc);
  E(n, '#8a4a2a', 0.09, 0.065, 0.06, 0, 0.25, 0.75, 0, 0, 0, true); // nose
  for (const s of [1, -1]) {
    E(n, CREAM, 0.16, 0.14, 0.14, s * 0.11, 0.15, 0.62);
    const e = sided(rig.ears, pivot(n, s * 0.3, 0.62, 0.3), s);
    E(e, GOLD, 0.14, 0.14, 0.08, s * 0.03, 0.03, 0, 0, 0, 0, true);
    eye(rig, n, hc, hr, s * 0.48, 0.25, 0.09);
  }
  rig.p = { gait: 9.5, stride: 0.5 };
  return finish(rig, 'lion', 1.0, animQuad);
}

function buildGiraffe() {
  const rig = makeRig(5.2);
  const YEL = '#f9cd62', SPOT = '#b5672c', CREAM = '#fdeccb', b = rig.body;
  quadLegs(rig, (x, y, z) => {
    const l = limb(b, YEL, 0.18, 1.36, x, y, z);
    E(l, SPOT, 0.21, 0.17, 0.23, 0, -1.5, 0.01, 0, 0, 0, true);
    return l;
  }, 0.38, 1.66, 0.6);
  const bc = [0, 2.12, 0], br = [0.66, 0.62, 1.0];
  const torso = pivot(b, ...bc);
  torso.rotation.x = -0.14;
  const o = [0, 0, 0];
  E(torso, YEL, ...br, 0, 0, 0);
  patch(torso, SPOT, o, br, 1.3, 0.5, 0.22, 0.2, 0.3, 0.2);
  patch(torso, SPOT, o, br, 2.2, 0.1, 0.24, 0.26, 0.3, 0);
  patch(torso, SPOT, o, br, 1.75, -0.35, 0.16, 0.15, 0.3, 0);
  patch(torso, SPOT, o, br, -1.2, 0.2, 0.24, 0.22, 0.3, 0.5);
  patch(torso, SPOT, o, br, -2.1, 0.55, 0.22, 0.24, 0.3, 0);
  patch(torso, SPOT, o, br, 3.1, 0.9, 0.2, 0.26, 0.3, 0);
  rig.tail = pivot(b, 0, 2.3, -0.98);
  rig.tail.rotation.x = 0.3;
  C(rig.tail, YEL, 0.04, 0.7, 0, -0.36, 0);
  E(rig.tail, SPOT, 0.09, 0.15, 0.09, 0, -0.82, 0, 0, 0, 0, true);

  const n = setNeck(rig, 0, 2.4, 0.62);
  n.rotation.x = 0.2;
  C(n, YEL, 0.28, 2.0, 0, 1.0, 0);
  C(n, SPOT, 0.08, 1.6, 0, 1.2, -0.25); // mane
  E(n, SPOT, 0.07, 0.22, 0.19, 0.25, 0.6, 0.02, 0, 0, 0, true);
  E(n, SPOT, 0.07, 0.18, 0.16, -0.25, 1.0, 0.04, 0, 0, 0, true);
  E(n, SPOT, 0.07, 0.18, 0.15, 0.25, 1.45, -0.02, 0, 0, 0, true);
  E(n, SPOT, 0.17, 0.19, 0.07, 0, 1.15, 0.25, 0, 0, 0, true);
  const h = pivot(n, 0, 2.08, 0);
  h.rotation.x = -0.12;
  h.scale.setScalar(1.17);
  rig.head = h;
  const hc = [0, 0.26, 0.1], hr = [0.35, 0.36, 0.44];
  rig.headCenter = hc;
  E(h, YEL, ...hr, ...hc);
  E(h, CREAM, 0.28, 0.24, 0.3, 0, 0.14, 0.46);
  for (const s of [1, -1]) {
    E(h, SPOT, 0.035, 0.045, 0.03, s * 0.1, 0.2, 0.74, 0, 0, 0, true);
    C(h, YEL, 0.05, 0.22, s * 0.14, 0.7, 0.02, 0, 0, -s * 0.12);
    E(h, SPOT, 0.09, 0.09, 0.09, s * 0.16, 0.86, 0.02, 0, 0, 0, true);
    const e = sided(rig.ears, pivot(h, s * 0.3, 0.46, -0.04), s);
    e.rotation.z = s * 0.2;
    E(e, YEL, 0.2, 0.085, 0.12, s * 0.16, 0, 0, 0, 0, 0, true);
    eye(rig, h, hc, hr, s * 0.78, 0.2, 0.11);
  }
  rig.p = {
    gait: 6.5, stride: 0.4,
    extra(r, T, mood, k) {
      // secondary motion: the head lags / counter-nods against the long neck
      const hd = r.head;
      if (mood === 'walk') { r.neck.rotation.x += sin(T * 6.5 * 2) * 0.03 * k; hd.rotation.x -= sin(T * 13 - 0.6) * 0.05 * k; }
      else if (mood === 'panic') { hd.rotation.y += dart(T + 0.2) * 0.3 * k; r.neck.rotation.z += sin(T * 17) * 0.04 * k; }
      else if (mood === 'fly') { r.neck.rotation.x += sin(T * 8) * 0.25 * k; hd.rotation.x += sin(T * 8 - 1) * 0.3 * k; }
      else if (mood === 'swim') { hd.rotation.x += sin(T * 2.6) * 0.06 * k; }
      else { hd.rotation.z += headTurn(T + 2) * 0.12 * k; hd.rotation.x += sin(T * 0.8) * 0.05 * k; }
    },
  };
  return finish(rig, 'giraffe', 1.2, animQuad);
}

function buildElephant() {
  const rig = makeRig(3.4);
  const GREY = '#9db3cc', DARK = '#8299b5', PINK = '#f6b6c1', b = rig.body;
  quadLegs(rig, (x, y, z) => {
    const l = limb(b, GREY, 0.34, 0.72, x, y, z);
    E(l, DARK, 0.36, 0.14, 0.37, 0, -0.93, 0.01, 0, 0, 0, true);
    return l;
  }, 0.55, 1.06, 0.72);
  E(b, GREY, 1.02, 1.02, 1.32, 0, 1.78, 0);
  rig.tail = pivot(b, 0, 2.1, -1.26);
  rig.tail.rotation.x = 0.35;
  C(rig.tail, GREY, 0.05, 0.6, 0, -0.32, 0);
  E(rig.tail, DARK, 0.1, 0.15, 0.1, 0, -0.72, 0, 0, 0, 0, true);

  const n = setNeck(rig, 0, 2.2, 0.85);
  const hc = [0, 0.32, 0.42], hr = [0.84, 0.84, 0.8];
  rig.headCenter = hc;
  E(n, GREY, ...hr, ...hc);
  for (const s of [1, -1]) {
    const e = sided(rig.ears, pivot(n, s * 0.62, 0.5, 0.25), s);
    e.rotation.y = -s * 0.35;
    E(e, GREY, 0.66, 0.78, 0.1, s * 0.6, 0, 0);
    E(e, PINK, 0.48, 0.6, 0.06, s * 0.62, -0.02, 0.07);
    C(n, '#fffdf4', 0.09, 0.34, s * 0.37, -0.36, 1.08, 2.2, 0, -s * 0.25); // tusk
    eye(rig, n, hc, hr, s * 0.52, 0.12, 0.125);
    E(n, '#f8a9b8', 0.13, 0.08, 0.04, s * 0.5, -0.02, 1.04, 0, s * 0.6, 0, true); // blush
  }
  // trunk: chain of nested pivots
  const R = [0.27, 0.23, 0.19, 0.155, 0.13], L = 0.36;
  const restX = [-0.55, 0.25, 0.1, -0.5, -0.75];
  let parent = pivot(n, 0, 0.12, 1.08);
  const trunk = [];
  for (let i = 0; i < R.length; i++) {
    const seg = i === 0 ? parent : pivot(parent, 0, -L, 0);
    seg.rotation.x = restX[i];
    C(seg, GREY, R[i], L, 0, -L / 2, 0);
    trunk.push(seg);
    parent = seg;
  }
  rig.extra.push(...trunk);
  rig.p = {
    gait: 6, stride: 0.38,
    extra(r, T, mood, k) {
      if (mood === 'panic' || mood === 'fly') {
        const up = [-1.25, -0.45, -0.25, 0.1, 0.5];
        for (let i = 0; i < trunk.length; i++) {
          trunk[i].rotation.x += (up[i] + sin(T * (mood === 'fly' ? 14 : 22) - i * 0.9) * 0.14) * k;
          trunk[i].rotation.z += sin(T * 11 - i * 0.7) * 0.1 * k;
        }
        for (const e of r.ears) e.rotation.y += e.userData.side * (0.3 + sin(T * 18) * 0.25) * k;
      } else if (mood === 'swim') {
        const up = [-1.0, -0.4, -0.3, -0.1, 0.3]; // snorkel
        for (let i = 0; i < trunk.length; i++) trunk[i].rotation.x += (up[i] + sin(T * 3 - i) * 0.06) * k;
        for (const e of r.ears) e.rotation.y += e.userData.side * sin(T * 3) * 0.2 * k;
      } else {
        const w = mood === 'walk' ? 6 : 1.6;
        for (let i = 0; i < trunk.length; i++) {
          trunk[i].rotation.z += sin(T * w - i * 0.8) * 0.07 * k;
          trunk[i].rotation.x += sin(T * w * 0.7 - i * 0.6) * 0.06 * k;
        }
        for (const e of r.ears) e.rotation.y += e.userData.side * (sin(T * 1.4) * 0.08 + abs(flick(T, 0.8)) * 0.5) * k;
      }
    },
  };
  return finish(rig, 'elephant', 1.6, animQuad);
}

const BUILDERS = {
  sheep: buildSheep, penguin: buildPenguin, cow: buildCow, monkey: buildMonkey,
  panda: buildPanda, lion: buildLion, giraffe: buildGiraffe, elephant: buildElephant,
};

export function createAnimal(id) {
  const build = BUILDERS[id];
  if (!build) throw new Error(`createAnimal: unknown animal "${id}"`);
  return build();
}

// ---------------------------------------------------------------------------------
// Noah
// ---------------------------------------------------------------------------------
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();

export function createNoah() {
  const rig = makeRig(2.6);
  const TEAL = '#2fa39b', TEAL_D = '#22807c', BROWN = '#8a5a35', CREAM = '#f6e9cc', SKIN = '#f2c39b', WHITE = '#ffffff';
  const b = rig.body;

  // robe (lathe = one smooth bell)
  const robeGeo = G('noahRobe', () => {
    const pr = [[0.0, 0.02], [0.5, 0.0], [0.6, 0.04], [0.63, 0.14], [0.58, 0.5], [0.5, 1.0], [0.44, 1.4], [0.42, 1.58], [0.34, 1.74], [0.18, 1.84], [0, 1.86]];
    return new THREE.LatheGeometry(pr.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  });
  const robe = pivot(b);
  mesh(robe, robeGeo, M(TEAL));
  mesh(robe, G('noahHem', () => new THREE.TorusGeometry(0.6, 0.055, 8, 24).rotateX(Math.PI / 2)), M(CREAM), 0, 0.14, 0);
  mesh(robe, G('noahBelt', () => new THREE.TorusGeometry(0.49, 0.06, 8, 24).rotateX(Math.PI / 2)), M(BROWN), 0, 1.06, 0);
  C(robe, BROWN, 0.05, 0.3, 0.2, 0.88, 0.46, 0.15, 0, 0.1); // belt tail
  E(robe, CREAM, 0.5, 0.2, 0.44, 0, 1.62, 0); // shoulder mantle
  rig.extra.push(robe);

  for (const s of [1, -1]) {
    const f = leg(rig, pivot(b, s * 0.22, 0.08, 0.42), s, 1, s > 0 ? 0 : Math.PI);
    E(f, BROWN, 0.15, 0.085, 0.24, 0, 0, 0.06, 0, 0, 0, true);
  }

  // arms: shoulder -> elbow -> hand
  const arms = {};
  for (const s of [1, -1]) {
    const sh = sided(rig.arms, pivot(b, s * 0.43, 1.6, 0), s);
    C(sh, TEAL, 0.15, 0.34, 0, -0.2, 0);
    const el = pivot(sh, 0, -0.44, 0);
    C(el, TEAL, 0.155, 0.24, 0, -0.14, 0);
    E(el, CREAM, 0.17, 0.06, 0.17, 0, -0.33, 0, 0, 0, 0, true); // cuff
    const hand = pivot(el, 0, -0.44, 0);
    E(hand, SKIN, 0.12, 0.12, 0.12, 0, 0, 0, 0, 0, 0, true);
    rig.extra.push(el);
    arms[s] = { sh, el, hand };
  }
  const L = arms[1], R = arms[-1]; // R (−X, his right) holds the staff

  // staff, parented to the right hand, orientation re-solved every frame
  const staff = pivot(R.hand);
  C(staff, '#9c6b3f', 0.055, 2.5, 0, 0.0, 0);
  mesh(staff, G('noahCrook', () => new THREE.TorusGeometry(0.17, 0.055, 8, 14, Math.PI * 1.15)), M('#9c6b3f'), 0, 1.27, 0.17).rotation.y = Math.PI / 2;
  rig.extra.push(staff);

  // head
  const n = setNeck(rig, 0, 1.78, 0);
  const hc = [0, 0.4, 0.02], hr = [0.4, 0.4, 0.39];
  rig.headCenter = hc;
  E(n, SKIN, ...hr, ...hc);
  // head wrap
  const wrapGeo = G('noahWrap', () => new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.56));
  const wrap = mesh(n, wrapGeo, M(CREAM), 0, 0.42, 0.0);
  wrap.scale.set(0.44, 0.44, 0.44);
  wrap.rotation.x = -0.42;
  E(n, CREAM, 0.34, 0.4, 0.2, 0, 0.14, -0.26); // wrap drape at the back
  const band = mesh(n, G('noahBand', () => new THREE.TorusGeometry(0.425, 0.05, 8, 24).rotateX(Math.PI / 2)), M(TEAL_D), 0, 0.5, 0);
  band.rotation.x = -0.42;
  // face
  E(n, '#eab08a', 0.1, 0.1, 0.1, 0, 0.31, 0.42, 0, 0, 0, true); // nose
  const beard = pivot(n, 0, 0.26, 0.2);
  E(beard, WHITE, 0.36, 0.46, 0.27, 0, -0.26, 0.04);
  E(beard, WHITE, 0.2, 0.24, 0.18, 0.24, 0.0, -0.06, 0, 0, 0, true);
  E(beard, WHITE, 0.2, 0.24, 0.18, -0.24, 0.0, -0.06, 0, 0, 0, true);
  rig.extra.push(beard);
  for (const s of [1, -1]) {
    E(n, WHITE, 0.17, 0.09, 0.1, s * 0.13, 0.22, 0.4, 0, 0, -s * 0.35, true); // moustache
    E(n, WHITE, 0.12, 0.045, 0.05, s * 0.17, 0.57, 0.35, 0, 0, s * 0.3, true); // brow
    eye(rig, n, hc, hr, s * 0.42, 0.06, 0.088);
    E(n, '#f59f95', 0.08, 0.05, 0.03, s * 0.29, 0.3, 0.3, 0, s * 0.7, 0, true); // cheek
  }

  rig.noah = { L, R, staff, robe, beard };
  rig.p = {};
  return finish(rig, 'noah', 0.8, animNoah);
}

/** arm pose helper: shoulder (x,z), elbow x */
function arm(a, sx, sz, ex, sy = 0, ez = 0) {
  a.sh.rotation.set(sx, sy, sz);
  a.el.rotation.set(ex, 0, ez);
}

function animNoah(rig, T, mood, k) {
  const { root, body, neck, legs } = rig;
  const { L, R, staff, robe, beard } = rig.noah;
  let wide = 1, open = blinkAt(T);
  // staff orientation expressed in body space (tilt x, tilt z)
  let stX = 0.06, stZ = 0, stY = 0.0;
  // defaults: left arm relaxed, right arm holding the staff out front
  arm(L, 0.05 + sin(T * 2) * 0.02, 0.16, -0.2);
  arm(R, -0.35, -0.5, -1.25);
  beard.rotation.z = sin(T * 1.7) * 0.03;

  switch (mood) {
    case 'walk': {
      const w = 7.5, s = sin(T * w);
      for (const f of legs) {
        const ph = T * w + f.userData.ph;
        f.position.z += sin(ph) * 0.2 * k;
        f.position.y += Math.max(0, cos(ph)) * 0.1 * k;
        f.rotation.x += -Math.max(0, cos(ph)) * 0.4 * k;
      }
      root.position.y += abs(s) * 0.05 * k;
      root.rotation.z += s * 0.035 * k;
      root.rotation.x += 0.05 * k;
      robe.rotation.z -= s * 0.03 * k;
      robe.scale.z = 1 + abs(s) * 0.04 * k;
      arm(L, s * 0.5 * k, 0.18, -0.3 - Math.max(0, -s) * 0.3);
      arm(R, -0.35 - s * 0.12 * k, -0.5, -1.25);
      stX = 0.06 - s * 0.16 * k;
      neck.rotation.y += headTurn(T) * 0.15;
      neck.rotation.x += sin(T * w * 2) * 0.03 * k;
      beard.rotation.z = s * 0.08 * k;
      break;
    }
    case 'usher': {
      // big friendly "come on, this way!" sweep with the free arm
      const s = sin(T * 5.5), c = cos(T * 5.5);
      arm(L, -0.5 + c * 0.25 * k, 1.5 + s * 0.35 * k, -0.9 - s * 0.6 * k);
      root.rotation.z += (-0.05 + s * 0.03) * k;
      root.rotation.y += (0.2 + s * 0.06) * k;
      root.position.y += abs(sin(T * 5.5)) * 0.03 * k;
      neck.rotation.y += (0.45 + sin(T * 1.3) * 0.25) * k;
      neck.rotation.x += sin(T * 5.5) * 0.06 * k;
      neck.rotation.z += -0.08 * k;
      robe.rotation.z -= s * 0.02 * k;
      break;
    }
    case 'worry': {
      // looking up at the sky, hand shading the eyes
      neck.rotation.x += (-0.5 + sin(T * 0.9) * 0.06) * k;
      neck.rotation.y += sin(T * 0.6) * 0.3 * k;
      arm(L, -2.3 + sin(T * 0.9) * 0.04, 0, -0.72, 0, -0.62);
      root.rotation.x += -0.06 * k;
      root.position.x += sin(T * 1.3) * 0.02 * k;
      root.rotation.z += sin(T * 1.3) * 0.02 * k;
      body.scale.y *= 1 + sin(T * 3) * 0.01;
      wide = 1.15;
      break;
    }
    case 'cheer': {
      const bnc = abs(sin(T * 7));
      root.position.y += bnc * 0.22 * k;
      root.rotation.z += sin(T * 7) * 0.05 * k;
      arm(L, -0.2, 2.55 + sin(T * 14) * 0.2 * k, -0.25);
      arm(R, -0.2, -2.55 + sin(T * 14 + 1) * 0.2 * k, -0.25);
      for (const f of legs) { f.position.y += bnc * -0.04 * k; f.rotation.x += bnc * 0.4 * k; }
      robe.scale.y = 1 - bnc * 0.03 * k; robe.scale.x = robe.scale.z = 1 + (1 - bnc) * 0.04 * k;
      neck.rotation.x += (-0.2 + bnc * 0.08) * k;
      beard.rotation.x = -bnc * 0.2 * k;
      stX = 0; stZ = 0.15 + sin(T * 14) * 0.1; stY = 0.5;
      wide = 1.1; open = Math.max(open, 0.6);
      break;
    }
    case 'panic':
    case 'brace': {
      // leaning into the wind, both hands gripping the staff
      root.rotation.x += (0.2 + sin(T * 9) * 0.02) * k;
      root.rotation.z += sin(T * 23) * 0.025 * k;
      root.position.x += sin(T * 31) * 0.012 * k;
      arm(R, -0.7, -0.4, -1.3);
      arm(L, sin(T * 19) * 0.03, 2.2, 0, 0, 1.5 + sin(T * 23) * 0.04); // free hand clamps the head wrap down
      stX = -0.12 + sin(T * 21) * 0.02; stZ = 0.05;
      robe.scale.x = 1 + sin(T * 17) * 0.035 * k;
      robe.scale.z = 1 + sin(T * 19 + 1) * 0.05 * k;
      robe.rotation.x -= (0.1 + sin(T * 13) * 0.03) * k;
      robe.rotation.z += sin(T * 15) * 0.03 * k;
      for (const f of legs) f.position.x += f.userData.side * 0.08 * k;
      neck.rotation.x += (-0.12 + sin(T * 11) * 0.03) * k;
      neck.rotation.y += (mood === 'panic' ? dart(T) * 0.4 : sin(T * 1.9) * 0.15) * k;
      beard.rotation.z = (0.25 + sin(T * 18) * 0.12) * k;
      beard.rotation.x = 0.15 * k;
      wide = mood === 'panic' ? 1.3 : 1.12; open = mood === 'panic' ? 1 : open;
      break;
    }
    case 'fly': {
      arm(L, sin(T * 15) * 0.6 * k, 2.0 + sin(T * 13) * 0.5 * k, -0.4);
      arm(R, sin(T * 15 + 2) * 0.6 * k, -2.0 + sin(T * 13 + 1) * 0.5 * k, -0.4);
      for (let i = 0; i < legs.length; i++) { legs[i].rotation.x += sin(T * 17 + i * 2.5) * 0.7 * k; legs[i].position.z += sin(T * 17 + i * 2.5) * 0.12 * k; }
      robe.scale.x = 1 + sin(T * 17) * 0.05 * k; robe.scale.z = 1 + sin(T * 19) * 0.06 * k;
      neck.rotation.x += (-0.2 + sin(T * 11) * 0.15) * k;
      beard.rotation.z = sin(T * 16) * 0.3 * k;
      stX = sin(T * 9) * 0.5; stZ = cos(T * 7) * 0.5; stY = 0.4;
      wide = 1.4; open = 1;
      break;
    }
    case 'swim': {
      root.position.y += sin(T * 2.6) * 0.05 * k;
      root.rotation.z += sin(T * 1.7) * 0.06 * k;
      arm(L, sin(T * 6) * 0.6 * k, 1.0 + cos(T * 6) * 0.25 * k, -0.6);
      arm(R, sin(T * 6 + Math.PI) * 0.5 * k, -1.2, -0.5);
      neck.rotation.x += (-0.15 + sin(T * 2.6 + 1) * 0.06) * k;
      stX = 0.1; stZ = 0.2; stY = 0.5;
      wide = 1.1;
      break;
    }
    default: { // idle
      body.scale.y *= 1 + sin(T * 2) * 0.01 * k;
      neck.position.y += sin(T * 2) * 0.012 * k;
      neck.rotation.y += headTurn(T) * 0.45 * k;
      neck.rotation.z += headTurn(T + 4) * 0.08 * k;
      neck.rotation.x += sin(T * 1.1) * 0.04 * k;
      root.rotation.z += sin(T * 0.8) * 0.012 * k;
      L.sh.rotation.x += abs(flick(T, 0.6)) * -0.3 * k;
    }
  }
  setEyes(rig, wide, open);

  // keep the staff upright (in body space) whatever the arm is doing
  _q.setFromEuler(R.sh.rotation).multiply(_q2.setFromEuler(R.el.rotation)).invert();
  staff.quaternion.copy(_q).multiply(_q2.setFromEuler(_e.set(stX, 0, stZ)));
  staff.position.set(0, 0, 0);
  if (stY) staff.translateY(stY);
}

// ---------------------------------------------------------------------------------
// float ring
// ---------------------------------------------------------------------------------
const _ringGeos = new Map();
let _ringMat;
/** Inflatable swim ring: inner (hole) radius 1, lying flat in XZ, centred at origin. */
export function createFloatRing(colorHex = '#ff5a5f') {
  const c = new THREE.Color(colorHex);
  const key = c.getHexString();
  let geo = _ringGeos.get(key);
  if (!geo) {
    const tube = 0.34, R = 1 + tube, stripes = 12, segs = 48;
    geo = new THREE.TorusGeometry(R, tube, 10, segs).toNonIndexed();
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < pos.count; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const a = (Math.atan2(cy, cx) + Math.PI * 2) % (Math.PI * 2);
      const k = Math.floor((a / (Math.PI * 2)) * stripes) % 2 === 0 ? c : white;
      for (let j = 0; j < 3; j++) { col[(i + j) * 3] = k.r; col[(i + j) * 3 + 1] = k.g; col[(i + j) * 3 + 2] = k.b; }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.rotateX(Math.PI / 2);
    _ringGeos.set(key, geo);
  }
  _ringMat ||= new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.35, metalness: 0 });
  const m = new THREE.Mesh(geo, _ringMat);
  m.castShadow = true;
  return m;
}
