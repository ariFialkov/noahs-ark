import * as THREE from 'three';
import { Sky } from './world/sky.js';
import { Water } from './world/water.js';
import { City } from './world/city.js';
import { FX } from './world/fx.js';
import { createArk } from './world/ark.js';
import { Sim } from './sim.js';
import { Director } from './director.js';
import { Intro } from './intro.js';
import { createUI } from './ui.js';
import { makePlan } from './game/plan.js';
import { newSeed } from './game/math.js';
import { SPECIES_IDS } from './game/species.js';
import { createAnimal } from './models/animals.js';
import { audio } from './audio.js';

const canvas = document.getElementById('c');
const mobile = matchMedia('(pointer:coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.5, 2200);

const w = { renderer, scene, camera };
w.sky = new Sky(scene); w.water = new Water(mobile ? 1000 : 1200, mobile ? 170 : 240); scene.add(w.water.mesh);
w.city = new City(scene); w.fx = new FX(scene); w.ark = createArk(); scene.add(w.ark);
w.director = new Director(camera); w.sim = new Sim(w); w.fps = 0;
w.render = () => renderer.render(scene, camera);
const intro = new Intro(w);

function resize() {
  const W = innerWidth, H = innerHeight; renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---- animal thumbnails for the UI ----
function makeIcons() {
  const size = 160, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(size, size); r.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0xbfd0e8, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(2, 4, 5); sc.add(dl);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100), out = {};
  for (const id of SPECIES_IDS) {
    const a = createAnimal(id); a.rotation.y = 0.6; a.userData.update(1.3, 'idle'); sc.add(a);
    const h = a.userData.height * (id === 'lion' ? 1.12 : 1.05), dist = Math.max(h, a.userData.radius * 2.6) / (2 * Math.tan(Math.PI / 12)) * 1.12;
    cam.position.set(0, h * 0.62, dist); cam.lookAt(0, h * 0.5, 0); r.render(sc, cam); out[id] = r.domElement.toDataURL('image/png'); sc.remove(a);
  }
  r.dispose(); r.forceContextLoss(); return out;
}

// ---- flow ----
let mode = 'menu', demoT = 0, demoShotT = 0, doneT = 0;
const DEMO_SHOTS = ['default', 'heroLow', 'farSide', 'portQuarter', 'chaseHigh', 'topDown', 'sideWide', 'deckCam', 'default'];
function startDemo() {
  const ids = Array.from({ length: 8 }, () => SPECIES_IDS[Math.floor(Math.random() * SPECIES_IDS.length)]);
  const plan = makePlan(ids, newSeed(), { forceM: 8, events: 7 });
  w.sim.load(plan, { demo: true }); w.sim.start(); w.sim.s = 40; w.director.override = null; w.director.set('default', { blend: 0, force: true }); demoShotT = 4; doneT = 0;
  audio.music('menu');
}
const handlers = {
  async play(ids, opts = {}) {
    mode = 'load'; ui.setPlaying(true); ui.setCine(false); document.getElementById('fade').classList.add('on');
    await new Promise((r) => setTimeout(r, 380));
    const plan = makePlan(ids, opts.seed ?? newSeed(), opts);
    w.sim.load(plan, { cb: { toast: ui.toast, loss: ui.loss, crate: ui.crate, pairs: ui.pairs, done: (p) => { mode = 'result'; ui.hudHide(); ui.result(p); } } });
    mode = 'intro';
    let full = true; try { full = !sessionStorage.getItem('ark.seenIntro'); sessionStorage.setItem('ark.seenIntro', '1'); } catch (e) { /* ignore */ }
    if (opts.noIntro) { document.getElementById('fade').classList.remove('on'); w.sim.start(); w.director.set('default', { blend: 0, force: true }); } else await intro.play(plan, full);
    mode = 'sail'; ui.hudStart(plan);
  },
  menu() { mode = 'menu'; ui.setPlaying(false); ui.setCine(false); startDemo(); },
};
const ui = createUI(makeIcons(), handlers);
startDemo();

const clock = new THREE.Clock(); let acc = 0, time = 0;
function frame() {
  requestAnimationFrame(frame);
  const rdt = Math.min(clock.getDelta(), 0.05); time += rdt;
  const sim = w.sim;
  sim.update(rdt); intro.update(rdt);
  const dt = rdt * sim.timeScale;
  if (mode === 'menu') {
    demoShotT -= rdt;
    if (!sim.letterbox && demoShotT < 0 && sim.state === 'sail') { demoShotT = 5 + Math.random() * 3; w.director.set(DEMO_SHOTS[Math.floor(Math.random() * DEMO_SHOTS.length)], { blend: 0, force: true }); }
    if (sim.state === 'done') { doneT += rdt; if (doneT > 5) startDemo(); }
  } else if (mode === 'sail') { ui.hudTick(sim.value, sim.mult, sim.storm, time); ui.setCine(sim.letterbox); }
  w.director.update(rdt, sim, w.water.mesh.visible ? w.water : null);
  w.water.update(sim.time, camera.position, sim.pos, sim.fwd, Math.min(1.3, sim.v / 20));
  w.sky.update(dt, camera, sim.pos, w.water); w.fx.update(dt, w.water.mesh.visible ? w.water : null); w.fx.setPixelScale(innerHeight, camera.fov);
  if (w.fps) { acc += rdt; if (acc < 1 / w.fps) return; acc = 0; }
  w.render();
}
frame();

if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
// debug hooks (used by automated checks)
window.__ark = { w, ui, makePlan, handlers, get mode() { return mode; },
  warp(sec) { for (let i = 0; i < sec * 30; i++) { w.sim.update(1 / 30); w.director.update(1 / 30, w.sim, w.water); w.fx.update(1 / 30 * w.sim.timeScale, w.water); } },
  until(fn, max = 120) { let n = 0; while (!fn(w.sim) && n++ < max * 30) { w.sim.update(1 / 30); w.director.update(1 / 30, w.sim, w.water); w.fx.update(1 / 30 * w.sim.timeScale, w.water); } return n / 30; } };
