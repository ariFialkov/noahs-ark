import * as THREE from 'three';

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ease = (k) => k * k * k * (k * (k * 6 - 15) + 10);

// Every shot fills o.pos / o.look / o.fov from the live context c.
// c: { p (ark pos), f (forward), r (starboard), t (shot time), wide (portrait factor), a (anchor params) }
const rel = (c, o, right, up, fwd) => o.pos.copy(c.p).addScaledVector(c.r, right).addScaledVector(c.f, fwd).addScaledVector(UP, up);
const lookRel = (c, o, right, up, fwd) => o.look.copy(c.p).addScaledVector(c.r, right).addScaledVector(c.f, fwd).addScaledVector(UP, up);
export const SHOTS = {
  default(c, o) { const w = c.wide; rel(c, o, 17 * w, 7.6 * w, -19 * w); lookRel(c, o, 0, 3.4, 3); o.fov = 52; },
  introFront(c, o) { // sweep from ahead of the bow around to the starboard quarter
    const k = ease(Math.min(1, c.t / 5)), w = c.wide, ang = THREE.MathUtils.lerp(0.72, 2.412, k), rad = THREE.MathUtils.lerp(34, 25.5 * w, k);
    rel(c, o, Math.sin(ang) * rad, THREE.MathUtils.lerp(2.4, 7.6 * w, k), Math.cos(ang) * rad); lookRel(c, o, 0, 3.4, THREE.MathUtils.lerp(0, 3, k)); o.fov = THREE.MathUtils.lerp(40, 52, k);
  },
  bridgeLow(c, o) { o.pos.copy(c.a.pos).addScaledVector(c.a.h, 44).addScaledVector(c.a.r, 17); o.pos.y = c.a.pos.y + 8.5; lookRel(c, o, 0, 3, 6); o.fov = 30; },
  sideWide(c, o) { rel(c, o, 24, 4.5, 8); lookRel(c, o, 0, 3, 0); o.fov = 46; },
  fallApproach(c, o) { rel(c, o, 5, 21, -34); lookRel(c, o, 0, 2, 22); o.fov = 58; },
  fallBelow(c, o) { o.pos.copy(c.a.pos).addScaledVector(c.a.h, 62).addScaledVector(c.a.r, 21); o.pos.y = c.a.pos.y - c.a.drop + 3.5; lookRel(c, o, 0, 3, 0); o.fov = 38; },
  bendWide(c, o) { rel(c, o, 30 * c.a.side, 15, 12); lookRel(c, o, 0, 3, 2); o.fov = 44; },
  rapidsLow(c, o) { rel(c, o, 10, 3.2, 24); lookRel(c, o, 0, 4.2, -2); o.fov = 66; },
  chaseHigh(c, o) { rel(c, o, 3, 13, -30); lookRel(c, o, 0, 3, 12); o.fov = 56; },
  towerLook(c, o) { rel(c, o, 9, 3.2, -20); o.look.copy(c.p).addScaledVector(UP, 4).lerp(c.a.top, 0.62); o.fov = 62; },
  waveSide(c, o) { rel(c, o, 23, 5.5, 14); lookRel(c, o, 0, 4, 0); o.fov = 48; },
  landOrbit(c, o) { const a = 2.2 + c.t * 0.16, w = c.wide; rel(c, o, Math.sin(a) * 30 * w, 8 + c.t * 0.5, Math.cos(a) * 30 * w); lookRel(c, o, 0, 4, 0); o.fov = 44; },
  harborHigh(c, o) { const a = 2.5 + c.t * 0.1, w = c.wide; rel(c, o, Math.sin(a) * 36 * w, 10 + Math.min(16, c.t * 2.2), Math.cos(a) * 36 * w); lookRel(c, o, 0, 4, 4); o.fov = 46; },
  // attract-mode extras
  heroLow(c, o) { rel(c, o, 7, 1.6, 27); lookRel(c, o, 0, 5, 0); o.fov = 50; },
  topDown(c, o) { rel(c, o, 2, 46, -8); lookRel(c, o, 0, 0, 6); o.fov = 48; },
  farSide(c, o) { rel(c, o, 25, 7, -2 + c.t * 1.2); lookRel(c, o, 0, 4, 2); o.fov = 34; },
  portQuarter(c, o) { rel(c, o, -14, 6, -15); lookRel(c, o, 0, 3.6, 6); o.fov = 54; },
  deckCam(c, o) { rel(c, o, -0.5, 10.2, -9); lookRel(c, o, 0, 5.5, 20); o.fov = 70; },
};

export class Director {
  constructor(camera) {
    this.cam = camera; this.shot = 'default'; this.t = 0; this.anchor = null;
    this.out = { pos: V(), look: V(), fov: 52 }; this.from = { pos: V(), look: V(), fov: 52 }; this.cur = { pos: V(), look: V(), fov: 52 };
    this.blend = 1; this.blendT = 1; this.trauma = 0; this.time = 0; this.override = null; this.first = true;
    this.ctx = { p: V(), f: V(), r: V(), t: 0, wide: 1, a: null };
  }
  /** opts: { blend: seconds (0 = hard cut), anchor } */
  set(name, opts = {}) {
    if (name === this.shot && !opts.force) return;
    this.shot = name; this.t = 0; this.anchor = opts.anchor || null;
    const b = opts.blend ?? 1.2;
    if (b <= 0) { this.blendT = 1; this.blend = 1; this.first = true; } else { this.from.pos.copy(this.cur.pos); this.from.look.copy(this.cur.look); this.from.fov = this.cur.fov; this.blend = b; this.blendT = 0; }
  }
  shake(a) { this.trauma = Math.min(1, this.trauma + a); }
  update(dt, ark, water) {
    this.time += dt; this.t += dt;
    const c = this.ctx, cam = this.cam; c.p.copy(ark.pos); c.f.copy(ark.fwd); c.r.copy(ark.right); c.t = this.t; c.a = this.anchor;
    c.wide = cam.aspect < 1 ? 1 + (1 - cam.aspect) * 1.5 : 1;
    const o = this.out;
    if (this.override) this.override(c, o, dt); else SHOTS[this.shot](c, o);
    const cur = this.cur;
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / this.blend); const k = ease(this.blendT);
      cur.pos.lerpVectors(this.from.pos, o.pos, k); cur.look.lerpVectors(this.from.look, o.look, k); cur.fov = THREE.MathUtils.lerp(this.from.fov, o.fov, k);
    } else if (this.first) { cur.pos.copy(o.pos); cur.look.copy(o.look); cur.fov = o.fov; this.first = false; }
    else { const k = 1 - Math.exp(-dt * 9); cur.pos.lerp(o.pos, k); cur.look.lerp(o.look, 1 - Math.exp(-dt * 12)); cur.fov += (o.fov - cur.fov) * k; }
    cam.position.copy(cur.pos);
    if (water) { const wy = water.height(cam.position.x, cam.position.z) + 1.1; if (cam.position.y < wy) cam.position.y = wy; }
    // handheld drift + trauma shake
    const t = this.time, tr = this.trauma * this.trauma; this.trauma = Math.max(0, this.trauma - dt * 1.3);
    const n = (a, b) => Math.sin(t * a + b) * 0.6 + Math.sin(t * a * 2.3 + b * 1.7) * 0.4;
    cam.position.x += n(0.9, 1) * 0.12 + n(31, 2) * tr * 1.5; cam.position.y += n(1.1, 3) * 0.1 + n(37, 4) * tr * 1.5; cam.position.z += n(0.8, 5) * 0.12 + n(29, 6) * tr * 1.5;
    cam.up.set(0, 1, 0); cam.lookAt(cur.look);
    cam.rotateZ(n(0.5, 7) * 0.006 + n(27, 8) * tr * 0.05);
    const fov = cur.fov * (cam.aspect < 1 ? 1.18 : 1);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
}
