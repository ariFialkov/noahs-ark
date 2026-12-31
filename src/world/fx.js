import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const NP = 1800, ND = 140;
const PRESET = {
  spray: { col: [1, 1, 1], size: [0.5, 1.3], life: [0.6, 1.3], grav: 26, drag: 0.6, up: 1 },
  mist: { col: [0.93, 0.97, 1], size: [3, 7], life: [1.2, 2.6], grav: -1.5, drag: 1.6, up: 0.4, alpha: 0.35 },
  dust: { col: [0.8, 0.78, 0.74], size: [2, 5], life: [0.9, 2], grav: -1, drag: 2, up: 0.5, alpha: 0.5 },
  leaf: { col: [0.45, 0.8, 0.35], size: [0.35, 0.7], life: [1.2, 2.4], grav: 7, drag: 1.2, up: 1 },
  spark: { col: [1, 0.9, 0.5], size: [0.3, 0.7], life: [0.4, 1], grav: 14, drag: 0.5, up: 1 },
  star: { col: [1, 0.86, 0.3], size: [0.5, 1.1], life: [0.7, 1.4], grav: 5, drag: 1.5, up: 1 },
};

export class FX {
  constructor(scene) {
    this.p = { pos: new Float32Array(NP * 3), vel: new Float32Array(NP * 3), col: new Float32Array(NP * 4), size: new Float32Array(NP), life: new Float32Array(NP), max: new Float32Array(NP), grav: new Float32Array(NP), drag: new Float32Array(NP), a: new Float32Array(NP), i: 0 };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.p.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.p.size, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; varying vec4 vC; uniform float uScale; void main(){ vC=aCol; vec4 mv = modelViewMatrix*vec4(position,1.); gl_PointSize = aSize*uScale/max(-mv.z,1.); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.32,d)*vC.a; if(a<0.01) discard; gl_FragColor = vec4(vC.rgb, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 6; scene.add(this.points);

    this.d = Array.from({ length: ND }, () => ({ on: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), scale: new THREE.Vector3(), life: 0, wet: false }));
    this.di = 0;
    this.debrisMesh = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.12), new THREE.MeshStandardMaterial({ roughness: 0.8 }), ND);
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.debrisMesh.castShadow = true; this.debrisMesh.frustumCulled = false;
    const c = new THREE.Color(1, 1, 1); for (let i = 0; i < ND; i++) this.debrisMesh.setColorAt(i, c);
    scene.add(this.debrisMesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._z = new THREE.Vector3(0, 0, 0);
  }
  setPixelScale(h, fovDeg) { this.points.material.uniforms.uScale.value = h / (2 * Math.tan(fovDeg * Math.PI / 360)); }
  burst(type, pos, n, o = {}) {
    const P = PRESET[type], p = this.p, sp = o.speed ?? 8, spread = o.spread ?? 1, dir = o.dir, col = o.col || P.col;
    for (let k = 0; k < n; k++) {
      const i = p.i = (p.i + 1) % NP, r = o.radius ?? 1;
      p.pos[i * 3] = pos.x + (Math.random() - 0.5) * r * 2; p.pos[i * 3 + 1] = pos.y + Math.random() * r * 0.5; p.pos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * r * 2;
      const a = Math.random() * 6.283, v = sp * (0.4 + Math.random() * 0.6), up = (0.5 + Math.random() * 0.9) * P.up * (o.up ?? 1);
      p.vel[i * 3] = Math.cos(a) * v * spread * 0.6 + (dir ? dir.x * sp : 0); p.vel[i * 3 + 1] = v * up + (dir ? dir.y * sp : 0); p.vel[i * 3 + 2] = Math.sin(a) * v * spread * 0.6 + (dir ? dir.z * sp : 0);
      p.col[i * 4] = col[0]; p.col[i * 4 + 1] = col[1]; p.col[i * 4 + 2] = col[2]; p.a[i] = P.alpha ?? 0.95;
      p.size[i] = (P.size[0] + Math.random() * (P.size[1] - P.size[0])) * (o.size ?? 1);
      p.max[i] = p.life[i] = P.life[0] + Math.random() * (P.life[1] - P.life[0]); p.grav[i] = P.grav; p.drag[i] = P.drag;
    }
  }
  debris(pos, n, color, o = {}) {
    const col = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const i = this.di = (this.di + 1) % ND, d = this.d[i], sp = o.speed ?? 14;
      d.on = true; d.wet = false; d.life = 7;
      d.pos.set(pos.x + (Math.random() - 0.5) * (o.radius ?? 3), pos.y + Math.random() * 2, pos.z + (Math.random() - 0.5) * (o.radius ?? 3));
      const a = Math.random() * 6.283; d.vel.set(Math.cos(a) * sp * Math.random() * 0.7, sp * (0.5 + Math.random() * 0.8), Math.sin(a) * sp * Math.random() * 0.7);
      if (o.dir) d.vel.addScaledVector(o.dir, sp);
      d.spin.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
      const s = (o.size ?? 1) * (0.5 + Math.random()); d.scale.set(s * (0.6 + Math.random() * 1.6), s * (0.3 + Math.random() * 0.6), s * (0.6 + Math.random()));
      col.set(Array.isArray(color) ? color[Math.floor(Math.random() * color.length)] : color); this.debrisMesh.setColorAt(i, col);
    }
    this.debrisMesh.instanceColor.needsUpdate = true;
  }
  clear() { this.p.life.fill(0); this.d.forEach((d) => { d.on = false; }); }
  update(dt, water) {
    const p = this.p;
    for (let i = 0; i < NP; i++) {
      if (p.life[i] <= 0) { if (p.col[i * 4 + 3] !== 0) { p.col[i * 4 + 3] = 0; p.size[i] = 0; } continue; }
      p.life[i] -= dt; const dr = Math.exp(-p.drag[i] * dt);
      p.vel[i * 3] *= dr; p.vel[i * 3 + 2] *= dr; p.vel[i * 3 + 1] = p.vel[i * 3 + 1] * dr - p.grav[i] * dt;
      p.pos[i * 3] += p.vel[i * 3] * dt; p.pos[i * 3 + 1] += p.vel[i * 3 + 1] * dt; p.pos[i * 3 + 2] += p.vel[i * 3 + 2] * dt;
      const k = Math.max(0, p.life[i] / p.max[i]); p.col[i * 4 + 3] = p.a[i] * Math.min(1, k * 2.2) * Math.min(1, (1 - k) * 8 + 0.2);
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.aCol.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
    for (let i = 0; i < ND; i++) {
      const d = this.d[i];
      if (!d.on) { this._m.makeScale(0, 0, 0); this.debrisMesh.setMatrixAt(i, this._m); continue; }
      d.life -= dt; if (d.life <= 0) d.on = false;
      const wy = water ? water.height(d.pos.x, d.pos.z) : -1e9;
      if (d.pos.y > wy || d.vel.y > 0) { d.vel.y -= 30 * dt; }
      else {
        if (!d.wet) { d.wet = true; this.burst('spray', d.pos, 5, { speed: 5 }); }
        d.vel.multiplyScalar(Math.exp(-3 * dt)); d.vel.y += (wy - 0.2 - d.pos.y) * 14 * dt; d.spin.multiplyScalar(Math.exp(-2 * dt));
      }
      d.pos.addScaledVector(d.vel, dt); d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
      const s = Math.min(1, d.life * 1.5);
      this._m.compose(d.pos, this._q.setFromEuler(d.rot), this._z.copy(d.scale).multiplyScalar(s)); this.debrisMesh.setMatrixAt(i, this._m);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }
}
