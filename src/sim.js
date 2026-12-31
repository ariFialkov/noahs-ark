import * as THREE from 'three';
import { SPEED } from './game/plan.js';
import { buildPath } from './game/path.js';
import { SPECIES } from './game/species.js';
import { PAIR_FACTOR } from './game/math.js';
import { createAnimal, createNoah, createFloatRing, ANIMAL_COLORS } from './models/animals.js';
import { ARK } from './world/ark.js';
import { audio } from './audio.js';

const V = () => new THREE.Vector3();
const R = (a, b) => a + Math.random() * (b - a);
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const TMP = {};

/** One voyage. Reads a plan, drives the ark, the animals, the events and the ledger. */
export class Sim {
  constructor(w) {
    this.w = w; this.cb = {}; this.animals = []; this.swimmers = []; this.state = 'idle';
    this.pos = V(); this.fwd = new THREE.Vector3(0, 0, 1); this.right = new THREE.Vector3(-1, 0, 0);
    this.noah = createNoah(); this.noah.scale.setScalar(1.05);
    w.ark.add(this.noah); this.noah.position.copy(w.ark.userData.noahSpot);
    w.ark.rotation.order = 'YXZ';
    this.timeScale = 1; this.slowT = 0; this.slowTo = 1; this.time = 0;
  }
  load(plan, opts = {}) {
    const w = this.w; this.plan = plan; this.demo = !!opts.demo; this.cb = opts.cb || {};
    this.path = buildPath(plan); w.water.setPath(this.path);
    this.sets = w.city.build(plan, this.path); w.fx.clear(); w.sky.hideRainbow();
    for (const a of this.animals) a.obj.removeFromParent(); for (const s of this.swimmers) s.removeFromParent(); this.swimmers = [];
    const list = plan.animals.map((a) => ({ id: a.id, obj: createAnimal(a.id) }));
    const placed = w.ark.userData.board(list);
    this.animals = plan.animals.map((a, i) => ({ ...a, ...placed[i], state: 'aboard', vel: V(), spin: V(), hop: 0, hopV: 0, t0: Math.random() * 10 }));
    for (const a of this.animals) if (a.window && a.obj.userData.body) a.obj.userData.body.visible = false;
    this.s = 6; this.v = 0; this.y = 0; this.vy = 0; this.pitch = 0; this.vpitch = 0; this.roll = 0; this.vroll = 0; this.yaw = 0; this.air = false; this.airT = 0;
    this.jumpProd = 1; this.flat = 0; this.pairBonus = 0; this.value = plan.stake; this.mult = 1; this.finalised = false;
    this.storm = 0.8; this.heat = 0; this.evState = plan.events.map(() => ({ step: 0, t: 0, awarded: false })); this.queue = [];
    this.landT = 0; this.tallyT = 0; this.beach = null; this.lightT = 3; this.noahMood = 'brace'; this.letterbox = false;
    this.land = this.sets.landing; this.sG0 = 60; this.sG1 = this.land.s - 40;
    this.state = 'ready'; this.timeScale = 1; this.slowT = 0;
    this.place(0); w.ark.userData.story.visible = false;
  }
  start() { this.state = 'sail'; this.v = SPEED * 0.6; audio.music('storm'); }
  slowmo(scale, seconds) { this.slowTo = scale; this.slowT = seconds; audio.play('slowmoIn'); audio.duck(0.5, seconds); }
  kick(vy, vp = 0, vr = 0) { this.vy += vy; this.vpitch += vp; this.vroll += vr; for (const a of this.animals) if (a.state === 'aboard') a.hopV = Math.abs(vy) * R(0.25, 0.6) + R(0, 2); this.heat = 1; }
  toast(text, kind) { if (this.cb.toast && !this.demo) this.cb.toast(text, kind); }

  award(i) {
    const st = this.evState[i], e = this.plan.events[i]; if (st.awarded) return; st.awarded = true;
    if (e.jump > 1 && this.plan.target > 0) { this.jumpProd *= e.jump; this.toast(`${e.label} ×${e.jump}`, 'bonus'); if (!this.demo) audio.play('bonus'); }
  }
  /** schedule this event's overboard animals; `share` of those still pending */
  losses(i, share = 1, dir = 0) {
    const pend = this.plan.events[i].losses.filter((idx) => this.animals[idx].state === 'aboard' && !this.animals[idx].queued);
    const n = Math.ceil(pend.length * share);
    for (let k = 0; k < n; k++) { const a = this.animals[pend[k]]; a.queued = true; this.queue.push({ t: this.time + 0.08 + k * 0.22, a, dir }); }
  }
  fling(a, dir = 0) {
    const w = this.w, o = a.obj; o.updateWorldMatrix(true, false);
    const p = V(), q = new THREE.Quaternion(); o.getWorldPosition(p); o.getWorldQuaternion(q);
    if (o.userData.body) o.userData.body.visible = true;
    if (a.window) { p.addScaledVector(this.right, 2.5); p.y += 1; }
    w.scene.add(o); o.position.copy(p); o.quaternion.copy(q);
    const side = dir || (Math.random() < 0.7 ? 1 : -1);
    a.vel.copy(this.fwd).multiplyScalar(this.v * 0.75).addScaledVector(this.right, side * R(7, 12)); a.vel.y = R(15, 21) + Math.max(0, this.vy * 0.4);
    a.spin.set(R(-6, 6), R(-4, 4), R(-6, 6)); a.state = 'air'; a.lostT = this.time;
    w.fx.burst('star', p, 10, { speed: 6 });
    audio.play('boing', { volume: 0.8 }); audio.play(a.id, { delay: 0.1, pitch: R(1.05, 1.3) }); if (!this.demo) audio.play('loss', { delay: 0.35, volume: 0.7 });
    if (this.cb.loss && !this.demo) this.cb.loss(a);
  }

  place(dt) { // derive ark transform from s + heave state
    const w = this.w, p = this.path.at(this.s, TMP);
    const yaw = Math.atan2(p.tx, p.tz); this.yaw = dt ? this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) * Math.min(1, dt * 6) : yaw;
    this.fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); this.right.set(-this.fwd.z, 0, this.fwd.x); this.curv = p.curv;
    this.pos.set(p.x, this.y, p.z);
    w.ark.position.copy(this.pos); w.ark.rotation.set(this.pitch, this.yaw, this.roll);
  }

  physics(dt) {
    const wt = this.w.water, p = this.pos, f = this.fwd, r = this.right;
    const hb = wt.height(p.x + f.x * 13, p.z + f.z * 13), hs = wt.height(p.x - f.x * 13, p.z - f.z * 13), hc = wt.height(p.x, p.z);
    const hr = wt.height(p.x + r.x * 4.5, p.z + r.z * 4.5), hl = wt.height(p.x - r.x * 4.5, p.z - r.z * 4.5);
    const target = hb * 0.3 + hs * 0.3 + hc * 0.4;
    const wasAir = this.air; this.air = this.y > target + 0.9;
    if (this.air) { this.vy -= 34 * dt; this.airT += dt; this.vpitch += (0.32 - this.pitch) * 2.2 * dt; }
    else {
      if (wasAir && this.airT > 0.25) this.splash(Math.abs(this.vy));
      this.airT = 0;
      this.vy += ((target - this.y) * 42 - this.vy * 7.5) * dt;
      const pt = -Math.atan2(hb - hs, 26) * 0.9; this.vpitch += ((pt - this.pitch) * 30 - this.vpitch * 6) * dt;
    }
    const rt = Math.atan2(hl - hr, 9) * 0.8 - this.curv * this.v * 0.42; // roll: -X is starboard; lean out of turns
    this.vroll += ((rt - this.roll) * 26 - this.vroll * 5) * dt;
    this.y += this.vy * dt; this.pitch += this.vpitch * dt; this.roll += this.vroll * dt;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -0.7, 0.75); this.roll = THREE.MathUtils.clamp(this.roll, -0.6, 0.6);
  }
  splash(speed) {
    const w = this.w, big = speed > 12, bow = this.pos.clone().addScaledVector(this.fwd, 9);
    w.fx.burst('spray', bow, big ? 140 : 40, { speed: big ? 22 : 11, radius: 6, size: big ? 1.6 : 1 }); if (big) w.fx.burst('mist', this.pos, 26, { speed: 9, radius: 9 });
    w.director.shake(big ? 0.8 : 0.3); audio.play(big ? 'bigSplash' : 'splash'); this.vy = Math.min(speed * 0.22, 6);
    for (const a of this.animals) if (a.state === 'aboard') a.hopV = R(3, 7) * (big ? 1.4 : 0.7);
    this.landed = true;
  }

  // ---------------- events ----------------
  events(dt) {
    const w = this.w, pl = this.plan, s = this.s, d = w.director;
    for (let i = 0; i < pl.events.length; i++) {
      const e = pl.events[i], seg = e.seg, st = this.evState[i], q = s - seg.s0;
      if (q < -70 || st.step === 99) continue;
      st.t += dt;
      const next = (n) => { st.step = n; st.t = 0; };
      const done = () => { next(99); d.set('default', { blend: 1.6 }); this.letterbox = false; };
      const cine = (name, o) => { d.set(name, o); this.letterbox = true; };
      if (e.type === 'bend') {
        const side = seg.side; // +1 turns toward... outward side for the camera is opposite the turn centre
        if (st.step === 0 && q > -26) { cine('bendWide', { blend: 1.4, anchor: { side: -side } }); next(1); }
        if (st.step === 1 && q > seg.len * 0.3) { this.vroll -= side * 0.9; this.kick(3, 0, 0); this.losses(i, 1, -side); audio.play('creak'); audio.play('whoosh', { volume: 0.6 }); w.fx.burst('spray', this.pos.clone().addScaledVector(this.right, -side * 5), 50, { speed: 12, radius: 8 }); d.shake(0.25); next(2); }
        if (st.step === 2 && q > seg.len * 0.8) { this.award(i); done(); }
      } else if (e.type === 'rapids') {
        if (st.step === 0 && q > 0) { cine('rapidsLow', { blend: 1.3 }); this.toast('RAPIDS!', 'event'); next(1); }
        const bumps = this.sets.bumps.filter((b) => b.ev === i); let hit = 0;
        bumps.forEach((b, k) => { if (!b.done && s > b.s) { b.done = true; hit = k + 1; } });
        if (hit) { this.kick(R(9, 13), R(-1.4, -0.6), R(-1.2, 1.2)); d.shake(0.45); audio.play('splash'); audio.play('creak', { volume: 0.7 }); w.fx.burst('spray', this.pos.clone().addScaledVector(this.fwd, 12), 70, { speed: 15, radius: 5 }); if (hit > 1) this.losses(i, hit === 4 ? 1 : 0.5); if (hit === 2) cine('chaseHigh', { blend: 0 }); if (hit === 3) cine('sideWide', { blend: 0 }); }
        if (st.step === 1 && q > seg.len - 12) { this.award(i); done(); }
      } else if (e.type === 'bridge') {
        const br = this.sets.bridges.find((b) => b.ev === i);
        if (st.step === 0 && q > -40) { cine('bridgeLow', { blend: 0, anchor: { pos: br.pos, h: new THREE.Vector3(seg.h[0], 0, seg.h[1]), r: this.right.clone() } }); next(1); }
        if (st.step === 1 && s > br.s - 17) {
          for (const pc of br.pieces) pc.visible = false; br.hang.visible = false;
          const dir = this.fwd.clone().multiplyScalar(0.7);
          w.fx.debris(br.pos, 70, ['#5d6780', '#5d6780', '#ffffff', '#ff6b57', '#ffd24a'], { speed: 17, radius: 16, size: 1.25, dir }); w.fx.burst('dust', br.pos, 24, { speed: 9, radius: 8 }); w.fx.burst('spray', br.pos, 60, { speed: 14, radius: 8 });
          audio.play('bigSmash'); d.shake(1); this.kick(7, -1.6, R(-0.8, 0.8)); this.v *= 0.62; this.slowmo(0.28, 1.3); this.losses(i); this.award(i); next(2);
        }
        if (st.step === 2 && st.t > 0.5) { cine('sideWide', { blend: 0 }); next(3); }
        if (st.step === 3 && st.t > 1.6) done();
      } else if (e.type === 'waterfall') {
        const edge = seg.edge, anchor = { pos: new THREE.Vector3(seg.x0, w.water.level(seg.z0), seg.z0 + edge), h: new THREE.Vector3(0, 0, 1), r: this.right.clone(), drop: seg.drop };
        if (st.step === 0 && q > -30) { cine('fallApproach', { blend: 1.6 }); this.toast('WATERFALL AHEAD!', 'event'); next(1); }
        if (st.step === 1 && q > edge - 30) { cine('fallBelow', { blend: 0, anchor }); next(2); }
        if (st.step === 2 && q > edge - 6) { this.slowmo(0.38, 1.7); this.landed = false; audio.play('fall'); next(3); }
        if (st.step === 3 && (this.landed && q > edge + 10 || st.t > 4)) { this.losses(i); this.award(i); w.fx.burst('mist', this.pos, 40, { speed: 12, radius: 12 }); next(4); }
        if (st.step === 4 && st.t > 1.3) done();
        if (q > edge - 80 && q < edge + 90 && Math.random() < dt * 30) { const x = seg.x0 + R(-30, 30); w.fx.burst('mist', TMP.v = (TMP.v || V()).set(x, w.water.level(seg.z0 + edge + 16) + 1, seg.z0 + edge + R(10, 18)), 1, { speed: 5, radius: 3 }); }
      } else if (e.type === 'tower') {
        const tw = this.sets.towers.find((b) => b.ev === i);
        if (st.step === 0 && q > 10) {
          w.sky.strike(w.camera, tw.top); audio.play('thunder'); audio.play('rumble', { delay: 0.3 }); this.toast('LOOK OUT!', 'event');
          cine('towerLook', { blend: 0.9, anchor: tw }); tw.live = tw.top.clone(); next(1);
        }
        if (st.step === 1) {
          const k = Math.min(1, st.t / 2.5), ang = 1.52 * Math.pow(k, 2.3); tw.pivot.quaternion.setFromAxisAngle(tw.axis, ang);
          tw.top.copy(tw.pivot.position).addScaledVector(tw.fall, Math.sin(ang) * tw.height * 0.8); tw.top.y = tw.level + Math.cos(ang) * tw.height * 0.8;
          if (Math.random() < dt * 20) w.fx.burst('dust', tw.pivot.position, 2, { speed: 6, radius: 10 });
          if (k >= 1) {
            const ip = tw.top.clone(); ip.y = tw.level;
            w.fx.burst('spray', ip, 220, { speed: 30, radius: 22, size: 2 }); w.fx.burst('mist', ip, 50, { speed: 14, radius: 24 }); audio.play('bigSplash'); audio.play('wave', { delay: 0.2 }); d.shake(0.9);
            w.water.wave.z = this.pos.z + 62; w.water.wave.amp = 0.1; w.water.wave.w = 15; this.waveOn = true; this.landed = false;
            cine('waveSide', { blend: 0 }); this.toast('TIDAL WAVE!', 'event'); next(2);
          }
        }
        if (st.step >= 2 && st.step < 99) { tw.pivot.position.y -= dt * 17; if (tw.pivot.position.y < tw.level - 60) tw.pivot.visible = false; }
        if (st.step === 2) {
          const wv = w.water.wave; wv.z -= 24 * dt; wv.amp = Math.min(9.5, wv.amp + dt * 14);
          if (wv.z < this.pos.z + 4) { this.slowmo(0.4, 1.4); next(3); }
        }
        if (st.step === 3) {
          const wv = w.water.wave; wv.z -= 24 * dt;
          if ((this.landed && wv.z < this.pos.z - 16) || st.t > 3.2) { this.losses(i); this.award(i); next(4); }
        }
        if (st.step === 4) { const wv = w.water.wave; wv.z -= 24 * dt; wv.amp *= Math.exp(-dt * 1.6); if (st.t > 1.5) { wv.amp = 0; wv.z = 1e6; done(); } }
      }
    }
    // crates + floaters
    for (const c of this.sets.crates) {
      c.mesh.rotation.y += dt * 1.2; c.mesh.position.y = w.water.height(c.mesh.position.x, c.mesh.position.z) + 1.4;
      if (!c.hit && s > c.s - 16) { c.hit = true; c.mesh.visible = false; this.flat += c.amount; w.fx.burst('star', c.mesh.position, 40, { speed: 13, radius: 2 }); w.fx.debris(c.mesh.position, 8, ['#ffcc33', '#ffe27a'], { speed: 11, size: 0.9 }); audio.play('coin'); audio.play('smash', { volume: 0.5 }); if (this.cb.crate && !this.demo) this.cb.crate(c.amount); this.kick(2); }
    }
    for (const f of this.sets.floaters) {
      if (f.hit) continue; f.mesh.position.y = w.water.height(f.mesh.position.x, f.mesh.position.z) + 0.2;
      if (s > f.s - 16) { f.hit = true; f.mesh.visible = false; w.fx.debris(f.mesh.position, 12, [f.color, '#e8f4ff', '#444c5c'], { speed: 13, size: 1.3, dir: this.fwd.clone().multiplyScalar(0.5) }); w.fx.burst('spray', f.mesh.position, 30, { speed: 10 }); audio.play('smash', { volume: 0.8 }); d.shake(0.3); this.kick(3.5, -0.4); }
    }
  }

  // ---------------- landing ----------------
  landing(dt) {
    const w = this.w, L = this.land, pl = this.plan, rem = L.s - this.s;
    if (this.state === 'sail' && this.s > pl.segs[pl.segs.length - 1].s0) {
      this.state = 'landing'; this.landT = 0; this.letterbox = true;
      w.director.set(L.type === 'harbor' ? 'harborHigh' : 'landOrbit', { blend: 2.2 });
      audio.music(pl.tier >= 2 ? 'calm' : 'none');
    }
    if (this.state !== 'landing') return;
    this.landT += dt;
    const scripted = L.type !== 'harbor';
    if (!this.beach && scripted && rem < 26) {
      const f = V().set(L.h[0], 0, L.h[1]); let pos, pitch, roll;
      if (L.type === 'hill') { pos = L.pos.clone().addScaledVector(f, 12); const y0 = L.hillY(pos.x - f.x * 10, pos.z - f.z * 10), y1 = L.hillY(pos.x + f.x * 10, pos.z + f.z * 10); pos.y = L.hillY(pos.x, pos.z) + 1.9; pitch = -Math.atan2(y1 - y0, 20); roll = 0.07; }
      else if (L.type === 'tree') { pos = L.center.clone(); pos.y += 15.5; pitch = -0.2; roll = 0.36; }
      else { pos = L.center.clone(); pos.y += 3.6; pitch = -0.17; roll = -0.3; }
      this.beach = { t: 0, dur: L.type === 'tree' ? 2.4 : 2.0, p0: this.pos.clone(), pos, pitch0: this.pitch, roll0: this.roll, pitch, roll, hop: L.type === 'tree' ? 9 : L.type === 'hill' ? 0 : 2 };
      if (L.type === 'tree') { w.water.wave.z = this.pos.z - 30 * L.h[1]; audio.play('wave'); }
    }
    if (this.beach) {
      const b = this.beach; b.t += dt; const k = Math.min(1, b.t / b.dur), e = 1 - Math.pow(1 - k, 2.4);
      this.pos.lerpVectors(b.p0, b.pos, e); this.pos.y += Math.sin(Math.PI * k) * b.hop;
      this.pitch = THREE.MathUtils.lerp(b.pitch0, b.pitch, e); this.roll = THREE.MathUtils.lerp(b.roll0, b.roll, e) + Math.sin(k * 18) * (1 - k) * 0.05;
      w.ark.position.copy(this.pos); w.ark.rotation.set(this.pitch, this.yaw, this.roll); this.v = 0; this.y = this.pos.y;
      if (k >= 1 && !b.done) { b.done = true; audio.play('landThud'); w.director.shake(0.6); for (const a of this.animals) if (a.state === 'aboard') a.hopV = R(3, 6);
        if (L.type === 'tree') w.fx.burst('leaf', this.pos, 90, { speed: 12, radius: 10 }); else if (L.type === 'wreck') { w.fx.burst('dust', this.pos, 30, { speed: 8, radius: 10 }); w.fx.debris(this.pos, 14, ['#b9743a', '#e2b678'], { speed: 10, size: 0.8 }); } else w.fx.burst('leaf', this.pos, 30, { speed: 8, radius: 8 });
        this.state = 'tally'; }
    } else if (!scripted && rem < 1.2 && this.v < 1.5) { this.state = 'tally'; }
  }
  tally(dt) {
    const w = this.w, pl = this.plan, L = this.land, t0 = this.tallyT; this.tallyT += dt; const t = this.tallyT, cross = (x) => t0 < x && t >= x;
    if (cross(0.3)) { this.noahMood = pl.target >= pl.stake ? 'cheer' : 'worry'; if (pl.tier >= 3 && L.rainbowAt) { w.sky.showRainbow(L.rainbowAt, L.h[0], L.h[1], 170); if (!this.demo) audio.play('rainbow'); } }
    if (cross(0.9) && pl.rainbowJump > 1) { this.jumpProd *= pl.rainbowJump; this.toast(`RAINBOW ×${pl.rainbowJump}`, 'bonus'); if (!this.demo) audio.play('bonus'); }
    if (cross(1.7) && pl.pairsLanded.length) {
      this.pairBonus = pl.pairsLanded.reduce((s, [a]) => s + this.animals[a].value * 2 * (PAIR_FACTOR - 1), 0);
      for (const [a, b] of pl.pairsLanded) for (const i of [a, b]) { const an = this.animals[i]; an.hopV = 7; w.fx.burst('star', an.obj.getWorldPosition(V()), 14, { speed: 6 }); }
      this.toast(`TWO BY TWO ×${PAIR_FACTOR}`, 'pair'); if (!this.demo) audio.play('pair'); if (this.cb.pairs) this.cb.pairs(pl.pairsLanded);
    }
    if (cross(pl.target > 0 ? 2.9 : 1.2)) { this.finalised = true; this.value = pl.target; }
    if (cross(pl.target > 0 ? 3.6 : 1.9)) { this.state = 'done'; if (this.cb.done) this.cb.done(pl); }
  }

  update(rdt) {
    const w = this.w, pl = this.plan; if (!pl || this.state === 'idle') return;
    // time scale
    if (this.slowT > 0) { this.slowT -= rdt; if (this.slowT <= 0) { this.slowTo = 1; audio.play('slowmoOut'); } }
    this.timeScale = damp(this.timeScale, this.slowTo, 7, rdt);
    const dt = rdt * this.timeScale; this.time += dt; const t = this.time;
    const sailing = this.state === 'sail' || this.state === 'landing';
    if (sailing && !this.beach) {
      const seg = pl.segs.find((g) => this.s < g.s1) || pl.segs[pl.segs.length - 1];
      let vt = SPEED * ({ rapids: 1.22, waterfall: 1.15, tower: 1.0, bridge: 1.05 }[seg.type] || 1);
      if (this.state === 'landing') vt = Math.min(vt, Math.max(0, (this.land.s - this.s)) * 0.42 + (this.land.type === 'harbor' ? 0 : 6));
      this.v = damp(this.v, vt, 1.4, dt); this.s += this.v * dt;
      this.place(dt); this.physics(dt); w.ark.position.y = this.pos.y = this.y; w.ark.rotation.set(this.pitch, this.yaw, this.roll);
      if (this.state === 'sail') this.events(dt);
    } else if (this.state === 'ready') { this.place(0); this.physics(dt); w.ark.position.y = this.pos.y = this.y; w.ark.rotation.set(this.pitch, this.yaw, this.roll); }
    if (this.state === 'sail' || this.state === 'landing') this.landing(dt);
    if ((this.state === 'tally' || this.state === 'done') && !this.beach) { this.physics(dt); w.ark.position.y = this.pos.y = this.y; w.ark.rotation.set(this.pitch, this.yaw, this.roll); }
    if (this.state === 'tally') this.tally(dt);

    // weather
    const lastSeg = pl.segs[pl.segs.length - 1];
    let storm = Math.min(1, 0.8 + this.s / 600);
    if (this.s > lastSeg.s0 - 40) storm = THREE.MathUtils.lerp(storm, pl.endStorm, THREE.MathUtils.smoothstep(this.s, lastSeg.s0 - 40, this.land.s - 8));
    if (this.state === 'tally' || this.state === 'done') storm = pl.endStorm;
    this.storm = this.state === 'ready' ? this.storm : damp(this.storm, storm, 1.2, dt);
    w.sky.set(this.storm); w.water.amp = 0.22 + this.storm * 0.95; w.city.setLit(THREE.MathUtils.smoothstep(this.storm, 0.3, 0.8));
    audio.setStorm(this.storm * (this.demo ? 0.35 : 1)); audio.setCalm(this.demo ? 0 : Math.max(0, 0.5 - this.storm) * 2);
    audio.setRush(this.demo ? 0 : Math.max(w.water.rapid(this.pos.z), this.air ? 1 : 0) * 0.9);
    if (this.storm > 0.6) { this.lightT -= dt; if (this.lightT < 0) { this.lightT = R(3.5, 9); w.sky.strike(w.camera); audio.play('thunderFar', { delay: R(0.2, 0.9), volume: this.demo ? 0.4 : 1 }); } }
    this.heat = Math.max(0, this.heat - dt * 0.5);

    // queued overboard animals
    for (let i = this.queue.length - 1; i >= 0; i--) if (t >= this.queue[i].t) { const q = this.queue.splice(i, 1)[0]; this.fling(q.a, q.dir); }

    // animals
    const panic = this.heat > 0.3 || this.air;
    for (const a of this.animals) {
      const o = a.obj, ud = o.userData;
      if (a.state === 'aboard') {
        a.hopV -= 30 * dt; a.hop = Math.max(0, a.hop + a.hopV * dt); if (a.hop === 0 && a.hopV < 0) a.hopV = 0;
        o.position.set(a.home.x, a.home.y + (a.window ? 0 : a.hop), a.home.z);
        ud.update(t + a.t0, this.state === 'tally' || this.state === 'done' ? 'idle' : panic ? 'panic' : 'idle');
      } else if (a.state === 'air') {
        a.vel.y -= 30 * dt; o.position.addScaledVector(a.vel, dt); o.rotation.x += a.spin.x * dt; o.rotation.y += a.spin.y * dt; o.rotation.z += a.spin.z * dt;
        ud.update(t + a.t0, 'fly');
        const wy = w.water.height(o.position.x, o.position.z);
        if (o.position.y < wy - ud.height * 0.3 && a.vel.y < 0) {
          a.state = 'water'; w.fx.burst('spray', o.position, 46, { speed: 13, radius: ud.radius }); audio.play('splash', { volume: 0.8 });
          const ring = createFloatRing(ANIMAL_COLORS[a.id] || '#ff5a5f'); const rr = ud.radius * 0.72; ring.scale.setScalar(rr); ring.position.y = ud.height * 0.42; o.add(ring); a.ring = ring; this.swimmers.push(ring);
          o.rotation.set(0, R(0, 6.28), 0); a.vel.multiplyScalar(0.25); a.vel.y = 0; a.dunk = 1.2;
        }
      } else if (a.state === 'water') {
        a.dunk = Math.max(0, a.dunk - dt * 1.6); a.vel.multiplyScalar(Math.exp(-1.5 * dt)); o.position.addScaledVector(a.vel, dt);
        o.position.y = w.water.height(o.position.x, o.position.z) - ud.height * 0.42 - Math.sin(a.dunk * 2.6) * a.dunk * 1.1; o.rotation.y += dt * 0.4; o.rotation.z = Math.sin(t * 2 + a.t0) * 0.12;
        ud.update(t + a.t0, 'swim');
        if (o.position.distanceTo(this.pos) > 320) { a.state = 'gone'; o.removeFromParent(); }
      }
    }
    const nm = this.state === 'tally' || this.state === 'done' ? this.noahMood : (panic ? 'brace' : (Math.sin(t * 0.4) > 0.6 ? 'worry' : 'brace'));
    this.noah.userData.update(t, nm); this.noah.position.copy(w.ark.userData.noahSpot); this.noah.rotation.y = this.state === 'tally' || this.state === 'done' ? -0.9 : 0;
    w.ark.userData.update(t, this.storm);

    // ledger
    if (!this.finalised) {
      const k = THREE.MathUtils.clamp((this.s - this.sG0) / (this.sG1 - this.sG0), 0, 1);
      this.mult = Math.exp(Math.log(pl.gCont) * k) * this.jumpProd;
      let aboard = 0; for (const a of this.animals) if (a.state === 'aboard' && !a.queued) aboard += a.value;
      this.aboardValue = aboard; this.value = pl.target === 0 && aboard === 0 ? 0 : aboard * this.mult + this.flat + this.pairBonus * this.mult;
    }
    this.progress = THREE.MathUtils.clamp(this.s / this.land.s, 0, 1);
  }
}
