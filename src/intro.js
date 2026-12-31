// Storybook opening: the 3D scene is shown as sepia "illustrations" inside a paper page,
// then the page is torn down the middle and falls away to reveal the live flood.
import * as THREE from 'three';
import { createAnimal } from './models/animals.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const GROUND = -10, ARK_Y = -7.4;
const L = THREE.MathUtils.lerp, ss = (k) => k * k * (3 - 2 * k);

export class Intro {
  constructor(world) {
    this.w = world; this.active = false; this.queue = []; this.t = 0; this.shot = 0; this.skipped = false;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: '#8f9bb0', roughness: 0.95 }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = GROUND; this.ground.receiveShadow = true; this.ground.visible = false; world.scene.add(this.ground);
    $('skip').onclick = () => { this.skipped = true; };
  }
  wait(sec) { return new Promise((res) => { const t0 = performance.now(); const tick = () => { if (this.skipped || performance.now() - t0 >= sec * 1000) res(); else requestAnimationFrame(tick); }; tick(); }); }
  caption(text) { document.querySelector('#book .cap').innerHTML = `<span>${text}</span>`; }
  sheet(caption) { // a still copy of the current page
    this.w.render(); const url = this.w.renderer.domElement.toDataURL('image/jpeg', 0.82);
    const el = document.createElement('div'); el.className = 'sheet';
    el.innerHTML = `<img src="${url}" alt=""><div class="frame"><i></i><p class="cap">${caption || document.querySelector('#book .cap').innerHTML}</p></div>`;
    return el;
  }
  flip() { // page turn
    const el = this.sheet(); el.classList.add('flip'); $('book').appendChild(el); audio.play('pageTurn');
    $('book').style.perspective = '1800px';
    el.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-100deg)' }], { duration: 750, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' }).onfinish = () => el.remove();
  }
  setDry(dry) {
    const w = this.w; w.water.mesh.visible = !dry; this.ground.visible = dry; w.ark.userData.story.visible = dry;
    for (const a of w.sim.animals) a.obj.visible = !dry;
    if (dry) { w.ark.position.set(0, ARK_Y, 0); w.ark.rotation.set(0, 0, 0); w.scene.add(w.sim.noah); w.sim.noah.position.set(-13.5, GROUND, 12.5); w.sim.noah.rotation.y = -0.9; }
    else { w.ark.add(w.sim.noah); for (const q of this.queue) q.obj.removeFromParent(); this.queue = []; }
  }
  update(dt) { // called every frame while active
    if (!this.active) return; this.t += dt; const w = this.w, t = this.t;
    for (const q of this.queue) {
      q.u -= 3.2 * dt; const o = q.obj; let y = GROUND, x = -19.5 + q.dz, z = 6 + Math.max(0, q.u);
      if (q.u < 0) { x = -19.5 - q.u; z = 6 + q.dz * 0.6; if (x > -17.2) y = L(GROUND, ARK_Y + 3.3, Math.min(1, (x + 17.2) / 12.6)); }
      o.rotation.y = q.u > 0 ? Math.PI : Math.PI / 2; o.position.set(x, y, z); o.visible = x < -4.4; o.userData.update(t + q.ph, 'walk');
    }
    if (this.shot <= 2) { w.sim.noah.userData.update(t, this.shot === 1 ? 'worry' : 'usher'); }
    if (this.storm) { const s = this.storm(t); w.sky.set(s); w.city.setLit(THREE.MathUtils.smoothstep(s, 0.3, 0.8)); audio.setStorm(s * 0.8); }
  }
  async play(plan, full) {
    const w = this.w, sim = w.sim, d = w.director, book = $('book'), black = book.querySelector('.black'), doors = book.querySelector('.doors');
    this.active = true; this.skipped = false; this.t = 0; book.hidden = false; $('skip').hidden = false; document.body.classList.add('story');
    black.className = 'black'; doors.className = 'doors'; audio.music('none');
    const cam = (fn) => { this.t0 = this.t; d.override = (c, o) => fn(this.t - this.t0, o); d.set('default', { blend: 0, force: true }); };
    if (full) {
      // -- page 1: crane shot --
      this.shot = 1; sim.state = 'idle'; this.setDry(true); w.fps = 12;
      this.queue = plan.animals.map((a, i) => { const obj = createAnimal(a.id); obj.rotation.y = Math.PI / 2; w.scene.add(obj); return { obj, u: 3 + i * 4.6, dz: (i % 2 ? 1 : -1), ph: i * 1.3 }; });
      this.storm = (t) => L(0.02, 0.32, Math.min(1, t / 5.5));
      cam((t, o) => { const k = ss(Math.min(1, t / 5.5)); o.pos.set(L(-14, -23, k), L(34, -3.5, k), L(74, 40, k)); o.look.set(-9, L(-4, -6, k), L(10, 8, k)); o.fov = 46; });
      this.caption('And Noah gathered the animals, two by two…'); audio.setCalm(0.8);
      $('fade').classList.remove('on');
      await this.wait(5.4);
      // -- page 2: looking up as the sky turns --
      if (!this.skipped) this.flip();
      this.shot = 2; const t1 = this.t; this.storm = (t) => L(0.32, 0.9, Math.min(1, (t - t1) / 4.2)); audio.setCalm(0);
      cam((t, o) => { const k = ss(Math.min(1, t / 4.6)); o.pos.set(L(-7, -8.5, k), GROUND + 0.9, 20.5); o.look.set(-14.5, L(-8.2, -3.5, k), 11); o.fov = 56; });
      this.caption('…as the heavens grew dark above the city.');
      await this.wait(3.3); if (!this.skipped) { w.sky.strike(w.camera); audio.play('thunder'); }
      await this.wait(1.4);
      // -- page 3: the doors close --
      if (!this.skipped) this.flip();
      this.shot = 3; cam((t, o) => { o.pos.set(3.5, ARK_Y + 5, 6); o.look.set(-40, GROUND + 4 - t * 0.5, 7); o.fov = 64; });
      this.caption('The great doors were shut…');
      await this.wait(0.9); doors.classList.add('shut'); audio.play('creak');
      await this.wait(1.15); if (!this.skipped) { audio.play('doorSlam'); d.shake(0.5); }
      black.classList.add('on'); await this.wait(0.9);
    } else { black.classList.add('on'); $('fade').classList.remove('on'); await this.wait(0.25); }
    // -- page 4: the hatch opens on the flood --
    this.shot = 4; sim.state = 'ready'; this.setDry(false); w.fps = 0; this.storm = null; sim.storm = 1; w.sky.set(1); doors.className = 'doors';
    sim.start(); sim.v = 6;
    const ark = w.ark, v = new THREE.Vector3();
    cam((t, o) => { o.pos.copy(v.set(1.4, 10.6, -9.5).applyMatrix4(ark.matrixWorld)); o.look.copy(v.set(0, L(7, 9.5, Math.min(1, t / 2.5)), 30).applyMatrix4(ark.matrixWorld)); o.fov = 66; });
    this.caption('…and the rain fell.');
    if (!this.skipped) { await this.wait(0.15); audio.play('hatch'); black.classList.add('lift'); }
    await this.wait(0.7); if (!this.skipped) { w.sky.strike(w.camera); audio.play('thunder'); }
    await this.wait(full ? 2.1 : 1.1);
    // -- the ark tears through the page --
    $('skip').hidden = true;
    const a = this.sheet(), b = a.cloneNode(true), rips = book.querySelector('.rips');
    const pts = []; for (let y = 0; y <= 100; y += 6.25) pts.push([50 + (y === 0 || y === 100 ? 0 : (Math.random() - 0.5) * 9), y]);
    const edge = pts.map(([x, y]) => `${x}% ${y}%`).join(',');
    const mk = (sheet, clip) => { const h = document.createElement('div'); h.className = 'half'; sheet.style.clipPath = `polygon(${clip})`; h.appendChild(sheet); rips.appendChild(h); return h; };
    const hl = mk(a, `0 0,${edge},0 100%`), hr = mk(b, `100% 0,${edge},100% 100%`);
    book.querySelector('.page').style.visibility = 'hidden'; black.className = 'black'; document.body.classList.remove('story');
    d.override = null; d.set('introFront', { blend: 0, force: true }); sim.v = 16;
    w.render();
    audio.play('rip'); audio.play('bigSplash', { delay: 0.25, volume: 0.7 }); d.shake(0.6);
    const fall = (el, s) => el.animate([
      { transform: 'none', offset: 0 }, { transform: `translateX(${s * 7}%) rotate(${s * 2.5}deg)`, offset: 0.22, easing: 'cubic-bezier(.2,.9,.3,1)' },
      { transform: `translateX(${s * 16}%) rotate(${s * 6}deg)`, offset: 0.5, easing: 'cubic-bezier(.6,0,.9,.5)' }, { transform: `translate(${s * 75}%, 60%) rotate(${s * 34}deg)`, opacity: 0.9, offset: 1 }], { duration: 1500, fill: 'forwards' });
    fall(hl, -1); const an = fall(hr, 1);
    this.active = false;
    an.onfinish = () => { rips.innerHTML = ''; book.hidden = true; book.querySelector('.page').style.visibility = ''; };
    setTimeout(() => { if (d.shot === 'introFront') d.set('default', { blend: 0.6 }); }, 5200);
  }
}
