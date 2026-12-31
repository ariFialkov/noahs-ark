import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SPECIES } from '../game/species.js';

// Local frame: +Z bow, +Y up, origin on the waterline amidships. Starboard is -X.
export const ARK = { L: 34, B: 5.5, deckY: 3.2, topY: 7.4 };
const L = ARK.L, DECK = ARK.deckY;
const beam = (u) => ARK.B * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.8))), 0.5);
const yTop = (u) => 4.1 + 2.4 * Math.pow(Math.abs(2 * u - 1), 2.2) * (u > 0.5 ? 1.25 : 1);
const yBot = (u) => -2.4 + 2.8 * Math.pow(Math.abs(2 * u - 1), 3);
const secX = (u, v) => beam(u) * (1 - Math.pow(1 - v, 2.3));
const secY = (u, v) => yBot(u) + (yTop(u) - yBot(u)) * Math.pow(v, 1.6);
export const deckHalf = (z) => { const u = z / L + 0.5; const v = Math.pow(Math.min(1, Math.max(0, (DECK - yBot(u)) / (yTop(u) - yBot(u)))), 1 / 1.6); return secX(u, v); };

function woodTexture(base, line, planks = 8) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  const h = 256 / planks;
  for (let i = 0; i < planks; i++) {
    g.fillStyle = `rgba(255,235,200,${0.03 + Math.random() * 0.09})`; g.fillRect(0, i * h, 256, h);
    g.fillStyle = line; g.fillRect(0, i * h, 256, 2.5);
    const x = Math.random() * 256; g.fillRect(x, i * h, 2.5, h); g.fillRect((x + 128) % 256, i * h, 2.5, h);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function createArk() {
  const g = new THREE.Group();
  const M = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, ...o });
  const hullMat = M({ map: woodTexture('#b9743a', 'rgba(70,35,10,0.5)', 8), side: THREE.DoubleSide });
  const deckMat = M({ map: woodTexture('#e2b678', 'rgba(120,75,30,0.45)', 10) });
  const trim = M({ color: '#fff3dc', roughness: 0.6 }), accent = M({ color: '#ef5b4c', roughness: 0.6 }), teal = M({ color: '#1fb6a6', roughness: 0.6 });
  const cabinMat = M({ map: woodTexture('#f0d9a8', 'rgba(150,100,50,0.35)', 6) }), dark = M({ color: '#3a2a22' }), roofMat = M({ color: '#e8604c', roughness: 0.65 });
  const add = (mesh, x = 0, y = 0, z = 0, parent = g) => { mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh; };

  // hull
  const NU = 36, NV = 9, pos = [], uv = [], idx = [];
  for (let i = 0; i <= NU; i++) {
    const u = 0.004 + 0.992 * i / NU;
    for (let j = -NV; j <= NV; j++) { const v = Math.abs(j) / NV; pos.push(Math.sign(j) * secX(u, v), secY(u, v), (u - 0.5) * L); uv.push(u * 7, (j + NV) / (2 * NV) * 5); }
  }
  const row = 2 * NV + 1;
  for (let i = 0; i < NU; i++) for (let j = 0; j < row - 1; j++) { const a = i * row + j, b = a + row; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); hg.setIndex(idx); hg.computeVertexNormals();
  add(new THREE.Mesh(hg, hullMat));

  // rails + stripe
  const line = (v, r, mat, dy = 0) => { for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 40; i++) { const u = 0.004 + 0.992 * i / 40; pts.push(new THREE.Vector3(s * secX(u, v), secY(u, v) + dy, (u - 0.5) * L)); } add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r, 6), mat)); } };
  line(1, 0.26, trim, 0.05); line(0.8, 0.2, accent); line(0.5, 0.12, teal);

  // deck
  const sh = new THREE.Shape(); const N = 40;
  for (let i = 0; i <= N; i++) { const z = (0.012 + 0.976 * i / N - 0.5) * L; const x = deckHalf(z); i ? sh.lineTo(x, z) : sh.moveTo(x, z); }
  for (let i = N; i >= 0; i--) { const z = (0.012 + 0.976 * i / N - 0.5) * L; sh.lineTo(-deckHalf(z), z); }
  const dg = new THREE.ShapeGeometry(sh); dg.rotateX(Math.PI / 2); // (x, z) -> (x, 0, z)
  const duv = dg.attributes.uv; for (let i = 0; i < duv.count; i++) duv.setXY(i, duv.getX(i) / 6, duv.getY(i) / 6);
  const deck = add(new THREE.Mesh(dg, deckMat), 0, DECK, 0); deck.material.side = THREE.DoubleSide; deck.castShadow = false;

  // cabin + top deck
  const CZ = -4.5, CW = 7, CL = 12.4, CH = ARK.topY - DECK - 0.4;
  add(new THREE.Mesh(new RoundedBoxGeometry(CW, CH, CL, 3, 0.4), cabinMat), 0, DECK + CH / 2, CZ);
  add(new THREE.Mesh(new RoundedBoxGeometry(CW + 1, 0.5, CL + 1, 3, 0.22), roofMat), 0, ARK.topY - 0.25, CZ);
  add(new THREE.Mesh(new RoundedBoxGeometry(CW + 0.3, 0.35, CL + 0.3, 2, 0.15), trim), 0, DECK + 0.18, CZ);
  // top rail
  const railY = ARK.topY + 0.95, hw = CW / 2 + 0.35, hl = CL / 2 + 0.35;
  for (const [x, z, w, d] of [[-hw, 0, 0.14, CL + 0.7], [hw, 0, 0.14, CL + 0.7], [0, -hl, CW + 0.7, 0.14]]) add(new THREE.Mesh(new RoundedBoxGeometry(w + 0.08, 0.16, d + 0.08, 2, 0.07), trim), x, railY, CZ + z);
  const postG = new THREE.CylinderGeometry(0.07, 0.07, 0.95, 6);
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) add(new THREE.Mesh(postG, trim), s * hw, ARK.topY + 0.47, CZ - hl + (2 * hl) * i / 6);
  for (let i = 1; i < 4; i++) add(new THREE.Mesh(postG, trim), -hw + 2 * hw * i / 4, ARK.topY + 0.47, CZ - hl);
  // windows (both sides) + front door
  const winG = new RoundedBoxGeometry(0.12, 1.7, 1.9, 2, 0.05), frameG = new RoundedBoxGeometry(0.2, 2.0, 2.2, 2, 0.08), shutG = new RoundedBoxGeometry(0.1, 1.7, 0.9, 2, 0.04);
  const winZ = [-1.0, -4.5, -8.0];
  for (const s of [-1, 1]) for (const z of winZ) {
    add(new THREE.Mesh(frameG, trim), s * (CW / 2), DECK + 2.05, z); add(new THREE.Mesh(winG, dark), s * (CW / 2 + 0.06), DECK + 2.05, z);
    for (const k of [-1, 1]) { const sh2 = add(new THREE.Mesh(shutG, teal), s * (CW / 2 + 0.38), DECK + 2.05, z + k * 1.42); sh2.rotation.y = s * k * 0.9; }
  }
  add(new THREE.Mesh(new RoundedBoxGeometry(2.0, 2.7, 0.2, 2, 0.08), accent), 0, DECK + 1.4, CZ + CL / 2 + 0.02);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), trim), 0.6, DECK + 1.4, CZ + CL / 2 + 0.16);
  // roof hatches
  const hatchZ = [-5.4, -9.3];
  for (const z of hatchZ) { add(new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.16, 6, 20), trim), 0, ARK.topY + 0.05, z).rotation.x = Math.PI / 2; add(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.06, 20), dark), 0, ARK.topY + 0.02, z); }
  // bow post, lanterns, flag
  add(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 2.0, 4, 8), trim), 0, yTop(0.985) + 0.6, L / 2 - 0.5);
  const lampMat = new THREE.MeshStandardMaterial({ color: '#ffe9a8', emissive: '#ffb347', emissiveIntensity: 1.5 });
  const lamps = [[0, yTop(0.985) + 2.0, L / 2 - 0.5], [-CW / 2 - 0.1, DECK + 3.2, CZ + CL / 2 + 0.3], [CW / 2 + 0.1, DECK + 3.2, CZ + CL / 2 + 0.3], [0, yTop(0.02) + 1.0, -L / 2 + 0.6]];
  for (const p of lamps) add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), lampMat), ...p).castShadow = false;
  const light = new THREE.PointLight('#ffc874', 0, 30, 1.6); light.position.set(0, DECK + 3.6, CZ + CL / 2 + 1.5); g.add(light);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.4, 6), trim), 0, ARK.topY + 2.2, CZ - CL / 2 + 0.5);
  const fg = new THREE.PlaneGeometry(2.4, 1.3, 8, 1); fg.translate(1.2, 0, 0);
  const flag = add(new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: '#ffd54a', side: THREE.DoubleSide, roughness: 0.8 })), 0, ARK.topY + 3.7, CZ - CL / 2 + 0.5); flag.rotation.y = Math.PI / 2;
  const fbase = fg.attributes.position.array.slice();

  // story-only: boarding ramp + cradle (ark stands on the street)
  const story = new THREE.Group(); g.add(story); story.visible = false;
  const ramp = add(new THREE.Mesh(new RoundedBoxGeometry(13.6, 0.3, 4, 2, 0.1), deckMat), -10.6, 0.55, 6, story); ramp.rotation.z = -Math.atan2(DECK + 2.3, 12);
  for (const z of [-9, -2, 5, 11]) for (const s of [-1, 1]) { const b = add(new THREE.Mesh(new RoundedBoxGeometry(0.6, 5, 0.6, 2, 0.1), dark), s * 4.4, -1.6, z, story); b.rotation.z = s * 0.45; }

  // ---- slots ----
  const S = -1; // starboard x sign
  const slots = {
    F1: [S * 2.3, DECK, 6.0], F2: [-S * 2.3, DECK, 6.4], F3: [S * 1.7, DECK, 10.2], F4: [-S * 1.7, DECK, 10.4], F5: [0, DECK, 13.4],
    T1: [S * 1.9, ARK.topY, -2.4], T2: [S * 1.9, ARK.topY, -7.4], T3: [-S * 1.9, ARK.topY, -3.4], T4: [-S * 1.9, ARK.topY, -8.2],
    W1: [0, 0, winZ[0]], W2: [0, 0, winZ[2]], W3: [0, 0, winZ[1]],
    H1: [0, DECK + 1.5, hatchZ[0]], H2: [0, DECK + 1.5, hatchZ[1]],
    A1: [S * 1.8, DECK, -13.3], A2: [-S * 1.8, DECK, -13.3],
  };
  const PREF = {
    L: ['F1', 'F2', 'F3', 'F4', 'A1', 'A2'], T: ['H1', 'H2', 'F3', 'F1', 'F2'],
    M: ['W1', 'W2', 'F1', 'F3', 'W3', 'F2', 'A1', 'F4', 'A2', 'T1'], S: ['T1', 'T2', 'F5', 'F3', 'T3', 'A1', 'F1', 'T4', 'F4', 'W3', 'W1', 'W2', 'F2', 'A2'],
  };
  /** Place animal groups on the ark. Returns [{obj, slot, home:Vector3, rotY}] */
  function board(list) { // list: [{id, obj}]
    const free = new Set(Object.keys(slots)); const out = new Array(list.length);
    const order = list.map((a, i) => i).sort((a, b) => 'LTMS'.indexOf(SPECIES[list[a].id].size) - 'LTMS'.indexOf(SPECIES[list[b].id].size));
    for (const i of order) {
      const { id, obj } = list[i], size = SPECIES[id].size;
      let name = PREF[size].find((n) => free.has(n)) || [...free].find((n) => !/^[WH]/.test(n) || size !== 'L') || 'F5';
      free.delete(name);
      const p = slots[name], home = new THREE.Vector3(p[0], p[1], p[2]); let rotY = S * (0.5 + Math.random() * 0.5), window = false;
      const ud = obj.userData;
      if (name[0] === 'W') { // head out of a starboard cabin window
        window = true; rotY = S > 0 ? Math.PI / 2 : -Math.PI / 2; const h = ud.headAnchor || new THREE.Vector3(0, ud.height * 0.8, 0.5);
        home.set(S * (CW / 2 + 0.75) - S * h.z, DECK + 2.1 - h.y, p[2] + S * h.x);
      } else if (name[0] === 'H') { rotY = S * 1.1; if (size !== 'T') home.y = ARK.topY; }
      else if (name[0] === 'T' && size === 'L') home.y = ARK.topY;
      obj.position.copy(home); obj.rotation.set(0, rotY, 0); g.add(obj);
      out[i] = { obj, slot: name, home, rotY, window };
    }
    return out;
  }
  const noahSpot = new THREE.Vector3(0, ARK.topY, 0.4);

  g.userData = { board, noahSpot, light, story, lampMat, slots,
    update(t, storm) {
      const a = fg.attributes.position.array; for (let i = 0; i < a.length; i += 3) { const x = fbase[i]; a[i + 2] = Math.sin(x * 2.4 - t * (6 + storm * 6)) * 0.22 * x * (0.5 + storm); } fg.attributes.position.needsUpdate = true;
      light.intensity = 40 * storm; lampMat.emissiveIntensity = 0.6 + storm * 2.2;
    } };
  return g;
}
