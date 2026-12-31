import * as THREE from 'three';

const C = (h) => new THREE.Color(h);
// keyframes: clear day → raging storm
const KEY = {
  top: [C('#2f8ef0'), C('#2b4273')], horizon: [C('#c9ecff'), C('#83a8cc')],
  cloudL: [C('#ffffff'), C('#8ea4c2')], cloudD: [C('#c4d6ea'), C('#27324f')],
  deep: [C('#0f7fc0'), C('#17587a')], shallow: [C('#37d0d8'), C('#3d97a6')],
  sun: [C('#fff1cf'), C('#a9c4ea')], hemiSky: [C('#dff2ff'), C('#c3d3ea')], hemiGround: [C('#8fb9a8'), C('#6f819c')],
};
const tmp = {}; for (const k in KEY) tmp[k] = new THREE.Color();

const SKY_FRAG = /* glsl */`
uniform vec3 uTop, uHorizon, uCloudL, uCloudD, uSunDir, uSunCol; uniform float uTime, uCover, uFlash, uSunVis, uStorm;
varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.07+11.3; a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float h = max(d.y, 0.);
  vec3 col = mix(uHorizon, uTop, pow(h, 0.5));
  float sd = max(dot(d, uSunDir), 0.);
  col += uSunCol * (smoothstep(0.9992,0.9996,sd)*3. + pow(sd, 24.)*0.45 + pow(sd,4.)*0.12) * uSunVis;
  vec2 uv = d.xz / (d.y + 0.22) * 1.1 + uTime*vec2(0.012,0.005)*(1.+uStorm*5.);
  float n = fbm(uv); float th = mix(0.72, 0.2, uCover);
  float c = smoothstep(th, th+0.16, n) * smoothstep(0.0, 0.18, d.y);
  float lit = smoothstep(th, th+0.45, fbm(uv + uSunDir.xz*0.18));
  vec3 cc = mix(uCloudL, uCloudD, lit*0.85);
  cc += uFlash * vec3(0.75,0.82,1.) * (0.5 + noise(uv*0.7+3.));
  col = mix(col, cc, c*0.96);
  col += uFlash*0.12;
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RAIN_VERT = /* glsl */`
uniform float uTime, uBox; uniform vec3 uCam; uniform vec3 uFall; attribute float aEnd; attribute float aRnd; varying float vA;
void main(){
  vec3 p = position; float sp = 0.75 + aRnd*0.5;
  p += uFall * uTime * sp;
  p = mod(p - uCam, uBox) - uBox*0.5 + uCam;
  p += normalize(uFall) * aEnd * (1.6 + aRnd*1.6);
  vA = aEnd > 0.5 ? 0.0 : 1.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
}`;
const RAIN_FRAG = `uniform float uAlpha; uniform vec3 uCol; varying float vA; void main(){ gl_FragColor = vec4(uCol, uAlpha*(0.35+0.65*vA)); }`;

export class Sky {
  constructor(scene) {
    this.scene = scene; this.storm = 0; this.flash = 0; this.flashT = 0; this.time = 0; this.rainbowAmt = 0;
    this.u = { uTop: { value: C(0) }, uHorizon: { value: C(0) }, uCloudL: { value: C(0) }, uCloudD: { value: C(0) }, uSunDir: { value: new THREE.Vector3(-0.45, 0.62, 0.64).normalize() }, uSunCol: { value: C('#fff3d6') }, uTime: { value: 0 }, uCover: { value: 0.3 }, uFlash: { value: 0 }, uSunVis: { value: 1 }, uStorm: { value: 0 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }`,
      fragmentShader: SKY_FRAG,
    }));
    this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x88aa99, 1); scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2); scene.add(this.sun); scene.add(this.sun.target);
    this.sun.castShadow = true;
    const sh = this.sun.shadow; sh.mapSize.set(1024, 1024); sh.bias = -0.0006; sh.normalBias = 0.06;
    Object.assign(sh.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 160 }); sh.camera.updateProjectionMatrix();
    scene.fog = new THREE.Fog(0xffffff, 100, 500);

    // rain
    const N = 2600, box = 90; const pos = new Float32Array(N * 6), end = new Float32Array(N * 2), rnd = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const x = Math.random() * box, y = Math.random() * box, z = Math.random() * box, r = Math.random(); pos.set([x, y, z, x, y, z], i * 6); end.set([0, 1], i * 2); rnd.set([r, r], i * 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1)); g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1));
    this.ru = { uTime: { value: 0 }, uBox: { value: box }, uCam: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(-9, -62, 5) }, uAlpha: { value: 0 }, uCol: { value: C('#dcecff') } };
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.ru, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false }));
    this.rain.frustumCulled = false; this.rain.renderOrder = 5; scene.add(this.rain);

    // lightning bolt
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf4f8ff, transparent: true, opacity: 0, fog: false, side: THREE.DoubleSide, depthWrite: false }));
    this.bolt.frustumCulled = false; scene.add(this.bolt);

    // rainbow
    const rg = new THREE.TorusGeometry(1, 0.085, 4, 64, Math.PI); 
    this.rainbow = new THREE.Mesh(rg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uA: { value: 0 } },
      vertexShader: `varying float vR; varying float vU; void main(){ vR = (length(position.xy)-0.915)/0.17; vU = uv.x; gl_Position = projectionMatrix*modelViewMatrix*vec4(position.xy, 0., 1.); }`,
      fragmentShader: `uniform float uA; varying float vR; varying float vU; vec3 band(float t){ vec3 a=vec3(0.55,0.35,0.95), b=vec3(0.25,0.6,1.), c=vec3(0.3,0.9,0.45), d=vec3(1.,0.9,0.3), e=vec3(1.,0.55,0.25), f=vec3(1.,0.3,0.35);
        t*=5.; return t<1.?mix(a,b,t):t<2.?mix(b,c,t-1.):t<3.?mix(c,d,t-2.):t<4.?mix(d,e,t-3.):mix(e,f,t-4.); }
        void main(){ float t=clamp(vR,0.,1.); float a = smoothstep(0.,0.12,t)*smoothstep(1.,0.88,t)*smoothstep(0.,0.12,vU)*smoothstep(1.,0.88,vU); gl_FragColor=vec4(band(t), a*uA*0.8); }`,
    }));
    this.rainbow.visible = false; this.rainbow.renderOrder = -5; scene.add(this.rainbow);
    this.fogColor = new THREE.Color();
    this.set(0);
  }
  set(storm) { this.storm = storm; }
  strike(camera, at) { // lightning: flash + bolt
    this.flashT = 0.0001; this.flashSeed = Math.random();
    const base = at ? at.clone() : camera.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 300, 0, 0).add(camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(260)));
    const pts = []; let x = base.x + (Math.random() - 0.5) * 60, z = base.z + (Math.random() - 0.5) * 30, y = 230;
    const ty = at ? at.y : 10;
    const n = 12; for (let i = 0; i <= n; i++) { const k = i / n; pts.push(new THREE.Vector3(THREE.MathUtils.lerp(x, base.x, k) + (i && i < n ? (Math.random() - 0.5) * 22 : 0), THREE.MathUtils.lerp(y, ty, k), THREE.MathUtils.lerp(z, base.z, k) + (i && i < n ? (Math.random() - 0.5) * 14 : 0))); }
    const v = []; const side = new THREE.Vector3().crossVectors(camera.getWorldDirection(new THREE.Vector3()), new THREE.Vector3(0, 1, 0)).normalize();
    for (let i = 0; i < n; i++) { const w0 = 2.2 * (1 - i / n) + 0.5, w1 = 2.2 * (1 - (i + 1) / n) + 0.5; const a = pts[i], b = pts[i + 1];
      const a0 = a.clone().addScaledVector(side, w0), a1 = a.clone().addScaledVector(side, -w0), b0 = b.clone().addScaledVector(side, w1), b1 = b.clone().addScaledVector(side, -w1);
      v.push(...a0.toArray(), ...a1.toArray(), ...b0.toArray(), ...a1.toArray(), ...b1.toArray(), ...b0.toArray()); }
    this.bolt.geometry.dispose(); this.bolt.geometry = new THREE.BufferGeometry(); this.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  }
  showRainbow(center, dirX, dirZ, radius = 150) {
    this.rainbow.visible = true; this.rainbow.position.copy(center); this.rainbow.scale.setScalar(radius);
    this.rainbow.rotation.set(0, Math.atan2(dirX, dirZ), 0); this.rainbowOn = true;
  }
  hideRainbow() { this.rainbowOn = false; this.rainbowAmt = 0; this.rainbow.visible = false; }
  update(dt, camera, focus, water) {
    this.time += dt; const s = this.storm, u = this.u;
    for (const k in KEY) tmp[k].copy(KEY[k][0]).lerp(KEY[k][1], s);
    // lightning envelope: double flicker
    if (this.flashT > 0) { this.flashT += dt; const t = this.flashT; this.flash = t < 0.07 ? 1 : t < 0.14 ? 0.25 : t < 0.22 ? 0.9 : Math.max(0, 0.8 - (t - 0.22) * 2.2); if (t > 0.7) { this.flashT = 0; this.flash = 0; } }
    this.bolt.material.opacity = this.flashT > 0 && this.flashT < 0.24 ? 1 : 0;
    u.uTop.value.copy(tmp.top); u.uHorizon.value.copy(tmp.horizon); u.uCloudL.value.copy(tmp.cloudL); u.uCloudD.value.copy(tmp.cloudD);
    u.uCover.value = 0.28 + 0.72 * Math.min(1, s * 1.25); u.uSunVis.value = Math.max(0, 1 - s * 1.6); u.uTime.value = this.time; u.uFlash.value = this.flash; u.uStorm.value = s;
    this.fogColor.copy(tmp.horizon).lerp(tmp.top, 0.12);
    this.scene.fog.color.copy(this.fogColor); this.scene.fog.near = THREE.MathUtils.lerp(140, 50, s); this.scene.fog.far = THREE.MathUtils.lerp(760, 400, s);
    this.hemi.color.copy(tmp.hemiSky); this.hemi.groundColor.copy(tmp.hemiGround); this.hemi.intensity = THREE.MathUtils.lerp(1.5, 2.0, s) + this.flash * 2.5;
    this.sun.color.copy(tmp.sun); this.sun.intensity = THREE.MathUtils.lerp(2.6, 1.3, s) + this.flash * 2;
    this.sun.position.copy(focus).addScaledVector(u.uSunDir.value, 80); this.sun.target.position.copy(focus);
    this.dome.position.copy(camera.position);
    const rain = Math.max(0, (s - 0.25) / 0.75);
    this.ru.uAlpha.value = rain * 0.5; this.ru.uTime.value = this.time; this.ru.uCam.value.copy(camera.position); this.rain.visible = rain > 0.01;
    if (this.rainbow.visible) { this.rainbowAmt = Math.min(1, this.rainbowAmt + dt * 0.35); this.rainbow.material.uniforms.uA.value = this.rainbowAmt; }
    if (water) { const w = water.u; w.uDeep.value.copy(tmp.deep); w.uShallow.value.copy(tmp.shallow); w.uSky.value.copy(tmp.horizon); w.uFogColor.value.copy(this.fogColor); w.uFogNear.value = this.scene.fog.near; w.uFogFar.value = this.scene.fog.far; w.uStorm.value = s; w.uSunDir.value.copy(u.uSunDir.value); w.uSunCol.value.copy(tmp.sun).multiplyScalar(1 - s * 0.7); }
  }
}
